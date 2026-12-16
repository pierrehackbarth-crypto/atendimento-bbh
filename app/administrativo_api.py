"""THANOS – módulo LARANJA (Processo Administrativo).

O trabalho do Administrativo (INSS) em uma tela só, sobre os MESMOS casos do Meu Painel (data/painel/painel.json):
  Requerimentos iniciais (Lana) ...... A fazer → Faltam documentos → Aguardando data → Pronto para protocolo → Protocolado
  Exigências e prazos (Helena) ....... Com exigência (prazo de 30 dias da ciência) → Exigência cumprida → em análise
  Resultados ......................... deferido / indeferido / ver resultado / acompanhar implantação → segue no Meu Painel

Quando o caso entra em "Com exigência" (pela tela ou pelo e-mail do INSS), ele passa sozinho para a pessoa das exigências
(Helena), com recado. A Lana pode abrir um requerimento direto aqui, sem esperar o Start.

Tramitação Inteligente (pelo conector já ligado em Usuários › Conectar Tramitação; ver app/tramitacao.py):
  achar o cliente pelo CPF, ver e ligar o processo administrativo que já existe lá, CRIAR o processo administrativo do
  requerimento (protocolo, DER, espécie, unidade) e trazer de volta a situação e os últimos e-mails do INSS do cliente.
  Criar/gravar lá exige a permissão "Gravar no Tramitação". Só chamadas fixas, montadas aqui; nada genérico.
"""
import re
from datetime import date, datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from .models import User
from .permissions import has
from .security import get_db, current_user, optional_user
from . import painel_api as P

router = APIRouter(prefix="/administrativo/api")

REQUERIMENTO = ["A fazer", "Faltam documentos", "Aguardando data", "Pronto para protocolo"]
ACOMPANHAMENTO = ["Protocolado – em análise"]
EXIGENCIA = ["Com exigência"]
RESULTADO = ["Concluído – ver resultado", "Concluído – deferido", "Concluído – indeferido", "Acompanhar implantação"]
PADRAO = {"requerimentos": ["Lana"], "exigencias": ["Helena"]}  # passado pelo Dr Pierre em 16/12/2026


def adm_user(user: User = Depends(current_user)) -> User:
    if not has(user, "administrativo"):
        raise HTTPException(403, "Seu usuário não tem acesso ao Processo Administrativo. Peça ao administrador.")
    return user


def _cfg(L, db) -> dict:
    """Quem faz os requerimentos e quem cuida das exigências. Na primeira vez, liga pelo primeiro nome (Lana, Helena)."""
    c = L.estado.get("adm")
    if c:
        return c
    users = list(db.scalars(select(User).where(User.active == True)))  # noqa: E712

    def acha(nome):
        n = P._sem_acento(nome)
        return [u.id for u in users if P._sem_acento(u.name) == n or P._sem_acento(u.name).startswith(n + " ")]
    return {k: sorted({i for n in v for i in acha(n)}) for k, v in PADRAO.items()} | {"padrao": True}


def _pode_mexer(u, cfgp, cfga, caso) -> bool:
    return (P.gestor(u, cfgp) or caso.get("resp") == u.id or u.id in (cfga.get("requerimentos") or [])
            or u.id in (cfga.get("exigencias") or []))


def _caso_adm(L, cid):
    caso = P._caso(L, cid)
    if caso.get("etapa") != "administrativo":
        raise HTTPException(400, "Este caso não está mais no Administrativo (veja no Meu Painel)")
    return caso


def passar_exigencia(L, caso, u, db=None):
    """Caso entrou em exigência: vai para a pessoa das exigências (a primeira da lista), com recado. Chamado também
    pela leitura dos e-mails do INSS (painel_api._aplicar_no_caso)."""
    cfga = L.estado.get("adm") or {}
    if not cfga:
        if db is None:
            from .db import SessionLocal
            with SessionLocal() as s:
                cfga = _cfg(L, s)
        else:
            cfga = _cfg(L, db)
    quem = (cfga.get("exigencias") or [None])[0]
    if not quem or caso.get("resp") == quem or caso.get("etapa") != "administrativo":
        return False
    de = caso.get("resp")
    caso["resp"] = quem
    caso["novidade"] = True
    P._hist(caso, u, "atribuir", etapa="administrativo", deResp=de, para=quem, recado="Exigência do INSS (automático)")
    return True


