"""THANOS – assinatura eletrônica do kit da ficha pelo Tramitação Inteligente (29/12/2026).

Como funciona (tudo pelo conector já ligado em Usuários › Conectar Tramitação; ver app/tramitacao.py):
  1. Na ficha, "Assinatura eletrônica" acha o cliente no Tramitação pelo CPF (ou cadastra lá, com os dados da ficha).
  2. "Criar envelope" leva cada documento marcado no kit para o editor do Tramitação (ferramenta blocks, ligado ao
     cliente) e monta um envelope de assinatura em RASCUNHO com esses documentos e o cliente como signatário.
     Nada chega ao cliente nesta etapa: dá para conferir o envelope no site do Tramitação.
  3. "Enviar ao cliente" (com confirmação na tela) manda o envelope para assinatura (signatures send, confirm=true).
  4. O THANOS acompanha a situação: quem já assinou, quando o envelope ficou finalizado. O Meu Painel mostra os
     envelopes de quem criou (e todos para a gestão/administrador) e avisa quando o cliente terminou de assinar.
  Também dá para acompanhar envelopes feitos à mão no Tramitação (PDFs enviados lá): "Acompanhar envelopes do cliente".

Por que não os PDFs da ficha direto: o envio de arquivos do Tramitação (prepare_upload) só aceita o navegador
(tela própria deles, protegida pelo Cloudflare), então o servidor não consegue mandar o PDF sozinho. Para quem
prefere o PDF com o logo, a ficha baixa os PDFs separados e o envelope é montado no site do Tramitação.

Os registros ficam em data/assinaturas/assinaturas.json (dentro de data/, entra no backup diário).
Permissão "Assinatura eletrônica" (fechada por padrão: o cliente recebe o envelope).
"""
import json
import os
import re
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select

from .config import get_settings
from .models import StoreDoc, User
from .permissions import has
from .security import current_user, get_db
from .audit import audit

router = APIRouter(prefix="/api/assinaturas")

PENDENTES = ("rascunho", "aguardando_assinaturas")
STATUS_TXT = {"rascunho": "Rascunho (ainda não enviado)", "aguardando_assinaturas": "Aguardando assinatura",
              "finalizado": "Assinado por todos", "cancelado": "Cancelado", "expirado": "Expirado"}
MAX_DOCS = 12
MAX_HTML = 200_000
ATUALIZAR_MIN = 15  # de quanto em quanto tempo o THANOS confere os envelopes pendentes no Tramitação


def _agora():
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _dig(v):
    return re.sub(r"\D", "", str(v or ""))


def _cpf_fmt(d):
    return f"{d[:3]}.{d[3:6]}.{d[6:9]}-{d[9:]}" if len(d) == 11 else d


# ---------------------------------------------------------------- armazenamento
class Loja:
    def __init__(self, pasta):
        self.pasta = os.path.abspath(pasta)
        self.arq = os.path.join(self.pasta, "assinaturas.json")
        self.log = os.path.join(self.pasta, "atividade.jsonl")
        os.makedirs(self.pasta, exist_ok=True)
        self.trava = threading.RLock()
        self.estado = {"envelopes": {}, "ultimaConferencia": ""}
        if os.path.exists(self.arq):
            with open(self.arq, encoding="utf-8") as f:
                self.estado.update(json.load(f))

    def gravar(self):
        tmp = self.arq + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self.estado, f, ensure_ascii=False)
            f.flush()
            os.fsync(f.fileno())
        os.chmod(tmp, 0o600)
        os.replace(tmp, self.arq)

    def registrar(self, u, acao, **extra):
        with open(self.log, "a", encoding="utf-8") as f:
            f.write(json.dumps({"t": _agora(), "u": u.id if u else None, "a": acao, **extra}, ensure_ascii=False) + "\n")


_loja = None
_loja_trava = threading.Lock()


def loja() -> Loja:
    global _loja
    pasta = os.path.abspath(get_settings().assinaturas_dir)
    with _loja_trava:
        if _loja is None or _loja.pasta != pasta:
            _loja = Loja(pasta)
        return _loja


# ---------------------------------------------------------------- Tramitação
def _tram(tool, args):
    from . import tramitacao as T
    try:
        return T.chamar(tool, args)
    except T.TramErro as e:
        raise HTTPException(e.status if e.status in (429, 502, 503) else 502, str(e))


def _itens(r):
    if isinstance(r, list):
        return r
    if isinstance(r, dict):
        for k in ("items", "rows", "customers", "data", "results"):
            if isinstance(r.get(k), list):
                return r[k]
    return []


