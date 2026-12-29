"""THANOS – joia AMARELA: conferência das publicações do Tramitação Inteligente com o Controle de Prazos.

O Tramitação recebe as publicações/intimações do escritório pelo feed do CNJ (Diário de Justiça Eletrônico Nacional).
O THANOS busca essas publicações (somente leitura, pelo conector já ligado em Usuários › Conectar Tramitação) e
aponta as que não têm prazo no controle. NÃO substitui a planilha do eproc: é só uma conferência.

Para cada publicação:
  ok ........... o processo tem prazo no controle com data final igual ou posterior à publicação
  sem_prazo .... o processo está no controle, mas só com prazos anteriores à publicação
  fora ......... o processo não aparece em nenhum prazo do controle
Quem conferiu marca a publicação como "conferida" AQUI no THANOS (nada é marcado no Tramitação).

Arquivo: data/prazos/publicacoes.json (dentro de data/, entra no backup diário). Guarda só os dados básicos
(tribunal, órgão, processo, datas e link), sem o texto da intimação.
"""
import json, logging, os, re, threading
from datetime import date, datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from .prazos_api import loja, prazos_user, FUSO, DIA_RX

router = APIRouter(prefix="/prazos/api/publicacoes")
log = logging.getLogger("atendimento")

DIAS_PRIMEIRA = 30        # primeira busca: últimos 30 dias de disponibilização
DIAS_REPASSE = 7          # buscas seguintes: repassa a última semana (publicações que chegam atrasadas no feed)
DIAS_GUARDA = 120         # publicações mais antigas que isso saem do arquivo
MAX_PAGINAS = 80          # 100 por página: até 8.000 publicações por busca
HORAS_AUTO = 6            # busca automática a cada 6 horas, se o Tramitação estiver conectado

_trava = threading.RLock()
_buscando = threading.Lock()


def _arq():
    from .config import get_settings
    return os.path.join(os.path.abspath(get_settings().prazos_dir), "publicacoes.json")


def _ler() -> dict:
    p = _arq()
    if not os.path.exists(p):
        return {"itens": {}, "conferidas": {}}
    try:
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
    except (OSError, ValueError):
        return {"itens": {}, "conferidas": {}}
    d.setdefault("itens", {})
    d.setdefault("conferidas", {})
    return d


def _gravar(d: dict):
    p = _arq()
    os.makedirs(os.path.dirname(p), exist_ok=True)
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False)
    os.replace(tmp, p)


def _agora():
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _hoje() -> str:
    return datetime.now(FUSO).date().isoformat()


def _menos(iso: str, n: int) -> str:
    return (date.fromisoformat(iso) - timedelta(days=n)).isoformat()


def digitos(v) -> str:
    return re.sub(r"\D", "", str(v or ""))


def _dia(v) -> str:
    v = str(v or "")[:10]
    return v if DIA_RX.match(v) else ""


def _resumo(p: dict) -> dict | None:
    """Só o necessário para a conferência (sem o texto da intimação)."""
    if not isinstance(p, dict) or not isinstance(p.get("id"), int):
        return None
    url = str(p.get("url") or p.get("link_tramitacao") or "")
    return {"id": p["id"], "disp": _dia(p.get("disponibilizacao_date")), "inicio": _dia(p.get("inicio_do_prazo_date")),
            "trib": str(p.get("tribunal") or p.get("siglaTribunal") or "")[:20],
            "orgao": str(p.get("orgao") or p.get("nomeOrgao") or "")[:200],
            "proc": str(p.get("numero_processo_com_mascara") or p.get("numero_processo") or "")[:40],
            "url": url if url.startswith("https://") else ""}


# ---------------------------------------------------------------- busca no Tramitação
def sincronizar(quem: str | None = None) -> dict:
    """Busca as publicações novas no Tramitação (somente leitura: command=list) e guarda o resumo."""
    from . import tramitacao as T
    if not _buscando.acquire(blocking=False):
        raise T.TramErro(429, "Já há uma busca de publicações em andamento. Aguarde um pouco.")
    try:
        with _trava:
            d = _ler()
        hoje = _hoje()
        ini = _menos(d["ultimaDisp"], DIAS_REPASSE) if d.get("ultimaDisp") else _menos(hoje, DIAS_PRIMEIRA)
        novos, vistos, cursor = {}, 0, None
        try:
            for _ in range(MAX_PAGINAS):
                args = {"command": "list", "status": "all", "limit": 100, "start_date": ini}
                if cursor:
                    args["cursor"] = cursor
                r = T.chamar("publications", args)
                itens = r.get("items") if isinstance(r, dict) else None
                if not isinstance(itens, list):
                    break
                for p in itens:
                    x = _resumo(p)
                    if x:
                        novos[str(x["id"])] = x
                vistos += len(itens)
                cursor = r.get("nextCursor")
                if not cursor:
                    break
        except T.TramErro as e:
            with _trava:
                d = _ler()
                d["erro"] = {"em": _agora(), "msg": str(e)}
                _gravar(d)
            raise
        with _trava:
            d = _ler()
            d["itens"].update(novos)
            corte = _menos(hoje, DIAS_GUARDA)
            d["itens"] = {k: v for k, v in d["itens"].items() if (v.get("disp") or hoje) >= corte}
            d["conferidas"] = {k: v for k, v in d["conferidas"].items() if k in d["itens"]}
            datas = [v["disp"] for v in d["itens"].values() if v.get("disp")]
            if datas:
                d["ultimaDisp"] = max(datas)
            d.update(ultima=_agora(), ultimaPor=quem or "automática", desde=ini, completa=not cursor)
            d.pop("erro", None)
            _gravar(d)
        return {"lidas": vistos, "novas": len(novos), "desde": ini, "completa": not cursor}
    finally:
        _buscando.release()