def _dia(v, campo="data"):
    v = str(v or "")
    if v and not P.DIA_RX.match(v):
        raise HTTPException(400, f"{campo.capitalize()} inválida")
    return v


# ---------------------------------------------------------------- telas
@router.get("/sessao")
def sessao(request: Request, db=Depends(get_db)):
    u = optional_user(request, db)
    if not u:
        return {"usuario": None, "login": "/?next=/administrativo/"}
    if not has(u, "administrativo"):
        return {"usuario": None, "semAcesso": True, "nome": u.name}
    from .security import _th, COOKIE
    from .models import SessionToken
    st = db.get(SessionToken, _th(request.cookies.get(COOKIE, "")))
    return {"usuario": P._publico(u), "csrf": st.csrf if st else ""}


@router.get("/estado")
def estado(user=Depends(adm_user), db=Depends(get_db)):
    L = P.loja()
    pessoas = sorted((P._publico(x) for x in db.scalars(select(User).where(User.active == True))), key=lambda x: x["nome"])  # noqa: E712
    from . import tramitacao as T
    with L.trava:
        cfgp, cfga = P._config(L, db), _cfg(L, db)
        casos = [c for c in L.estado["casos"].values() if c.get("etapa") == "administrativo"]
        # os que já saíram do administrativo mas têm vínculo com o Tramitação continuam consultáveis em Resultados
        saidos = sorted((c for c in L.estado["casos"].values() if c.get("etapa") != "administrativo" and (c.get("inss") or {}).get("protocolo")),
                        key=lambda c: c.get("atualizado", ""), reverse=True)[:200]
        g = P.gestor(user, cfgp)
        return {
            "eu": {**P._publico(user), "gestor": g, "admin": user.role == "admin",
                   "tramitacao": has(user, "tramitacao"), "gravarTramitacao": has(user, "administrativo_tramitacao")},
            "status": {"requerimento": REQUERIMENTO, "acompanhamento": ACOMPANHAMENTO, "exigencia": EXIGENCIA, "resultado": RESULTADO},
            "especies": P.ESPECIES, "exigenciaDias": P.EXIGENCIA_DIAS, "pessoas": pessoas,
            "config": {"requerimentos": cfga.get("requerimentos") or [], "exigencias": cfga.get("exigencias") or [], "padrao": bool(cfga.get("padrao"))},
            "casos": casos, "saidos": saidos, "inssSemCaso": L.estado.get("inss_sem_caso") or [],
            "tramitacaoConectado": T.estado()["conectado"], "rev": L.estado["rev"],
        }


@router.put("/config")
async def config(request: Request, user=Depends(adm_user), db=Depends(get_db)):
    d = await P._corpo(request)
    L = P.loja()
    with L.trava:
        if not P.gestor(user, P._config(L, db)):
            raise HTTPException(403, "Só a gestão muda quem faz o quê")
        novo = {}
        for k in ("requerimentos", "exigencias"):
            ids = d.get(k) or []
            if not isinstance(ids, list) or len(ids) > 30:
                raise HTTPException(400, "Lista inválida")
            novo[k] = [P._usuario_valido(db, i) for i in ids if i]
        L.estado["adm"] = novo
        L.gravar()
        L.registrar(user, "adm_config")
        return novo


