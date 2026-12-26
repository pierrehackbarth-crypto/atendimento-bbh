"""THANOS – sininho de avisos (canto superior direito de todas as telas).

Avisa a pessoa quando OUTRA pessoa mexe no que é dela:
  Controle de Prazos ........ alguém de outra equipe (ou sem equipe) altera, cumpre, reabre, troca a equipe ou o responsável,
                              ou exclui um prazo da equipe dela; ou alguém mexe num prazo em que ela é a responsável
  Meu Painel / Proc. Adm. ... alguém passa um caso para ela, tira um caso dela, altera um caso que está com ela,
                              atende um pedido de documento que ela fez, abre um pedido para a cidade dela;
                              e-mail do INSS que muda um caso que está com ela

Quem fez a mudança nunca recebe aviso da própria mudança. O sininho não conta as mensagens do chat interno.

Os avisos ficam em data/avisos/avisos.json (dentro de data/, que entra na cópia de segurança diária):
  {"por": {id_da_pessoa: [{id, t, de, deNome, mod, txt, link, lido}, ...]}}  — os 150 mais novos de cada pessoa.
"""
import json, os, re, secrets, threading, unicodedata
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from .config import get_settings
from .models import User
from .permissions import has
from .security import get_db, current_user

router = APIRouter(prefix="/api/avisos")
MAX_POR_PESSOA = 150
MODULOS = {"prazos": "Controle de Prazos", "painel": "Meu Painel", "administrativo": "Processo Administrativo"}
_trava = threading.RLock()


def _agora():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _arq():
    pasta = os.path.abspath(get_settings().avisos_dir)
    os.makedirs(pasta, exist_ok=True)
    return os.path.join(pasta, "avisos.json")


def _ler() -> dict:
    try:
        with open(_arq(), encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d, dict) and isinstance(d.get("por"), dict) else {"por": {}}
    except (FileNotFoundError, ValueError):
        return {"por": {}}


def _gravar(d: dict):
    arq = _arq()
    tmp = arq + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, arq)


def avisar(para, ator, mod: str, txt: str, link: str = ""):
    """Grava um aviso para cada pessoa de `para` (ids), menos quem fez a mudança. Nunca derruba a operação principal."""
    try:
        ator_id = getattr(ator, "id", None)
        ids = [p for p in dict.fromkeys(para or []) if p and p != ator_id]
        if not ids or not txt:
            return 0
        de_nome = getattr(ator, "name", None) or "INSS (e-mail)"
        with _trava:
            d = _ler()
            for uid in ids:
                lista = d["por"].setdefault(str(uid), [])
                lista.append({"id": secrets.token_hex(6), "t": _agora(), "de": ator_id, "deNome": de_nome,
                              "mod": mod if mod in MODULOS else "", "txt": str(txt)[:400],
                              "link": link if isinstance(link, str) and link.startswith("/") and not link.startswith("//") else "",
                              "lido": False})
                d["por"][str(uid)] = lista[-MAX_POR_PESSOA:]
            _gravar(d)
        return len(ids)
    except Exception:  # noqa: BLE001 – aviso é acessório: a gravação do prazo/caso já foi feita
        return 0


def _primeiro(nome) -> str:
    return (getattr(nome, "name", nome) or "").split(" ")[0]


