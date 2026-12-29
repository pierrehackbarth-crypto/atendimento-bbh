"""Módulo azul do THANOS – Petições Iniciais.

A petição é montada no navegador (app/static/peticoes): dados da ficha de atendimento, leitura dos PDFs
da pasta do cliente e os modelos do escritório; o Word sai pronto do próprio navegador, sem IA.
Aqui ficam os rascunhos, para continuar depois ou em outro computador, e a busca de jurisprudência no
Tramitação Inteligente (só leitura: ferramenta "jurisprudence", busca nas ementas e inteiro teor; dado público).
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


# ---------------------------------------------------------------- jurisprudência (Tramitação Inteligente)
# tribunais que a tela oferece; vários juntos vão separados por vírgula (ex.: "TRF4,TR4")
ORIGENS = {"TRF4", "TR4", "TRU4", "TNU", "TEMAS_TNU", "STJ", "TEMAS_STJ", "STF", "TEMAS_STF", "TJSC", "CRPS"}
_ASPAS = re.compile(r'\\+"')


def _txt(v, limite=20000):
    s = _ASPAS.sub('"', str(v or "")).replace("\r", "")
    return s.strip()[:limite]


def _julgado(r: dict) -> dict:
    return {"id": str(r.get("id") or ""), "titulo": _txt(r.get("title"), 400), "citacao": _txt(r.get("citacao"), 600),
            "ementa": _txt(r.get("ementa")), "origem": str(r.get("origem") or ""), "data": str(r.get("data_julgamento") or ""),
            "orgao": _txt(r.get("orgao_julgador"), 200), "processo": _txt(r.get("processo_numero"), 80),
            "url": str(r.get("url") or "") if str(r.get("url") or "").startswith("https://") else ""}


def _tram(tool, args):
    from . import tramitacao as T
    try:
        return T.chamar(tool, args)
    except T.TramErro as e:
        raise HTTPException(e.status if e.status in (429, 502, 503) else 502, str(e))


@router.post("/jurisprudencia/buscar")
async def juris_buscar(request: Request, user=Depends(current_user), db=Depends(get_db)):
    """Busca julgados nas ementas (5 por página). Corpo: {query, origem: "TRF4,TNU", page, sort}."""
    require(user, "peticoes")
    try:
        b = await request.json()
    except ValueError:
        b = None
    if not isinstance(b, dict):
        raise HTTPException(400, "Pedido inválido")
    q = re.sub(r"\s+", " ", str(b.get("query") or "")).strip()[:200]
    if len(q) < 3:
        raise HTTPException(400, "Escreva o que procurar (3 a 6 palavras funcionam melhor)")
    orig = [o for o in re.split(r"[,\s]+", str(b.get("origem") or "").upper()) if o]
    if any(o not in ORIGENS for o in orig):
        raise HTTPException(400, "Tribunal inválido")
    try:
        page = min(max(int(b.get("page") or 1), 1), 30)
    except (TypeError, ValueError):
        page = 1
    args = {"command": "search", "query": q, "page": page}
    if orig:
        args["origem"] = ",".join(orig)
    if b.get("sort") in ("relevancy", "recency"):
        args["sort"] = b["sort"]
    r = _tram("jurisprudence", args)
    r = r if isinstance(r, dict) else {}
    po = r.get("por_origem") if isinstance(r.get("por_origem"), dict) else {}
    return {"total": int(r.get("total_results") or 0), "pagina": int(r.get("page") or page),
            "paginas": int(r.get("total_pages") or 0),
            "porOrigem": {k: v for k, v in po.items() if k in ORIGENS and v},
            "resultados": [_julgado(x) for x in (r.get("results") or []) if isinstance(x, dict) and x.get("id")]}


@router.post("/jurisprudencia/inteiro-teor")
async def juris_inteiro_teor(request: Request, user=Depends(current_user), db=Depends(get_db)):
    """Inteiro teor de um julgado da busca (pelo id assinado que a busca devolveu)."""
    require(user, "peticoes")
    try:
        b = await request.json()
    except ValueError:
        b = None
    jid = str((b or {}).get("id") or "") if isinstance(b, dict) else ""
    if not re.fullmatch(r"[A-Za-z0-9_=+/\-]{8,200}", jid):
        raise HTTPException(400, "Julgado inválido")
    r = _tram("jurisprudence", {"command": "get", "id": jid})
    r = r if isinstance(r, dict) else {}
    pdf = str(r.get("inteiro_teor_pdf_url") or "")
    return {"texto": _txt(r.get("inteiro_teor") or r.get("texto") or r.get("text"), 200000) or None,
            "pdf": pdf if pdf.startswith("https://") else None, **{k: v for k, v in _julgado(r).items() if k != "id" and v}}