def laco_publicacoes(parar: threading.Event):
    """Busca automática a cada HORAS_AUTO horas, enquanto o Tramitação estiver conectado."""
    from . import tramitacao as T
    while not parar.wait(300):
        try:
            if not T.estado()["conectado"]:
                continue
            ult = _ler().get("ultima") or ""
            if ult and datetime.now(timezone.utc) - datetime.fromisoformat(ult.replace("Z", "+00:00")) < timedelta(hours=HORAS_AUTO):
                continue
            sincronizar(None)
        except Exception as e:  # noqa: BLE001 – o erro fica anotado no arquivo e aparece na tela
            log.info("Publicações do Tramitação: busca automática falhou (%s)", e)


# ---------------------------------------------------------------- conferência com o controle
def _indice_prazos() -> dict:
    """dígitos do processo -> lista de (data final, cliente) dos prazos do controle."""
    L = loja()
    idx = {}
    with L.trava:
        for dia, v in (L.estado.get("dias") or {}).items():
            if not isinstance(v, dict) or not DIA_RX.match(dia):
                continue
            for it in (v.get("items") or {}).values():
                if isinstance(it, dict) and it.get("proc"):
                    idx.setdefault(digitos(it["proc"]), []).append((dia, it.get("cliente") or ""))
    return idx


def conferir(itens: list, idx: dict) -> list:
    out = []
    for x in itens:
        prazos = idx.get(digitos(x.get("proc")), [])
        depois = sorted(dp for dp, _ in prazos if dp >= (x.get("disp") or ""))
        sit = "ok" if depois else ("sem_prazo" if prazos else "fora")
        cliente = next((c for _, c in sorted(prazos, reverse=True) if c), "")
        out.append({**x, "situacao": sit, "prazo": depois[0] if depois else (max(p for p, _ in prazos) if prazos else ""),
                    "cliente": cliente[:120]})
    return out


@router.get("")
def listar(de: str | None = None, ate: str | None = None, user=Depends(prazos_user)):
    from . import tramitacao as T
    hoje = _hoje()
    de = de if de and DIA_RX.match(de) else _menos(hoje, 15)
    ate = ate if ate and DIA_RX.match(ate) else hoje
    with _trava:
        d = _ler()
    sel = sorted((v for v in d["itens"].values() if de <= (v.get("disp") or "") <= ate),
                 key=lambda v: (v.get("disp") or "", v["id"]), reverse=True)
    itens = conferir(sel, _indice_prazos())
    conf = d["conferidas"]
    for x in itens:
        c = conf.get(str(x["id"]))
        x["conferida"] = c or None
    cont = {"total": len(itens), "ok": 0, "sem_prazo": 0, "fora": 0, "pendentes": 0}
    for x in itens:
        cont[x["situacao"]] += 1
        if x["situacao"] != "ok" and not x["conferida"]:
            cont["pendentes"] += 1
    return {"conectado": T.estado()["conectado"], "ultima": d.get("ultima"), "ultimaPor": d.get("ultimaPor"),
            "erro": d.get("erro"), "guardadas": len(d["itens"]), "de": de, "ate": ate, "contagem": cont, "itens": itens[:3000]}


@router.post("/buscar")
def buscar(user=Depends(prazos_user)):
    from . import tramitacao as T
    try:
        return sincronizar(user.name)
    except T.TramErro as e:
        raise HTTPException(e.status if e.status in (429, 502, 503) else 502, str(e))


@router.post("/{pid}/conferida")
def marcar(pid: int, body: dict, user=Depends(prazos_user)):
    """Marca (ou desmarca) no THANOS que a publicação já foi conferida. Não mexe no Tramitação."""
    with _trava:
        d = _ler()
        if str(pid) not in d["itens"]:
            raise HTTPException(404, "Publicação não encontrada")
        if body.get("conferida") is False:
            d["conferidas"].pop(str(pid), None)
        else:
            d["conferidas"][str(pid)] = {"por": user.name, "em": _agora(), "nota": str(body.get("nota") or "")[:300]}
        _gravar(d)
        return {"ok": True, "conferida": d["conferidas"].get(str(pid))}
