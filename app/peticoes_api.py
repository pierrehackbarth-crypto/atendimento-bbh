"""Módulo azul do THANOS – Petições Iniciais.

A petição é montada no navegador (app/static/peticoes): dados da ficha de atendimento, leitura dos PDFs
da pasta do cliente e os modelos do escritório; o Word sai pronto do próprio navegador, sem IA.
Aqui ficam só os rascunhos, para continuar depois ou em outro computador.
"""
import json, re
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from .models import StoreDoc, now
from .security import get_db, current_user
from .audit import audit
from .permissions import require

router = APIRouter(prefix="/api/peticoes")

COL = "peticoes"
ID_RX = re.compile(r"^[A-Za-z0-9_\-]{1,80}$")
MAX_BYTES = 2 * 1024 * 1024


def _id(doc_id: str) -> str:
    if not ID_RX.match(doc_id or ""):
        raise HTTPException(400, "Identificador inválido")
    return doc_id


@router.get("/rascunhos")
def listar(user=Depends(current_user), db=Depends(get_db)):
    require(user, "peticoes")
    rows = db.scalars(select(StoreDoc).where(StoreDoc.collection == COL)).all()
    out = []
    for r in rows:
        d = r.data or {}
        out.append({"id": r.doc_id, "nome": (d.get("c") or d.get("cliente") or {}).get("nome", ""), "tipo": d.get("tipo", ""),
                    "atualizado": r.updated_at.isoformat() if r.updated_at else None,
                    "por": d.get("_por", "")})
    out.sort(key=lambda x: x["atualizado"] or "", reverse=True)
    return {"rascunhos": out}


@router.get("/rascunhos/{doc_id}")
def abrir(doc_id: str, user=Depends(current_user), db=Depends(get_db)):
    require(user, "peticoes")
    r = db.get(StoreDoc, (COL, _id(doc_id)))
    if not r:
        raise HTTPException(404, "Rascunho não encontrado")
    return {"id": doc_id, "data": r.data}


@router.put("/rascunhos/{doc_id}")
async def salvar(doc_id: str, request: Request, user=Depends(current_user), db=Depends(get_db)):
    require(user, "peticoes")
    _id(doc_id)
    raw = await request.body()
    if len(raw) > MAX_BYTES:
        raise HTTPException(413, "Rascunho grande demais")
    try:
        data = json.loads(raw)
    except ValueError:
        raise HTTPException(400, "JSON inválido")
    if not isinstance(data, dict):
        raise HTTPException(400, "Rascunho precisa ser um objeto")
    data["_por"] = user.name
    r = db.get(StoreDoc, (COL, doc_id))
    if r:
        r.data, r.updated_at, r.updated_by = data, now(), user.id
    else:
        db.add(StoreDoc(collection=COL, doc_id=doc_id, data=data, updated_by=user.id))
    audit(db, "peticao_salva", user_id=user.id, doc=doc_id)
    db.commit()
    return {"ok": True}


@router.delete("/rascunhos/{doc_id}")
def excluir(doc_id: str, user=Depends(current_user), db=Depends(get_db)):
    require(user, "peticoes")
    r = db.get(StoreDoc, (COL, _id(doc_id)))
    if r:
        db.delete(r)
        audit(db, "peticao_excluida", user_id=user.id, doc=doc_id)
        db.commit()
    return {"ok": True}
