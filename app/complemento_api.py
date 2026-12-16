"""THANOS – módulo VERDE (Financeiro), segunda ferramenta: COMPLEMENTO POSITIVO.

Controle das prestações de contas e dos honorários por cliente e processo (situação do pagamento, parcelas,
acordos, honorários mensais sobre a tutela e comprovantes). Veio da página "Prestação de contas" do claude.ai;
aqui os dados ficam no servidor do THANOS, com o mesmo login e as permissões por pessoa.

Os dados ficam em data/financeiro/complemento/ (dentro da pasta que já entra na cópia de segurança diária):
  registros/<id>.json ..... uma prestação de contas por arquivo
  anexos/<id> + <id>.json . comprovantes (PDF ou imagem) e seus dados (nome, tipo, tamanho)
  backup/ ................. cópia do registro antes de cada alteração ou exclusão (guarda as 500 mais recentes)
  recibos.json ............ último número de recibo usado em cada ano (numeração 0001/2026, 0002/2026…)
  atividade.jsonl ......... quem criou, alterou, importou ou excluiu o quê
"""
import json, os, re, secrets, shutil, threading
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from .config import get_settings
from .models import User
from .security import get_db, current_user, optional_user
from .permissions import has

router = APIRouter(prefix="/financeiro/api/complemento")
FUSO = ZoneInfo("America/Sao_Paulo")
REG_RX = re.compile(r"^[a-z0-9]{6,40}$")
ANX_RX = re.compile(r"^[a-f0-9]{32}$")
DATA_RX = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MES_RX = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
MAX_REG = 256 * 1024             # um registro (a tutela pode ter muitos meses)
MAX_LOTE = 20 * 1024 * 1024      # importação de planilha ou de JSON
MAX_ANEXO = 20 * 1024 * 1024     # comprovante
SITUACOES = {"pendente", "pago", "parcelado", "acordo"}
TIPOS = {"judicial", "administrativo"}
FORMAS = {"", "pix", "transferencia", "dinheiro"}
TEXTO = {"cliente": 300, "processo": 200, "obs": 5000}


def _pasta() -> str:
    p = os.path.join(os.path.abspath(get_settings().financeiro_dir), "complemento")
    for sub in ("registros", "anexos", "backup"):
        os.makedirs(os.path.join(p, sub), exist_ok=True)
    return p


_trava = threading.RLock()


def _agora():
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _registrar(user: User, acao: str, **extra):
    with open(os.path.join(_pasta(), "atividade.jsonl"), "a", encoding="utf-8") as f:
        f.write(json.dumps({"t": _agora(), "u": user.id, "a": acao, **extra}, ensure_ascii=False) + "\n")


def _arq(rid: str) -> str:
    if not REG_RX.match(rid or ""):
        raise HTTPException(404, "Registro inválido")
    return os.path.join(_pasta(), "registros", rid + ".json")


def _ler(rid: str) -> dict | None:
    a = _arq(rid)
    if not os.path.exists(a):
        return None
    with open(a, encoding="utf-8") as f:
        return json.load(f)


def _gravar_json(caminho: str, doc):
    tmp = caminho + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, caminho)


def _backup(rid: str):
    a = _arq(rid)
    if not os.path.exists(a):
        return
    pasta = os.path.join(_pasta(), "backup")
    shutil.copy2(a, os.path.join(pasta, f"{datetime.now(FUSO).strftime('%Y-%m-%d_%H%M%S')}-{rid}.json"))
    velhos = sorted(os.listdir(pasta))
    for v in velhos[:-500]:
        os.remove(os.path.join(pasta, v))


# ---------------------------------------------------------------- limpeza dos dados vindos da tela
def _num(v, nulo=False):
    if v is None or v == "":
        return None if nulo else 0
    try:
        n = round(float(v), 2)
    except (TypeError, ValueError):
        raise HTTPException(400, "Valor inválido")
    if n != n or abs(n) > 1e11:
        raise HTTPException(400, "Valor inválido")
    return n


def _data(v):
    v = str(v or "")
    return v if DATA_RX.match(v) else ""


def _anexo_meta(aid: str) -> dict | None:
    m = os.path.join(_pasta(), "anexos", aid + ".json")
    if not ANX_RX.match(aid) or not os.path.exists(m):
        return None
    with open(m, encoding="utf-8") as f:
        return json.load(f)


