"""Auditoria na tela Usuários: quem excluiu um prazo, quem trocou a equipe etc. Só o administrador."""
from tests.test_prazos import admin, _importa, DIA, _set  # noqa: F401  (fixture)


def test_auditoria_prazos(admin, env, cb):
    _importa(admin)
    assert admin.post(f"/prazos/api/dias/{DIA}", json={"items": {"p1": {"eq": 1, "eqAuto": False}}}).status_code == 200
    assert admin.post(f"/prazos/api/dias/{DIA}", json={"items": {"p1": None}}).status_code == 200
    r = admin.get("/api/admin/auditoria?modulo=prazos")
    assert r.status_code == 200
    itens = r.json()["itens"]
    txt = [x["txt"] for x in itens]
    assert "Excluiu o prazo (equipe Beta)" in txt
    assert "Trocou a equipe do prazo: Alfa → Beta" in txt
    exc = next(x for x in itens if x["a"] == "exclusao")
    assert exc["quem"] == "Advogado A" and "5001234-56.2024.4.04.7205" in exc["ref"] and "Cliente Teste" in exc["ref"]
    assert admin.get("/api/admin/auditoria?acao=equipe").json()["total"] == 1
    assert admin.get("/api/admin/auditoria?q=cliente teste").json()["total"] >= 2
    # entradas no sistema também aparecem
    assert admin.get("/api/admin/auditoria?modulo=acesso").json()["total"] >= 1
    # só o administrador
    assert cb.get("/api/admin/auditoria").status_code == 403


def test_tela_usuarios_tem_auditoria(admin):
    js = admin.get("/static/usuarios.js").text
    assert "/api/admin/auditoria" in js
    assert "Gravação com IA" not in admin.get("/static/thanos/thanos.js").text
