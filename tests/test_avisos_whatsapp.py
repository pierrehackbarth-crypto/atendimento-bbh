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
    assert helena.get(f"/painel/api/casos/{cid}/telefone").json()["telefone"] == ""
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
    r = admin.get(f"/painel/api/casos/{cid}/telefone").json()
    assert (r["telefone"], r["fonte"]) == ("(47) 98888-7777", "ficha")


def test_modelos_so_a_gestao(env, admin, cb):
    admin.put("/painel/api/config", json={"cidades": [{"nome": "Blumenau", "usuarios": [env["a"], env["b"]]}], "gestores": [env["a"]]})
    assert cb.put("/painel/api/avisos/modelos", json={"pericia": "x"}).status_code == 403
    r = admin.put("/painel/api/avisos/modelos", json={"pericia": "Olá {nome}", "inventado": "x"})
    assert r.json() == {"pericia": "Olá {nome}"}
    assert cb.get("/painel/api/estado").json()["avisosModelos"] == {"pericia": "Olá {nome}"}
    # a configuração do painel não apaga os modelos
    admin.put("/painel/api/config", json={"cidades": [{"nome": "Blumenau", "usuarios": [env["a"]]}], "gestores": [env["a"]]})
    assert admin.put("/painel/api/avisos/modelos", json={"pericia": ""}).json() == {}


def test_extrai_data_da_intimacao():
    from app.painel_avisos import extrair_data
    assert extrair_data("Intimação - AUDIÊNCIA DE INSTRUÇÃO E JULGAMENTO DESIGNADA para 10/03/2099 às 14:30, sala 2") == ("2099-03-10", "14:30")
    assert extrair_data("Prazo de 15 dias em 01/02/2099. Audiência designada: 05/03/2099 9h00") == ("2099-03-05", "09:00")
    assert extrair_data("Audiência designada (data no processo)") == ("", "")
    assert extrair_data("Contrarrazões 10/03/2099") == ("", "")


def test_audiencia_detectada_e_lembretes(env, admin):
    from datetime import date, timedelta
    from app import prazos_api as Z
    Lz = Z.loja()
    dia = date.today().isoformat()
    with Lz.trava:
        Lz.estado["dias"][dia] = {"items": {"it1": {"proc": "50012345620994047205", "cliente": "Fulano de Tal", "cpf": "",
                                                     "evento": "AUDIÊNCIA DE INSTRUÇÃO E JULGAMENTO DESIGNADA para 10/03/2099 às 14:30"},
                                             "it2": {"proc": "50012345620994047206", "cliente": "Outro", "evento": "Contrarrazões"}}}
        Lz.gravar()
    e = admin.get("/painel/api/estado").json()
    det = e["audDetectadas"]
    assert len(det) == 1 and det[0]["data"] == "2099-03-10" and det[0]["hora"] == "14:30" and det[0]["prazoItem"] == "it1"
    assert admin.post("/painel/api/audiencias", json={"cliente": "", "data": "2099-03-10"}).status_code == 400
    r = admin.post("/painel/api/audiencias", json={**det[0], "modalidade": "Videoconferência", "link": "https://meet.example/x"})
    assert r.status_code == 200, r.text
    aud = r.json()
    e = admin.get("/painel/api/estado").json()
    assert e["audDetectadas"] == [] and e["audiencias"][0]["id"] == aud["id"]
    assert admin.post(f"/painel/api/audiencias/{aud['id']}/avisos", json={"momento": "semana", "telefone": "1"}).status_code == 400
    assert admin.post(f"/painel/api/audiencias/{aud['id']}/avisos", json={"momento": "outro", "telefone": "47999990000"}).status_code == 400
    r = admin.post(f"/painel/api/audiencias/{aud['id']}/avisos", json={"momento": "intimacao", "telefone": "(47) 99999-0000"})
    assert r.json()["avisos"][0]["momento"] == "intimacao" and r.json()["telefone"] == "(47) 99999-0000"
    # remarcada: lembretes recomeçam
    r = admin.patch(f"/painel/api/audiencias/{aud['id']}", json={"data": "2099-04-01"})
    assert r.json()["avisos"] == [] and r.json()["remarcadaDe"] == "2099-03-10"
    # cancelada some da lista
    admin.patch(f"/painel/api/audiencias/{aud['id']}", json={"cancelar": True})
    assert admin.get("/painel/api/estado").json()["audiencias"] == []
    # telefone da audiência sem caso: procura ficha pelo CPF (aqui não há)
    assert admin.get(f"/painel/api/audiencias/{aud['id']}/telefone").json()["fonte"] == "audiencia"



def _docs(*docs):
    from app.db import SessionLocal
    from app.models import StoreDoc
    s = SessionLocal()
    for col, did, data in docs:
        s.add(StoreDoc(collection=col, doc_id=did, data=data))
    s.commit(); s.close()


