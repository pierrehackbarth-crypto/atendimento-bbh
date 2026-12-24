"""THANOS – avisos ao cliente pelo WhatsApp (Meu Painel e Processo Administrativo), 24/12/2026.

O sistema NÃO envia nada sozinho: monta o texto (perícia médica ou avaliação social marcada, documento faltando,
exigência do INSS) e a pessoa do escritório confere, abre o WhatsApp com a mensagem pronta e envia ela mesma.
Aqui ficam:
  - o telefone do cliente (guardado no caso; se o caso não tem, procura no atendimento da agenda ligado ao caso,
    na ficha ligada ao caso ou numa ficha com o mesmo CPF);
  - o registro "cliente avisado" (quem, quando, qual aviso, para qual item), que tira o aviso da lista de pendentes;
  - os textos dos modelos alterados pela gestão (o padrão está em app/static/painel/avisos.js).
Os dados ficam no mesmo painel.json do Meu Painel: caso["telefone"], caso["avisos"], estado["avisos_modelos"].
"""
import re
import secrets
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from .models import StoreDoc
from .security import get_db
from .permissions import has
from . import painel_api as P

router = APIRouter(prefix="/painel/api")

TIPOS = ("pericia", "avaliacao", "documentos", "exigencia", "livre", "audiencia_intimacao", "audiencia_semana", "audiencia_vespera")
LIM_MODELO = 3000
HORA_RX = re.compile(r"^\d{2}:\d{2}$")


def _tel(v) -> str:
    """Telefone como a pessoa digitou (só dígitos, espaço, parênteses, + e -), até 40 caracteres."""
    return re.sub(r"[^\d ()+\-]", "", str(v or "")).strip()[:40]


def _digitos(v) -> str:
    return re.sub(r"\D", "", str(v or ""))


def _ve(L, user, cfg, caso):
    """Quem vê o caso no Meu Painel, ou quem trabalha no Processo Administrativo (casos dessa etapa)."""
    if caso.get("etapa") == "administrativo" and has(user, "administrativo"):
        return
    if not P._ve_caso(user, cfg, caso, L.estado["pedidos"]):
        raise HTTPException(403, "Você não tem acesso a este caso")


def procurar_telefone(L, caso, db) -> tuple[str, str]:
    """(telefone, de onde veio). Ordem: caso → agenda ligada ao caso → ficha ligada → ficha com o mesmo CPF."""
    if _digitos(caso.get("telefone")):
        return caso["telefone"], "caso"
    for a in sorted((L.estado.get("agenda") or {}).values(), key=lambda a: str(a.get("data") or ""), reverse=True):
        if a.get("caso") == caso["id"] and _digitos(a.get("telefone")):
            return _tel(a["telefone"]), "agenda"

    def da_ficha(doc):
        f = doc.data if isinstance(doc.data, dict) else {}
        d = f.get("d") if isinstance(f.get("d"), dict) else {}
        return _tel(d.get("telefone"))
    if caso.get("ficha"):
        doc = db.scalar(select(StoreDoc).where(StoreDoc.collection == "fichas", StoreDoc.doc_id == str(caso["ficha"])))
        if doc and da_ficha(doc):
            return da_ficha(doc), "ficha"
    cpf = _digitos(caso.get("cpf"))
    if len(cpf) == 11:
        q = select(StoreDoc).where(StoreDoc.collection == "fichas").order_by(StoreDoc.updated_at.desc()).limit(5000)
        for doc in db.scalars(q):
            f = doc.data if isinstance(doc.data, dict) else {}
            d = f.get("d") if isinstance(f.get("d"), dict) else {}
            if _digitos(f.get("cpf") or d.get("cpf")) == cpf and da_ficha(doc):
                return da_ficha(doc), "ficha"
    return "", ""


@router.get("/casos/{cid}/telefone")
def telefone(cid: str, user=Depends(P.painel_user), db=Depends(get_db)):
    L = P.loja()
    with L.trava:
        cfg = P._config(L, db)
        caso = P._caso(L, cid)
        _ve(L, user, cfg, caso)
        tel, fonte = procurar_telefone(L, caso, db)
        return {"telefone": tel, "fonte": fonte}


