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


# ---------------------------------------------------------------- telefone do cliente (30/12: base de clientes + Tramitação, pelo CPF)
FONTE_NOME = {"caso": "no caso", "agenda": "no atendimento da agenda", "ficha": "na ficha do cliente",
              "base": "na base de clientes do THANOS", "tramitacao": "no Tramitação Inteligente"}


def _norm_nome(s) -> str:
    s = re.sub(r"[^a-z ]", " ", P._sem_acento(s))
    return re.sub(r"\s+", " ", s).strip()


def _cpf_ok(v) -> bool:
    from .administrativo_api import cpf_valido
    return cpf_valido(v)


def _dados_ficha(doc):
    f = doc.data if isinstance(doc.data, dict) else {}
    d = f.get("d") if isinstance(f.get("d"), dict) else {}
    return f, d


def _tels_ficha_cpf(db, cpf) -> list:
    out = []
    q = select(StoreDoc).where(StoreDoc.collection == "fichas").order_by(StoreDoc.updated_at.desc()).limit(5000)
    for doc in db.scalars(q):
        f, d = _dados_ficha(doc)
        if _digitos(f.get("cpf") or d.get("cpf")) == cpf:
            out += [_tel(d.get("telefone"))] + [_tel(x) for x in re.split(r"[/;,]", str(d.get("contatoAlt") or ""))]
    return [t for t in out if len(_digitos(t)) >= 10]


def _base_cpf(db, cpf):
    """Registro da base de clientes do THANOS (coleção clientes, separada pelos 3 ou 2 primeiros dígitos do CPF)."""
    for k in (cpf[:3], cpf[:2]):
        doc = db.get(StoreDoc, ("clientes", k))
        if doc and isinstance(doc.data, dict):
            return next((o for o in doc.data.get("l") or [] if isinstance(o, dict) and _digitos(o.get("c")) == cpf), None)
    return None


def _tels_base(o) -> list:
    t = (o or {}).get("t") or []
    return [_tel(x) for x in (t if isinstance(t, list) else [t]) if len(_digitos(x)) >= 10]


def _tels_tramitacao(cpf) -> list:
    """Celular e telefones do cliente no Tramitação (busca pelo CPF). Qualquer falha = nada achado."""
    from . import tramitacao as T
    try:
        if not T.estado()["conectado"]:
            return []
        fmt = f"{cpf[:3]}.{cpf[3:6]}.{cpf[6:9]}-{cpf[9:]}"
        r = T.chamar("customer_analytics", {"filters": [{"field": "cpf_cnpj", "op": "in", "value": [cpf, fmt]}], "limit": 3})
        from .administrativo_api import _itens
        ids = [c.get("id") or c.get("iid") for c in _itens(r) if c.get("id") or c.get("iid")]
        if not ids:
            return []
        c = T.chamar("customers", {"command": "get", "id": ids[0]})
    except Exception:  # noqa: BLE001 – Tramitação fora do ar ou desconectado: segue com o que achou aqui
        return []
    c = c if isinstance(c, dict) else {}
    out = []
    for k in ("phone_mobile_e164", "phone_mobile", "phone_1_e164", "phone_1", "phone_2_e164", "phone_2"):
        v = _tel(c.get(k))
        if len(_digitos(v)) >= 10 and _digitos(v)[-10:] not in {_digitos(x)[-10:] for x in out}:
            out.append(v)
    return out