def _limpa_tutela(t):
    if not isinstance(t, dict):
        return None
    meses = {}
    for m, e in list((t.get("meses") or {}).items())[:600] if isinstance(t.get("meses"), dict) else []:
        if not MES_RX.match(str(m)) or not isinstance(e, dict):
            continue
        x = {}
        if e.get("pago"):
            x["pago"] = True
            x["data"] = _data(e.get("data"))
            x["forma"] = e.get("forma") if e.get("forma") in FORMAS else ""
        if e.get("valor") not in (None, ""):
            x["valor"] = _num(e.get("valor"))
        if x:
            meses[m] = x
    return {"ativo": bool(t.get("ativo")), "beneficio": _num(t.get("beneficio")),
            "pct": _num(t.get("pct"), nulo=True) if t.get("pct") not in (None, "") else 30,
            "inicio": str(t.get("inicio") or "") if MES_RX.match(str(t.get("inicio") or "")) else "",
            "fim": str(t.get("fim") or "") if MES_RX.match(str(t.get("fim") or "")) else "",
            "meses": meses}


def _limpa(rid: str, r, anexos_livres=False) -> dict:
    """Só passa o que a tela usa. anexos_livres: importação de JSON (os comprovantes ficam de fora)."""
    if not isinstance(r, dict):
        raise HTTPException(400, "Registro inválido")
    out = {"id": rid}
    for k, lim in TEXTO.items():
        out[k] = str(r.get(k) or "").strip()[:lim]
    if not out["cliente"]:
        raise HTTPException(400, "Informe o nome do cliente")
    out["tipo"] = r.get("tipo") if r.get("tipo") in TIPOS else "judicial"
    out["situacao"] = r.get("situacao") if r.get("situacao") in SITUACOES else "pendente"
    out["honorarios"] = _num(r.get("honorarios"))
    out["valorAcordo"] = _num(r.get("valorAcordo"), nulo=True)
    out["valorPago"] = _num(r.get("valorPago"), nulo=True)
    p = r.get("parcelas")
    out["parcelas"] = int(p) if isinstance(p, (int, float)) and 1 <= p <= 1000 else None
    out["dataPrestacao"] = _data(r.get("dataPrestacao"))
    out["dataPagamento"] = _data(r.get("dataPagamento"))
    out["forma"] = r.get("forma") if r.get("forma") in FORMAS else ""
    for k in ("criadoEm", "atualizadoEm"):
        if isinstance(r.get(k), (int, float)):
            out[k] = int(r[k])
    if r.get("importado"):
        out["importado"] = True
    # pagamentos do formato antigo (a tela ainda sabe ler)
    if isinstance(r.get("pagamentos"), list) and r["pagamentos"]:
        out["pagamentos"] = [{"data": _data(x.get("data")), "valor": _num(x.get("valor")),
                              "forma": x.get("forma") if x.get("forma") in FORMAS else ""}
                             for x in r["pagamentos"][:500] if isinstance(x, dict)]
    t = _limpa_tutela(r.get("tutela"))
    if t and (t["ativo"] or t["meses"]):
        out["tutela"] = t
    anexos = []
    for a in (r.get("anexos") or [])[:200] if isinstance(r.get("anexos"), list) else []:
        if not isinstance(a, dict):
            continue
        meta = _anexo_meta(str(a.get("id") or ""))
        if not meta:
            if anexos_livres:
                continue
            raise HTTPException(400, "Comprovante não encontrado no servidor. Anexe de novo.")
        anexos.append({"id": a["id"], "nome": meta["nome"], "tipo": meta["tipo"], "tamanho": meta["tamanho"],
                       "data": _data(a.get("data")) or meta.get("data", "")})
    out["anexos"] = anexos
    if len(json.dumps(out, ensure_ascii=False)) > MAX_REG:
        raise HTTPException(413, "Registro grande demais")
    return out


def _refs() -> set:
    pasta = os.path.join(_pasta(), "registros")
    ids = set()
    for nome in os.listdir(pasta):
        if nome.endswith(".json"):
            try:
                with open(os.path.join(pasta, nome), encoding="utf-8") as f:
                    ids |= {a.get("id") for a in (json.load(f).get("anexos") or [])}
            except (OSError, ValueError):
                pass
    return ids


# ---------------------------------------------------------------- permissões
def comp_user(user: User = Depends(current_user)) -> User:
    if not has(user, "financeiro_complemento"):
        raise HTTPException(403, "Seu usuário não tem acesso ao Complemento Positivo. Peça ao administrador.")
    return user


def _editor(user: User):
    if not has(user, "financeiro_complemento_editar"):
        raise HTTPException(403, "Você não tem permissão para alterar o Complemento Positivo.")


async def _json(request: Request, limite):
    if int(request.headers.get("content-length") or 0) > limite:
        raise HTTPException(413, "Dados grandes demais")
    try:
        return await request.json()
    except ValueError:
        raise HTTPException(400, "Dados inválidos")


