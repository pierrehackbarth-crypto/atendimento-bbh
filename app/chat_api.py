"""Chat interno do THANOS – conversas entre o pessoal do escritório, em todas as telas.

O botão redondo no canto inferior direito (app/static/chat/chat.js) abre uma janela ao lado,
sem sair do que se está fazendo. Conversas:
  todos            – o escritório inteiro
  eq1, eq2         – as equipes do Controle de Prazos (nomes configurados lá; padrão Beta e Alfa)
  cid:<cidade>     – as cidades do Meu Painel (Blumenau, Indaial, Timbó…)
  dm:<id>:<id>     – conversa particular entre duas pessoas (ids em ordem)

Só quem faz parte da conversa lê e escreve nela. As conversas ficam GUARDADAS para sempre (nada é apagado do banco;
"apagar" só esconde a mensagem das pessoas). Cada pessoa vê só as mensagens dos últimos CHAT_DIAS_VISIVEIS dias
(padrão 30); o ADMINISTRADOR vê o histórico completo de todas as conversas, inclusive as particulares, e cada
consulta dele ao histórico fica na Auditoria (sem o conteúdo). As tabelas são criadas sozinhas na primeira vez.
"""
import re, threading, time, unicodedata
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select, func, and_, or_
from .config import get_settings
from .db import engine
from .audit import audit
from .models import User, ChatMensagem, ChatLeitura
from .security import get_db, current_user
from .permissions import has

router = APIRouter(prefix="/api/chat")

MAX_TEXTO = 4000
LOTE = 60
_tabelas_ok = None
_trava = threading.Lock()
_visto: dict[str, float] = {}  # quem está com o THANOS aberto agora (último sinal, em segundos)
ONLINE_SEG = 75


def _garantir_tabelas():
    global _tabelas_ok
    e = engine()
    if _tabelas_ok is e:
        return
    with _trava:
        if _tabelas_ok is not e:
            ChatMensagem.__table__.create(e, checkfirst=True)
            ChatLeitura.__table__.create(e, checkfirst=True)
            _tabelas_ok = e


def chat_user(user=Depends(current_user)):
    _garantir_tabelas()
    if not has(user, "chat"):
        raise HTTPException(403, "Seu usuário não tem acesso ao chat. Peça ao administrador em Usuários.")
    _visto[user.id] = time.time()
    return user


def _admin(user) -> bool:
    return user.role == "admin"


def dias_visiveis() -> int:
    return max(1, int(get_settings().chat_dias_visiveis or 30))


def _limite(user):
    """Data a partir da qual a pessoa vê as mensagens; None = tudo (administrador)."""
    return None if _admin(user) else datetime.now(timezone.utc) - timedelta(days=dias_visiveis())


def _janela(q, user):
    lim = _limite(user)
    return q if lim is None else q.where(ChatMensagem.criado_em >= lim)


def _sem_acento(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s or "") if unicodedata.category(c) != "Mn").lower().strip()


def _cidades(db) -> list:
    """Cidades do Meu Painel: [{nome, usuarios}]. Se o painel ainda não foi aberto, fica sem grupos de cidade."""
    try:
        from .painel_api import loja as painel_loja, _config
        return [c for c in (_config(painel_loja(), db).get("cidades") or []) if c.get("nome")]
    except Exception:  # noqa: BLE001 – sem o painel configurado o chat continua funcionando
        return []


def _nomes_equipes() -> dict:
    try:
        from .prazos_api import loja as prazos_loja
        n = ((prazos_loja().estado.get("config") or {}).get("nomes") or {})
    except Exception:  # noqa: BLE001
        n = {}
    return {1: n.get("1") or "Equipe Beta", 2: n.get("2") or "Equipe Alfa"}


def _ativos(db) -> list[User]:
    return [u for u in db.scalars(select(User).where(User.active == True)) if has(u, "chat")]  # noqa: E712