def _cpfs_pelo_nome(L, db, nome, user) -> list:
    """CPFs válidos de registros com EXATAMENTE o mesmo nome (casos do painel, exigências cumpridas, fichas e base
    de clientes). Mais de um = homônimos: a pessoa escolhe."""
    k = _norm_nome(nome)
    if len(k.split()) < 2:
        return []
    achados: dict = {}
    def junta(cpf, **info):
        d = _digitos(cpf)
        if _cpf_ok(d):
            a = achados.setdefault(d, {"cpf": d, "nome": "", "cidade": "", "nasc": ""})
            for x, v in info.items():
                a[x] = a[x] or str(v or "")[:120]
    for c in L.estado["casos"].values():
        if _norm_nome(c.get("cliente")) == k:
            junta(c.get("cpf"), nome=c.get("cliente"), cidade=c.get("cidade"))
    for h in L.estado.get("adm_cumpridas") or []:
        if _norm_nome(h.get("cliente")) == k:
            junta(h.get("cpf"), nome=h.get("cliente"))
    q = select(StoreDoc).where(StoreDoc.collection == "fichas").order_by(StoreDoc.updated_at.desc()).limit(5000)
    for doc in db.scalars(q):
        f, d = _dados_ficha(doc)
        if _norm_nome(f.get("nome") or d.get("nome")) == k:
            junta(f.get("cpf") or d.get("cpf"), nome=f.get("nome") or d.get("nome"), cidade=d.get("cidade"), nasc=d.get("nascimento"))
    if has(user, "base_clientes"):
        doc = db.get(StoreDoc, ("nomes", k[0]))
        for x in ((doc.data or {}).get("l") or []) if doc else []:
            if isinstance(x, list) and len(x) >= 2 and _norm_nome(x[0]) == k:
                junta(x[1], nome=x[0], cidade=x[2] if len(x) > 2 else "", nasc=x[3] if len(x) > 3 else "")
    return list(achados.values())[:8]


def _tels_por_cpf(db, cpf, user) -> list:
    """[{telefone, fonte}] nas fichas e na base de clientes do THANOS, sem repetir o mesmo número."""
    out, vistos = [], set()
    def add(ts, fonte):
        for t in ts:
            d = _digitos(t)[-10:]
            if d not in vistos:
                vistos.add(d)
                out.append({"telefone": t, "fonte": fonte})
    add(_tels_ficha_cpf(db, cpf), "ficha")
    if has(user, "base_clientes"):
        add(_tels_base(_base_cpf(db, cpf)), "base")
    return out


def procurar_telefone(L, caso, db, user=None) -> dict:
    """{telefone, fonte, outros[], opcoes[], cpf}. Ordem: caso → agenda ligada → ficha ligada → pelo CPF (fichas,
    base de clientes, Tramitação). Sem CPF: procura o CPF pelo nome; um só = usa (cpf vem na resposta para conferir);
    mais de um (homônimos) = opcoes para a pessoa escolher, sem preencher nada.
    Esta parte é local (chame com a trava do painel); o Tramitação vem depois, sem a trava, em com_tramitacao()."""
    vazio = {"telefone": "", "fonte": "", "outros": [], "opcoes": [], "cpf": ""}
    if _digitos(caso.get("telefone")):
        return {**vazio, "telefone": caso["telefone"], "fonte": "caso"}
    for a in sorted((L.estado.get("agenda") or {}).values(), key=lambda a: str(a.get("data") or ""), reverse=True):
        if caso.get("id") and a.get("caso") == caso["id"] and _digitos(a.get("telefone")):
            return {**vazio, "telefone": _tel(a["telefone"]), "fonte": "agenda"}
    if caso.get("ficha"):
        doc = db.scalar(select(StoreDoc).where(StoreDoc.collection == "fichas", StoreDoc.doc_id == str(caso["ficha"])))
        if doc and len(_digitos(_dados_ficha(doc)[1].get("telefone"))) >= 10:
            return {**vazio, "telefone": _tel(_dados_ficha(doc)[1]["telefone"]), "fonte": "ficha"}
    if user is None:
        return vazio
    cpf, pelo_nome = _digitos(caso.get("cpf")), False
    if not _cpf_ok(cpf):
        cands = _cpfs_pelo_nome(L, db, caso.get("cliente"), user)
        if len(cands) > 1:
            for c in cands:
                ts = _tels_por_cpf(db, c["cpf"], user)
                c["telefone"], c["fonte"] = (ts[0]["telefone"], ts[0]["fonte"]) if ts else ("", "")
            return {**vazio, "opcoes": cands}
        if not cands:
            return vazio
        cpf, pelo_nome = cands[0]["cpf"], True
    ts = _tels_por_cpf(db, cpf, user)
    if not ts:
        return {**vazio, "cpf": cpf if pelo_nome else "", "_tram": cpf}
    return {**vazio, "telefone": ts[0]["telefone"], "fonte": ts[0]["fonte"], "outros": ts[1:4], "cpf": cpf if pelo_nome else ""}


