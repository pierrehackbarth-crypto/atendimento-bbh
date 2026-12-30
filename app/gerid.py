"""THANOS – exigências e situação dos requerimentos do INSS (GerID), trazidas pelo Tramitação Inteligente.

Quem leva o GerID (sistema do INSS) ao Tramitação é a extensão do Tramitação no Chrome: com o GerID aberto, a pessoa
clica em "Sincronizar com o Tramitação" (só para escritórios com a integração liberada). Sem esse clique, nada chega.
O Tramitação mostra então pelo conector MCP:
  * as EXIGÊNCIAS do INSS em inbound_emails (command=list), com source "gerid" e gerid_exigencia_id;
    o detalhe (com o despacho) vem em inbound_emails command=get gerid_exigencia_id;
  * a SITUAÇÃO dos requerimentos em lawsuits_movements command=feed kind=administrativo (linhas com origem
    "administrativo", a data e a situação ou o texto do requerimento).

Aqui só LEMOS (nada é gravado no Tramitação). Cada novidade passa pelo mesmo caminho dos e-mails do INSS
(painel_api.aplicar_inss): acha o caso pelo protocolo, muda a situação, abre a exigência com prazo e manda para
quem cuida das exigências (Helena). O que não tem caso vai para a aba "E-mails do INSS sem caso".

Os nomes dos campos do GerID não são documentados em detalhe, por isso a leitura procura os nomes mais prováveis
e, para o protocolo, também o texto ("Protocolo: 123..."). Tudo o que já foi lido fica em "gerid_vistos".
"""
import re
import threading
from datetime import date, datetime, timedelta, timezone

from . import painel_api as P

_trava = threading.Lock()
PAGINAS_EXIG = 10      # até 1.000 itens da caixa por busca
PAGINAS_FEED = 20      # até 2.000 linhas de movimentação por busca
PRIMEIRA_VEZ_DIAS = 60
INTERVALO_MIN = 120    # busca automática a cada 2 horas, se ligada


# ---------------------------------------------------------------- leitura tolerante dos campos
def _achar(d, *chaves, fundo=3):
    """Primeiro valor não vazio de uma das chaves, procurando também nos objetos de dentro (lawsuit, requerimento...)."""
    if not isinstance(d, dict) or fundo < 0:
        return None
    for k in chaves:
        v = d.get(k)
        if v not in (None, "", [], {}):
            return v
    for v in d.values():
        if isinstance(v, dict):
            r = _achar(v, *chaves, fundo=fundo - 1)
            if r not in (None, "", [], {}):
                return r
    return None


def _txt(v) -> str:
    if isinstance(v, dict):
        v = _achar(v, "text", "texto", "content", "body", "markdown", "html")
    return re.sub(r"<[^>]+>", " ", str(v or "")).strip()


def _protocolo(*fontes) -> str:
    for f in fontes:
        if isinstance(f, dict):
            v = _achar(f, "protocolo", "protocol", "numero_protocolo", "protocol_number", "requerimento_protocolo")
            if v:
                d = re.sub(r"\D", "", str(v))
                if len(d) >= 6:
                    return d
            lw = f.get("lawsuit") if isinstance(f.get("lawsuit"), dict) else None
            v = (lw or {}).get("number") or (f.get("number") if f.get("kind") == "administrativo" else None)
            if v:
                d = re.sub(r"\D", "", str(v))
                if len(d) >= 6:
                    return d
        else:
            m = re.search(r"protocolo\D{0,12}(\d[\d./-]{5,25})", _txt(f), re.I)
            if m:
                return re.sub(r"\D", "", m.group(1))
    return ""


def _dia(v) -> str:
    """AAAA-MM-DD de '2026-12-29', '2026-12-29T10:00:00-03:00' ou '29/12/2026'."""
    s = str(v or "").strip()
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", s)
    if m:
        return m.group(0)
    m = re.match(r"(\d{2})/(\d{2})/(\d{4})", s)
    return f"{m.group(3)}-{m.group(2)}-{m.group(1)}" if m else ""


def _quando(v):
    try:
        t = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        return (t if t.tzinfo else t.replace(tzinfo=timezone.utc)).astimezone(timezone.utc)
    except (TypeError, ValueError):
        return None


def _iso(t) -> str:
    return t.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _itens(r):
    if isinstance(r, list):
        return r
    if isinstance(r, dict):
        for k in ("items", "rows", "data", "results"):
            if isinstance(r.get(k), list):
                return r[k]
    return []


# ---------------------------------------------------------------- estado
def cfg(L) -> dict:
    return L.estado.setdefault("gerid", {"auto": True})


def publico(L) -> dict:
    c = dict(L.estado.get("gerid") or {"auto": True})
    c.setdefault("auto", True)
    return c


