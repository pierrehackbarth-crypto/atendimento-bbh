"""THANOS – Meu Painel (joia roxa): agenda própria e ligações com as outras joias.

Agenda (segunda a sexta), por cidade e por pessoa:
  atendimento de cliente (horário, cliente, telefone, benefício, documentos a trazer) ou tarefa do dia;
  quem é da cidade, o dono do compromisso ou a gestão mexem; horário repetido da mesma pessoa devolve
  "Conflito: …" (a tela pergunta e reenvia com forcar); a escala fixa dos doutores fica na configuração do painel.

Ligações entre as joias (o workflow do escritório):
  VERMELHA (Atendimento) .... fichas novas sem caso aparecem para a gestão; "Criar caso" põe a ficha na Distribuição
  LARANJA (Administrativo) .. mesmos casos; exigência do INSS vira tarefa na agenda de quem cuida (Helena)
  AZUL (Petições) ........... caso na petição inicial abre a petição já com a ficha do cliente
  AMARELA (Prazos) .......... prazos judiciais da pessoa (pelo responsável) e do processo do caso aparecem no painel
  VERDE (Complemento) ....... caso na prestação de contas lança a prestação no Complemento Positivo
"""
import json, re, secrets, unicodedata
from datetime import date, datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from .models import User, StoreDoc
from .permissions import has
from .security import get_db
from . import painel_api as P

router = APIRouter(prefix="/painel/api")

TIPOS_AT = ["Primeiro atendimento", "Entrega de documentos", "Retorno ao cliente", "Assinatura de documentos", "Acompanhamento de perícia", "Outro"]
ST_AT = ["agendado", "realizado", "faltou", "remarcado"]
ST_TA = ["a fazer", "feita"]
LIM = {"cliente": 200, "telefone": 40, "assunto": 80, "titulo": 300, "obs": 2000, "beneficio": 120, "docs": 3000, "cidade": 60}


def _hoje() -> date:
    return datetime.now(P.FUSO).date()


def _dia_util(d: date) -> date:
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d


def modulos(user) -> dict:
    """Que joias a pessoa abre (a tela só mostra os botões de ligação que funcionam para ela)."""
    return {"ficha": has(user, "fichas_ver"), "peticoes": has(user, "peticoes"), "administrativo": has(user, "administrativo"),
            "prazos": has(user, "prazos"), "complemento": has(user, "financeiro_complemento"),
            "complementoEditar": has(user, "financeiro_complemento_editar")}


# ---------------------------------------------------------------- agenda
def pode_agenda(u, cfg, a) -> bool:
    return P.gestor(u, cfg) or a.get("usuario") == u.id or a.get("cidade") in P.minhas_cidades(u, cfg)


def visiveis(L, u, cfg) -> list:
    g, cids = P.gestor(u, cfg), set(P.minhas_cidades(u, cfg))
    limite = (_hoje() - timedelta(days=120)).isoformat()
    return [a for a in (L.estado.get("agenda") or {}).values()
            if (g or a.get("usuario") == u.id or a.get("cidade") in cids) and (a.get("data", "") >= limite or a.get("status") == "a fazer")]


def _limpa(d: dict, L) -> dict:
    tipo = "tarefa" if d.get("tipo") == "tarefa" else "atendimento"
    sts = ST_TA if tipo == "tarefa" else ST_AT
    t = lambda k: re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", str(d.get(k) or "")).strip()[:LIM[k]]
    hora = str(d.get("hora") or "")
    caso = d.get("caso") if isinstance(d.get("caso"), str) and d.get("caso") in L.estado["casos"] else None
    return {"tipo": tipo, "data": str(d.get("data") or ""), "hora": hora if tipo == "atendimento" and P.HORA_RX.match(hora) else "",
            "cidade": t("cidade"), "usuario": str(d.get("usuario") or ""), "cliente": t("cliente") if tipo == "atendimento" else "",
            "caso": caso, "telefone": t("telefone"), "assunto": t("assunto") if tipo == "atendimento" else "",
            "titulo": t("titulo") if tipo == "tarefa" else "", "obs": t("obs"),
            "status": d.get("status") if d.get("status") in sts else sts[0],
            "beneficio": t("beneficio") if tipo == "atendimento" else "", "docs": t("docs") if tipo == "atendimento" else "",
            "lembrete": bool(d.get("lembrete")), "prazo": d.get("prazo") if P.DIA_RX.match(str(d.get("prazo") or "")) else "",
            "exig": bool(d.get("exig"))}


