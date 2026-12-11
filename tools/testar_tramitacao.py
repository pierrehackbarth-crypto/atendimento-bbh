"""Diagnóstico da ligação com o Tramitação Inteligente (não mostra a chave).

Uso, na pasta ~/THANOS-Atendimento:  .venv/bin/python tools/testar_tramitacao.py
Mostra, para cada forma de enviar a chave, o que o Tramitação respondeu. Pode copiar o resultado no chat.
"""
import json, os, sys, urllib.error, urllib.request

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app.config import get_settings  # noqa: E402
from app.tramitacao import ESTILOS, INIT, USER_AGENT, _auth  # noqa: E402

s = get_settings()
key = (s.tramitacao_api_key or "").strip()
print("URL:", s.tramitacao_mcp_url)
print("Chave no .env:", f"sim ({len(key)} caracteres, começa com '{key[:3]}…')" if key else "NÃO")
if not key:
    sys.exit(1)
for estilo in ESTILOS:
    h = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18", "User-Agent": USER_AGENT}
    h.update(_auth(estilo, key))
    req = urllib.request.Request(s.tramitacao_mcp_url, data=json.dumps(INIT).encode(), headers=h, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            print(f"{estilo:10s} -> {r.status} OK")
    except urllib.error.HTTPError as e:
        corpo = e.read(300).decode("utf-8", "replace").replace(key, "***").replace("\n", " ")
        print(f"{estilo:10s} -> {e.code} | WWW-Authenticate: {e.headers.get('WWW-Authenticate', '-')} | {corpo}")
    except Exception as e:  # noqa: BLE001
        print(f"{estilo:10s} -> falhou: {type(e).__name__}")