@router.post("/casos")
async def novo_requerimento(request: Request, user=Depends(adm_user), db=Depends(get_db)):
    """Requerimento aberto direto no Administrativo (sem esperar o Start da gestão). Fica com quem abriu."""
    d = await P._corpo(request)
    L = P.loja()
    with L.trava:
        cfgp, cfga = P._config(L, db), _cfg(L, db)
        if not (P.gestor(user, cfgp) or user.id in (cfga.get("requerimentos") or []) or user.id in (cfga.get("exigencias") or [])):
            raise HTTPException(403, "Só quem faz os requerimentos (ou a gestão) abre um requerimento aqui")
        cli = P._texto(d.get("cliente"), "cliente")
        if not cli:
            raise HTTPException(400, "Informe o cliente")
        import secrets
        cid = secrets.token_hex(8)
        caso = {"id": cid, "cliente": cli, "cpf": P._texto(d.get("cpf"), "cpf"), "cidade": P._texto(d.get("cidade"), "cidade"),
                "servico": P._texto(d.get("servico"), "servico"), "processo": "", "obs": P._texto(d.get("obs"), "obs"),
                "faltantes": "", "etapa": "administrativo", "status": "A fazer", "resp": user.id, "criadoPor": user.id,
                "criado": P._agora(), "atualizado": P._agora(), "prazo": "", "aguardar": "", "protocoloEm": "", "hist": [], "novidade": False}
        P._hist(caso, user, "start", etapa="administrativo", para=user.id, origem="administrativo")
        L.estado["casos"][cid] = caso
        L.gravar()
        L.registrar(user, "start", caso=cid, cliente=cli, origem="administrativo")
        return caso


@router.patch("/casos/{cid}")
async def editar(cid: str, request: Request, user=Depends(adm_user), db=Depends(get_db)):
    """Dados do requerimento e status dentro do Administrativo. Lana, Helena, quem está com o caso ou a gestão."""
    d = await P._corpo(request)
    L = P.loja()
    with L.trava:
        cfgp, cfga = P._config(L, db), _cfg(L, db)
        caso = _caso_adm(L, cid)
        if not _pode_mexer(user, cfgp, cfga, caso):
            raise HTTPException(403, "Você não cuida deste caso")
        mud = []
        for k in ("cliente", "cpf", "cidade", "servico", "obs", "faltantes"):
            if k in d:
                v = P._texto(d[k], k)
                if k == "cliente" and not v:
                    raise HTTPException(400, "Informe o cliente")
                if v != caso.get(k, ""):
                    caso[k] = v
                    mud.append(k)
        if "protocolo" in d:
            p = re.sub(r"\D", "", P._texto(d["protocolo"], "protocolo"))
            if p != (caso.get("inss") or {}).get("protocolo", ""):
                caso.setdefault("inss", {})["protocolo"] = p
                mud.append("protocolo")
        for k in P.DATAS:
            if k in d:
                v = _dia(d[k])
                if v != caso.get(k, ""):
                    caso[k] = v
                    mud.append(k)
        if "status" in d and d["status"] != caso.get("status"):
            if d["status"] not in P.ETAPAS["administrativo"][1]:
                raise HTTPException(400, "Status inválido")
            if d["status"] == "Protocolado – em análise" and not (caso.get("inss") or {}).get("protocolo"):
                raise HTTPException(400, "Informe o número do protocolo do INSS")
            P._hist(caso, user, "status", de=caso.get("status"), para_status=d["status"], etapa="administrativo")
            caso["status"] = d["status"]
            if d["status"] == "Protocolado – em análise" and not caso.get("protocoloEm"):
                caso["protocoloEm"] = date.today().isoformat()
            mud.append("status")
        if mud:
            caso["atualizado"] = P._agora()
            L.registrar(user, "editar", caso=cid, cliente=caso.get("cliente"), campos=mud, origem="administrativo")
        L.gravar()
        return caso


