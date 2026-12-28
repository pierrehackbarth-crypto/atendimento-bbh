"""Meu Painel novo (17/12): agenda, fichas da joia vermelha, prazos da amarela, Complemento da verde,
passo automático pelo Processo Administrativo e cidade/funções pela tela Usuários."""
import json
from datetime import date, timedelta
from tests.test_prazos import admin, _set  # noqa: F401  (fixture)
from tests.test_painel import _cfg


def _util(d=None):
    d = d or date.today() + timedelta(days=1)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d


def test_agenda(admin, env, cb):
    _cfg(admin, env)
    dia = _util().isoformat()
    at = {"tipo": "atendimento", "data": dia, "hora": "09:00", "cidade": "Indaial", "usuario": env["b"], "cliente": "Cliente Agenda"}
    r = cb.post("/painel/api/agenda", json=at)
    assert r.status_code == 200, r.text
    aid = r.json()["id"]
    # mesmo horário, mesma pessoa: conflito (a não ser que force)
    r = cb.post("/painel/api/agenda", json=at)
    assert r.status_code == 409 and r.json()["detail"].startswith("Conflito")
    assert cb.post("/painel/api/agenda", json={**at, "forcar": True}).status_code == 200
    # fim de semana não; cidade de outro não
    sab = date.today() + timedelta(days=(5 - date.today().weekday()) % 7 or 7)
    assert cb.post("/painel/api/agenda", json={**at, "data": sab.isoformat(), "hora": "10:00"}).status_code == 400
    assert cb.post("/painel/api/agenda", json={**at, "cidade": "Blumenau", "usuario": env["a"], "hora": "11:00"}).status_code == 403
    assert cb.post("/painel/api/agenda", json={"tipo": "tarefa", "data": dia, "cidade": "Indaial", "usuario": env["b"]}).status_code == 400
    assert cb.patch(f"/painel/api/agenda/{aid}", json={**at, "status": "realizado"}).status_code == 200
    ag = {a["id"]: a for a in cb.get("/painel/api/estado").json()["agenda"]}
    assert ag[aid]["status"] == "realizado"
    # atendimento vira caso na Distribuição
    r = cb.post("/painel/api/fichas", json={"agenda": aid, "cliente": "Cliente Agenda", "cidade": "Indaial", "recado": "Primeiro atendimento"})
    assert r.status_code == 200 and r.json()["etapa"] == "distribuicao"
    assert next(a for a in cb.get("/painel/api/estado").json()["agenda"] if a["id"] == aid)["caso"] == r.json()["id"]
    assert cb.delete(f"/painel/api/agenda/{aid}").status_code == 200


def test_ficha_da_joia_vermelha(admin, env, cb):
    _cfg(admin, env)
    f = {"nome": "Rosa Teste", "cpf": "111.222.333-44", "d": {"nome": "Rosa Teste", "cidade": "Indaial", "especieReq": "Auxílio-doença"}, "criadoPor": env["a"]}
    assert admin.put("/api/ficha/db/fichas/fx1", content=json.dumps(f)).status_code == 200
    novas = admin.get("/painel/api/estado").json()["fichasNovas"]
    assert [x["id"] for x in novas] == ["fx1"]
    r = admin.post("/painel/api/fichas", json={"ficha": "fx1"})
    assert r.status_code == 200, r.text
    c = r.json()
    assert c["cliente"] == "Rosa Teste" and c["ficha"] == "fx1" and c["cidade"] == "Indaial"
    assert admin.post("/painel/api/fichas", json={"ficha": "fx1"}).status_code == 400  # não duplica
    assert admin.post("/painel/api/fichas", json={"ficha": "naoexiste"}).status_code == 404
    assert admin.get("/painel/api/estado").json()["fichasNovas"] == []


def test_prazos_judiciais_no_painel(admin, env):
    _cfg(admin, env)
    proc = "5001234-56.2026.4.04.7205"
    admin.put("/prazos/api/config", json={"pessoas": [{"id": "pp1", "nome": "Advogado", "eq": 2}]})
    dia = (date.today() + timedelta(days=3)).isoformat()
    it = {"proc": proc, "cliente": "Cliente P", "cpf": "", "trib": "JFSC", "eq": 2, "st": "pendente", "prov": "Réplica", "resp": "pp1", "dias": 15}
    assert admin.post(f"/prazos/api/dias/{dia}", json={"origem": "importacao", "items": {"z1": it}}).status_code == 200
    cid = admin.post("/painel/api/casos", json={"cliente": "Cliente P", "cidade": "Blumenau", "etapa": "protocolo", "processo": proc}).json()["id"]
    pj = admin.get("/painel/api/estado").json()["prazosJud"]
    assert pj and pj[0]["caso"] == cid and pj[0]["dia"] == dia


def test_complemento_pelo_caso(admin, env, cb):
    _cfg(admin, env)
    cid = admin.post("/painel/api/casos", json={"cliente": "Cliente C", "cidade": "Indaial", "etapa": "prestacao", "resp": env["b"]}).json()["id"]
    assert cb.post(f"/painel/api/casos/{cid}/complemento").status_code == 403  # permissão fechada por padrão
    r = admin.post(f"/painel/api/casos/{cid}/complemento")
    assert r.status_code == 200 and not r.json()["existia"]
    rid = r.json()["id"]
    assert admin.post(f"/painel/api/casos/{cid}/complemento").json() == {"id": rid, "existia": True}
    caso = next(c for c in admin.get("/painel/api/estado").json()["casos"] if c["id"] == cid)
    assert caso["complemento"] == rid