@router.post("/casos/{cid}/avisos")
async def registrar_aviso(cid: str, request: Request, user=Depends(P.painel_user), db=Depends(get_db)):
    """A pessoa avisou o cliente pelo WhatsApp. Grava quem/quando/qual aviso; guarda o telefone no caso;
    num aviso de perícia ou avaliação, guarda também o horário e o local no item."""
    d = await P._corpo(request)
    L = P.loja()
    with L.trava:
        cfg = P._config(L, db)
        caso = P._caso(L, cid)
        _ve(L, user, cfg, caso)
        tipo = d.get("tipo")
        if tipo not in TIPOS:
            raise HTTPException(400, "Tipo de aviso inválido")
        tel = _tel(d.get("telefone"))
        if len(_digitos(tel)) < 10:
            raise HTTPException(400, "Informe o telefone do cliente com DDD")
        item = str(d.get("item") or "")[:20]
        ex = next((e for e in caso.get("exigencias") or [] if item and e.get("id") == item), None)
        if item and not ex:
            raise HTTPException(400, "Item não encontrado neste caso")
        ped = str(d.get("pedido") or "")[:40]
        if ped and (ped not in L.estado["pedidos"] or L.estado["pedidos"][ped].get("caso") != cid):
            raise HTTPException(400, "Pedido de documento não encontrado neste caso")
        if ex is not None:
            hora, local = str(d.get("hora") or ""), P._texto(d.get("local"), "obs")[:300]
            if hora and not HORA_RX.match(hora):
                raise HTTPException(400, "Horário inválido")
            if hora:
                ex["hora"] = hora
            if local:
                ex["local"] = local
        if tel != caso.get("telefone"):
            caso["telefone"] = tel
        av = {"id": secrets.token_hex(4), "tipo": tipo, "item": item, "pedido": ped, "u": user.id, "em": P._agora(), "tel": tel}
        caso.setdefault("avisos", []).append(av)
        caso["avisos"] = caso["avisos"][-100:]
        P._hist(caso, user, "aviso", tipo=tipo)
        L.gravar()
        L.registrar(user, "aviso_whatsapp", caso=cid, cliente=caso.get("cliente"), tipo=tipo)
        return caso


@router.delete("/casos/{cid}/avisos/{aid}")
def desfazer_aviso(cid: str, aid: str, user=Depends(P.painel_user), db=Depends(get_db)):
    """Marcou "avisado" por engano: quem marcou (ou a gestão) desfaz."""
    L = P.loja()
    with L.trava:
        cfg = P._config(L, db)
        caso = P._caso(L, cid)
        av = next((a for a in caso.get("avisos") or [] if a.get("id") == aid), None)
        if not av:
            raise HTTPException(404, "Aviso não encontrado")
        if not (av.get("u") == user.id or P.gestor(user, cfg)):
            raise HTTPException(403, "Só quem marcou ou a gestão desfaz")
        caso["avisos"].remove(av)
        P._hist(caso, user, "aviso_desfeito", tipo=av.get("tipo"))
        L.gravar()
        L.registrar(user, "aviso_desfeito", caso=cid, cliente=caso.get("cliente"), tipo=av.get("tipo"))
        return caso


@router.get("/avisos/modelos")
def modelos(user=Depends(P.painel_user)):
    return P.loja().estado.get("avisos_modelos") or {}


@router.put("/avisos/modelos")
async def gravar_modelos(request: Request, user=Depends(P.painel_user), db=Depends(get_db)):
    """A gestão ajusta o texto de um modelo. Texto vazio = volta ao padrão."""
    d = await P._corpo(request)
    L = P.loja()
    with L.trava:
        cfg = P._config(L, db)
        if not (user.role == "admin" or P.gestor(user, cfg)):
            raise HTTPException(403, "Só a gestão altera os textos dos avisos")
        if not isinstance(d, dict):
            raise HTTPException(400, "Dados inválidos")
        m = dict(L.estado.get("avisos_modelos") or {})
        for k, v in d.items():
            if k not in TIPOS:
                continue
            t = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", str(v or "")).strip()[:LIM_MODELO]
            if t:
                m[k] = t
            else:
                m.pop(k, None)
        L.estado["avisos_modelos"] = m
        L.gravar()
        L.registrar(user, "avisos_modelos", tipos=sorted(d))
        return m


