"""Processo Administrativo (joia laranja): requerimentos, exigências com prazo, passagem para a Helena e Tramitação."""
import pytest
from fastapi.testclient import TestClient
from tests.conftest import login
from tests.test_prazos import admin, _set  # noqa: F401  (fixture)
from tests.test_painel import EMAIL_INSS


@pytest.fixture()
def tram(monkeypatch):
    """Tramitação simulado: guarda as chamadas e responde como o conector MCP."""
    from app import tramitacao
    chamadas = []

    def chamar(tool, args):
        chamadas.append((tool, args))
        if tool == "customer_analytics":
            assert args["filters"][0]["value"][0] == "12345678909"
            return {"rows": [{"id": 77, "name": "MARIA TESTE", "cpf_cnpj": "123.456.789-09"}]}
        if tool == "lawsuits" and args["command"] == "list":
            assert args["kind"] == "administrativo" and args["customer_id"] == 77
            return {"items": [{"id": 5, "number": "999", "title": "Outro", "kind": "administrativo"}]}
        if tool == "lawsuits" and args["command"] == "create":
            return {"id": 9, "number": args["number"], "title": args["title"], "der": args.get("der"), "url": "https://x/processos/9"}
        if tool == "lawsuits" and args["command"] == "get":
            return {"id": args["id"], "number": "4992724343984", "status": "ativo", "latest_update_at": "2026-12-16T10:00:00-03:00", "url": "https://x/processos/9"}
        if tool == "inbound_emails":
            return {"items": [{"subject": "gov.br: aviso", "created_at": "2026-12-15T10:00:00-03:00", "source": "email", "from": {"address": "a@gov.br"}}]}
        if tool == "activities":
            assert args["activity_type"] == "Deadline" and args["deadline_counting"] == "dias_corridos" and args["deadline_suspended_in_recess"] is False
            return {"id": 321}
        raise AssertionError(tool)
    monkeypatch.setattr(tramitacao, "chamar", chamar)
    monkeypatch.setattr(tramitacao, "estado", lambda: {"conectado": True})
    return chamadas


def _helena_lana(env):
    from app.db import SessionLocal
    from app import models
    from app.security import hash_password
    s = SessionLocal()
    h = models.User(email="helena@x.com", name="Helena Souza", password_hash=hash_password("senha-segura-9"), role="assistente")
    la = models.User(email="lana@x.com", name="Lana", password_hash=hash_password("senha-segura-9"), role="assistente")
    s.add_all([h, la]); s.commit()
    ids = (h.id, la.id); s.close()
    from app.main import app
    return ids, login(TestClient(app), "lana@x.com", "senha-segura-9"), login(TestClient(app), "helena@x.com", "senha-segura-9")


def test_pagina_permissao_e_padrao(env, cb):
    from app.main import app
    assert TestClient(app).get("/administrativo/", follow_redirects=False).status_code == 303
    assert cb.get("/administrativo/").status_code == 200
    assert "Processo Administrativo" in cb.get("/static/thanos/thanos.js").text
    (h, la), lana, helena = _helena_lana(env)
    e = lana.get("/administrativo/api/estado").json()
    assert e["config"]["requerimentos"] == [la] and e["config"]["exigencias"] == [h] and e["config"]["padrao"]
    assert e["eu"]["gravarTramitacao"] is False  # fechado por padrão
    # quem não faz requerimento nem exigência (e não é gestor) não abre requerimento aqui
    assert cb.post("/administrativo/api/casos", json={"cliente": "X"}).status_code == 403
    _set(env, "b@x.com", perms={"administrativo": False})
    assert cb.get("/administrativo/api/estado").status_code == 403