def _valida(L, u, cfg, db, a, forcar):
    if not pode_agenda(u, cfg, a):
        raise HTTPException(403, "Você só agenda na sua cidade")
    if a["cidade"] not in [c["nome"] for c in cfg.get("cidades") or []]:
        raise HTTPException(400, "Escolha a cidade")
    if not P.DIA_RX.match(a["data"]):
        raise HTTPException(400, "Informe a data")
    try:
        dia = date.fromisoformat(a["data"])
    except ValueError:
        raise HTTPException(400, "Informe a data")
    if dia.weekday() >= 5:
        raise HTTPException(400, "A agenda é de segunda a sexta. Escolha um dia útil.")
    pessoa = db.get(User, a["usuario"]) if a["usuario"] else None
    if not pessoa or not pessoa.active:
        raise HTTPException(400, "Escolha com quem fica o compromisso")
    if a["tipo"] == "atendimento":
        if not a["hora"]:
            raise HTTPException(400, "Informe o horário do atendimento")
        if not a["cliente"]:
            raise HTTPException(400, "Informe o cliente")
    elif not a["titulo"]:
        raise HTTPException(400, "Diga qual é a tarefa")
    if a["tipo"] == "atendimento" and a["status"] == "agendado" and not forcar:
        x = next((o for o in (L.estado.get("agenda") or {}).values() if o["id"] != a.get("id") and o["tipo"] == "atendimento"
                  and o["status"] == "agendado" and o["usuario"] == a["usuario"] and o["data"] == a["data"] and o["hora"] == a["hora"]), None)
        if x:
            raise HTTPException(409, f"Conflito: {pessoa.name} já tem atendimento às {a['hora']} neste dia ({x['cliente']}).")


@router.post("/agenda")
async def agenda_nova(request: Request, user=Depends(P.painel_user), db=Depends(get_db)):
    d = await P._corpo(request)
    L = P.loja()
    with L.trava:
        cfg = P._config(L, db)
        a = {"id": secrets.token_hex(8), "criadoPor": user.id, "em": P._agora(), **_limpa(d, L)}
        _valida(L, user, cfg, db, a, d.get("forcar"))
        L.estado.setdefault("agenda", {})[a["id"]] = a
        _podar(L)
        L.gravar()
        L.registrar(user, "agenda_nova", tipo=a["tipo"], data=a["data"], cidade=a["cidade"], cliente=a["cliente"] or a["titulo"][:80])
        return a


@router.patch("/agenda/{aid}")
async def agenda_editar(aid: str, request: Request, user=Depends(P.painel_user), db=Depends(get_db)):
    d = await P._corpo(request)
    L = P.loja()
    with L.trava:
        cfg = P._config(L, db)
        a = (L.estado.get("agenda") or {}).get(aid)
        if not a:
            raise HTTPException(404, "Compromisso não encontrado")
        if not pode_agenda(user, cfg, a):
            raise HTTPException(403, "Este compromisso é de outra cidade")
        n = {**a, **_limpa({**a, **d}, L)}
        _valida(L, user, cfg, db, n, d.get("forcar"))
        L.estado["agenda"][aid] = n
        L.gravar()
        if n["status"] != a["status"]:
            L.registrar(user, "agenda_status", data=n["data"], cliente=n["cliente"] or n["titulo"][:80], status=n["status"])
        return n


@router.delete("/agenda/{aid}")
def agenda_excluir(aid: str, user=Depends(P.painel_user), db=Depends(get_db)):
    L = P.loja()
    with L.trava:
        cfg = P._config(L, db)
        a = (L.estado.get("agenda") or {}).get(aid)
        if not a:
            raise HTTPException(404, "Compromisso não encontrado")
        if not pode_agenda(user, cfg, a):
            raise HTTPException(403, "Este compromisso é de outra cidade")
        del L.estado["agenda"][aid]
        L.gravar()
        L.registrar(user, "agenda_excluir", data=a["data"], cliente=a["cliente"] or a["titulo"][:80])
        return {"ok": True}