def _grupos(db, ativos: list[User]) -> list[dict]:
    """Todos os grupos, com quem faz parte de cada um."""
    ids = {u.id for u in ativos}
    nomes = _nomes_equipes()
    gs = [{"id": "todos", "nome": "Escritório (todos)", "tipo": "grupo", "membros": sorted(ids)}]
    for n in (2, 1):
        m = sorted(u.id for u in ativos if u.prazos_equipe == n)
        if m:
            gs.append({"id": f"eq{n}", "nome": nomes[n], "tipo": "equipe", "membros": m})
    for c in _cidades(db):
        m = sorted(i for i in (c.get("usuarios") or []) if i in ids)
        if m:
            gs.append({"id": "cid:" + c["nome"][:60], "nome": c["nome"], "tipo": "cidade", "membros": m})
    return gs


def _dm(a: str, b: str) -> str:
    x, y = sorted((a, b))
    return f"dm:{x}:{y}"


def _acesso(db, user: User, conversa: str, ativos=None) -> dict:
    """Confere se a pessoa faz parte da conversa e devolve {id, nome, tipo, membros}."""
    if not isinstance(conversa, str) or len(conversa) > 80:
        raise HTTPException(400, "Conversa inválida")
    ativos = ativos if ativos is not None else _ativos(db)
    if conversa.startswith("dm:"):
        partes = conversa.split(":")
        if len(partes) != 3 or user.id not in partes[1:] or conversa != _dm(partes[1], partes[2]) or partes[1] == partes[2]:
            raise HTTPException(403, "Conversa não encontrada")
        outro = partes[2] if partes[1] == user.id else partes[1]
        o = db.get(User, outro)
        if not o:
            raise HTTPException(404, "Pessoa não encontrada")
        return {"id": conversa, "nome": o.name, "tipo": "pessoa", "membros": [user.id, outro], "com": outro, "ativo": bool(o.active)}
    for g in _grupos(db, ativos):
        if g["id"] == conversa:
            if user.id not in g["membros"]:
                raise HTTPException(403, "Você não faz parte deste grupo")
            return g
    raise HTTPException(404, "Conversa não encontrada")


def _iso(d: datetime) -> str:
    return (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).isoformat()


def _msg(m: ChatMensagem, nomes: dict, admin: bool = False) -> dict:
    """Mensagem apagada: as pessoas veem só "Mensagem apagada"; o administrador ainda vê o texto guardado."""
    return {"id": m.id, "autor": m.autor_id, "nome": nomes.get(m.autor_id, "?"), "texto": m.texto if (admin or not m.apagada) else "",
            "apagada": bool(m.apagada), "em": _iso(m.criado_em)}


def _minhas_conversas(db, user: User, ativos: list[User]) -> tuple[list[dict], list[str]]:
    grupos = [g for g in _grupos(db, ativos) if user.id in g["membros"]]
    ids = [g["id"] for g in grupos]
    return grupos, ids


def _cond_minhas(user: User, grupo_ids: list[str]):
    return or_(ChatMensagem.conversa.in_(grupo_ids),
               ChatMensagem.conversa.like(f"dm:{user.id}:%"), ChatMensagem.conversa.like(f"dm:%:{user.id}"))


def _nao_lidas(db, user: User, grupo_ids: list[str]) -> dict:
    rows = db.execute(_janela(select(ChatMensagem.conversa, ChatMensagem.id), user)
                      .where(_cond_minhas(user, grupo_ids), ChatMensagem.autor_id != user.id, ChatMensagem.apagada == False)  # noqa: E712
                      .where(ChatMensagem.id > func.coalesce(
                          select(ChatLeitura.ultimo_id).where(ChatLeitura.user_id == user.id,
                                                              ChatLeitura.conversa == ChatMensagem.conversa).scalar_subquery(), 0))).all()
    out: dict = {}
    for conv, _ in rows:
        out[conv] = out.get(conv, 0) + 1
    return out


@router.get("/resumo")
def resumo(user=Depends(chat_user), db=Depends(get_db)):
    """Chamado de tempos em tempos por todas as telas: só os números, para o botão do chat."""
    ativos = _ativos(db)
    _, gids = _minhas_conversas(db, user, ativos)
    nl = _nao_lidas(db, user, gids)
    ult = db.scalar(select(func.max(ChatMensagem.id)).where(_cond_minhas(user, gids))) or 0
    # o administrador também acompanha conversas novas dos outros (para o histórico), mas só os números delas
    if _admin(user):
        ult = max(ult, db.scalar(select(func.max(ChatMensagem.id))) or 0)
    return {"naoLidas": sum(nl.values()), "porConversa": nl, "ultimo": ult}