def _quem_assina(s: dict) -> dict:
    tipo = s.get("signer_type") or ""
    d = {"nome": s.get("full_name") or s.get("name") or "", "tipo": tipo, "papel": s.get("signature_type") or "assinante",
         "assinou": bool(s.get("signed_all_documents")), "email": bool(s.get("email"))}
    # o link de assinatura só vale para quem não é do escritório (o de um membro só abre com a conta dele)
    if tipo != "user" and s.get("signature_link"):
        d["link"] = s["signature_link"]
    return d


def _aplicar(reg: dict, env: dict):
    """Copia do envelope do Tramitação o que o THANOS mostra. Devolve True se acabou de ficar finalizado."""
    antes = reg.get("status")
    st = env.get("status") or antes
    reg["status"] = st
    reg["nome"] = env.get("name") or reg.get("nome")
    if env.get("url"):
        reg["url"] = env["url"]
    if isinstance(env.get("signers"), list):
        reg["signatarios"] = [_quem_assina(s) for s in env["signers"]]
    if isinstance(env.get("documents"), list):
        reg["docs"] = [d.get("name") or "" for d in env["documents"]][:30]
    reg["atualizadoEm"] = _agora()
    if st == "finalizado" and antes != "finalizado":
        reg["finalizadoEm"] = _agora()
        reg["visto"] = False
        return True
    return False


def conferir(reg: dict):
    env = _tram("signatures", {"command": "get", "id": reg["envelope"]})
    if not isinstance(env, dict) or not env.get("id"):
        raise HTTPException(502, "O Tramitação não devolveu o envelope")
    return _aplicar(reg, env)


def conferir_pendentes(forcar=False) -> int:
    """Confere no Tramitação os envelopes que ainda aguardam (laço de fundo e botão Atualizar do Meu Painel)."""
    from . import tramitacao as T
    if not T.estado()["conectado"]:
        return 0
    L = loja()
    with L.trava:
        ult = L.estado.get("ultimaConferencia") or ""
        if not forcar and ult:
            passado = datetime.now(timezone.utc) - datetime.fromisoformat(ult.replace("Z", "+00:00"))
            if passado < timedelta(minutes=ATUALIZAR_MIN):
                return 0
        regs = [dict(r) for r in L.estado["envelopes"].values() if r.get("status") in PENDENTES]
        L.estado["ultimaConferencia"] = _agora()
        L.gravar()
    n = 0
    for r in regs:
        try:
            env = _tram("signatures", {"command": "get", "id": r["envelope"]})
        except HTTPException:
            continue
        if not isinstance(env, dict) or not env.get("id"):
            continue
        with L.trava:
            reg = L.estado["envelopes"].get(r["id"])
            if reg:
                if _aplicar(reg, env):
                    n += 1
                    L.registrar(None, "assinatura_finalizada", reg=reg["id"], envelope=reg["envelope"])
        time.sleep(0.3)
    with L.trava:
        L.gravar()
    return n


def laco(parar: threading.Event):
    while not parar.wait(120):
        try:
            conferir_pendentes()
        except Exception:  # noqa: BLE001 – tenta de novo na próxima volta
            pass


# ---------------------------------------------------------------- permissões e visibilidade
def ass_user(user: User = Depends(current_user)) -> User:
    if not has(user, "assinatura"):
        raise HTTPException(403, "Sem permissão: Assinatura eletrônica. Peça ao administrador em Usuários.")
    return user


def _ve_todos(user) -> bool:
    return user.role == "admin" or has(user, "painel_gestor")


def _visivel(user, reg) -> bool:
    return _ve_todos(user) or reg.get("criadoPor") == user.id


def _reg(L, rid, user):
    reg = L.estado["envelopes"].get(rid)
    if not reg or not _visivel(user, reg):
        raise HTTPException(404, "Envelope não encontrado")
    return reg


def _publico(reg) -> dict:
    r = dict(reg)
    r["statusTxt"] = STATUS_TXT.get(r.get("status"), r.get("status") or "")
    return r


def para_painel(user) -> list:
    """Envelopes que o Meu Painel mostra: os pendentes e os finalizados que a pessoa ainda não deu ciência."""
    L = loja()
    with L.trava:
        regs = [r for r in L.estado["envelopes"].values() if _visivel(user, r)
                and (r.get("status") in PENDENTES or (r.get("status") == "finalizado" and not r.get("visto")))]
        return [_publico(r) for r in sorted(regs, key=lambda r: r.get("criadoEm") or "", reverse=True)][:80]


# ---------------------------------------------------------------- documentos (HTML simples para o editor do Tramitação)
_TAG_OK = {"p", "strong", "b", "em", "i", "u", "br", "table", "tbody", "tr", "td", "h1", "h2", "h3", "ul", "ol", "li"}