def _podar(L):
    """Guarda um ano e meio de agenda (as tarefas em aberto ficam)."""
    ag = L.estado.get("agenda") or {}
    if len(ag) < 20000:
        return
    lim = (_hoje() - timedelta(days=550)).isoformat()
    for k in [k for k, a in ag.items() if a.get("data", "") < lim and a.get("status") != "a fazer"]:
        del ag[k]


def tarefa_exigencia(L, caso, u, obs="", db=None):
    """Exigência do INSS vira tarefa na agenda de quem cuida do caso (depois de passar para a Helena)."""
    ag = L.estado.setdefault("agenda", {})
    if any(a.get("caso") == caso["id"] and a.get("exig") and a.get("status") == "a fazer" for a in ag.values()):
        return None
    cfg = L.estado.get("config") or {}
    quem = caso.get("resp") or (cfg.get("gestores") or [None])[0]
    if not quem:
        return None
    nomes = [c["nome"] for c in cfg.get("cidades") or []]
    cidade = caso.get("cidade") if caso.get("cidade") in nomes else next(
        (c["nome"] for c in cfg.get("cidades") or [] if quem in (c.get("usuarios") or [])), nomes[0] if nomes else "")
    a = {"id": secrets.token_hex(8), "tipo": "tarefa", "exig": True, "data": _dia_util(_hoje()).isoformat(), "hora": "",
         "cidade": cidade, "usuario": quem, "cliente": "", "caso": caso["id"], "telefone": "", "assunto": "", "beneficio": "", "docs": "",
         "lembrete": False, "titulo": f"Cumprir exigência do INSS – {caso.get('cliente', '')}"[:300], "prazo": caso.get("prazo") or "",
         "obs": obs, "status": "a fazer", "criadoPor": u.id if u else quem, "em": P._agora()}
    ag[a["id"]] = a
    P._hist(caso, u, "tarefa_exig", para=quem, prazo=a["prazo"])
    return a


# ---------------------------------------------------------------- joia vermelha: fichas do atendimento
def _ficha_resumo(doc: StoreDoc) -> dict:
    f = doc.data if isinstance(doc.data, dict) else {}
    d = f.get("d") if isinstance(f.get("d"), dict) else {}
    ass = f.get("assuntos")
    serv = d.get("especieReq") or (", ".join(str(x) for x in ass[:3]) if isinstance(ass, list) else "")
    return {"id": doc.doc_id, "nome": str(f.get("nome") or d.get("nome") or "")[:200], "cpf": str(f.get("cpf") or d.get("cpf") or "")[:20],
            "cidade": str(d.get("cidade") or "")[:60], "servico": str(serv or "")[:200], "telefone": str(d.get("telefone") or "")[:40],
            "atendente": d.get("atendenteId") or f.get("criadoPor"), "em": doc.updated_at.isoformat() if doc.updated_at else ""}


def fichas_novas(L, user, cfg, db) -> list:
    """Fichas dos últimos 45 dias que ainda não viraram caso (por id da ficha ou pelo CPF de um caso aberto)."""
    if not has(user, "fichas_ver"):
        return []
    fs = set(P.funcoes_de(cfg, user.id))
    if not (P.gestor(user, cfg) or fs & {"recepcao", "atendimento"}):
        return []
    from .ficha_api import _visible
    ligadas = {c.get("ficha") for c in L.estado["casos"].values() if c.get("ficha")}
    cpfs = {re.sub(r"\D", "", c.get("cpf") or "") for c in L.estado["casos"].values() if c.get("etapa") != "encerrado"} - {""}
    desde = datetime.now(timezone.utc) - timedelta(days=45)
    out = []
    q = select(StoreDoc).where(StoreDoc.collection == "fichas", StoreDoc.updated_at >= desde).order_by(StoreDoc.updated_at.desc()).limit(400)
    for doc in db.scalars(q):
        if doc.doc_id in ligadas or not _visible("fichas", doc.data, user):
            continue
        r = _ficha_resumo(doc)
        if not r["nome"] or (re.sub(r"\D", "", r["cpf"]) in cpfs):
            continue
        out.append(r)
        if len(out) >= 60:
            break
    return out