@router.post("/casos/{cid}/exigencia")
async def exigencia(cid: str, request: Request, user=Depends(adm_user), db=Depends(get_db)):
    """Registra uma exigência (texto e dia da ciência). Prazo = ciência + 30 dias. O caso passa para a Helena."""
    d = await P._corpo(request)
    L = P.loja()
    with L.trava:
        cfgp, cfga = P._config(L, db), _cfg(L, db)
        caso = _caso_adm(L, cid)
        if not _pode_mexer(user, cfgp, cfga, caso):
            raise HTTPException(403, "Você não cuida deste caso")
        txt = P._texto(d.get("texto"), "obs")
        if not txt:
            raise HTTPException(400, "Escreva o que o INSS pediu")
        ciencia = _dia(d.get("ciencia"), "data da ciência") or date.today().isoformat()
        dias = d.get("dias", P.EXIGENCIA_DIAS)
        if not isinstance(dias, int) or isinstance(dias, bool) or not 1 <= dias <= 365:
            raise HTTPException(400, "Prazo inválido")
        prazo = (date.fromisoformat(ciencia) + timedelta(days=dias)).isoformat()
        caso.setdefault("exigencias", []).append({"texto": txt, "ciencia": ciencia, "prazo": prazo, "u": user.id, "em": P._agora()})
        de = caso.get("status")
        caso["status"], caso["prazo"] = "Com exigência", prazo
        caso["recado"] = {"txt": f"Exigência: {txt}"[:600], "u": user.id, "em": P._agora()}
        P._hist(caso, user, "status", de=de, para_status="Com exigência", etapa="administrativo")
        if L.estado.get("adm") is None:
            L.estado["adm"] = {k: v for k, v in cfga.items() if k != "padrao"}
        passar_exigencia(L, caso, user)
        L.gravar()
        L.registrar(user, "exigencia", caso=cid, cliente=caso.get("cliente"), prazo=prazo)
        return caso


@router.post("/casos/{cid}/exigencia/cumprida")
async def cumprida(cid: str, request: Request, user=Depends(adm_user), db=Depends(get_db)):
    d = await P._corpo(request)
    L = P.loja()
    with L.trava:
        cfgp, cfga = P._config(L, db), _cfg(L, db)
        caso = _caso_adm(L, cid)
        if not _pode_mexer(user, cfgp, cfga, caso):
            raise HTTPException(403, "Você não cuida deste caso")
        if caso.get("status") != "Com exigência":
            raise HTTPException(400, "O caso não está com exigência")
        em = _dia(d.get("em"), "data do cumprimento") or date.today().isoformat()
        obs = P._texto(d.get("obs"), "obs")
        ex = caso.setdefault("exigencias", [])
        if not ex:
            ex.append({"texto": "(exigência registrada pelo e-mail do INSS)", "ciencia": "", "prazo": caso.get("prazo", ""), "u": None, "em": P._agora()})
        ex[-1].update({"cumpridaEm": em, "cumpridaPor": user.id, "obs": obs})
        caso["status"], caso["prazo"] = "Protocolado – em análise", ""
        P._hist(caso, user, "status", de="Com exigência", para_status="Protocolado – em análise", etapa="administrativo", obs=obs)
        caso["atualizado"] = P._agora()
        L.gravar()
        L.registrar(user, "exigencia_cumprida", caso=cid, cliente=caso.get("cliente"))
        return caso


# ---------------------------------------------------------------- Tramitação Inteligente
def _tram(tool, args):
    from . import tramitacao as T
    try:
        return T.chamar(tool, args)
    except T.TramErro as e:
        raise HTTPException(e.status if e.status in (429, 502, 503) else 502, str(e))


def _cpf(v):
    return re.sub(r"\D", "", str(v or ""))


def _cpf_fmt(d):
    return f"{d[:3]}.{d[3:6]}.{d[6:9]}-{d[9:]}" if len(d) == 11 else d


def _itens(r):
    if isinstance(r, list):
        return r
    if isinstance(r, dict):
        for k in ("items", "rows", "customers", "data", "results"):
            if isinstance(r.get(k), list):
                return r[k]
    return []


def _proc(p: dict) -> dict:
    return {k: p.get(k) for k in ("id", "number", "title", "status", "der", "unidade", "numero_beneficio", "resultado",
                                  "latest_movement_at", "latest_update_at", "url") if k in p}


def _pode_tram(user, caso, L, db):
    if not has(user, "tramitacao"):
        raise HTTPException(403, "Sem permissão: Tramitação Inteligente")
    if not _pode_mexer(user, P._config(L, db), _cfg(L, db), caso):
        raise HTTPException(403, "Você não cuida deste caso")


