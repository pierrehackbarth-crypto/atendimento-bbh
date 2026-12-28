"""Módulo azul (Petições Iniciais) dentro do THANOS: mesmo login, permissão por pessoa, rascunhos no servidor."""
from fastapi.testclient import TestClient
from tests.conftest import login


def _set(email, **kw):
    from app.db import SessionLocal
    from app.models import User
    from sqlalchemy import select
    s = SessionLocal()
    u = s.scalar(select(User).where(User.email == email))
    for k, v in kw.items():
        setattr(u, k, v)
    s.commit(); s.close()


def test_pagina_exige_login(env):
    from app.main import app
    c = TestClient(app)
    r = c.get("/peticoes/", follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/?next=/peticoes/"
    assert c.get("/api/peticoes/rascunhos").status_code == 401


def test_pagina_e_arquivos(ca):
    r = ca.get("/peticoes/")
    assert r.status_code == 200 and "Petições Iniciais" in r.text
    csp = r.headers["content-security-policy"]
    assert "script-src 'self'" in csp and "unsafe-inline" not in csp.split("script-src")[1].split(";")[0]
    for f in ("peticoes.js", "modelos.js", "leitor.js", "docx.js", "peticoes.css", "cid10.json", "timbrado.docx"):
        assert ca.get("/peticoes/web/" + f).status_code == 200, f
    assert ca.get("/ficha/vendor/jszip.min.js").status_code == 200
    assert ca.get("/api/me").json()["user"]["perms"]["peticoes"] is True


def test_rascunhos(ca, cb):
    d = {"tipo": "incapacidade", "cliente": {}, "c": {"nome": "CLIENTE FICTICIO"}, "nb": "123.456.789-0"}
    assert ca.put("/api/peticoes/rascunhos/p1abc", json=d).status_code == 200
    l = cb.get("/api/peticoes/rascunhos").json()["rascunhos"]
    assert l[0]["id"] == "p1abc" and l[0]["por"] == "Advogado A"
    assert cb.get("/api/peticoes/rascunhos/p1abc").json()["data"]["nb"] == "123.456.789-0"
    assert ca.put("/api/peticoes/rascunhos/../x", json=d).status_code in (400, 404)
    assert ca.put("/api/peticoes/rascunhos/p1abc", content=b"[1]", headers={"Content-Type": "application/json"}).status_code == 400
    assert cb.delete("/api/peticoes/rascunhos/p1abc").status_code == 200
    assert ca.get("/api/peticoes/rascunhos/p1abc").status_code == 404


def test_csrf_obrigatorio(ca):
    del ca.headers["X-CSRF-Token"]
    assert ca.put("/api/peticoes/rascunhos/p2", json={"tipo": "x"}).status_code == 403


def test_permissao_por_pessoa(env):
    _set("b@x.com", perms={"peticoes": False})
    from app.main import app
    c = login(TestClient(app), "b@x.com", "senha-segura-2")
    assert c.get("/peticoes/", follow_redirects=False).status_code == 403
    assert c.get("/api/peticoes/rascunhos").status_code == 403
    from app.permissions import GRUPO
    assert GRUPO["peticoes"] == "Petições Iniciais (joia azul)"


def test_modelos_montam_todos_os_tipos():
    """Cada tipo de ação (incapacidade, revisão e tributários) monta a peça sem 'undefined' e com os pedidos."""
    import json, shutil, subprocess, pathlib, pytest
    node = shutil.which("node")
    if not node:
        pytest.skip("node não instalado")
    js = pathlib.Path(__file__).resolve().parent.parent / "app/static/peticoes/modelos.js"
    script = """
const M = (require(%s), globalThis.PetModelos);
const out = {};
for (const tipo of Object.keys(M.tipos)) {
  const D = { tipo, c: { nome: "Fulana" }, juizo: "jef", op: { gratuidade: true, jurosMora: true, subsArt32: true, pensoes: true, reducao: true, honContratuais: true },
    pat: [], docs: [], acid: {}, rev: { comps: [] }, mat: {}, avi: {}, irr: {}, fam: [{ nome: "X", parentesco: "Mãe", renda: "900" }], loas: {}, rmi: "1.621,00", advs: ["Jorge Buss"] };
  const txt = M.montar(D, "2026-12-28").map(b => [b.x, ...(b.rows || []).flat()].join(" ")).join("\\n");
  out[tipo] = { undef: /undefined|NaN|\\[object/.test(txt), pedidos: txt.includes("TOTAL PROCEDÊNCIA"), avisos: M.avisos(D, "2026-12-28").length };
}
console.log(JSON.stringify(out));
""" % json.dumps(str(js))
    r = json.loads(subprocess.run([node, "-e", script], capture_output=True, text=True, check=True).stdout)
    assert {"aux_doenca", "incapacidade", "aux_acidente", "concomitantes", "sal_maternidade", "aviso_previo", "irrf", "loas_idoso", "loas_deficiente", "loas_menor"} <= set(r)
    for tipo, v in r.items():
        assert not v["undef"] and v["pedidos"], tipo
