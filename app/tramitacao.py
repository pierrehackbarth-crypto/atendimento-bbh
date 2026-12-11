"""Tramitação Inteligente pelo servidor do escritório (somente leitura).

A ficha chama window.claude.use("mcp").callTool("Tramitação Inteligente", ferramenta, dados); no servidor o
adaptador (static/ficha-shim.js) manda isso para /api/ficha/tramitacao/{ferramenta}, e aqui o pedido segue
para o conector MCP do Tramitação.

O conector só aceita o login OAuth do Tramitação (a chave de API não vale ali). Por isso o administrador
clica uma vez em "Conectar Tramitação" (tela Usuários), entra com o usuário dele no Tramitação, e o servidor
guarda os tokens CRIPTOGRAFADOS em data/tramitacao.json e os renova sozinho.
Só consultas: buscar cliente, ver cadastro, processos e planilhas.
"""
import base64
import hashlib
import json
import os
import secrets
import threading
import time
import urllib.error
import urllib.parse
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
NAO_CONECTADO = ("O Tramitação ainda não está conectado neste servidor. O administrador conecta uma vez em "
                 "Usuários › Tramitação Inteligente › Conectar.")


class TramErro(Exception):
    def __init__(self, status: int, msg: str):
        super().__init__(msg)
        self.status = status


def permitido(tool: str, args: dict) -> bool:
    if tool not in PERMITIDO or not isinstance(args, dict):
        return False
    cmds = PERMITIDO[tool]
    return cmds is None or args.get("command") in cmds


# ---------------------------------------------------------------- HTTP

def _http(url, data=None, headers=None, form=False, method=None):
    h = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    h.update(headers or {})
    body = None
    if data is not None:
        if form:
            body = urllib.parse.urlencode(data).encode()
            h["Content-Type"] = "application/x-www-form-urlencoded"
        else:
            body = json.dumps(data).encode()
            h["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=body, headers=h, method=method or ("POST" if body is not None else "GET"))
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            return r.status, dict(r.headers), r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers or {}), e.read(4000).decode("utf-8", "replace")
    except (urllib.error.URLError, TimeoutError, OSError):
        raise TramErro(503, "Não foi possível falar com o Tramitação agora (sem conexão ou fora do ar).")


def _json(txt):
    try:
        return json.loads(txt) if txt.strip() else {}
    except ValueError:
        return {}


# ---------------------------------------------------------------- tokens (criptografados)

_lock = threading.RLock()
_pendentes = {}   # state -> {verifier, redirect, criado}
_sessao = {"id": None}


def _arquivo():
    s = get_settings()
    return os.path.abspath(s.tramitacao_tokens_file)


def _ler():
    p = _arquivo()
    if not os.path.exists(p):
        return {}
    from .storage import _f
    try:
        return json.loads(_f().decrypt(open(p, "rb").read()))
    except Exception:  # noqa: BLE001 – arquivo corrompido ou chave trocada: trata como desconectado
        return {}


def _gravar(d):
    p = _arquivo()
    os.makedirs(os.path.dirname(p), exist_ok=True)
    from .storage import _f
    tmp = p + ".tmp"
    with open(tmp, "wb") as fh:
        fh.write(_f().encrypt(json.dumps(d).encode()))
    os.chmod(tmp, 0o600)
    os.replace(tmp, p)


def estado():
    d = _ler()
    tok = d.get("tokens") or {}
    return {"conectado": bool(tok.get("access_token")), "desde": d.get("conectado_em"), "por": d.get("conectado_por")}


def desconectar():
    with _lock:
        d = _ler()
        d.pop("tokens", None)
        d.pop("conectado_em", None)
        d.pop("conectado_por", None)
        _gravar(d)
        _sessao["id"] = None


# ---------------------------------------------------------------- OAuth (descoberta, registro, PKCE)

def _base(url):
    u = urllib.parse.urlparse(url)
    return f"{u.scheme}://{u.netloc}"