def _limpar_html(h: str) -> str:
    """Só as marcas de texto do editor (parágrafo, negrito, itálico, sublinhado, tabela da assinatura).
    Atributos ficam de fora, menos o alinhamento do parágrafo."""
    h = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", "", h or "")

    def tag(m):
        fecha, nome, attrs = m.group(1), m.group(2).lower(), m.group(3) or ""
        if nome not in _TAG_OK:
            return ""
        if fecha:
            return f"</{nome}>"
        al = re.search(r"text-align\s*:\s*(left|right|center|justify)", attrs, re.I)
        return f'<{nome} style="text-align:{al.group(1).lower()}">' if al and nome in ("p", "h1", "h2", "h3", "td") else f"<{nome}>"
    return re.sub(r"<\s*(/?)\s*([a-zA-Z0-9]+)([^>]*)>", tag, h)


def _ficha(db, fid):
    if not fid:
        return None
    doc = db.scalar(select(StoreDoc).where(StoreDoc.collection == "fichas", StoreDoc.doc_id == str(fid)))
    return doc.data if doc and isinstance(doc.data, dict) else None


# ---------------------------------------------------------------- rotas
@router.get("")
def listar(ficha: str = "", user=Depends(current_user)):
    if not (has(user, "assinatura") or has(user, "painel")):
        raise HTTPException(403, "Sem permissão")
    L = loja()
    with L.trava:
        regs = [r for r in L.estado["envelopes"].values() if _visivel(user, r) and (not ficha or r.get("ficha") == ficha)]
        return {"envelopes": [_publico(r) for r in sorted(regs, key=lambda r: r.get("criadoEm") or "", reverse=True)][:200],
                "podeEnviar": has(user, "assinatura")}


@router.post("/cliente/buscar")
async def cliente_buscar(request: Request, user=Depends(ass_user)):
    d = await request.json()
    cpf = _dig(d.get("cpf"))
    if len(cpf) not in (11, 14):
        raise HTTPException(400, "Preencha o CPF do cliente na ficha")
    r = _tram("customer_analytics", {"filters": [{"field": "cpf_cnpj", "op": "in", "value": [cpf, _cpf_fmt(cpf)]}], "limit": 5})
    achados = [c for c in _itens(r) if c.get("id") or c.get("iid")]
    if not achados:
        return {"cliente": None}
    cid = achados[0].get("id") or achados[0].get("iid")
    c = _tram("customers", {"command": "get", "id": cid})
    c = c if isinstance(c, dict) else {}
    return {"cliente": {"id": cid, "nome": c.get("name") or achados[0].get("name"), "email": c.get("email") or "",
                        "celular": c.get("phone_mobile_e164") or c.get("phone_mobile") or ""}}


@router.post("/cliente/cadastrar")
async def cliente_cadastrar(request: Request, user=Depends(ass_user), db=Depends(get_db)):
    """Cadastra o cliente no Tramitação com os dados da ficha (quando ainda não existe lá)."""
    d = await request.json()
    cpf = _dig(d.get("cpf"))
    nome = str(d.get("nome") or "").strip()[:200]
    if len(cpf) != 11 or not nome:
        raise HTTPException(400, "A ficha precisa do nome e do CPF do cliente")
    ja = _tram("customer_analytics", {"filters": [{"field": "cpf_cnpj", "op": "in", "value": [cpf, _cpf_fmt(cpf)]}], "limit": 1})
    if _itens(ja):
        raise HTTPException(400, "Este CPF já está cadastrado no Tramitação: clique em Procurar")
    campos = {"name": nome, "cpf_cnpj": _cpf_fmt(cpf), "customer_type": "cliente"}
    mapa = {"email": "email", "celular": "phone_mobile", "nascimento": "birthdate", "estadoCivil": "marital_status",
            "profissao": "profession", "endereco": "street", "numero": "street_number", "bairro": "neighborhood",
            "cidade": "city", "uf": "state", "cep": "zipcode", "mae": "mother_name"}
    for k, campo in mapa.items():
        v = str(d.get(k) or "").strip()
        if not v:
            continue
        if k == "celular":
            v = _dig(v)
        if k == "nascimento" and not re.match(r"^\d{4}-\d{2}-\d{2}$", v):
            continue
        campos[campo] = v[:200]
    c = _tram("customers", dict(campos, command="create", idempotency_key=f"thanos-cliente-{cpf}"))
    cid = (c or {}).get("id") or (c or {}).get("iid") if isinstance(c, dict) else None
    if not cid:
        raise HTTPException(502, "O Tramitação não confirmou o cadastro do cliente")
    audit(db, "assinatura_cliente_cadastrado", user_id=user.id, cliente=cid)
    db.commit()
    loja().registrar(user, "assinatura_cliente_cadastrado", cliente=cid)
    return {"cliente": {"id": cid, "nome": nome, "email": campos.get("email", ""), "celular": campos.get("phone_mobile", "")}}