# ---------------------------------------------------------------- busca
def _exigencias(chamar, desde, vistos):
    """Exigências do GerID novas (mais recentes primeiro na caixa; para ao passar de `desde`)."""
    novas, cursor = [], None
    for _ in range(PAGINAS_EXIG):
        a = {"command": "list", "limit": 100}
        if cursor:
            a["cursor"] = cursor
        r = chamar("inbound_emails", a)
        its = _itens(r)
        velho = False
        for it in its:
            t = _quando(it.get("created_at"))
            if t and desde and t < desde:
                velho = True
                break
            if it.get("source") != "gerid" or not it.get("gerid_exigencia_id"):
                continue
            gid = "exig:" + str(it["gerid_exigencia_id"])
            if gid not in vistos:
                novas.append((gid, it))
        cursor = (r or {}).get("nextCursor") if isinstance(r, dict) else None
        if velho or not cursor or not its:
            break
    return novas


def _movimentos(chamar, ini, fim, vistos):
    """Linhas de situação do requerimento (origem administrativo) do feed."""
    novos, pagina, paginas = [], 1, 1
    while pagina <= min(paginas, PAGINAS_FEED):
        r = chamar("lawsuits_movements", {"command": "feed", "kind": "administrativo", "start_date": ini, "end_date": fim,
                                          "limit": 100, "page": pagina})
        paginas = int((r or {}).get("pages") or 1) if isinstance(r, dict) else 1
        for row in _itens(r):
            movs = next((row[k] for k in ("movements", "movimentos", "andamentos", "items", "linhas") if isinstance(row.get(k), list)), None)
            for m in (movs if movs is not None else [row]):
                if not isinstance(m, dict):
                    continue
                origem = str(m.get("origem") or m.get("origin") or row.get("origem") or "administrativo").lower()
                if origem != "administrativo":
                    continue
                texto = _txt(_achar(m, "situacao", "situação", "status", "descricao", "description", "texto", "text", "title", fundo=0))
                if not texto:
                    continue
                prot = _protocolo(m, row, texto)
                dia = _dia(_achar(m, "data", "date", "occurred_at", "created_at", fundo=0) or row.get("date") or row.get("dia") or row.get("data"))
                chave = f"mov:{prot or (row.get('lawsuit') or {}).get('id') or row.get('lawsuit_id')}|{dia}|{texto[:80]}"
                if chave in vistos:
                    continue
                lid = (row.get("lawsuit") or {}).get("id") if isinstance(row.get("lawsuit"), dict) else row.get("lawsuit_id")
                novos.append((chave, {"protocolo": prot, "lawsuit_id": lid, "dia": dia, "texto": texto,
                                      "servico": _txt(_achar(m, "servico", "service", fundo=0) or _achar(row, "servico", "service"))}))
        pagina += 1
    return novos


def _numero_do_processo(chamar, lid, cache):
    if not lid or not isinstance(lid, int):
        return ""
    if lid not in cache:
        try:
            p = chamar("lawsuits", {"command": "get", "id": lid})
            cache[lid] = re.sub(r"\D", "", str((p or {}).get("number") or ""))
        except Exception:  # noqa: BLE001
            cache[lid] = ""
    return cache[lid]


def _caso_do_protocolo(L, prot):
    return next((c for c in L.estado["casos"].values() if re.sub(r"\D", "", (c.get("inss") or {}).get("protocolo") or "") == prot), None)


def _marcar_exigencia(caso, gid, ciencia, prazo, texto):
    """Depois do aplicar_inss: a exigência do caso fica com a data e o prazo do GerID e com o id dele (sem repetir)."""
    from .administrativo_api import nova_exig, recalc
    its = caso.setdefault("exigencias", [])
    if any(e.get("geridId") == gid for e in its):
        return
    alvo = next((e for e in reversed(its) if e.get("email") and not e.get("geridId") and not e.get("cumpridaEm")
                 and e.get("em", "") >= P._agora()[:10]), None)
    if alvo is None:
        alvo = nova_exig(caso, texto[:4000] or "Exigência do INSS (GerID)", "", "", None, None, email=True)
    alvo["geridId"] = gid
    if texto:
        alvo["texto"] = texto[:4000]
    if ciencia:
        alvo["ciencia"] = ciencia
        if not prazo:
            prazo = (date.fromisoformat(ciencia) + timedelta(days=P.EXIGENCIA_DIAS)).isoformat()
    if prazo:
        alvo["prazo"] = prazo
    recalc(caso)