# ---------------------------------------------------------------- audiências (pedido de 24/12)
# Lembrete ao cliente em três momentos: quando chega a intimação, uma semana antes e na véspera.
# A audiência fica em estado["audiencias"] (não depende de haver caso no Meu Painel: muitos clientes judiciais não têm).
# As intimações do Controle de Prazos que falam em audiência aparecem como "detectadas" para alguém confirmar a data.
MOMENTOS = ("intimacao", "semana", "vespera")
MODALIDADES = ("Presencial", "Videoconferência", "Híbrida")
LIM_AUD = {"cliente": 200, "proc": 40, "cpf": 20, "tipo": 120, "local": 300, "link": 400, "obs": 1000}
DATA_BR = re.compile(r"(\d{1,2})/(\d{1,2})/(\d{4})(?:\D{0,12}?(\d{1,2})\s*[:h]\s*(\d{2}))?")


def _auds(L) -> dict:
    return L.estado.setdefault("audiencias", {})


def _t(v, k) -> str:
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", str(v or "")).strip()[:LIM_AUD[k]]


def extrair_data(texto: str):
    """Data e hora da audiência no texto da intimação (a primeira data depois da palavra audiência)."""
    t = str(texto or "")
    i = P._sem_acento(t).find("audiencia")
    if i < 0:
        return "", ""
    m = DATA_BR.search(t, i) or DATA_BR.search(t)
    if not m:
        return "", ""
    d, mes, a = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if not (1 <= d <= 31 and 1 <= mes <= 12):
        return "", ""
    hora = f"{int(m.group(4)):02d}:{m.group(5)}" if m.group(4) and int(m.group(4)) < 24 else ""
    return f"{a:04d}-{mes:02d}-{d:02d}", hora


def _visiveis_auds(L) -> list:
    from datetime import date, timedelta
    desde = (date.today() - timedelta(days=2)).isoformat()
    return sorted((a for a in _auds(L).values() if not a.get("cancelada") and a.get("data", "") >= desde), key=lambda a: (a["data"], a.get("hora", "")))


def detectadas(L, user) -> list:
    """Intimações recentes do Controle de Prazos que mencionam audiência e ainda não viraram audiência no painel."""
    if not has(user, "prazos"):
        return []
    from datetime import date, timedelta
    from . import prazos_api as Z
    ligadas = {a.get("prazoItem") for a in _auds(L).values() if a.get("prazoItem")}
    ini = (date.today() - timedelta(days=45)).isoformat()
    out = []
    Lz = Z.loja()
    with Lz.trava:
        for dia, v in (Lz.estado.get("dias") or {}).items():
            if dia < ini or not isinstance(v, dict):
                continue
            for iid, it in (v.get("items") or {}).items():
                if not it or iid in ligadas:
                    continue
                txt = " ".join(str(it.get(k) or "") for k in ("tipo", "evento", "prov"))
                if "audiencia" not in P._sem_acento(txt):
                    continue
                data, hora = extrair_data(txt)
                if data and data < date.today().isoformat():
                    continue
                out.append({"prazoItem": iid, "proc": it.get("proc", ""), "cliente": it.get("cliente", ""), "cpf": it.get("cpf", ""),
                            "texto": txt[:600], "data": data, "hora": hora, "prazo": dia})
    out.sort(key=lambda x: x["data"] or "9")
    return out[:100]


def _caso_do_proc(L, proc):
    p = _digitos(proc)
    if len(p) < 15:
        return None
    return next((c for c in L.estado["casos"].values() if _digitos(c.get("processo")) == p), None)


def _ler_aud(d, a, L):
    for k in ("cliente", "proc", "cpf", "tipo", "local", "link", "obs"):
        if k in d:
            a[k] = _t(d[k], k)
    if "telefone" in d:
        a["telefone"] = _tel(d["telefone"])
    if "data" in d:
        if not P.DIA_RX.match(str(d["data"] or "")):
            raise HTTPException(400, "Informe o dia da audiência")
        a["data"] = d["data"]
    if "hora" in d:
        h = str(d["hora"] or "")
        if h and not HORA_RX.match(h):
            raise HTTPException(400, "Horário inválido")
        a["hora"] = h
    if "modalidade" in d:
        a["modalidade"] = d["modalidade"] if d["modalidade"] in MODALIDADES else "Presencial"
    if "caso" in d:
        cid = str(d["caso"] or "")
        a["caso"] = cid if cid in L.estado["casos"] else ""
    if not a.get("cliente"):
        raise HTTPException(400, "Informe o cliente")
    if not a.get("data"):
        raise HTTPException(400, "Informe o dia da audiência")
    if not a.get("caso"):
        c = _caso_do_proc(L, a.get("proc"))
        a["caso"] = c["id"] if c else ""