@router.post("/criar")
async def criar(request: Request, user=Depends(ass_user), db=Depends(get_db)):
    """Leva os documentos do kit para o Tramitação e monta o envelope em RASCUNHO (nada chega ao cliente ainda)."""
    d = await request.json()
    cid = d.get("clienteId")
    if not isinstance(cid, int) or isinstance(cid, bool):
        raise HTTPException(400, "Ache primeiro o cliente no Tramitação")
    docs = d.get("docs") if isinstance(d.get("docs"), list) else []
    docs = [x for x in docs if isinstance(x, dict) and str(x.get("titulo") or "").strip() and str(x.get("html") or "").strip()]
    if not docs:
        raise HTTPException(400, "Marque ao menos um documento do kit")
    if len(docs) > MAX_DOCS:
        raise HTTPException(400, f"No máximo {MAX_DOCS} documentos por envelope")
    if any(len(str(x["html"])) > MAX_HTML for x in docs):
        raise HTTPException(413, "Documento grande demais")
    fid = str(d.get("ficha") or "")[:120]
    ficha = _ficha(db, fid) if fid else None
    if fid and ficha is None:
        raise HTTPException(400, "Salve a ficha antes de criar o envelope")
    nome_cli = str(d.get("cliente") or "").strip()[:200]
    nome_env = (str(d.get("nome") or "").strip() or f"FICHA DE ATENDIMENTO – {nome_cli}")[:200]
    ex = d.get("exigencias") if isinstance(d.get("exigencias"), dict) else {}
    prazo = str(d.get("prazo") or "")
    rid = secrets.token_hex(8)
    blocos = []
    for i, x in enumerate(docs, 1):
        titulo = re.sub(r"\s+", " ", str(x["titulo"])).strip()[:150]
        b = _tram("blocks", {"command": "create", "title": f"{titulo} – {nome_cli}"[:200], "content_html": _limpar_html(str(x["html"])),
                             "customer_id": cid, "idempotency_key": f"thanos-{rid}-doc{i}"})
        bid = b.get("id") if isinstance(b, dict) else None
        if not isinstance(bid, int):
            raise HTTPException(502, f"O Tramitação não confirmou o documento \"{titulo}\"")
        blocos.append((bid, titulo))
    signer = {"customer_id": cid, "signature_type": "assinante",
              "handwritten_signature_required": ex.get("manuscrita", True) is not False,
              "selfie_required": ex.get("selfie", True) is not False,
              "document_photo_required": ex.get("fotoDocumento", True) is not False}
    if signer["document_photo_required"]:
        signer["selfie_required"] = True  # o Tramitação exige a selfie junto com a foto do documento
    args = {"command": "create", "name": nome_env, "block_id": blocos[0][0], "signers": [signer],
            "notify_creator_after_signed": True, "idempotency_key": f"thanos-{rid}-env"}
    if re.match(r"^\d{4}-\d{2}-\d{2}$", prazo):
        args["deadline_at"] = prazo
    env = _tram("signatures", args)
    eid = env.get("id") if isinstance(env, dict) else None
    if not isinstance(eid, int):
        raise HTTPException(502, "O Tramitação não confirmou o envelope")
    for i, (bid, titulo) in enumerate(blocos[1:], 2):
        env2 = _tram("signatures", {"command": "add_documents", "id": eid, "block_id": bid, "name": titulo,
                                    "idempotency_key": f"thanos-{rid}-add{i}"})
        if isinstance(env2, dict) and env2.get("id"):
            env = env2
    reg = {"id": rid, "envelope": eid, "ficha": fid, "cliente": nome_cli, "cpf": _cpf_fmt(_dig(d.get("cpf"))),
           "clienteTram": cid, "criadoPor": user.id, "criadoPorNome": user.name, "criadoEm": _agora(),
           "origem": "thanos", "status": "rascunho", "visto": True}
    _aplicar(reg, env)
    L = loja()
    with L.trava:
        L.estado["envelopes"][rid] = reg
        L.gravar()
        L.registrar(user, "assinatura_criar", reg=rid, envelope=eid, cliente=nome_cli, docs=len(blocos))
    audit(db, "assinatura_criada", user_id=user.id, envelope=eid)
    db.commit()
    return _publico(reg)