def _metadados():
    mcp = get_settings().tramitacao_mcp_url
    st, _, txt = _http(_base(mcp) + "/.well-known/oauth-protected-resource" + urllib.parse.urlparse(mcp).path)
    rm = _json(txt) if st == 200 else {}
    if not rm:
        st, _, txt = _http(_base(mcp) + "/.well-known/oauth-protected-resource")
        rm = _json(txt) if st == 200 else {}
    emissor = ((rm.get("authorization_servers") or [None])[0]) or _base(mcp)
    asm = {}
    for caminho in ("/.well-known/oauth-authorization-server", "/.well-known/openid-configuration"):
        st, _, txt = _http(emissor.rstrip("/") + caminho)
        if st == 200 and _json(txt).get("authorization_endpoint"):
            asm = _json(txt)
            break
    if not asm:
        raise TramErro(502, "Não encontrei os dados de login do Tramitação (metadados OAuth).")
    return rm, asm


def _cliente(asm, redirect):
    """Registra o THANOS como aplicativo no Tramitação (uma vez por endereço de retorno)."""
    d = _ler()
    c = d.get("cliente") or {}
    if c.get("client_id") and c.get("redirect") == redirect and c.get("emissor") == asm.get("issuer"):
        return c
    reg = asm.get("registration_endpoint")
    if not reg:
        raise TramErro(502, "O Tramitação não permite registrar o THANOS como aplicativo (sem registro dinâmico).")
    st, _, txt = _http(reg, {"client_name": "THANOS – Buss & Hackbarth", "redirect_uris": [redirect],
                             "grant_types": ["authorization_code", "refresh_token"], "response_types": ["code"],
                             "token_endpoint_auth_method": "none"})
    r = _json(txt)
    if st not in (200, 201) or not r.get("client_id"):
        raise TramErro(502, f"O Tramitação recusou o registro do THANOS (erro {st}).")
    c = {"client_id": r["client_id"], "client_secret": r.get("client_secret"), "redirect": redirect,
         "emissor": asm.get("issuer")}
    d["cliente"] = c
    _gravar(d)
    return c


def inicio_login(redirect, quem=None):
    """Devolve o endereço da tela de login do Tramitação para o administrador."""
    rm, asm = _metadados()
    with _lock:
        c = _cliente(asm, redirect)
        verifier = secrets.token_urlsafe(48)
        state = secrets.token_urlsafe(24)
        agora = time.time()
        for k in [k for k, v in _pendentes.items() if agora - v["criado"] > 900]:
            _pendentes.pop(k, None)
        _pendentes[state] = {"verifier": verifier, "redirect": redirect, "criado": agora, "quem": quem or {}}
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    q = {"response_type": "code", "client_id": c["client_id"], "redirect_uri": redirect, "state": state,
         "code_challenge": challenge, "code_challenge_method": "S256",
         "resource": get_settings().tramitacao_mcp_url}
    escopos = rm.get("scopes_supported") or []
    if escopos:
        q["scope"] = " ".join(escopos)
    return asm["authorization_endpoint"] + ("&" if "?" in asm["authorization_endpoint"] else "?") + urllib.parse.urlencode(q)


def _token(asm, c, dados):
    dados = dict(dados, client_id=c["client_id"], resource=get_settings().tramitacao_mcp_url)
    if c.get("client_secret"):
        dados["client_secret"] = c["client_secret"]
    st, _, txt = _http(asm["token_endpoint"], dados, form=True)
    r = _json(txt)
    if st != 200 or not r.get("access_token"):
        return None
    r["expira"] = time.time() + int(r.get("expires_in") or 3600) - 60
    return r