@router.post("/casos/{cid}/tramitacao/buscar")
def tram_buscar(cid: str, user=Depends(adm_user), db=Depends(get_db)):
    """Acha o cliente no Tramitação pelo CPF e lista os processos administrativos dele (para ligar ou criar)."""
    L = P.loja()
    with L.trava:
        caso = P._caso(L, cid)
        _pode_tram(user, caso, L, db)
        cpf = _cpf(caso.get("cpf"))
    if len(cpf) not in (11, 14):
        raise HTTPException(400, "Preencha o CPF do cliente para achar no Tramitação")
    r = _tram("customer_analytics", {"filters": [{"field": "cpf_cnpj", "op": "in", "value": [cpf, _cpf_fmt(cpf)]}], "limit": 5})
    clientes = [{"id": c.get("id") or c.get("iid"), "nome": c.get("name"), "cpf": c.get("cpf_cnpj")} for c in _itens(r) if c.get("id") or c.get("iid")]
    procs = []
    if clientes:
        pr = _tram("lawsuits", {"command": "list", "kind": "administrativo", "customer_id": clientes[0]["id"], "limit": 25})
        procs = [_proc(p) for p in _itens(pr)]
    with L.trava:
        caso = P._caso(L, cid)
        t = caso.setdefault("tram", {})
        if clientes:
            t["cliente"] = clientes[0]
        prot = (caso.get("inss") or {}).get("protocolo")
        if prot and not t.get("processo"):  # o número do protocolo já está lá: liga sozinho
            achou = next((p for p in procs if _cpf(p.get("number")) == prot), None)
            if achou:
                t["processo"] = achou
        t["buscadoEm"] = P._agora()
        L.gravar()
        return {"clientes": clientes, "processos": procs, "caso": caso}


@router.post("/casos/{cid}/tramitacao/vincular")
async def tram_vincular(cid: str, request: Request, user=Depends(adm_user), db=Depends(get_db)):
    d = await P._corpo(request)
    pid = d.get("processo")
    L = P.loja()
    with L.trava:
        caso = P._caso(L, cid)
        _pode_tram(user, caso, L, db)
    if pid is None:
        with L.trava:
            caso.setdefault("tram", {}).pop("processo", None)
            L.gravar()
            return caso
    if not isinstance(pid, int) or isinstance(pid, bool):
        raise HTTPException(400, "Processo inválido")
    p = _tram("lawsuits", {"command": "get", "id": pid})
    with L.trava:
        caso = P._caso(L, cid)
        caso.setdefault("tram", {})["processo"] = _proc(p)
        P._hist(caso, user, "tramitacao", tipo="vincular", processo=pid)
        L.gravar()
        L.registrar(user, "tram_vincular", caso=cid, cliente=caso.get("cliente"), processo=pid)
        return caso


@router.post("/casos/{cid}/tramitacao/criar")
def tram_criar(cid: str, user=Depends(adm_user), db=Depends(get_db)):
    """Cria no Tramitação o processo administrativo do requerimento (número = protocolo do INSS)."""
    if not has(user, "administrativo_tramitacao"):
        raise HTTPException(403, "Sem permissão: Gravar no Tramitação")
    L = P.loja()
    with L.trava:
        caso = P._caso(L, cid)
        _pode_tram(user, caso, L, db)
        t = caso.get("tram") or {}
        prot = (caso.get("inss") or {}).get("protocolo")
        if t.get("processo"):
            raise HTTPException(400, "Este requerimento já está ligado a um processo do Tramitação")
        if not (t.get("cliente") or {}).get("id"):
            raise HTTPException(400, "Ache primeiro o cliente no Tramitação (pelo CPF)")
        if not prot:
            raise HTTPException(400, "Informe o número do protocolo do INSS")
        esp = caso.get("servico") or (caso.get("inss") or {}).get("servico") or "Requerimento"
        args = {"command": "create", "kind": "administrativo", "number": prot, "title": f"{esp} – protocolo {prot}"[:200],
                "customer_id": t["cliente"]["id"], "idempotency_key": f"thanos-{cid}-{prot}",
                "mais_detalhes": f"Requerimento administrativo aberto pelo THANOS (Processo Administrativo) em {date.today().strftime('%d/%m/%Y')}."}
        if caso.get("protocoloEm"):
            args["der"] = caso["protocoloEm"]
        if (caso.get("inss") or {}).get("unidade"):
            args["unidade"] = caso["inss"]["unidade"][:200]
    p = _tram("lawsuits", args)
    if not isinstance(p, dict) or not p.get("id"):
        raise HTTPException(502, "O Tramitação não confirmou a criação do processo")
    with L.trava:
        caso = P._caso(L, cid)
        caso.setdefault("tram", {})["processo"] = _proc(p)
        caso["tram"]["criadoPeloThanos"] = True
        P._hist(caso, user, "tramitacao", tipo="criar", processo=p.get("id"))
        L.gravar()
        L.registrar(user, "tram_criar", caso=cid, cliente=caso.get("cliente"), processo=p.get("id"))
        return caso