@router.get("/conversas")
def conversas(user=Depends(chat_user), db=Depends(get_db)):
    """Lista da janela do chat: grupos de que a pessoa faz parte e todas as pessoas do escritório."""
    ativos = _ativos(db)
    grupos, gids = _minhas_conversas(db, user, ativos)
    nl = _nao_lidas(db, user, gids)
    nomes = {u.id: u.name for u in db.scalars(select(User))}
    # última mensagem de cada conversa minha
    sub = (_janela(select(ChatMensagem.conversa, func.max(ChatMensagem.id).label("mx")), user)
           .where(_cond_minhas(user, gids)).group_by(ChatMensagem.conversa).subquery())
    ultimas = {m.conversa: m for m in db.scalars(select(ChatMensagem).join(sub, and_(ChatMensagem.id == sub.c.mx)))}
    agora = time.time()

    def item(cid, nome, tipo, **extra):
        m = ultimas.get(cid)
        return {"id": cid, "nome": nome, "tipo": tipo, "naoLidas": nl.get(cid, 0),
                "ultima": ({"nome": nomes.get(m.autor_id, "?"), "eu": m.autor_id == user.id,
                            "texto": "Mensagem apagada" if m.apagada else m.texto[:120], "em": _iso(m.criado_em), "id": m.id} if m else None),
                **extra}
    lista = [item(g["id"], g["nome"], g["tipo"], membros=len(g["membros"])) for g in grupos]
    pessoas = []
    for u in sorted(ativos, key=lambda x: _sem_acento(x.name)):
        if u.id == user.id:
            continue
        pessoas.append(item(_dm(user.id, u.id), u.name, "pessoa", com=u.id, online=agora - _visto.get(u.id, 0) < ONLINE_SEG))
    return {"eu": {"id": user.id, "nome": user.name, "admin": _admin(user)}, "grupos": lista, "pessoas": pessoas,
            "dias": None if _admin(user) else dias_visiveis()}


@router.get("/mensagens")
def mensagens(c: str, depois: int = 0, antes: int = 0, user=Depends(chat_user), db=Depends(get_db)):
    conv = _acesso(db, user, c)
    q = _janela(select(ChatMensagem).where(ChatMensagem.conversa == conv["id"]), user)
    if depois:
        q = q.where(ChatMensagem.id > depois).order_by(ChatMensagem.id).limit(200)
        ms = list(db.scalars(q))
    else:
        if antes:
            q = q.where(ChatMensagem.id < antes)
        ms = list(reversed(list(db.scalars(q.order_by(ChatMensagem.id.desc()).limit(LOTE)))))
    nomes = {u.id: u.name for u in db.scalars(select(User))}
    out = {"conversa": {k: conv[k] for k in ("id", "nome", "tipo") if k in conv},
           "mensagens": [_msg(m, nomes, _admin(user)) for m in ms], "mais": (not depois) and len(ms) == LOTE,
           "dias": None if _admin(user) else dias_visiveis()}
    if conv["tipo"] == "pessoa":
        r = db.get(ChatLeitura, (conv["com"], conv["id"]))
        out["vistoAte"] = r.ultimo_id if r else 0  # para o ✓✓ de "visto"
        out["conversa"]["online"] = time.time() - _visto.get(conv["com"], 0) < ONLINE_SEG
        out["conversa"]["ativo"] = conv.get("ativo", True)
    else:
        out["conversa"]["membros"] = [nomes.get(i, "?") for i in conv["membros"]]
    return out


class Envio(BaseModel):
    c: str
    texto: str


@router.post("/mensagens")
def enviar(body: Envio, user=Depends(chat_user), db=Depends(get_db)):
    conv = _acesso(db, user, body.c)
    if conv["tipo"] == "pessoa" and not conv.get("ativo", True):
        raise HTTPException(400, "Esta pessoa não está mais ativa no THANOS")
    texto = (body.texto or "").replace("\r\n", "\n").strip()
    if not texto:
        raise HTTPException(400, "Escreva a mensagem")
    if len(texto) > MAX_TEXTO:
        raise HTTPException(413, f"Mensagem longa demais (máximo {MAX_TEXTO} letras)")
    m = ChatMensagem(conversa=conv["id"], autor_id=user.id, texto=texto)
    db.add(m)
    db.flush()
    _marcar(db, user.id, conv["id"], m.id)
    db.commit()
    return _msg(m, {user.id: user.name})


