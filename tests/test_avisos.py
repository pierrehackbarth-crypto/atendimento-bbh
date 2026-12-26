"""Sininho: avisa quando OUTRA pessoa mexe no que é seu (prazos da equipe, casos do Meu Painel e do Processo Administrativo)."""
from tests.test_prazos import admin, _set, _importa, DIA, ITEM  # noqa: F401  (fixture)
from tests.test_painel import _cfg


def _avisos(c):
    r = c.get("/api/avisos")
    assert r.status_code == 200, r.text
    return r.json()


def _csrf_prazos(c):
    c.headers["X-CSRF-Token"] = c.get("/prazos/api/sessao").json()["csrf"]


def test_prazo_de_outra_equipe_avisa_a_equipe(admin, env, cb):
    _set(env, "a@x.com", role="advogado", prazos_equipe=1, perms={"prazos_editar_outra": True, "prazos_baixa": True})  # A = Beta
    _set(env, "b@x.com", prazos_equipe=2)  # B = Alfa
    _set(env, "a@x.com", role="admin")
    assert _importa(admin).status_code == 200  # prazo da equipe 2 (Alfa)
    _set(env, "a@x.com", role="advogado")
    r = admin.post(f"/prazos/api/dias/{DIA}", json={"items": {"p1": {"prov": "contestação", "st": "cumprido"}}})
    assert r.status_code == 200, r.text
    d = _avisos(cb)
    assert d["naoLidos"] == 1
    x = d["itens"][0]
    assert x["mod"] == "prazos" and x["deNome"] == "Advogado A" and "Equipe Alfa" in x["txt"]
    assert "providência" in x["txt"] and "cumprido" in x["txt"] and x["link"].startswith("/prazos/?q=5001234")
    assert _avisos(admin)["naoLidos"] == 0  # quem mexeu não recebe aviso
    # marcar como lido e limpar
    assert cb.get("/api/avisos/contagem").json()["naoLidos"] == 1
    assert cb.post("/api/avisos/lidos", json={"ids": [x["id"]]}).json()["marcados"] == 1
    assert cb.get("/api/avisos/contagem").json()["naoLidos"] == 0
    cb.post("/api/avisos/limpar")
    assert _avisos(cb)["itens"] == []


def test_prazo_da_propria_equipe_nao_avisa(admin, env, cb):
    _set(env, "b@x.com", prazos_equipe=2)
    _importa(admin)
    _set(env, "a@x.com", prazos_equipe=2)
    _csrf_prazos(admin)
    assert admin.post(f"/prazos/api/dias/{DIA}", json={"items": {"p1": {"prov": "x"}}}).status_code == 200
    assert _avisos(cb)["naoLidos"] == 0


def test_responsavel_pelo_nome_e_varios_prazos_viram_um_aviso(admin, env, cb):
    _set(env, "b@x.com", prazos_equipe=2)
    _set(env, "a@x.com", prazos_equipe=2)
    assert admin.put("/prazos/api/config", json={"pessoas": [{"id": "pb", "nome": "Advogado B", "eq": 2}]}).status_code == 200
    _importa(admin, {f"p{i}": dict(ITEM, proc=f"500000{i}-00.2024.4.04.7205") for i in range(5)})
    # mesma equipe, mas B é a responsável escolhida: avisa
    assert admin.post(f"/prazos/api/dias/{DIA}", json={"items": {"p0": {"resp": "pb", "respAuto": False}}}).status_code == 200
    x = _avisos(cb)["itens"][0]
    assert "responsável" in x["txt"] and "Advogado B" in x["txt"]
    # outra equipe mexe em 4 prazos de uma vez: um aviso só
    _set(env, "a@x.com", prazos_equipe=1)
    r = admin.post(f"/prazos/api/dias/{DIA}", json={"items": {f"p{i}": {"obs": "revisar"} for i in range(1, 5)}})
    assert r.status_code == 200
    d = _avisos(cb)
    assert d["naoLidos"] == 2 and d["itens"][0]["txt"] == "Advogado alterou 4 prazos da Equipe Alfa."


def test_casos_do_painel(admin, env, cb):
    _cfg(admin, env)
    r = admin.post("/painel/api/casos", json={"cliente": "Maria Teste", "cidade": "Indaial", "servico": "BPC/LOAS", "etapa": "administrativo",
                                             "resp": env["b"], "recado": "Conferir laudo"})
    cid = r.json()["id"]
    x = _avisos(cb)["itens"][0]
    assert "passou para você o caso Maria Teste" in x["txt"] and "Conferir laudo" in x["txt"] and x["link"] == "/painel/?caso=" + cid
    assert x["mod"] == "painel"
    # gestora altera o caso que está com B
    assert admin.patch(f"/painel/api/casos/{cid}", json={"obs": "ligar para a filha", "status": "Faltam documentos"}).status_code == 200
    x = _avisos(cb)["itens"][0]
    assert "alterou o caso Maria Teste" in x["txt"] and "Faltam documentos" in x["txt"] and "observações" in x["txt"]
    # B mexe no próprio caso: ninguém é avisado (A não está com o caso)
    n = _avisos(admin)["naoLidos"]
    assert cb.patch(f"/painel/api/casos/{cid}", json={"obs": "liguei"}).status_code == 200
    assert _avisos(admin)["naoLidos"] == n and _avisos(cb)["naoLidos"] == 2
    # pedido para a cidade de A (Blumenau) avisa A; atendido avisa B
    p = cb.post(f"/painel/api/casos/{cid}/pedidos", json={"cidade": "Blumenau", "docs": "Comprovante de residência"}).json()
    assert "pediu à cidade Blumenau" in _avisos(admin)["itens"][0]["txt"]
    admin.patch(f"/painel/api/pedidos/{p['id']}", json={"acao": "atendido", "resposta": "Escaneado"})
    assert "atendeu o pedido" in _avisos(cb)["itens"][0]["txt"]
    # gestora tira o caso de B
    admin.post(f"/painel/api/casos/{cid}/encaminhar", json={"etapa": "administrativo", "resp": env["a"]})
    assert "que estava com você" in _avisos(cb)["itens"][0]["txt"]


def test_exigencia_no_administrativo(admin, env, cb):
    _cfg(admin, env)
    cid = admin.post("/painel/api/casos", json={"cliente": "João", "etapa": "administrativo", "resp": env["b"]}).json()["id"]
    r = admin.post(f"/administrativo/api/casos/{cid}/exigencia", json={"texto": "Apresentar CTPS", "ciencia": "2026-12-01"})
    assert r.status_code == 200, r.text
    x = _avisos(cb)["itens"][0]
    assert x["mod"] == "administrativo" and "nova exigência" in x["txt"] and "31/12/2026" in x["txt"]
    assert x["link"] == "/administrativo/?caso=" + cid


def test_sininho_em_todas_as_telas(admin):
    for p in ("/", "/prazos/", "/painel/", "/administrativo/", "/financeiro/", "/peticoes/", "/usuarios", "/ficha/"):
        r = admin.get(p)
        assert r.status_code == 200, p
        assert r.text.count("/static/thanos/sininho.js") == 1, p
    assert admin.get("/static/thanos/sininho.js").status_code == 200
    from fastapi.testclient import TestClient
    from app.main import app
    assert TestClient(app).get("/api/avisos").status_code == 401
