"""Tramitação Inteligente pelo servidor do escritório (somente leitura).

A ficha chama window.claude.use("mcp").callTool("Tramitação Inteligente", ferramenta, dados); no servidor o
adaptador (static/ficha-shim.js) manda isso para /api/ficha/tramitacao/{ferramenta}, e aqui o pedido segue
para o conector MCP do Tramitação com a chave de API do escritório, guardada só no .env do servidor
(TRAMITACAO_API_KEY). Só consultas: buscar cliente, ver cadastro, processos e planilhas.
"""
import json
import threading
import urllib.error
import urllib.request

from .config import get_settings

# ferramentas e comandos liberados (nada que grave, marque como tratado ou crie atividades)
PERMITIDO = {
    "customer_analytics": None,          # busca de clientes por filtro (CPF)
    "customers": {"get"},
    "lawsuits": {"list", "get"},
    "spreadsheets": {"list", "get"},
}
TIMEOUT = 25
# sem um User-Agent próprio o firewall do Tramitação (Cloudflare, erro 1010) recusa o pedido
USER_AGENT = "THANOS-Atendimento/1.0 (servidor do escritorio; Python)"


class TramErro(Exception):
    def __init__(self, status: int, msg: str):
        super().__init__(msg)
        self.status = status


def permitido(tool: str, args: dict) -> bool:
    if tool not in PERMITIDO or not isinstance(args, dict):
        return False
    cmds = PERMITIDO[tool]
    return cmds is None or args.get("command") in cmds


_lock = threading.Lock()
_sessao = {"id": None, "estilo": None}


# formas de enviar a chave; a primeira que o Tramitação aceitar fica guardada
ESTILOS = ("bearer", "token", "x-api-key", "api-key")


def _auth(estilo, key):
    return {"bearer": {"Authorization": f"Bearer {key}"}, "token": {"Authorization": f"Token {key}"},
            "x-api-key": {"X-API-Key": key}, "api-key": {"Api-Key": key}}[estilo]


def _post(url, key, body, sess=None, estilo=None):
    h = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream",
         "MCP-Protocol-Version": "2025-06-18", "User-Agent": USER_AGENT}
    h.update(_auth(estilo or _sessao.get("estilo") or "bearer", key))
    if sess:
        h["Mcp-Session-Id"] = sess
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers=h, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            raw = r.read().decode("utf-8", "replace")
            return r.headers.get("Mcp-Session-Id"), r.headers.get("Content-Type", ""), raw
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise TramErro(401, "O Tramitação recusou a chave de API do servidor (confira TRAMITACAO_API_KEY no .env).")
        if e.code == 404 and sess:
            raise TramErro(404, "sessao")
        if e.code == 429:
            raise TramErro(429, "Muitas consultas seguidas ao Tramitação – aguarde um pouco.")
        raise TramErro(502, f"O Tramitação respondeu com erro {e.code}.")
    except (urllib.error.URLError, TimeoutError, OSError):
        raise TramErro(503, "Não foi possível falar com o Tramitação agora (sem conexão ou fora do ar).")


def _msg(ctype, raw):
    """Resposta JSON-RPC, em JSON puro ou em eventos SSE (data: ...)."""
    if "text/event-stream" in ctype:
        for ln in raw.splitlines():
            if ln.startswith("data:"):
                try:
                    m = json.loads(ln[5:].strip())
                except ValueError:
                    continue
                if isinstance(m, dict) and ("result" in m or "error" in m):
                    return m
        return {}
    try:
        return json.loads(raw) if raw.strip() else {}
    except ValueError:
        return {}


INIT = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
    "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "thanos-atendimento", "version": "1"}}}


def _abrir(url, key):
    ultimo = None
    for estilo in ([_sessao["estilo"]] if _sessao.get("estilo") else ESTILOS):
        try:
            sid, ct, raw = _post(url, key, INIT, estilo=estilo)
        except TramErro as e:
            if e.status == 401:
                ultimo = e
                continue
            raise
        _sessao["estilo"] = estilo
        break
    else:
        _sessao["estilo"] = None
        raise TramErro(502, str(ultimo))
    m = _msg(ct, raw)
    if "error" in m:
        raise TramErro(502, "O Tramitação não aceitou a conexão do servidor.")
    try:
        _post(url, key, {"jsonrpc": "2.0", "method": "notifications/initialized"}, sid)
    except TramErro:
        pass
    return sid


def chamar(tool: str, args: dict):
    s = get_settings()
    key = (s.tramitacao_api_key or "").strip()
    if not key:
        raise TramErro(503, "O Tramitação ainda não está ligado neste servidor: falta a chave de API (TRAMITACAO_API_KEY no .env).")
    url = s.tramitacao_mcp_url
    body = {"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": tool, "arguments": args}}
    for tentativa in (1, 2):
        with _lock:
            if not _sessao["id"]:
                _sessao["id"] = _abrir(url, key) or ""
            sid = _sessao["id"] or None
        try:
            _, ct, raw = _post(url, key, body, sid)
            break
        except TramErro as e:
            if e.status == 401:
                raise TramErro(502, str(e))
            if e.status == 404 and tentativa == 1:  # sessão expirou: abre outra
                with _lock:
                    _sessao["id"] = None
                continue
            raise
    m = _msg(ct, raw)
    if "error" in m:
        raise TramErro(502, "O Tramitação não conseguiu atender a consulta.")
    res = m.get("result") or {}
    if res.get("isError"):
        raise TramErro(502, "O Tramitação não conseguiu atender a consulta.")
    if isinstance(res.get("structuredContent"), dict):
        return res["structuredContent"]
    for c in res.get("content") or []:
        if c.get("type") == "text":
            try:
                return json.loads(c.get("text") or "")
            except ValueError:
                return {"text": c.get("text")}
    return {}