def test_deferido_no_administrativo_vai_para_prestacao(admin, env):
    _cfg(admin, env)
    cid = admin.post("/painel/api/casos", json={"cliente": "Cliente D", "cidade": "Indaial", "etapa": "administrativo", "resp": env["a"]}).json()["id"]
    r = admin.patch(f"/painel/api/casos/{cid}", json={"check": [True] * 5, "status": "Concluído – deferido"})
    assert r.status_code == 200, r.text
    assert r.json()["etapa"] == "prestacao" and r.json()["resp"] is None


def test_config_funcoes_e_escala(admin, env, cb):
    _cfg(admin, env)
    cfg = {"cidades": [{"nome": "Blumenau", "usuarios": [env["a"]]}, {"nome": "Indaial", "usuarios": [env["b"]]}],
           "funcoes": {env["b"]: ["inicial", "inventada"]},
           "escala": [{"usuario": env["a"], "cidade": "Indaial", "dia": 2, "inicio": "08:30", "fim": "12:00", "intervalo": 30},
                      {"usuario": env["a"], "cidade": "Marte", "dia": 2}, {"usuario": env["a"], "cidade": "Indaial", "dia": 6}]}
    r = admin.put("/painel/api/config", json=cfg)
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["funcoes"] == {env["b"]: ["inicial"]} and j["gestores"] == [] and len(j["escala"]) == 1
    assert cb.put("/painel/api/config", json=cfg).status_code == 403


def test_cidade_e_funcoes_pela_tela_usuarios(admin, env, cb):
    _cfg(admin, env)
    r = admin.get("/painel/api/pessoas").json()
    assert r["cidades"] == ["Blumenau", "Indaial"] and r["por"][env["b"]]["cidades"] == ["Indaial"]
    r = admin.patch(f"/painel/api/pessoas/{env['b']}", json={"cidades": ["Blumenau"], "funcoes": ["gestao", "x"]})
    assert r.status_code == 200 and r.json() == {"cidades": ["Blumenau"], "funcoes": ["gestao"]}
    e = cb.get("/painel/api/estado").json()
    assert e["eu"]["cidades"] == ["Blumenau"] and e["eu"]["gestor"] is True
    assert cb.get("/painel/api/pessoas").status_code == 403
    assert cb.patch(f"/painel/api/pessoas/{env['a']}", json={"cidades": []}).status_code == 403
    assert admin.patch("/painel/api/pessoas/naoexiste", json={"cidades": []}).status_code == 404


def test_funcao_prazos_mostra_prazos_do_dia(admin, env):
    """28/12/2026: função "Prazos" (equipe dos prazos) mostra no Meu Painel os prazos que vencem hoje e os atrasados."""
    _cfg(admin, env)
    eu = admin.get("/painel/api/estado").json()["eu"]
    assert admin.get("/painel/api/estado").json()["prazosDia"] is None  # sem a função, nada
    assert ["prazos", "Prazos judiciais"] in admin.get("/painel/api/pessoas").json()["funcoes"]  # a chave fica "prazos": quem já tinha segue marcado
    r = admin.patch(f"/painel/api/pessoas/{eu['id']}", json={"funcoes": ["prazos"]})
    assert r.status_code == 200 and r.json()["funcoes"] == ["prazos"]
    admin.put("/prazos/api/config", json={"pessoas": [{"id": "pp1", "nome": eu["nome"].split()[0] + " Silva", "eq": 2}],
                                          "suspensoes": [{"trib": "TJSC", "de": "2000-01-01", "dias": 10}]})
    hoje = date.today()
    base = {"cpf": "", "trib": "JFSC", "eq": 2, "st": "pendente", "prov": "Réplica", "dias": 15}
    def lanca(d, iid, **kw):
        it = {**base, "proc": "500000%s-00.2026.4.04.7205" % iid[-1], "cliente": "Cliente " + iid, **kw}
        assert admin.post(f"/prazos/api/dias/{d.isoformat()}", json={"origem": "importacao", "items": {iid: it}}).status_code == 200
    lanca(hoje, "h1", resp="pp1")
    lanca(hoje - timedelta(days=3), "a1")
    lanca(hoje, "c1", st="cumprido")
    lanca(hoje + timedelta(days=1), "f1")
    lanca(hoje - timedelta(days=1), "s1", trib="TJSC")  # suspensão do TJSC prorroga: não venceu
    pd = admin.get("/painel/api/estado").json()["prazosDia"]
    por = {x["id"]: x for x in pd["itens"]}
    assert set(por) == {"h1", "a1"}
    assert por["h1"]["dia"] == hoje.isoformat() and por["h1"]["meu"] and por["h1"]["equipe"] == "Equipe Alfa"
    assert not por["a1"]["meu"] and por["a1"]["resp"] == ""
    assert [x["id"] for x in pd["itens"]][0] == "h1"  # os de hoje primeiro
    # os do dia não se repetem em "Seus prazos judiciais" (a tela filtra pelo id)
    pj = admin.get("/painel/api/estado").json()["prazosJud"]
    assert "h1" in {x["id"] for x in pj}