def _tram_tel(monkeypatch, tels):
    from app import tramitacao as T
    chamadas = []
    monkeypatch.setattr(T, "estado", lambda: {"conectado": True})
    def chamar(tool, args):
        chamadas.append(tool)
        if tool == "customer_analytics":
            cpf = args["filters"][0]["value"][0]
            return {"rows": [{"id": 5, "name": "X"}]} if cpf in tels else {"rows": []}
        if tool == "customers":
            return {"id": 5, "phone_mobile_e164": "+5547991112222", "phone_1": "4733334444"}
    monkeypatch.setattr(T, "chamar", chamar)
    return chamadas


def test_telefone_base_de_clientes_e_tramitacao_pelo_cpf(env, admin, monkeypatch):
    # CPFs fictícios válidos
    _docs(("clientes", "111", {"l": [{"c": "111.444.777-35", "n": "Cliente Base", "t": ["(47) 99000-1111", "47 3333-2222"]}]}))
    chamadas = _tram_tel(monkeypatch, {"52998224725"})
    admin.put("/painel/api/config", json={"cidades": [{"nome": "Blumenau", "usuarios": [env["a"]]}], "gestores": [env["a"]]})
    c1 = admin.post("/painel/api/casos", json={"cliente": "Cliente Base", "cpf": "111.444.777-35"}).json()["id"]
    r = admin.get(f"/painel/api/casos/{c1}/telefone").json()
    assert (r["telefone"], r["fonte"]) == ("(47) 99000-1111", "base") and r["outros"][0]["telefone"] == "47 3333-2222"
    assert chamadas == []   # achou no THANOS: nem pergunta ao Tramitação
    c2 = admin.post("/painel/api/casos", json={"cliente": "Cliente Tram", "cpf": "529.982.247-25"}).json()["id"]
    r = admin.get(f"/painel/api/casos/{c2}/telefone").json()
    assert (r["telefone"], r["fonte"]) == ("+5547991112222", "tramitacao")
    # busca em lote grava o que achou pelo CPF do próprio caso
    r = admin.post("/painel/api/avisos/buscar-telefones", json={"casos": [c1, c2]}).json()
    assert r["gravados"] == 2
    casos = {c["id"]: c for c in admin.get("/painel/api/estado").json()["casos"]}
    assert casos[c1]["telefone"] == "(47) 99000-1111" and casos[c2]["telefoneFonte"] == "tramitacao"


def test_telefone_sem_cpf_pelo_nome_e_homonimos(env, admin, monkeypatch):
    _tram_tel(monkeypatch, set())
    _docs(("clientes", "111", {"l": [{"c": "11144477735", "n": "Joana Fictícia", "t": ["47 99000-1111"]}]}),
          ("clientes", "529", {"l": [{"c": "52998224725", "n": "Jose Homonimo", "t": ["47 99000-2222"]}]}),
          ("clientes", "390", {"l": [{"c": "39053344705", "n": "José Homônimo", "t": ["47 99000-3333"]}]}),
          ("nomes", "j", {"l": [["Joana Fictícia", "11144477735", "Blumenau", "1970-01-01"],
                                ["Jose Homonimo", "52998224725", "Indaial", "1960-01-01"],
                                ["José Homônimo", "39053344705", "Timbó", "1980-01-01"]]}))
    admin.put("/painel/api/config", json={"cidades": [{"nome": "Blumenau", "usuarios": [env["a"]]}], "gestores": [env["a"]]})
    c1 = admin.post("/painel/api/casos", json={"cliente": "JOANA FICTICIA"}).json()["id"]
    r = admin.get(f"/painel/api/casos/{c1}/telefone").json()
    assert r["telefone"] == "47 99000-1111" and r["cpf"] == "11144477735" and r["opcoes"] == []
    # achado pelo nome não é gravado sozinho no lote
    assert admin.post("/painel/api/avisos/buscar-telefones", json={"casos": [c1]}).json() == {"gravados": 0, "conferir": 1, "semTelefone": 0}
    c2 = admin.post("/painel/api/casos", json={"cliente": "José Homônimo"}).json()["id"]
    r = admin.get(f"/painel/api/casos/{c2}/telefone").json()
    assert r["telefone"] == "" and len(r["opcoes"]) == 2 and {o["telefone"] for o in r["opcoes"]} == {"47 99000-2222", "47 99000-3333"}
    # a pessoa escolhe: o aviso grava telefone e CPF no caso
    r = admin.post(f"/painel/api/casos/{c2}/avisos", json={"tipo": "livre", "telefone": "47 99000-3333", "cpf": "39053344705"}).json()
    assert r["cpf"] == "390.533.447-05" and r["telefone"] == "47 99000-3333"