def fim_login(state, code):
    with _lock:
        p = _pendentes.pop(state or "", None)
    if not p or not code or time.time() - p["criado"] > 900:
        raise TramErro(400, "Login do Tramitação expirado ou inválido – clique em Conectar de novo.")
    _, asm = _metadados()
    with _lock:
        d = _ler()
        c = d.get("cliente") or {}
        tok = _token(asm, c, {"grant_type": "authorization_code", "code": code, "redirect_uri": p["redirect"],
                              "code_verifier": p["verifier"]})
        if not tok:
            raise TramErro(502, "O Tramitação não entregou o acesso – tente conectar de novo.")
        d.update(tokens=tok, conectado_em=time.strftime("%Y-%m-%d %H:%M"), conectado_por=p["quem"].get("nome"))
        _gravar(d)
        _sessao["id"] = None
    return p["quem"]


def _acesso(forcar=False):
    with _lock:
        d = _ler()
        tok = d.get("tokens") or {}
        if not tok.get("access_token"):
            raise TramErro(503, NAO_CONECTADO)
        if not forcar and tok.get("expira", 0) > time.time():
            return tok["access_token"]
        if not tok.get("refresh_token"):
            raise TramErro(503, "A conexão com o Tramitação expirou. O administrador precisa conectar de novo em Usuários.")
        _, asm = _metadados()
        novo = _token(asm, d.get("cliente") or {}, {"grant_type": "refresh_token", "refresh_token": tok["refresh_token"]})
        if not novo:
            raise TramErro(503, "A conexão com o Tramitação expirou. O administrador precisa conectar de novo em Usuários.")
        novo.setdefault("refresh_token", tok["refresh_token"])
        d["tokens"] = novo
        _gravar(d)
        _sessao["id"] = None
        return novo["access_token"]


# ---------------------------------------------------------------- MCP

INIT = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
    "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "thanos-atendimento", "version": "1"}}}


def _post(token, body, sess=None):
    h = {"Accept": "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18",
         "Authorization": f"Bearer {token}"}
    if sess:
        h["Mcp-Session-Id"] = sess
    st, hd, raw = _http(get_settings().tramitacao_mcp_url, body, h)
    if st in (401, 403):
        raise TramErro(401, "O Tramitação recusou o acesso do servidor.")
    if st == 404 and sess:
        raise TramErro(404, "sessao")
    if st == 429:
        raise TramErro(429, "Muitas consultas seguidas ao Tramitação – aguarde um pouco.")
    if st >= 400:
        raise TramErro(502, f"O Tramitação respondeu com erro {st}.")
    hd = {k.lower(): v for k, v in hd.items()}
    return hd.get("mcp-session-id"), hd.get("content-type", ""), raw


def _msg(ctype, raw):
    """Resposta JSON-RPC, em JSON puro ou em eventos SSE (data: ...)."""
    if "text/event-stream" in ctype:
        for ln in raw.splitlines():
            if ln.startswith("data:"):
                m = _json(ln[5:].strip())
                if isinstance(m, dict) and ("result" in m or "error" in m):
                    return m
        return {}
    return _json(raw)


def _abrir(token):
    sid, ct, raw = _post(token, INIT)
    if "error" in _msg(ct, raw):
        raise TramErro(502, "O Tramitação não aceitou a conexão do servidor.")
    try:
        _post(token, {"jsonrpc": "2.0", "method": "notifications/initialized"}, sid)
    except TramErro:
        pass
    return sid or ""


def chamar(tool: str, args: dict):
    body = {"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": tool, "arguments": args}}
    forcar, renovou = False, False
    for tentativa in (1, 2, 3):
        token = _acesso(forcar)
        forcar = False
        try:
            with _lock:
                if _sessao["id"] is None:
                    _sessao["id"] = _abrir(token)
                sid = _sessao["id"] or None
            _, ct, raw = _post(token, body, sid)
            break
        except TramErro as e:
            if e.status == 401 and not renovou:   # token vencido antes da hora: renova e tenta de novo
                forcar = renovou = True
                continue
            if e.status == 404 and tentativa < 3:  # sessão MCP expirou: abre outra
                _sessao["id"] = None
                continue
            if e.status == 401:
                raise TramErro(503, "A conexão com o Tramitação expirou. O administrador precisa conectar de novo em Usuários.")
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
            r = _json(c.get("text") or "")
            return r if r else {"text": c.get("text")}
    return {}