@router.post("/casos/{cid}/tramitacao/atualizar")
def tram_atualizar(cid: str, user=Depends(adm_user), db=Depends(get_db)):
    """Traz do Tramitação a situação do processo ligado e os últimos e-mails do INSS que chegaram para o cliente."""
    L = P.loja()
    with L.trava:
        caso = P._caso(L, cid)
        _pode_tram(user, caso, L, db)
        t = dict(caso.get("tram") or {})
    if not t.get("processo") and not t.get("cliente"):
        raise HTTPException(400, "Ache primeiro o cliente no Tramitação")
    proc = _proc(_tram("lawsuits", {"command": "get", "id": t["processo"]["id"]})) if t.get("processo") else None
    emails = []
    if (t.get("cliente") or {}).get("id"):
        r = _tram("inbound_emails", {"command": "list", "customer_id": t["cliente"]["id"], "limit": 8})
        emails = [{"assunto": (e.get("subject") or "")[:200], "em": e.get("created_at"), "origem": e.get("source"),
                   "de": ((e.get("from") or {}).get("address") or "")[:120]} for e in _itens(r)]
    with L.trava:
        caso = P._caso(L, cid)
        t = caso.setdefault("tram", {})
        if proc:
            t["processo"] = proc
        t["emails"] = emails
        t["atualizadoEm"] = P._agora()
        L.gravar()
        return caso


@router.post("/casos/{cid}/tramitacao/prazo")
def tram_prazo(cid: str, user=Depends(adm_user), db=Depends(get_db)):
    """Lança no Tramitação o prazo da exigência (30 dias corridos da ciência, sem suspensão no recesso)."""
    if not has(user, "administrativo_tramitacao"):
        raise HTTPException(403, "Sem permissão: Gravar no Tramitação")
    L = P.loja()
    with L.trava:
        caso = P._caso(L, cid)
        _pode_tram(user, caso, L, db)
        t = caso.get("tram") or {}
        ex = (caso.get("exigencias") or [{}])[-1]
        if caso.get("status") != "Com exigência" or not caso.get("prazo"):
            raise HTTPException(400, "O caso não está com exigência")
        if ex.get("tramAtividade"):
            raise HTTPException(400, "O prazo desta exigência já está no Tramitação")
        if not (t.get("processo") or t.get("cliente")):
            raise HTTPException(400, "Ligue primeiro o requerimento ao Tramitação")
        ciencia = ex.get("ciencia") or (date.fromisoformat(caso["prazo"]) - timedelta(days=P.EXIGENCIA_DIAS)).isoformat()
        dias = (date.fromisoformat(caso["prazo"]) - date.fromisoformat(ciencia)).days or P.EXIGENCIA_DIAS
        args = {"command": "create", "activity_type": "Deadline", "title": f"Exigência INSS – {caso.get('cliente', '')}"[:200],
                "description": (ex.get("texto") or "Exigência do INSS")[:2000], "start_date": caso["prazo"],
                "deadline_start_on": ciencia, "deadline_days": dias, "deadline_counting": "dias_corridos",
                "deadline_suspended_in_recess": False}
        if t.get("processo"):
            args["lawsuit_id"] = t["processo"]["id"]
        else:
            args["customer_iid"] = t["cliente"]["id"]
    a = _tram("activities", args)
    with L.trava:
        caso = P._caso(L, cid)
        if caso.get("exigencias"):
            caso["exigencias"][-1]["tramAtividade"] = (a or {}).get("id") or True
        P._hist(caso, user, "tramitacao", tipo="prazo")
        L.gravar()
        L.registrar(user, "tram_prazo", caso=cid, cliente=caso.get("cliente"))
        return caso
