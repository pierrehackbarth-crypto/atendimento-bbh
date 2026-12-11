"""Diagnóstico da ligação com o Tramitação Inteligente (não mostra tokens).

Uso, na pasta ~/THANOS-Atendimento:  .venv/bin/python tools/testar_tramitacao.py
"""
import os, sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app.config import get_settings  # noqa: E402
from app import tramitacao as t  # noqa: E402

s = get_settings()
print("Conector:", s.tramitacao_mcp_url)
try:
    rm, asm = t._metadados()
    print("Login do Tramitação encontrado:", asm.get("authorization_endpoint"))
    print("Registro de aplicativo:", "sim" if asm.get("registration_endpoint") else "NÃO")
except t.TramErro as e:
    print("Metadados de login: FALHOU –", e)
e = t.estado()
print("Conectado:", "sim" + (f" (por {e['por']} em {e['desde']})" if e.get("por") else "") if e["conectado"] else "não – conecte em Usuários › Tramitação Inteligente")
if e["conectado"]:
    try:
        r = t.chamar("spreadsheets", {"command": "list", "limit": 1})
        print("Consulta de teste: OK" if isinstance(r, dict) else "Consulta de teste: resposta inesperada")
    except t.TramErro as x:
        print("Consulta de teste: FALHOU –", x)