def sincronizar(u=None, chamar=None) -> dict:
    """Busca no Tramitação as exigências e a situação dos requerimentos do GerID e aplica nos casos."""
    from fastapi import HTTPException
    from . import tramitacao as T
    chamar = chamar or T.chamar
    if not _trava.acquire(blocking=False):
        raise HTTPException(409, "Já há uma busca do GerID em andamento")
    L = P.loja()
    try:
        agora = datetime.now(timezone.utc)
        with L.trava:
            c = dict(cfg(L))
            vistos = set(L.estado.get("gerid_vistos") or [])
        ult = _quando(c.get("ultima"))
        desde = (ult - timedelta(days=2)) if ult else agora - timedelta(days=PRIMEIRA_VEZ_DIAS)
        try:
            exigs = _exigencias(chamar, desde, vistos)
            detalhes, cache = [], {}
            for gid, it in exigs:
                try:
                    det = chamar("inbound_emails", {"command": "get", "gerid_exigencia_id": str(it["gerid_exigencia_id"])}) or {}
                except T.TramErro:
                    det = {}
                texto = _txt(_achar(det, "despacho", "dispatch", "texto", "text", "description", "content", "body")) or _txt(it.get("subject"))
                prot = _protocolo(det, it, texto, it.get("subject")) or _numero_do_processo(chamar, _achar(det, "lawsuit_id") or _achar(it, "lawsuit_id"), cache)
                ciencia = _dia(_achar(det, "data_exigencia", "data_ciencia", "ciencia", "data", "date") or it.get("created_at"))
                prazo = _dia(_achar(det, "prazo_final", "prazo", "data_limite", "due_date", "deadline", "vencimento"))
                detalhes.append((gid, it, {"protocolo": prot, "status": "EXIGÊNCIA", "despacho": texto[:4000],
                                           "servico": _txt(_achar(det, "servico", "service"))[:300], "data": "",
                                           "unidade": _txt(_achar(det, "unidade", "unit"))[:300]}, ciencia, prazo))
            movs = _movimentos(chamar, desde.astimezone(P.FUSO).date().isoformat(), agora.astimezone(P.FUSO).date().isoformat(), vistos)
            for _, m in movs:
                if not m["protocolo"]:
                    m["protocolo"] = _numero_do_processo(chamar, m.get("lawsuit_id"), cache)
        except T.TramErro as e:
            with L.trava:
                cfg(L)["ultimoErro"] = f"{P._agora()} – {e}"
                L.gravar()
            raise HTTPException(e.status if e.status in (429, 502, 503) else 502, str(e))

        res = {"exigencias": len(detalhes), "movimentos": len(movs), "atualizados": [], "semCaso": [], "semProtocolo": 0}
        with L.trava:
            novos_vistos = []
            # primeiro a situação dos requerimentos, depois as exigências (que valem mais)
            for chave, m in sorted(movs, key=lambda x: x[1]["dia"]):
                novos_vistos.append(chave)
                if not m["protocolo"]:
                    res["semProtocolo"] += 1
                    continue
                caso = _caso_do_protocolo(L, m["protocolo"])
                if caso and P._status_por_email(m["texto"]) == "Protocolado – em análise" and any(
                        not e.get("cumpridaEm") for e in caso.get("exigencias") or []):
                    continue  # "em análise" não fecha exigência aberta: quem cumpre é a pessoa das exigências
                d = {"protocolo": m["protocolo"], "status": m["texto"].upper()[:300], "despacho": "", "servico": m["servico"][:300],
                     "data": "", "unidade": ""}
                quando = _iso(datetime.fromisoformat(m["dia"] + "T12:00:00+00:00")) if m["dia"] else _iso(agora)
                r = P.aplicar_inss(L, u, [d], "gerid", quando)
                res["atualizados"] += r["atualizados"]
                res["semCaso"] += r["semCaso"]
            for gid, it, d, ciencia, prazo in sorted(detalhes, key=lambda x: str(x[1].get("created_at") or "")):
                novos_vistos.append(gid)
                if not d["protocolo"]:
                    res["semProtocolo"] += 1
                    continue
                quando = _iso(_quando(it.get("created_at")) or agora)
                r = P.aplicar_inss(L, u, [d], "gerid", quando)
                res["atualizados"] += r["atualizados"]
                res["semCaso"] += r["semCaso"]
                for a in r["atualizados"]:
                    caso = L.estado["casos"].get(a["caso"])
                    if caso and caso.get("etapa") == "administrativo":
                        _marcar_exigencia(caso, gid, ciencia, prazo, d["despacho"])
            L.estado["gerid_vistos"] = (list(L.estado.get("gerid_vistos") or []) + novos_vistos)[-5000:]
            g = cfg(L)
            g["ultima"] = _iso(agora)
            g["ultimoErro"] = ""
            g["ultimoResultado"] = {"exigencias": res["exigencias"], "movimentos": res["movimentos"],
                                    "casos": len(res["atualizados"]), "semCaso": len(res["semCaso"]), "semProtocolo": res["semProtocolo"]}
            if detalhes or movs:
                g["jaVeio"] = True
            L.gravar()
            L.registrar(u, "gerid_busca", exigencias=res["exigencias"], movimentos=res["movimentos"], casos=len(res["atualizados"]))
        res["jaVeio"] = bool(cfg(L).get("jaVeio"))
        return res
    finally:
        _trava.release()


def laco_gerid(parar: threading.Event):
    """Busca automática a cada 2 horas, enquanto o Tramitação estiver conectado e a busca automática ligada."""
    from . import tramitacao as T
    while not parar.wait(300):
        try:
            if not T.estado().get("conectado"):
                continue
            L = P.loja()
            with L.trava:
                c = dict(L.estado.get("gerid") or {"auto": True})
            if not c.get("auto", True):
                continue
            ult = _quando(c.get("ultima"))
            if ult and datetime.now(timezone.utc) - ult < timedelta(minutes=INTERVALO_MIN):
                continue
            sincronizar(None)
        except Exception:  # noqa: BLE001 – o erro fica anotado em gerid.ultimoErro e aparece na tela
            pass
