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


def test_jurisprudencia_pelo_tramitacao(ca, monkeypatch):
    from app import tramitacao
    chamadas = []

    def chamar(tool, args):
        chamadas.append((tool, args))
        assert tool == "jurisprudence"
        if args["command"] == "search":
            return {"total_results": 12, "page": args["page"], "total_pages": 3,
                    "por_origem": {"TRF4": 10, "TNU": 2, "TJSP": 99},
                    "results": [{"id": "IjE2Ig--abc", "title": "PREVIDENCIÁRIO.", "citacao": "TRF 4ª Região, 6ª Turma, AC 1",
                                 "ementa": 'PREVIDENCIÁRIO. Súmula \\\\\\"20\\\\\\".', "origem": "TRF4", "data_julgamento": "19/08/2015",
                                 "processo_numero": "1", "url": "https://planilha.tramitacaointeligente.com.br/jurisprudencia/x"},
                                {"title": "sem id"}]}
        return {"id": args["id"], "inteiro_teor": "VOTO ...", "inteiro_teor_pdf_url": None, "origem": "TRF4"}
    monkeypatch.setattr(tramitacao, "chamar", chamar)

    r = ca.post("/api/peticoes/jurisprudencia/buscar", json={"query": "auxílio-doença  laudo", "origem": "trf4, TNU", "page": 2, "sort": "recency"})
    assert r.status_code == 200, r.text
    d = r.json()
    assert chamadas[0] == ("jurisprudence", {"command": "search", "query": "auxílio-doença laudo", "page": 2, "origem": "TRF4,TNU", "sort": "recency"})
    assert d["total"] == 12 and d["pagina"] == 2 and d["paginas"] == 3 and d["porOrigem"] == {"TRF4": 10, "TNU": 2}
    assert len(d["resultados"]) == 1 and d["resultados"][0]["ementa"] == 'PREVIDENCIÁRIO. Súmula "20".'
    # sem tribunal = todos os judiciais (o Tramitação decide); tribunal fora da lista é recusado
    assert ca.post("/api/peticoes/jurisprudencia/buscar", json={"query": "benefício assistencial"}).status_code == 200
    assert "origem" not in chamadas[1][1]
    assert ca.post("/api/peticoes/jurisprudencia/buscar", json={"query": "x y z", "origem": "CARF"}).status_code == 400
    assert ca.post("/api/peticoes/jurisprudencia/buscar", json={"query": "ab"}).status_code == 400

    t = ca.post("/api/peticoes/jurisprudencia/inteiro-teor", json={"id": "IjE2Ig--abc"}).json()
    assert t["texto"] == "VOTO ..." and t["pdf"] is None
    assert ca.post("/api/peticoes/jurisprudencia/inteiro-teor", json={"id": "../x"}).status_code == 400


def test_jurisprudencia_sem_tramitacao_e_sem_permissao(ca, env):
    from app import tramitacao
    r = ca.post("/api/peticoes/jurisprudencia/buscar", json={"query": "auxílio-doença laudo"})
    assert r.status_code == 503 and "Conectar" in r.json()["detail"]
    assert tramitacao.estado()["conectado"] is False
    _set("b@x.com", perms={"peticoes": False})
    from app.main import app
    c = login(TestClient(app), "b@x.com", "senha-segura-2")
    assert c.post("/api/peticoes/jurisprudencia/buscar", json={"query": "auxílio-doença laudo"}).status_code == 403
