"""Avisos ao cliente pelo WhatsApp (24/12): telefone do cliente, registro "avisado", modelos da gestão."""
from tests.test_prazos import admin, _set  # noqa: F401  (fixture)
from tests.test_administrativo import _helena_lana


def test_aviso_de_pericia_no_administrativo(env, admin, cb):
    (h, la), lana, helena = _helena_lana(env)
    cid = lana.post("/administrativo/api/casos", json={"cliente": "Maria Teste", "cpf": "123.456.789-09", "servico": "BPC/LOAS"}).json()["id"]
    r = lana.post(f"/administrativo/api/casos/{cid}/exigencia", json={"texto": "PERÍCIA MÉDICA", "tipo": "Perícia médica", "prazo": "2099-01-15"})
    assert r.status_code == 200, r.text
    item = r.json()["exigencias"][-1]
    assert item["tipo"] == "Perícia médica"
    # sem telefone em lugar nenhum
    assert helena.get(f"/painel/api/casos/{cid}/telefone").json() == {"telefone": "", "fonte": ""}
    # telefone obrigatório, com DDD
    assert helena.post(f"/painel/api/casos/{cid}/avisos", json={"tipo": "pericia", "item": item["id"], "telefone": "9999"}).status_code == 400
    assert helena.post(f"/painel/api/casos/{cid}/avisos", json={"tipo": "xx", "telefone": "47999998888"}).status_code == 400
    assert helena.post(f"/painel/api/casos/{cid}/avisos", json={"tipo": "pericia", "item": "naoexiste", "telefone": "47999998888"}).status_code == 400
    r = helena.post(f"/painel/api/casos/{cid}/avisos", json={"tipo": "pericia", "item": item["id"], "telefone": "(47) 99999-8888",
                                                             "hora": "09:30", "local": "Agência do INSS de Blumenau"})
    assert r.status_code == 200, r.text
    c = r.json()
    assert c["telefone"] == "(47) 99999-8888" and c["avisos"][-1]["tipo"] == "pericia" and c["avisos"][-1]["u"] == h
    ex = next(e for e in c["exigencias"] if e["id"] == item["id"])
    assert ex["hora"] == "09:30" and ex["local"] == "Agência do INSS de Blumenau"
    assert c["hist"][-1]["a"] == "aviso"
    # quem não tem acesso ao caso não avisa
    _set(env, "b@x.com", perms={"administrativo": False})
    assert cb.post(f"/painel/api/casos/{cid}/avisos", json={"tipo": "livre", "telefone": "47999998888"}).status_code == 403
    # desfazer: só quem marcou ou a gestão
    aid = c["avisos"][-1]["id"]
    assert lana.delete(f"/painel/api/casos/{cid}/avisos/{aid}").status_code == 403
    assert helena.delete(f"/painel/api/casos/{cid}/avisos/{aid}").json()["avisos"] == []
    # telefone guardado no caso volta na busca
    assert helena.get(f"/painel/api/casos/{cid}/telefone").json()["fonte"] == "caso"
    aud = admin.get("/api/admin/auditoria").json()
    itens = aud["itens"] if isinstance(aud, dict) else aud
    assert any("aviso" in str(i) for i in itens)


def test_telefone_vem_da_ficha_pelo_cpf(env, admin):
    from app.db import SessionLocal
    from app.models import StoreDoc
    s = SessionLocal()
    s.add(StoreDoc(collection="fichas", doc_id="f1", data={"nome": "José Silva", "cpf": "529.982.247-25", "d": {"telefone": "(47) 98888-7777"}}))
    s.commit(); s.close()
    admin.put("/painel/api/config", json={"cidades": [{"nome": "Blumenau", "usuarios": [env["a"]]}], "gestores": [env["a"]]})
    cid = admin.post("/painel/api/casos", json={"cliente": "José Silva", "cpf": "52998224725"}).json()["id"]
    assert admin.get(f"/painel/api/casos/{cid}/telefone").json() == {"telefone": "(47) 98888-7777", "fonte": "ficha"}


def test_modelos_so_a_gestao(env, admin, cb):
    admin.put("/painel/api/config", json={"cidades": [{"nome": "Blumenau", "usuarios": [env["a"], env["b"]]}], "gestores": [env["a"]]})
    assert cb.put("/painel/api/avisos/modelos", json={"pericia": "x"}).status_code == 403
    r = admin.put("/painel/api/avisos/modelos", json={"pericia": "Olá {nome}", "inventado": "x"})
    assert r.json() == {"pericia": "Olá {nome}"}
    assert cb.get("/painel/api/estado").json()["avisosModelos"] == {"pericia": "Olá {nome}"}
    # a configuração do painel não apaga os modelos
    admin.put("/painel/api/config", json={"cidades": [{"nome": "Blumenau", "usuarios": [env["a"]]}], "gestores": [env["a"]]})
    assert admin.put("/painel/api/avisos/modelos", json={"pericia": ""}).json() == {}