@router.get("/audiencias")
def listar_audiencias(user=Depends(P.painel_user)):
    L = P.loja()
    with L.trava:
        return {"audiencias": _visiveis_auds(L), "detectadas": detectadas(L, user)}


@router.post("/audiencias")
async def nova_audiencia(request: Request, user=Depends(P.painel_user)):
    d = await P._corpo(request)
    L = P.loja()
    with L.trava:
        aid = secrets.token_hex(6)
        a = {"id": aid, "cliente": "", "proc": "", "cpf": "", "tipo": "", "local": "", "link": "", "obs": "", "telefone": "", "data": "", "hora": "",
             "modalidade": "Presencial", "caso": "", "avisos": [], "criadoPor": user.id, "em": P._agora(),
             "prazoItem": str(d.get("prazoItem") or "")[:80]}
        _ler_aud(d, a, L)
        _auds(L)[aid] = a
        if a["caso"]:
            P._hist(L.estado["casos"][a["caso"]], user, "audiencia", data=a["data"])
        L.gravar()
        L.registrar(user, "audiencia", aud=aid, cliente=a["cliente"], data=a["data"])
        return a


@router.patch("/audiencias/{aid}")
async def editar_audiencia(aid: str, request: Request, user=Depends(P.painel_user)):
    d = await P._corpo(request)
    L = P.loja()
    with L.trava:
        a = _auds(L).get(aid)
        if not a:
            raise HTTPException(404, "Audiência não encontrada")
        if d.get("cancelar"):
            a["cancelada"] = {"u": user.id, "em": P._agora()}
        else:
            antes = a.get("data")
            _ler_aud(d, a, L)
            if antes and antes != a["data"]:  # remarcada: os lembretes recomeçam
                a["remarcadaDe"] = antes
                a["avisos"] = []
        L.gravar()
        L.registrar(user, "audiencia_cancelada" if d.get("cancelar") else "audiencia_editar", aud=aid, cliente=a.get("cliente"))
        return a


@router.get("/audiencias/{aid}/telefone")
def telefone_aud(aid: str, user=Depends(P.painel_user), db=Depends(get_db)):
    L = P.loja()
    with L.trava:
        a = _auds(L).get(aid)
        if not a:
            raise HTTPException(404, "Audiência não encontrada")
        if _digitos(a.get("telefone")):
            return {"telefone": a["telefone"], "fonte": "audiencia"}
        c = L.estado["casos"].get(a.get("caso") or "")
        if c:
            return dict(zip(("telefone", "fonte"), procurar_telefone(L, c, db)))
        return dict(zip(("telefone", "fonte"), procurar_telefone(L, {"id": "", "cpf": a.get("cpf")}, db)))


@router.post("/audiencias/{aid}/avisos")
async def avisar_audiencia(aid: str, request: Request, user=Depends(P.painel_user)):
    d = await P._corpo(request)
    L = P.loja()
    with L.trava:
        a = _auds(L).get(aid)
        if not a:
            raise HTTPException(404, "Audiência não encontrada")
        if d.get("momento") not in MOMENTOS:
            raise HTTPException(400, "Momento do lembrete inválido")
        tel = _tel(d.get("telefone"))
        if len(_digitos(tel)) < 10:
            raise HTTPException(400, "Informe o telefone do cliente com DDD")
        a["telefone"] = tel
        a.setdefault("avisos", []).append({"id": secrets.token_hex(4), "momento": d["momento"], "u": user.id, "em": P._agora(), "tel": tel})
        if a.get("caso") and a["caso"] in L.estado["casos"]:
            P._hist(L.estado["casos"][a["caso"]], user, "aviso", tipo="audiencia_" + d["momento"])
        L.gravar()
        L.registrar(user, "aviso_whatsapp", aud=aid, cliente=a.get("cliente"), tipo="audiencia_" + d["momento"])
        return a