@router.post("/{rid}/enviar")
async def enviar(rid: str, request: Request, user=Depends(ass_user), db=Depends(get_db)):
    """Envia o envelope para o cliente assinar. A tela pede a confirmação da pessoa antes (confirmo=true)."""
    d = await request.json()
    if d.get("confirmo") is not True:
        raise HTTPException(400, "Confirme o envio ao cliente")
    L = loja()
    with L.trava:
        reg = _reg(L, rid, user)
        if reg.get("status") != "rascunho":
            raise HTTPException(400, "Este envelope já foi enviado ou não está mais em rascunho")
        eid = reg["envelope"]
    env = _tram("signatures", {"command": "send", "id": eid, "confirm": True})
    with L.trava:
        reg = _reg(L, rid, user)
        if isinstance(env, dict) and env.get("id"):
            _aplicar(reg, env)
        else:
            conferir(reg)
        reg["enviadoEm"] = _agora()
        reg["enviadoPor"] = user.id
        L.gravar()
        L.registrar(user, "assinatura_enviar", reg=rid, envelope=eid, cliente=reg.get("cliente"))
    audit(db, "assinatura_enviada", user_id=user.id, envelope=eid)
    db.commit()
    return _publico(reg)


@router.post("/{rid}/atualizar")
def atualizar(rid: str, user=Depends(current_user)):
    L = loja()
    with L.trava:
        reg = dict(_reg(L, rid, user))
    env = _tram("signatures", {"command": "get", "id": reg["envelope"]})
    with L.trava:
        reg = _reg(L, rid, user)
        if isinstance(env, dict) and env.get("id"):
            _aplicar(reg, env)
        L.gravar()
        return _publico(reg)


@router.post("/{rid}/visto")
def visto(rid: str, user=Depends(current_user)):
    L = loja()
    with L.trava:
        reg = _reg(L, rid, user)
        reg["visto"] = True
        reg["vistoPor"] = user.id
        L.gravar()
        return _publico(reg)


@router.post("/{rid}/parar")
def parar(rid: str, user=Depends(current_user)):
    """Para de acompanhar no THANOS (não mexe no envelope do Tramitação)."""
    L = loja()
    with L.trava:
        reg = _reg(L, rid, user)
        L.estado["envelopes"].pop(reg["id"], None)
        L.gravar()
        L.registrar(user, "assinatura_parar", reg=rid, envelope=reg.get("envelope"))
    return {"ok": True}


@router.post("/acompanhar")
async def acompanhar(request: Request, user=Depends(ass_user)):
    """Passa a acompanhar os envelopes que já existem no Tramitação para o cliente (feitos lá, com os PDFs)."""
    d = await request.json()
    cid = d.get("clienteId")
    if not isinstance(cid, int) or isinstance(cid, bool):
        raise HTTPException(400, "Ache primeiro o cliente no Tramitação")
    fid = str(d.get("ficha") or "")[:120]
    nome_cli = str(d.get("cliente") or "").strip()[:200]
    r = _tram("signatures", {"command": "list", "customer_id": cid, "limit": 20})
    lim = (datetime.now(timezone.utc) - timedelta(days=60)).date().isoformat()
    L = loja()
    novos = []
    with L.trava:
        ja = {x["envelope"] for x in L.estado["envelopes"].values()}
    for e in _itens(r):
        eid = e.get("id")
        if not isinstance(eid, int) or eid in ja or e.get("status") == "cancelado" or str(e.get("created_at") or "")[:10] < lim:
            continue
        try:
            env = _tram("signatures", {"command": "get", "id": eid})
        except HTTPException:
            env = e
        rid = secrets.token_hex(8)
        reg = {"id": rid, "envelope": eid, "ficha": fid, "cliente": nome_cli, "cpf": _cpf_fmt(_dig(d.get("cpf"))), "clienteTram": cid,
               "criadoPor": user.id, "criadoPorNome": user.name, "criadoEm": _agora(), "origem": "tramitacao",
               "status": e.get("status"), "visto": e.get("status") == "finalizado"}
        _aplicar(reg, env if isinstance(env, dict) else e)
        if e.get("status") == "finalizado":
            reg["visto"] = True  # já estava assinado antes de acompanhar: não vira aviso
        novos.append(reg)
    with L.trava:
        for reg in novos:
            L.estado["envelopes"][reg["id"]] = reg
        if novos:
            L.gravar()
            L.registrar(user, "assinatura_acompanhar", cliente=cid, n=len(novos))
    return {"novos": [_publico(x) for x in novos]}