def test_requerimento_exigencia_e_tramitacao(env, admin, tram):
    (h, la), lana, helena = _helena_lana(env)
    cid = lana.post("/administrativo/api/casos", json={"cliente": "Maria Teste", "cpf": "123.456.789-09", "servico": "BPC/LOAS"}).json()["id"]
    e = lana.get("/administrativo/api/estado").json()
    assert e["casos"][0]["resp"] == la and e["casos"][0]["status"] == "A fazer"
    # o mesmo caso aparece no Meu Painel da Lana
    assert any(c["id"] == cid for c in lana.get("/painel/api/estado").json()["casos"])
    # protocolar exige número
    assert lana.patch(f"/administrativo/api/casos/{cid}", json={"status": "Protocolado – em análise"}).status_code == 400
    r = lana.patch(f"/administrativo/api/casos/{cid}", json={"protocolo": "4992724343984", "status": "Protocolado – em análise"})
    assert r.status_code == 200 and r.json()["protocoloEm"]
    # Tramitação: acha pelo CPF; criar exige a permissão própria
    r = lana.post(f"/administrativo/api/casos/{cid}/tramitacao/buscar")
    assert r.status_code == 200, r.text
    assert r.json()["clientes"][0]["id"] == 77 and r.json()["caso"]["tram"]["cliente"]["id"] == 77
    assert lana.post(f"/administrativo/api/casos/{cid}/tramitacao/criar").status_code == 403
    _set(env, "lana@x.com", perms={"administrativo": True, "administrativo_tramitacao": True, "tramitacao": True, "painel": True})
    r = lana.post(f"/administrativo/api/casos/{cid}/tramitacao/criar")
    assert r.status_code == 200, r.text
    cria = [a for t, a in tram if t == "lawsuits" and a["command"] == "create"][0]
    assert cria["kind"] == "administrativo" and cria["number"] == "4992724343984" and cria["customer_id"] == 77 and cria["der"]
    assert r.json()["tram"]["processo"]["id"] == 9
    assert lana.post(f"/administrativo/api/casos/{cid}/tramitacao/criar").status_code == 400  # não cria duas vezes
    r = lana.post(f"/administrativo/api/casos/{cid}/tramitacao/atualizar")
    assert r.json()["tram"]["emails"][0]["assunto"] == "gov.br: aviso" and r.json()["tram"]["processo"]["status"] == "ativo"
    # e-mail do INSS com exigência: prazo de 30 dias e o caso passa para a Helena
    assert admin.post("/painel/api/inss/colar", json={"texto": EMAIL_INSS}).status_code == 200
    caso = next(c for c in helena.get("/administrativo/api/estado").json()["casos"] if c["id"] == cid)
    assert caso["status"] == "Com exigência" and caso["resp"] == h and caso["prazo"] and "biometria" in caso["exigencias"][-1]["texto"]
    # Helena lança o prazo no Tramitação (precisa da permissão) e cumpre a exigência
    assert helena.post(f"/administrativo/api/casos/{cid}/tramitacao/prazo").status_code == 403
    _set(env, "helena@x.com", perms={"administrativo": True, "administrativo_tramitacao": True, "tramitacao": True, "painel": True})
    r = helena.post(f"/administrativo/api/casos/{cid}/tramitacao/prazo")
    assert r.status_code == 200, r.text
    assert r.json()["exigencias"][-1]["tramAtividade"] == 321
    assert [a for t, a in tram if t == "activities"][0]["lawsuit_id"] == 9
    r = helena.post(f"/administrativo/api/casos/{cid}/exigencia/cumprida", json={"obs": "Biometria feita"})
    assert r.status_code == 200 and r.json()["status"] == "Protocolado – em análise" and r.json()["prazo"] == ""
    # exigência registrada à mão: prazo = ciência + 30
    r = lana.post(f"/administrativo/api/casos/{cid}/exigencia", json={"texto": "Juntar PPP", "ciencia": "2026-12-01"})
    assert r.status_code == 200 and r.json()["prazo"] == "2026-12-31" and r.json()["resp"] == h
    # auditoria mostra as ações do módulo
    aud = admin.get("/api/admin/auditoria").json()
    itens = aud["itens"] if isinstance(aud, dict) else aud
    assert any(i.get("m") == "administrativo" for i in itens)