def _norm(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", str(s or "")) if unicodedata.category(c) != "Mn").lower().strip()


# ---------------------------------------------------------------- Controle de Prazos
ACOES_PRAZO = {"providencia": "alterou a providência", "obs": "alterou a observação", "equipe": "trocou a equipe",
               "responsavel": "trocou o responsável", "cumprido": "marcou como cumprido", "reaberto": "reabriu",
               "ed": "marcou como lançado no eproc", "exclusao": "excluiu"}


def _pessoa_para_usuario(db, nome: str, cache: dict):
    """A pessoa responsável dos Prazos (cadastrada por nome nas Configurações) ligada ao usuário do THANOS pelo nome."""
    n = _norm(nome)
    if not n:
        return None
    if "usuarios" not in cache:
        cache["usuarios"] = list(db.scalars(select(User).where(User.active == True)))  # noqa: E712
    us = cache["usuarios"]
    exato = [u for u in us if _norm(u.name) == n]
    if len(exato) == 1:
        return exato[0].id
    prim = [u for u in us if _norm(u.name).split(" ")[0] == n.split(" ")[0]]
    return prim[0].id if len(prim) == 1 else None


def prazos_mudaram(db, ator: User, mudancas: list, config: dict | None):
    """mudancas: [{"acoes": [...], "eqAntes", "eqDepois", "respAntes", "respDepois", "proc", "cliente", "d"}].
    Junta tudo de uma gravação: até 3 prazos vão um a um; mais que isso vira um aviso só ("alterou 12 prazos")."""
    if not mudancas:
        return
    cfg = config or {}
    nomes_eq = {"1": "Equipe Beta", "2": "Equipe Alfa", **{str(k): v for k, v in (cfg.get("nomes") or {}).items()}}
    pessoas = {p.get("id"): p.get("nome") for p in cfg.get("pessoas") or [] if isinstance(p, dict)}
    eq_ator = ator.prazos_equipe if ator.prazos_equipe in (1, 2) else None
    usuarios = [u for u in db.scalars(select(User).where(User.active == True)) if has(u, "prazos")]  # noqa: E712
    por_equipe = {e: [u.id for u in usuarios if u.prazos_equipe == e] for e in (1, 2)}
    cache = {"usuarios": usuarios}
    por_pessoa: dict = {}  # uid -> [(mudança, motivo)]
    for m in mudancas:
        destinos = {}
        for eq in {m.get("eqAntes"), m.get("eqDepois")}:
            if eq in (1, 2) and eq != eq_ator:
                for uid in por_equipe[eq]:
                    destinos.setdefault(uid, "eq")
        for r in {m.get("respAntes"), m.get("respDepois")}:
            uid = _pessoa_para_usuario(db, pessoas.get(r, ""), cache) if r else None
            if uid:
                destinos[uid] = "resp"
        for uid, motivo in destinos.items():
            por_pessoa.setdefault(uid, []).append((m, motivo))
    for uid, lista in por_pessoa.items():
        if uid == ator.id:
            continue
        if len(lista) <= 3:
            for m, motivo in lista:
                acoes = ", ".join(ACOES_PRAZO[a] for a in m["acoes"] if a in ACOES_PRAZO) or "alterou"
                eq = m.get("eqAntes") if m.get("eqAntes") in (1, 2) else m.get("eqDepois")
                onde = "em que você é responsável" if motivo == "resp" else f"da {nomes_eq.get(str(eq), 'sua equipe')}"
                extra = ""
                if "equipe" in m["acoes"] and m.get("eqDepois") in (1, 2):
                    extra += f" Agora está com a {nomes_eq.get(str(m['eqDepois']))}."
                if "responsavel" in m["acoes"]:
                    extra += f" Responsável: {pessoas.get(m.get('respDepois')) or 'ninguém'}."
                cli = f" ({m['cliente'][:60]})" if m.get("cliente") else ""
                dia = "/".join(reversed(m.get("d", "").split("-"))) if m.get("d") else ""
                txt = f"{_primeiro(ator)} {acoes} no prazo {m.get('proc') or ''}{cli} {onde}" + (f", vence {dia}." if dia else ".") + extra
                avisar([uid], ator, "prazos", txt, "/prazos/?q=" + re.sub(r"[^0-9A-Za-z.\-]", "", m.get("proc") or ""))
        else:
            eqs = sorted({nomes_eq.get(str(m.get("eqAntes") or m.get("eqDepois")), "") for m, _ in lista} - {""})
            txt = f"{_primeiro(ator)} alterou {len(lista)} prazos" + (f" da {', '.join(eqs)}" if eqs else "") + "."
            avisar([uid], ator, "prazos", txt, "/prazos/")


# ---------------------------------------------------------------- Meu Painel e Processo Administrativo (mesmos casos)
def _nome(db, uid) -> str:
    if not uid:
        return ""
    u = db.get(User, uid) if db is not None else None
    return _primeiro(u.name) if u else ""


def caso_mudou(db, ator, caso: dict, resp_antes, oque: str = "", mod: str = "painel"):
    """Avisa quem recebeu o caso, quem deixou de estar com ele e quem está com ele quando outra pessoa o altera."""
    from .painel_api import ETAPAS
    resp = caso.get("resp")
    cli = (caso.get("cliente") or "")[:80]
    etapa = ETAPAS.get(caso.get("etapa"), (caso.get("etapa") or "",))[0]
    quem = _primeiro(ator) if ator else "O e-mail do INSS"
    link = ("/administrativo/?caso=" if mod == "administrativo" and caso.get("etapa") == "administrativo" else "/painel/?caso=") + caso.get("id", "")
    mod = "administrativo" if link.startswith("/administrativo/") else "painel"
    rec = ((caso.get("recado") or {}).get("txt") or "").strip()
    rec = f" Recado: “{rec[:160]}”" if rec and (caso.get("recado") or {}).get("u") == getattr(ator, "id", None) else ""
    if resp != resp_antes:
        if resp:
            avisar([resp], ator, mod, f"{quem} passou para você o caso {cli}, na etapa {etapa}.{rec}", link)
        if resp_antes and resp_antes != resp:
            para = _nome(db, resp) or "a fila da gestão"
            avisar([resp_antes], ator, mod, f"{quem} encaminhou o caso {cli}, que estava com você, para {para}, na etapa {etapa}.", link)
    elif resp and oque:
        avisar([resp], ator, mod, f"{quem} alterou o caso {cli} que está com você: {oque}.", link)


CAMPOS_CASO = {"cliente": "cliente", "cpf": "CPF", "cidade": "cidade", "servico": "espécie", "processo": "processo", "obs": "observações",
               "faltantes": "documentos faltantes", "protocolo": "protocolo", "prazo": "prazo", "aguardar": "data de espera",
               "protocoloEm": "data do protocolo", "checklist": "checklist", "exigencia": "exigência"}


def descrever(mud: list, caso: dict) -> str:
    partes = []
    for k in dict.fromkeys(mud):
        if k == "status":
            partes.append(f"status agora é “{caso.get('status')}”")
        elif k in CAMPOS_CASO:
            partes.append(CAMPOS_CASO[k])
    return ", ".join(partes)


# ---------------------------------------------------------------- rotas do sininho
@router.get("")
def listar(request: Request, user=Depends(current_user)):
    with _trava:
        lista = list(reversed(_ler()["por"].get(user.id, [])))
    return {"itens": lista[:60], "naoLidos": sum(1 for x in lista if not x.get("lido")),
            "csrf": getattr(request.state, "csrf", ""), "modulos": MODULOS}


@router.get("/contagem")
def contagem(user=Depends(current_user)):
    with _trava:
        lista = _ler()["por"].get(user.id, [])
    return {"naoLidos": sum(1 for x in lista if not x.get("lido")), "ultimo": lista[-1]["id"] if lista else ""}


@router.post("/lidos")
async def marcar_lidos(request: Request, user=Depends(current_user)):
    try:
        corpo = await request.json()
    except ValueError:
        corpo = {}
    ids = corpo.get("ids") if isinstance(corpo, dict) else None
    if ids is not None and (not isinstance(ids, list) or len(ids) > 500):
        raise HTTPException(400, "Dados inválidos")
    with _trava:
        d = _ler()
        n = 0
        for x in d["por"].get(user.id, []):
            if not x.get("lido") and (ids is None or x.get("id") in ids):
                x["lido"] = True
                n += 1
        if n:
            _gravar(d)
    return {"ok": True, "marcados": n}


@router.post("/limpar")
def limpar(user=Depends(current_user)):
    """Apaga os avisos já lidos da própria pessoa."""
    with _trava:
        d = _ler()
        antes = d["por"].get(user.id, [])
        d["por"][user.id] = [x for x in antes if not x.get("lido")]
        if len(d["por"][user.id]) != len(antes):
            _gravar(d)
    return {"ok": True}
