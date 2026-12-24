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

TIPOS = ("pericia", "avaliacao", "documentos", "exigencia", "livre")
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