@router.post("/fichas")
async def ficha_para_gestao(request: Request, user=Depends(P.painel_user), db=Depends(get_db)):
    """Ficha do atendimento → caso na Distribuição (fila da gestão). Qualquer pessoa do painel envia.
    Vem de um atendimento da agenda (agenda=id) ou de uma ficha da joia vermelha (ficha=id)."""
    d = await P._corpo(request)
    L = P.loja()
    with L.trava:
        P._config(L, db)
        fid = str(d.get("ficha") or "")
        base = {}
        if fid:
            if not has(user, "fichas_ver"):
                raise HTTPException(403, "Sem acesso às fichas")
            doc = db.get(StoreDoc, ("fichas", fid[:120]))
            if not doc:
                raise HTTPException(404, "Ficha não encontrada")
            from .ficha_api import _visible
            if not _visible("fichas", doc.data, user):
                raise HTTPException(403, "Ficha de outro atendente")
            if any(c.get("ficha") == fid for c in L.estado["casos"].values()):
                raise HTTPException(400, "Esta ficha já virou caso no Meu Painel")
            r = _ficha_resumo(doc)
            base = {"cliente": r["nome"], "cpf": r["cpf"], "servico": r["servico"], "cidade": r["cidade"]}
        cli = P._texto(d.get("cliente") or base.get("cliente"), "cliente")
        if not cli:
            raise HTTPException(400, "Informe o cliente")
        cidade = P._texto(d.get("cidade") or base.get("cidade"), "cidade")
        cid = secrets.token_hex(8)
        rec = P._texto(d.get("recado"), "obs")
        caso = {"id": cid, "cliente": cli, "cpf": P._texto(d.get("cpf") or base.get("cpf"), "cpf"),
                "cidade": cidade, "servico": P._texto(d.get("servico") or base.get("servico"), "servico"),
                "processo": "", "obs": "", "faltantes": "", "aguardar": "", "protocoloEm": "", "prazo": "",
                "etapa": "distribuicao", "status": "A distribuir", "resp": None, "criado": P._agora(), "criadoPor": user.id,
                "inss": {}, "hist": [], "check": {}, "desde": P._agora(), "novidade": False,
                "recado": {"txt": rec, "u": user.id, "em": P._agora()} if rec else None}
        if fid:
            caso["ficha"] = fid
        P._hist(caso, user, "ficha", etapaPara="distribuicao", recado=rec)
        L.estado["casos"][cid] = caso
        ag = d.get("agenda")
        if isinstance(ag, str) and ag in (L.estado.get("agenda") or {}):
            L.estado["agenda"][ag]["caso"] = cid
        L.gravar()
        L.registrar(user, "ficha", caso=cid, cliente=cli)
        return caso


# ---------------------------------------------------------------- joia amarela: prazos judiciais
def _pn(s) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", str(s or "")) if unicodedata.category(c) != "Mn").lower().strip()