def com_tramitacao(r: dict, user) -> dict:
    """Nada achado no THANOS: tenta o Tramitação pelo CPF (fora da trava, vai pela rede)."""
    cpf = r.pop("_tram", "")
    if cpf and not r["telefone"] and has(user, "tramitacao"):
        ts = _tels_tramitacao(cpf)
        if ts:
            r.update(telefone=ts[0], fonte="tramitacao", outros=[{"telefone": t, "fonte": "tramitacao"} for t in ts[1:3]])
    return r


@router.get("/casos/{cid}/telefone")
def telefone(cid: str, user=Depends(P.painel_user), db=Depends(get_db)):
    L = P.loja()
    with L.trava:
        cfg = P._config(L, db)
        caso = P._caso(L, cid)
        _ve(L, user, cfg, caso)
        r = procurar_telefone(L, caso, db, user)
    r = com_tramitacao(r, user)
    with L.trava:
        c = L.estado["casos"].get(cid)
        if c is not None:
            c["telefoneBusca"] = {"em": P._agora(), "achou": bool(r["telefone"]), "escolher": bool(r["opcoes"])}
            L.gravar()
    return r


@router.post("/avisos/buscar-telefones")
async def buscar_telefones(request: Request, user=Depends(P.painel_user), db=Depends(get_db)):
    """Procura de uma vez o telefone dos casos da lista (até 20 por chamada). Só grava no caso o que foi achado pelo
    CPF do próprio caso; achado pelo nome ou com homônimos fica para a pessoa conferir ao preparar o aviso."""
    d = await P._corpo(request)
    ids = [str(x) for x in (d.get("casos") or [])][:20]
    L = P.loja()
    with L.trava:
        cfg = P._config(L, db)
        res = {}
        for cid in ids:
            c = L.estado["casos"].get(cid)
            if not c or _digitos(c.get("telefone")):
                continue
            if P._ve_caso(user, cfg, c, L.estado["pedidos"]) or (c.get("etapa") == "administrativo" and has(user, "administrativo")):
                res[cid] = procurar_telefone(L, c, db, user)
    res = {cid: com_tramitacao(r, user) for cid, r in res.items()}
    gravados, conferir, nada = 0, 0, 0
    with L.trava:
        for cid, r in res.items():
            c = L.estado["casos"].get(cid)
            if c is None:
                continue
            c["telefoneBusca"] = {"em": P._agora(), "achou": bool(r["telefone"]), "escolher": bool(r["opcoes"])}
            if r["telefone"] and not r["cpf"]:
                c["telefone"], c["telefoneFonte"] = r["telefone"], r["fonte"]
                gravados += 1
            elif r["telefone"] or r["opcoes"]:
                conferir += 1
            else:
                nada += 1
        L.gravar()
        if gravados:
            L.registrar(user, "telefones_buscados", n=gravados)
    return {"gravados": gravados, "conferir": conferir, "semTelefone": nada}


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
        cpf = _digitos(d.get("cpf"))   # escolhido entre homônimos (ou achado pelo nome) na hora do aviso
        if cpf and _cpf_ok(cpf) and not _cpf_ok(caso.get("cpf")):
            caso["cpf"] = f"{cpf[:3]}.{cpf[3:6]}.{cpf[6:9]}-{cpf[9:]}"
            P._hist(caso, user, "cpf", fonte="aviso")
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
            return {"telefone": a["telefone"], "fonte": "audiencia", "outros": [], "opcoes": [], "cpf": ""}
        c = L.estado["casos"].get(a.get("caso") or "")
        alvo = c if c else {"id": "", "cpf": a.get("cpf"), "cliente": a.get("cliente")}
        r = procurar_telefone(L, alvo, db, user)
    return com_tramitacao(r, user)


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