# ---------------------------------------------------------------- rotas
@router.get("/sessao")
def sessao(request: Request, db=Depends(get_db)):
    u = optional_user(request, db)
    if not u:
        return {"usuario": None, "login": "/?next=/financeiro/complemento/"}
    if not has(u, "financeiro_complemento"):
        return {"usuario": None, "semAcesso": True, "nome": u.name}
    from .security import _th, COOKIE
    from .models import SessionToken
    st = db.get(SessionToken, _th(request.cookies.get(COOKIE, "")))
    return {"usuario": {"id": u.id, "nome": u.name, "admin": u.role == "admin",
                        "perms": {"editar": has(u, "financeiro_complemento_editar"), "rpv": has(u, "financeiro"),
                                  "recibo": has(u, "financeiro_complemento_recibo")}},
            "csrf": st.csrf if st else ""}


@router.get("/registros")
def registros(user=Depends(comp_user)):
    pasta = os.path.join(_pasta(), "registros")
    out = []
    for nome in sorted(os.listdir(pasta)):
        if nome.endswith(".json") and REG_RX.match(nome[:-5]):
            with open(os.path.join(pasta, nome), encoding="utf-8") as f:
                out.append(json.load(f))
    return {"registros": out}


@router.put("/registros/{rid}")
async def gravar(rid: str, request: Request, user=Depends(comp_user)):
    _editor(user)
    doc = _limpa(rid, await _json(request, MAX_REG))
    with _trava:
        antigo = _ler(rid)
        novo = antigo is None
        doc["historico"] = (antigo or {}).get("historico") or []  # o histórico só muda pelos lançamentos de recibo
        _backup(rid)
        doc["atualizadoEm"] = int(datetime.now(timezone.utc).timestamp() * 1000)
        doc["alteradoPor"] = user.id
        _gravar_json(_arq(rid), doc)
        _registrar(user, "criacao" if novo else "alteracao", id=rid, cliente=doc["cliente"])
    return {"ok": True, "registro": doc}


@router.post("/registros/lote")
async def importar(request: Request, user=Depends(comp_user)):
    """Importação de planilha (ou dos dados exportados da página antiga): grava vários de uma vez."""
    _editor(user)
    corpo = await _json(request, MAX_LOTE)
    lista = corpo.get("registros") if isinstance(corpo, dict) else None
    if not isinstance(lista, list) or not lista or len(lista) > 20000:
        raise HTTPException(400, "Nada para importar")
    docs = []
    for r in lista:
        rid = str((r or {}).get("id") or "") if isinstance(r, dict) else ""
        if not REG_RX.match(rid):
            rid = secrets.token_hex(8)
        docs.append(_limpa(rid, r, anexos_livres=True))
    agora = int(datetime.now(timezone.utc).timestamp() * 1000)
    with _trava:
        for d in docs:
            if _ler(d["id"]) is not None:
                d["id"] = secrets.token_hex(8)  # nunca sobrescreve um registro que já existe
            d.setdefault("atualizadoEm", agora)
            d["alteradoPor"] = user.id
            _gravar_json(_arq(d["id"]), d)
        _registrar(user, "importacao", quantidade=len(docs))
    return {"ok": True, "importados": len(docs)}


@router.delete("/registros/{rid}")
def excluir(rid: str, user=Depends(comp_user)):
    _editor(user)
    with _trava:
        doc = _ler(rid)
        if doc is None:
            raise HTTPException(404, "Registro não encontrado")
        _backup(rid)
        os.remove(_arq(rid))
        _registrar(user, "exclusao", id=rid, cliente=doc.get("cliente"))
    return {"ok": True}


# ---------------------------------------------------------------- recibos de pagamento
def _recibo_user(user: User = Depends(comp_user)) -> User:
    if not has(user, "financeiro_complemento_recibo"):
        raise HTTPException(403, "Você não tem permissão para gerar recibos. Peça ao administrador.")
    return user


def _proximo_numero(ano: str) -> str:
    arq = os.path.join(_pasta(), "recibos.json")
    cont = {}
    if os.path.exists(arq):
        with open(arq, encoding="utf-8") as f:
            cont = json.load(f)
    n = int(cont.get(ano, 0)) + 1
    cont[ano] = n
    _gravar_json(arq, cont)
    return f"{n:04d}/{ano}"