class Lida(BaseModel):
    c: str
    ate: int


def _marcar(db, uid: str, conversa: str, ate: int):
    r = db.get(ChatLeitura, (uid, conversa))
    if r:
        r.ultimo_id = max(r.ultimo_id or 0, ate)
    else:
        db.add(ChatLeitura(user_id=uid, conversa=conversa, ultimo_id=ate))


@router.post("/lida")
def lida(body: Lida, user=Depends(chat_user), db=Depends(get_db)):
    conv = _acesso(db, user, body.c)
    mx = db.scalar(select(func.max(ChatMensagem.id)).where(ChatMensagem.conversa == conv["id"])) or 0
    _marcar(db, user.id, conv["id"], min(max(int(body.ate or 0), 0), mx))
    db.commit()
    return {"ok": True}


@router.delete("/mensagens/{mid}")
def apagar(mid: int, user=Depends(chat_user), db=Depends(get_db)):
    m = db.get(ChatMensagem, mid)
    if not m or m.autor_id != user.id:
        raise HTTPException(404, "Só dá para apagar as suas próprias mensagens")
    m.apagada = True  # o texto continua guardado; só o administrador o vê no histórico
    db.commit()
    return {"ok": True}


# ---- histórico completo (só o administrador) ----
def _so_admin(user=Depends(chat_user)):
    if not _admin(user):
        raise HTTPException(403, "Só o administrador abre o histórico do chat")
    return user


def _nome_conversa(cid: str, nomes: dict, grupos: dict) -> str:
    if cid.startswith("dm:"):
        _, a, b = (cid.split(":") + ["", ""])[:3]
        return f"{nomes.get(a, '?')} e {nomes.get(b, '?')}"
    if cid in grupos:
        return grupos[cid]
    if cid.startswith("cid:"):
        return cid[4:]
    return {"todos": "Escritório (todos)", "eq1": "Equipe Beta", "eq2": "Equipe Alfa"}.get(cid, cid)


@router.get("/admin/conversas")
def admin_conversas(user=Depends(_so_admin), db=Depends(get_db)):
    """Todas as conversas que já tiveram mensagens, inclusive as particulares, da mais recente para a mais antiga."""
    nomes = {u.id: u.name for u in db.scalars(select(User))}
    grupos = {g["id"]: g["nome"] for g in _grupos(db, _ativos(db))}
    rows = db.execute(select(ChatMensagem.conversa, func.count(ChatMensagem.id), func.min(ChatMensagem.criado_em),
                             func.max(ChatMensagem.criado_em), func.max(ChatMensagem.id))
                      .group_by(ChatMensagem.conversa).order_by(func.max(ChatMensagem.id).desc())).all()
    return {"dias": dias_visiveis(), "conversas": [
        {"id": c, "nome": _nome_conversa(c, nomes, grupos), "tipo": "pessoa" if c.startswith("dm:") else "grupo",
         "total": n, "desde": _iso(d0), "ate": _iso(d1)} for c, n, d0, d1, _ in rows]}


@router.get("/admin/mensagens")
def admin_mensagens(c: str, antes: int = 0, user=Depends(_so_admin), db=Depends(get_db)):
    """Histórico de qualquer conversa, sem limite de data. Cada abertura fica registrada na Auditoria (sem o conteúdo)."""
    if not isinstance(c, str) or len(c) > 80:
        raise HTTPException(400, "Conversa inválida")
    q = select(ChatMensagem).where(ChatMensagem.conversa == c)
    if antes:
        q = q.where(ChatMensagem.id < antes)
    ms = list(reversed(list(db.scalars(q.order_by(ChatMensagem.id.desc()).limit(200)))))
    nomes = {u.id: u.name for u in db.scalars(select(User))}
    grupos = {g["id"]: g["nome"] for g in _grupos(db, _ativos(db))}
    nome = _nome_conversa(c, nomes, grupos)
    if not antes:
        audit(db, "chat_historico", user_id=user.id, conversa=nome)
        db.commit()
    return {"conversa": {"id": c, "nome": nome, "tipo": "historico"}, "mensagens": [_msg(m, nomes, True) for m in ms],
            "mais": len(ms) == 200}
