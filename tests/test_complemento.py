"""Financeiro (joia verde) – Complemento Positivo: prestações de contas e honorários no servidor do THANOS."""
import pytest
from fastapi.testclient import TestClient
from tests.conftest import login
from tests.test_financeiro import _set, _cliente

PDF = b"%PDF-1.4\n% teste\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"
REG = {"id": "lx1abc2def", "cliente": "CLIENTE FICTICIO", "processo": "5000000-00.2026.4.04.7205", "tipo": "judicial",
       "honorarios": 3000, "situacao": "parcelado", "parcelas": 3, "valorPago": 1000, "dataPrestacao": "2026-12-01",
       "dataPagamento": "2026-12-10", "forma": "pix", "obs": "teste", "lixo": "<script>",
       "tutela": {"ativo": True, "beneficio": 1518, "pct": 30, "inicio": "2026-10", "fim": "",
                  "meses": {"2026-10": {"pago": True, "valor": 455.4, "data": "2026-10-10", "forma": "pix"}, "x": {}}}}
API = "/financeiro/api/complemento"


@pytest.fixture()
def admin(env):
    _set("a@x.com", role="admin")
    return _cliente("a@x.com", "senha-segura-1")


def test_exige_login_e_fechado_por_padrao(env):
    from app.main import app
    c = TestClient(app)
    r = c.get("/financeiro/complemento/", follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/?next=/financeiro/complemento/"
    assert c.get(API + "/registros").status_code == 401
    b = _cliente("b@x.com", "senha-segura-2")
    assert b.get("/financeiro/complemento/", follow_redirects=False).status_code == 403
    assert b.get(API + "/sessao").json()["semAcesso"] is True
    assert b.get(API + "/registros").status_code == 403


def test_pagina_scripts_locais(admin):
    r = admin.get("/financeiro/complemento/")
    assert r.status_code == 200 and "Complemento Positivo" in r.text
    assert "cdnjs" not in r.text and "jsdelivr" not in r.text and "<script>" not in r.text
    assert "script-src 'self';" in r.headers["content-security-policy"]
    for f in ("complemento.js", "xlsx.full.min.js", "jspdf.umd.min.js", "jspdf.plugin.autotable.min.js"):
        assert admin.get("/financeiro/web/" + f).status_code == 200


def test_grava_le_altera_exclui(admin):
    r = admin.put(f"{API}/registros/{REG['id']}", json=REG)
    assert r.status_code == 200, r.text
    reg = admin.get(API + "/registros").json()["registros"][0]
    assert reg["cliente"] == "CLIENTE FICTICIO" and "lixo" not in reg and reg["parcelas"] == 3
    assert list(reg["tutela"]["meses"]) == ["2026-10"]
    assert admin.put(f"{API}/registros/{REG['id']}", json={**REG, "situacao": "pago"}).status_code == 200
    assert admin.get(API + "/registros").json()["registros"][0]["situacao"] == "pago"
    assert admin.put(f"{API}/registros/{REG['id']}", json={**REG, "cliente": ""}).status_code == 400
    assert admin.put(f"{API}/registros/..%2Fx", json=REG).status_code in (404, 405)
    assert admin.delete(f"{API}/registros/{REG['id']}").json()["ok"] is True
    assert admin.get(API + "/registros").json()["registros"] == []


def test_comprovantes(admin):
    up = admin.post(API + "/anexos", content=PDF, headers={"Content-Type": "application/pdf", "X-Nome-Arquivo": "comprovante%20pix.pdf"})
    assert up.status_code == 200, up.text
    aid = up.json()["id"]
    assert admin.post(API + "/anexos", content=b"<html>", headers={"Content-Type": "text/html"}).status_code == 415
    reg = {**REG, "anexos": [{"id": aid, "nome": "outro.exe", "tipo": "text/html", "tamanho": 1, "data": "2026-12-10"}]}
    assert admin.put(f"{API}/registros/{REG['id']}", json=reg).status_code == 200
    a = admin.get(API + "/registros").json()["registros"][0]["anexos"][0]
    assert a["nome"] == "comprovante pix.pdf" and a["tipo"] == "application/pdf"  # o servidor manda nos dados do arquivo
    f = admin.get(f"{API}/anexos/{aid}")
    assert f.status_code == 200 and f.content == PDF
    assert admin.delete(f"{API}/anexos/{aid}").json()["emUso"] is True
    falso = {**REG, "anexos": [{"id": "0" * 32}]}
    assert admin.put(f"{API}/registros/{REG['id']}", json=falso).status_code == 400
    admin.delete(f"{API}/registros/{REG['id']}")
    assert admin.delete(f"{API}/anexos/{aid}").json()["ok"] is True
    assert admin.get(f"{API}/anexos/{aid}").status_code == 404


def test_importacao_em_lote(admin):
    admin.put(f"{API}/registros/{REG['id']}", json=REG)
    lote = [{**REG}, {**REG, "id": "", "cliente": "OUTRO"}, {**REG, "id": "zz99yy88xx", "anexos": [{"id": "1" * 32}]}]
    r = admin.post(API + "/registros/lote", json={"registros": lote})
    assert r.status_code == 200 and r.json()["importados"] == 3
    regs = admin.get(API + "/registros").json()["registros"]
    assert len(regs) == 4 and all(r["anexos"] == [] for r in regs)


def test_permissoes_por_pessoa(admin, env):
    admin.put(f"{API}/registros/{REG['id']}", json=REG)
    _set("b@x.com", perms={"financeiro_complemento": True})
    b = _cliente("b@x.com", "senha-segura-2")
    assert b.get("/financeiro/complemento/").status_code == 200
    assert b.get(API + "/sessao").json()["usuario"]["perms"] == {"editar": False, "rpv": False, "recibo": False}
    assert len(b.get(API + "/registros").json()["registros"]) == 1
    assert b.put(f"{API}/registros/{REG['id']}", json=REG).status_code == 403
    assert b.post(API + "/anexos", content=PDF, headers={"Content-Type": "application/pdf"}).status_code == 403
    assert b.get("/financeiro/", follow_redirects=False).status_code == 403  # o RPV Bancos continua separado
    _set("b@x.com", perms={"financeiro_complemento": True, "financeiro_complemento_editar": True})
    assert b.put(f"{API}/registros/{REG['id']}", json=REG).status_code == 200


def test_csrf_e_grupo(admin):
    grupos = {p["key"]: p["group"] for p in admin.get("/api/admin/permissions").json()["perms"]}
    assert grupos["financeiro_complemento"] == "Financeiro (joia verde)"
    del admin.headers["X-CSRF-Token"]
    assert admin.put(f"{API}/registros/{REG['id']}", json=REG).status_code == 403


def test_recibo_no_historico(admin, env):
    admin.put(f"{API}/registros/{REG['id']}", json=REG)  # 3.000 parcelado, 1.000 pago
    rec = {"pagador": "CLIENTE FICTICIO", "cpf": "000.000.000-00", "valor": 1000, "data": "2026-12-16", "forma": "pix",
           "referente": "honorários", "cidade": "Blumenau", "somar": True}
    r = admin.post(f"{API}/registros/{REG['id']}/recibos", json=rec)
    assert r.status_code == 200, r.text
    assert r.json()["recibo"]["numero"] == "0001/2026"
    reg = r.json()["registro"]
    assert reg["valorPago"] == 2000 and reg["historico"][0]["porNome"]
    r2 = admin.post(f"{API}/registros/{REG['id']}/recibos", json=rec).json()
    assert r2["recibo"]["numero"] == "0002/2026" and r2["registro"]["situacao"] == "pago"
    # salvar a tela de novo não apaga o histórico
    admin.put(f"{API}/registros/{REG['id']}", json={**REG, "historico": []})
    assert len(admin.get(API + "/registros").json()["registros"][0]["historico"]) == 2
    assert admin.post(f"{API}/registros/naoexiste1/recibos", json=rec).status_code == 404
    assert admin.post(f"{API}/registros/{REG['id']}/recibos", json={**rec, "valor": 0}).status_code == 400
    # só quem o administrador liberar
    _set("b@x.com", perms={"financeiro_complemento": True, "financeiro_complemento_editar": True})
    b = _cliente("b@x.com", "senha-segura-2")
    assert b.post(f"{API}/registros/{REG['id']}/recibos", json=rec).status_code == 403
    _set("b@x.com", perms={"financeiro_complemento": True, "financeiro_complemento_recibo": True})
    assert b.get(API + "/sessao").json()["usuario"]["perms"]["recibo"] is True
    assert b.post(f"{API}/registros/{REG['id']}/recibos", json={**rec, "somar": False}).status_code == 200