@router.post("/registros/{rid}/recibos")
async def lancar_recibo(rid: str, request: Request, user=Depends(_recibo_user)):
    """Lança no histórico do cliente o recibo preenchido; dá o número e, se pedido, soma o valor ao já pago."""
    r = await _json(request, 64 * 1024)
    if not isinstance(r, dict):
        raise HTTPException(400, "Recibo inválido")
    valor = _num(r.get("valor"))
    if valor <= 0:
        raise HTTPException(400, "Informe o valor do recibo")
    data = _data(r.get("data")) or datetime.now(FUSO).strftime("%Y-%m-%d")
    rec = {"tipo": "recibo", "data": data, "valor": valor,
           "forma": r.get("forma") if r.get("forma") in FORMAS else "",
           "pagador": str(r.get("pagador") or "").strip()[:300],
           "cpf": re.sub(r"[^\d./-]", "", str(r.get("cpf") or ""))[:20],
           "referente": str(r.get("referente") or "").strip()[:1000],
           "cidade": str(r.get("cidade") or "").strip()[:100],
           "somado": bool(r.get("somar")),
           "por": user.id, "porNome": user.name, "em": _agora()}
    if not rec["pagador"]:
        raise HTTPException(400, "Informe quem pagou")
    with _trava:
        doc = _ler(rid)
        if doc is None:
            raise HTTPException(404, "Salve a prestação de contas antes de lançar o recibo")
        _backup(rid)
        rec["numero"] = _proximo_numero(data[:4])
        if rec["somado"] and doc.get("situacao") != "pago":
            devido = doc.get("valorAcordo") if doc.get("situacao") == "acordo" and doc.get("valorAcordo") else doc.get("honorarios") or 0
            pago = round((doc.get("valorPago") or 0) + valor, 2)
            if pago >= devido > 0:
                doc["situacao"], doc["valorPago"] = "pago", None
            else:
                if doc.get("situacao") == "pendente":
                    doc["situacao"] = "parcelado"
                    doc["parcelas"] = doc.get("parcelas") or None
                doc["valorPago"] = pago
            doc["dataPagamento"], doc["forma"] = data, rec["forma"] or doc.get("forma", "")
        doc.setdefault("historico", []).append(rec)
        doc["atualizadoEm"] = int(datetime.now(timezone.utc).timestamp() * 1000)
        doc["alteradoPor"] = user.id
        _gravar_json(_arq(rid), doc)
        _registrar(user, "recibo", id=rid, numero=rec["numero"], valor=valor, cliente=doc.get("cliente"))
    return {"ok": True, "recibo": rec, "registro": doc}


def _tipo_arquivo(b: bytes) -> str | None:
    if b.startswith(b"%PDF-"):
        return "application/pdf"
    if b.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if b.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        return "image/webp"
    if b[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    return None


@router.post("/anexos")
async def anexar(request: Request, user=Depends(comp_user)):
    _editor(user)
    if int(request.headers.get("content-length") or 0) > MAX_ANEXO:
        raise HTTPException(413, "O comprovante passa de 20 MB")
    corpo = await request.body()
    if len(corpo) > MAX_ANEXO:
        raise HTTPException(413, "O comprovante passa de 20 MB")
    tipo = _tipo_arquivo(corpo)
    if not tipo:
        raise HTTPException(415, "Envie o comprovante em PDF ou imagem (JPG, PNG, WEBP ou GIF).")
    from urllib.parse import unquote
    nome = re.sub(r"[\x00-\x1f/\\]", "", unquote(request.headers.get("X-Nome-Arquivo") or ""))[:200] or "comprovante"
    aid = secrets.token_hex(16)
    destino = os.path.join(_pasta(), "anexos", aid)
    with open(destino + ".tmp", "wb") as f:
        f.write(corpo)
    os.replace(destino + ".tmp", destino)
    meta = {"nome": nome, "tipo": tipo, "tamanho": len(corpo), "data": datetime.now(FUSO).strftime("%Y-%m-%d"),
            "por": user.id}
    _gravar_json(destino + ".json", meta)
    return {"id": aid, "contentType": tipo, "sizeBytes": len(corpo)}


@router.delete("/anexos/{aid}")
def apagar_anexo(aid: str, user=Depends(comp_user)):
    _editor(user)
    if not ANX_RX.match(aid):
        raise HTTPException(404, "Comprovante não encontrado")
    with _trava:  # nunca apaga um comprovante que algum registro salvo ainda usa
        if aid in _refs():
            return {"ok": False, "emUso": True}
        for ext in ("", ".json"):
            try:
                os.remove(os.path.join(_pasta(), "anexos", aid + ext))
            except FileNotFoundError:
                pass
    return {"ok": True}


@router.get("/anexos/{aid}")
def ler_anexo(aid: str, user=Depends(comp_user)):
    meta = _anexo_meta(aid)
    a = os.path.join(_pasta(), "anexos", aid)
    if not meta or not os.path.exists(a):
        raise HTTPException(404, "Comprovante não encontrado")
    from urllib.parse import quote
    return FileResponse(a, media_type=meta["tipo"], headers={
        "Cache-Control": "no-store",
        "Content-Disposition": f"inline; filename*=UTF-8''{quote(meta['nome'])}"})
