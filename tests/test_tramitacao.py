"""Consultas ao Tramitação pelo servidor (app/tramitacao.py), contra um servidor MCP simulado."""
import json, threading
from http.server import BaseHTTPRequestHandler, HTTPServer

CHAMADAS = []


class FakeMCP(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        CHAMADAS.append((self.headers.get("X-API-Key"), self.headers.get("Mcp-Session-Id"), body))
        assert self.headers.get("User-Agent", "").startswith("THANOS-Atendimento/")
        if self.headers.get("X-API-Key") != "chave-teste":
            self.send_response(401); self.end_headers(); return
        if body.get("method") == "initialize":
            out = {"jsonrpc": "2.0", "id": body["id"], "result": {"protocolVersion": "2025-06-18", "capabilities": {}}}
            self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Mcp-Session-Id", "s1")
            self.end_headers(); self.wfile.write(json.dumps(out).encode()); return
        if body.get("method") == "notifications/initialized":
            self.send_response(202); self.end_headers(); return
        p = body["params"]
        data = {"items": [{"id": 77}]} if p["name"] == "customer_analytics" else {"tool": p["name"], "args": p["arguments"]}
        out = {"jsonrpc": "2.0", "id": body["id"], "result": {"content": [{"type": "text", "text": json.dumps(data)}]}}
        self.send_response(200); self.send_header("Content-Type", "text/event-stream"); self.end_headers()
        self.wfile.write(("event: message\ndata: " + json.dumps(out) + "\n\n").encode())


def _servidor():
    srv = HTTPServer(("127.0.0.1", 0), FakeMCP)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def _liga(monkeypatch, srv, key="chave-teste"):
    monkeypatch.setenv("TRAMITACAO_API_KEY", key)
    monkeypatch.setenv("TRAMITACAO_MCP_URL", f"http://127.0.0.1:{srv.server_port}/mcp")
    from app.config import get_settings
    get_settings.cache_clear()
    from app import tramitacao
    tramitacao._sessao.update(id=None, estilo=None)


def test_sem_chave_avisa(ca, env):
    r = ca.post("/api/ficha/tramitacao/customers", json={"command": "get", "id": 1})
    assert r.status_code == 503 and "TRAMITACAO_API_KEY" in r.json()["detail"]


def test_consulta_e_bloqueios(ca, env, monkeypatch):
    srv = _servidor()
    try:
        _liga(monkeypatch, srv)
        r = ca.post("/api/ficha/tramitacao/customer_analytics", json={"filters": [{"field": "cpf_cnpj", "op": "eq", "value": "1"}]})
        assert r.status_code == 200 and r.json() == {"items": [{"id": 77}]}
        r = ca.post("/api/ficha/tramitacao/spreadsheets", json={"command": "list", "customer_id": 77, "kind": "analise_atividade_especial"})
        assert r.json()["args"]["customer_id"] == 77
        assert CHAMADAS[-1][1] == "s1"  # reaproveita a sessão MCP
        from app import tramitacao
        assert tramitacao._sessao["estilo"] == "x-api-key"  # descobriu como o Tramitação quer a chave
        # nada que grave
        assert ca.post("/api/ficha/tramitacao/customers", json={"command": "update", "id": 1}).status_code == 400
        assert ca.post("/api/ficha/tramitacao/publications", json={"command": "mark_all_treated"}).status_code == 400
        # chave errada
        _liga(monkeypatch, srv, "errada")
        r = ca.post("/api/ficha/tramitacao/customers", json={"command": "get", "id": 1})
        assert r.status_code == 502 and "chave" in r.json()["detail"]
    finally:
        srv.shutdown()