def test_quem_faz_o_que(env, admin, cb):
    assert cb.put("/administrativo/api/config", json={"requerimentos": [env["b"]], "exigencias": []}).status_code == 403
    r = admin.put("/administrativo/api/config", json={"requerimentos": [env["b"]], "exigencias": [env["a"]]})
    assert r.status_code == 200
    e = cb.get("/administrativo/api/estado").json()
    assert e["config"]["requerimentos"] == [env["b"]] and not e["config"]["padrao"]
    assert cb.post("/administrativo/api/casos", json={"cliente": "Y"}).status_code == 200


def test_importar_planilhas_da_helena(env, admin):
    (h, la), lana, helena = _helena_lana(env)
    exig = [
        {"protocolo": "4119847425020", "cliente": "Cristiano Teste", "cpf": "111.444.777-35", "texto": "CTPS, juntar médicos", "prazo": "2026-12-17"},
        {"protocolo": "4119847425020", "cliente": "Cristiano Teste", "cpf": "111.444.777-35", "texto": "PERICIA MÉDICA", "prazo": "2026-12-18"},
        {"protocolo": "4119847425020", "cliente": "Cristiano Teste", "cpf": "111.444.777-35", "texto": "AVALIAÇÃO SOCIAL", "prazo": "2027-02-19"},
        {"protocolo": "887", "cliente": "Karla Exemplo", "texto": "PPPs", "prazo": "2026-12-17"},
        {"protocolo": "887", "cliente": "Luiz Outro", "texto": "PERÍCIA MÉDICA", "prazo": "2026-12-31"},
    ]
    r = helena.post("/administrativo/api/importar", json={"tipo": "exigencias", "linhas": exig, "resp": h})
    assert r.status_code == 200, r.text
    assert r.json() == {"criados": 3, "atualizados": 2, "pulados": 0}
    # a mesma planilha de novo: nada duplica
    assert helena.post("/administrativo/api/importar", json={"tipo": "exigencias", "linhas": exig, "resp": h}).json()["pulados"] == 5
    e = helena.get("/administrativo/api/estado").json()
    cris = next(c for c in e["casos"] if c["cliente"] == "Cristiano Teste")
    assert [x["tipo"] for x in cris["exigencias"]] == ["Exigência", "Perícia médica", "Avaliação social"]
    assert cris["status"] == "Com exigência" and cris["prazo"] == "2026-12-17" and cris["resp"] == h
    # cumpre a primeira: continua com exigência, prazo passa para a perícia
    it = cris["exigencias"][0]["id"]
    r = helena.post(f"/administrativo/api/casos/{cris['id']}/exigencia/cumprida", json={"item": it, "obs": "Juntado"})
    assert r.json()["status"] == "Com exigência" and r.json()["prazo"] == "2026-12-18"
    # prorrogação: muda o prazo de um item pelo PATCH
    per = r.json()["exigencias"][1]["id"]
    r = helena.patch(f"/administrativo/api/casos/{cris['id']}", json={"itens": [{"id": per, "prazo": "2027-01-10"}]})
    assert r.json()["prazo"] == "2027-01-10"
    # cumpridas (histórico), iniciais e reaberturas
    r = helena.post("/administrativo/api/importar", json={"tipo": "cumpridas", "linhas": [{"protocolo": "924", "cliente": "Nelson", "texto": "AVALIAÇÃO SOCIAL", "em": "2026-09-21"}]})
    assert r.json()["criados"] == 1
    r = lana.post("/administrativo/api/importar", json={"tipo": "iniciais", "resp": la, "linhas": [
        {"cliente": "Denilson Teste", "servico": "Auxílio-acidente", "aguardar": "2099-01-01"},
        {"cliente": "Jorge Teste", "servico": "", "faltantes": "CNIS"}]})
    assert r.json()["criados"] == 2
    r = lana.post("/administrativo/api/importar", json={"tipo": "reaberturas", "resp": None, "linhas": [{"cliente": "Antonio Teste", "servico": "APS tempo LC", "faltantes": "PPP"}]})
    assert r.json()["criados"] == 1
    e = lana.get("/administrativo/api/estado").json()
    por = {c["cliente"]: c for c in e["casos"]}
    assert por["Denilson Teste"]["status"] == "Aguardando data" and por["Jorge Teste"]["status"] == "Faltam documentos"
    assert por["Antonio Teste"]["servico"] == "Reabertura – APS tempo LC" and por["Antonio Teste"]["resp"] is None
    assert e["cumpridas"][0]["objeto"] == "AVALIAÇÃO SOCIAL"
    assert admin.post("/administrativo/api/importar", json={"tipo": "outra", "linhas": []}).status_code == 400