def prazos_judiciais(user, casos: list) -> list:
    """Prazos em aberto do Controle de Prazos: os da pessoa (responsável com o mesmo primeiro nome) vencidos ou dos
    próximos 7 dias, e os dos processos dos casos que ela vê (próximos 60 dias)."""
    if not has(user, "prazos"):
        return []
    from . import prazos_api as Z
    Lz = Z.loja()
    hoje = _hoje()
    ini, fim_meu, fim_caso = (hoje - timedelta(days=20)).isoformat(), (hoje + timedelta(days=7)).isoformat(), (hoje + timedelta(days=60)).isoformat()
    meu_nome = (_pn(user.name).split() or [""])[0]
    procs = {re.sub(r"\D", "", c.get("processo") or ""): c["id"] for c in casos if len(re.sub(r"\D", "", c.get("processo") or "")) >= 15}
    out = []
    with Lz.trava:
        pessoas = {p.get("id"): p.get("nome", "") for p in ((Lz.estado.get("config") or {}).get("pessoas") or []) if isinstance(p, dict)}
        meus = {pid for pid, n in pessoas.items() if meu_nome and (_pn(n).split() or [""])[0] == meu_nome}
        for dia, v in (Lz.estado.get("dias") or {}).items():
            if dia < ini or dia > fim_caso or not isinstance(v, dict):
                continue
            for iid, it in (v.get("items") or {}).items():
                if not it or it.get("st") == "cumprido":
                    continue
                caso = procs.get(re.sub(r"\D", "", it.get("proc") or ""))
                meu = it.get("resp") in meus
                if not ((meu and dia <= fim_meu) or caso):
                    continue
                out.append({"id": iid, "dia": dia, "proc": it.get("proc", ""), "cliente": it.get("cliente", ""),
                            "evento": (it.get("prov") or it.get("evento") or it.get("tipo") or "")[:200],
                            "resp": pessoas.get(it.get("resp"), ""), "meu": meu, "caso": caso})
    out.sort(key=lambda x: x["dia"])
    return out[:300]


def prazos_do_dia(user, cfg: dict):
    """Função "Prazos" no Meu Painel: prazos pendentes que vencem hoje e os atrasados, de todas as equipes
    (a tela marca os da pessoa e os da equipe dela). Sem a função, nada; sem acesso ao Controle de Prazos, só o aviso."""
    if "prazos" not in P.funcoes_de(cfg, user.id):
        return None
    if not has(user, "prazos"):
        return {"semAcesso": True, "itens": [], "total": 0}
    from . import prazos_api as Z
    r = Z.prazos_do_dia(_hoje().isoformat())
    meu_nome = (_pn(user.name).split() or [""])[0]
    eq = user.prazos_equipe if user.prazos_equipe in (1, 2) else None
    for x in r["itens"]:
        x["meu"] = bool(meu_nome and x["resp"] and (_pn(x["resp"]).split() or [""])[0] == meu_nome)
        x["minhaEq"] = bool(eq and x["eq"] == eq)
    r["equipe"] = eq
    return r


# ---------------------------------------------------------------- joia verde: Complemento Positivo
@router.post("/casos/{cid}/complemento")
async def lancar_complemento(cid: str, request: Request, user=Depends(P.painel_user), db=Depends(get_db)):
    """Caso na prestação de contas: abre a prestação no Complemento Positivo (cliente e processo) e liga ao caso."""
    if not has(user, "financeiro_complemento_editar"):
        raise HTTPException(403, "Sem permissão para lançar no Complemento Positivo")
    from . import complemento_api as C
    L = P.loja()
    with L.trava:
        cfg = P._config(L, db)
        caso = P._caso(L, cid)
        if not (P.gestor(user, cfg) or caso.get("resp") == user.id):
            raise HTTPException(403, "O caso não está com você")
        if caso.get("complemento") and C._ler(caso["complemento"]):
            return {"id": caso["complemento"], "existia": True}
        rid = secrets.token_hex(8)
        agora = int(datetime.now(timezone.utc).timestamp() * 1000)
        doc = C._limpa(rid, {"cliente": caso.get("cliente"), "processo": caso.get("processo") or (caso.get("inss") or {}).get("protocolo", ""),
                             "tipo": "judicial" if caso.get("processo") else "administrativo", "situacao": "pendente", "honorarios": 0,
                             "obs": f"Aberto pelo Meu Painel ({caso.get('servico') or 'benefício'})", "criadoEm": agora})
        with C._trava:
            doc["historico"], doc["atualizadoEm"], doc["alteradoPor"] = [], agora, user.id
            C._gravar_json(C._arq(rid), doc)
            C._registrar(user, "criacao", id=rid, cliente=doc["cliente"], origem="painel")
        caso["complemento"] = rid
        P._hist(caso, user, "complemento")
        L.gravar()
        L.registrar(user, "complemento", caso=cid, cliente=caso.get("cliente"))
        return {"id": rid, "existia": False}
