"""Tramitação pelo servidor (app/tramitacao.py): login OAuth do administrador + consultas MCP, contra um Tramitação simulado."""
import base64, hashlib, json, threading, urllib.parse
from http.server import BaseHTTPRequestHandler, HTTPServer

ESTADO = {"verifier_ok": False, "tokens": set(), "chamadas": []}


class FakeTram(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _json(self, code, obj, headers=None):
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(json.dumps(obj).encode())

    def do_GET(self):
        assert self.headers.get("User-Agent", "").startswith("THANOS-Atendimento/")
        base = f"http://127.0.0.1:{self.server.server_port}"
        if self.path == "/.well-known/oauth-protected-resource/mcp":
            return self._json(200, {"resource": base + "/mcp", "authorization_servers": [base]})
        if self.path == "/.well-known/oauth-authorization-server":
            return self._json(200, {"issuer": base, "authorization_endpoint": base + "/authorize",
                                    "token_endpoint": base + "/token", "registration_endpoint": base + "/register"})
        self._json(404, {})

    def do_POST(self):
        assert self.headers.get("User-Agent", "").startswith("THANOS-Atendimento/")
        raw = self.rfile.read(int(self.headers["Content-Length"])).decode()
        if self.path == "/register":
            return self._json(201, {"client_id": "c1"})
        if self.path == "/token":
            f = dict(urllib.parse.parse_qsl(raw))
            if f["grant_type"] == "authorization_code" and f["code"] == "cod":
                ch = base64.urlsafe_b64encode(hashlib.sha256(f["code_verifier"].encode()).digest()).rstrip(b"=").decode()
                ESTADO["verifier_ok"] = ch == ESTADO.get("challenge")
                ESTADO["tokens"].add("at1")
                return self._json(200, {"access_token": "at1", "refresh_token": "rt1", "expires_in": 3600})
            if f["grant_type"] == "refresh_token" and f["refresh_token"] == "rt1":
                ESTADO["tokens"].add("at2")
                return self._json(200, {"access_token": "at2", "expires_in": 3600})
            return self._json(400, {"error": "invalid_grant"})
        body = json.loads(raw)
        tok = (self.headers.get("Authorization") or "")[7:]
        ESTADO["chamadas"].append((tok, self.headers.get("Mcp-Session-Id"), body))
        if tok not in ESTADO["tokens"]:
            return self._json(401, {"error": "invalid_token"})
        if body.get("method") == "initialize":
            return self._json(200, {"jsonrpc": "2.0", "id": body["id"], "result": {}}, {"Mcp-Session-Id": "s1"})
        if body.get("method") == "notifications/initialized":
            self.send_response(202); self.end_headers(); return
        p = body["params"]
        data = {"items": [{"id": 77}]} if p["name"] == "customer_analytics" else {"tool": p["name"], "args": p["arguments"]}
        out = {"jsonrpc": "2.0", "id": body["id"], "result": {"content": [{"type": "text", "text": json.dumps(data)}]}}
        self.send_response(200); self.send_header("Content-Type", "text/event-stream"); self.end_headers()
        self.wfile.write(("event: message\ndata: " + json.dumps(out) + "\n\n").encode())


def _liga(monkeypatch, tmp_path):
    srv = HTTPServer(("127.0.0.1", 0), FakeTram)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    monkeypatch.setenv("TRAMITACAO_MCP_URL", f"http://127.0.0.1:{srv.server_port}/mcp")
    monkeypatch.setenv("TRAMITACAO_TOKENS_FILE", str(tmp_path / "tram.json"))
    from app.config import get_settings
    get_settings.cache_clear()
    from app import tramitacao
    tramitacao._sessao["id"] = None
    return srv


def _admin(env):
    from app.db import SessionLocal
    from app import models
    s = SessionLocal(); u = s.get(models.User, env["a"]); u.role = "admin"; s.commit(); s.close()


def test_sem_conexao_avisa(ca, env, tmp_path, monkeypatch):
    srv = _liga(monkeypatch, tmp_path)
    try:
        r = ca.post("/api/ficha/tramitacao/customers", json={"command": "get", "id": 1})
        assert r.status_code == 503 and "Conectar" in r.json()["detail"]
    finally:
        srv.shutdown()


def test_conectar_e_consultar(ca, cb, env, tmp_path, monkeypatch):
    srv = _liga(monkeypatch, tmp_path)
    try:
        _admin(env)
        assert cb.get("/api/admin/tramitacao/conectar", follow_redirects=False).status_code == 403  # só o administrador
        r = ca.get("/api/admin/tramitacao/conectar", follow_redirects=False)
        assert r.status_code == 303
        q = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(r.headers["location"]).query))
        assert q["client_id"] == "c1" and q["code_challenge_method"] == "S256" and q["redirect_uri"].endswith("/api/admin/tramitacao/retorno")
        ESTADO["challenge"] = q["code_challenge"]
        # o retorno vem do site do Tramitação, sem o cookie (SameSite=strict): vale o state
        from fastapi.testclient import TestClient
        from app.main import app
        anon = TestClient(app)
        assert "inválido" in anon.get("/api/admin/tramitacao/retorno", params={"state": "falso", "code": "cod"}).text
        r = anon.get("/api/admin/tramitacao/retorno", params={"state": q["state"], "code": "cod"})
        assert r.status_code == 200 and "tram=ok" in r.text and ESTADO["verifier_ok"]
        assert anon.get("/api/admin/tramitacao/retorno", params={"state": q["state"], "code": "cod"}).text.count("tram=ok") == 0  # uso único
        assert ca.get("/api/admin/tramitacao").json()["conectado"] is True
        assert b"at1" not in (tmp_path / "tram.json").read_bytes()  # tokens criptografados

        r = cb.post("/api/ficha/tramitacao/customer_analytics", json={"filters": [{"field": "cpf_cnpj", "op": "eq", "value": "1"}]})
        assert r.status_code == 200 and r.json() == {"items": [{"id": 77}]}
        r = cb.post("/api/ficha/tramitacao/spreadsheets", json={"command": "list", "customer_id": 77, "kind": "analise_atividade_especial"})
        assert r.json()["args"]["customer_id"] == 77 and ESTADO["chamadas"][-1][1] == "s1"
        # nada que grave
        assert cb.post("/api/ficha/tramitacao/customers", json={"command": "update", "id": 1}).status_code == 400
        assert cb.post("/api/ficha/tramitacao/publications", json={"command": "mark_all_treated"}).status_code == 400

        # token recusado: renova com o refresh_token e segue
        ESTADO["tokens"].discard("at1")
        r = cb.post("/api/ficha/tramitacao/customers", json={"command": "get", "id": 1})
        assert r.status_code == 200 and ESTADO["chamadas"][-1][0] == "at2"

        assert ca.post("/api/admin/tramitacao/desconectar").status_code == 200
        assert cb.post("/api/ficha/tramitacao/customers", json={"command": "get", "id": 1}).status_code == 503
    finally:
        srv.shutdown()