def test_completar_cpf(env, admin, cb):
    """Completar CPFs a partir de outros registros com o mesmo nome (pedido de 28/12/2026)."""
    from app import administrativo_api as A
    assert A.cpf_valido("123.456.789-09") and A.cpf_valido("12345678909")
    assert not A.cpf_valido("111.111.111-11") and not A.cpf_valido("12345678900") and not A.cpf_valido("1234567890")
    assert A.norm_nome("Ademar Schroeder,") == A.norm_nome("ADEMAR SCHRÖEDER") == "ademar schroeder"
    (h, la), lana, helena = _helena_lana(env)
    novo = lambda cli, cpf="": lana.post("/administrativo/api/casos", json={"cliente": cli, "cpf": cpf}).json()["id"]
    alvo = novo("Ademar Schroeder,")          # sem CPF, 1 CPF em outro caso → preenche
    novo("ADEMAR SCHRÖEDER", "123.456.789-09")
    amb = novo("João Duplo")                  # 2 CPFs diferentes → ambíguo
    novo("Joao Duplo", "529.982.247-25")
    novo("JOÃO DUPLO", "111.444.777-35")
    sem = novo("Ninguém Tem")                 # sem fonte
    errado = novo("Maria Errada", "123.456.789-00")  # 11 dígitos com DV errado: nunca é trocado
    novo("Maria Errada", "529.982.247-25")
    pela_cumprida = novo("Carla Cumprida", "123")    # incompleto: completa pelo histórico de exigências cumpridas
    r = lana.post("/administrativo/api/importar", json={"tipo": "cumpridas", "linhas": [{"protocolo": "1", "cliente": "carla cumprida", "cpf": "111.444.777-35", "texto": "x", "em": "2026-12-01"}]})
    assert r.status_code == 200, r.text
    from app import painel_api as P
    antes = P.loja().estado["rev"]
    s = lana.post("/administrativo/api/casos/completar-cpf", json={"simular": True}).json()
    assert P.loja().estado["rev"] == antes  # simulação não grava
    assert {p["id"]: p["fonte"] for p in s["preenchidos"]} == {alvo: "casos", pela_cumprida: "cumpridas"}
    assert [a["casos"] for a in s["ambiguos"]] == [[amb]] and s["ambiguos"][0]["qtdCpfs"] == 2
    assert [x["id"] for x in s["semFonte"]] == [sem]
    for cpf in ("12345678909", "123.456.789-09", "11144477735", "529.982.247-25"):
        assert cpf not in str(s)  # a resposta nunca traz CPF
    # a Helena (exigências) também usa; quem não é do Administrativo nem da gestão, não
    assert helena.post("/administrativo/api/casos/completar-cpf", json={}).status_code == 200
    assert cb.post("/administrativo/api/casos/completar-cpf", json={}).status_code == 403
    r = lana.post("/administrativo/api/casos/completar-cpf", json={"simular": False}).json()
    assert r["simulado"] is False and len(r["preenchidos"]) == 2
    casos = P.loja().estado["casos"]
    assert casos[alvo]["cpf"] == "123.456.789-09" and casos[alvo]["hist"][-1]["a"] == "cpf"
    assert casos[pela_cumprida]["cpf"] == "111.444.777-35" and casos[pela_cumprida]["hist"][-1]["antes"] == "123"
    assert casos[amb]["cpf"] == "" and casos[sem]["cpf"] == "" and casos[errado]["cpf"] == "123.456.789-00"
    # rodar de novo não acha mais nada para preencher
    assert lana.post("/administrativo/api/casos/completar-cpf", json={"simular": True}).json()["preenchidos"] == []
