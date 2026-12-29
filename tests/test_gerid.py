"""Exigências e situação dos requerimentos do INSS (GerID) trazidas pelo Tramitação para a joia laranja."""
import pytest
from tests.test_prazos import admin, _set  # noqa: F401  (fixture)
from tests.test_administrativo import _helena_lana


@pytest.fixture()
def gerid(monkeypatch):
    """Tramitação simulado com uma exigência do GerID, um e-mail comum e o feed do requerimento."""
    from app import tramitacao
    chamadas, dados = [], {"exig": True}

    def chamar(tool, args):
        chamadas.append((tool, args))
        if tool == "inbound_emails" and args["command"] == "list":
            its = [{"source": "email", "id": "u1", "subject": "gov.br: aviso", "created_at": "2026-12-29T09:00:00-03:00"}]
            if dados["exig"]:
                its.insert(0, {"source": "gerid", "gerid_exigencia_id": "gx-1", "subject": "Exigência – Aposentadoria por idade",
                               "created_at": "2026-12-28T10:00:00-03:00", "customer": {"id": 77, "name": "MARIA TESTE"}})
                its.append({"source": "gerid", "gerid_exigencia_id": "gx-2", "subject": "Exigência",
                            "created_at": "2026-12-27T10:00:00-03:00", "lawsuit_id": 40})
            return {"items": its, "nextCursor": None}
        if tool == "inbound_emails" and args["command"] == "get":
            if args["gerid_exigencia_id"] == "gx-1":
                return {"gerid_exigencia_id": "gx-1", "despacho": "Apresentar CTPS original e PPP da empresa X.",
                        "data_exigencia": "2026-12-28", "lawsuit": {"id": 9, "number": "4992724343984", "kind": "administrativo"}}
            return {"gerid_exigencia_id": "gx-2", "despacho": "Comparecer para biometria."}
        if tool == "lawsuits" and args["command"] == "get":
            return {"id": args["id"], "number": "555666777"}
        if tool == "lawsuits_movements":
            assert args["kind"] == "administrativo" and args["command"] == "feed"
            return {"rows": [{"lawsuit": {"id": 9, "number": "4992724343984"}, "date": "2026-12-28",
                              "movements": [{"origem": "administrativo", "data": "2026-12-28", "situacao": "Em análise"},
                                            {"origem": "judicial", "data": "2026-12-28", "descricao": "Conclusos"}]}],
                    "page": 1, "pages": 1}
        raise AssertionError(tool)
    monkeypatch.setattr(tramitacao, "chamar", chamar)
    monkeypatch.setattr(tramitacao, "estado", lambda: {"conectado": True})
    return chamadas, dados


def test_gerid_traz_exigencia_para_a_helena(env, admin, gerid):
    chamadas, dados = gerid
    (h, la), lana, helena = _helena_lana(env)
    cid = lana.post("/administrativo/api/casos", json={"cliente": "Maria Teste", "cpf": "123.456.789-09", "servico": "Aposentadoria por idade"}).json()["id"]
    assert lana.patch(f"/administrativo/api/casos/{cid}", json={"protocolo": "4992724343984", "status": "Protocolado – em análise"}).status_code == 200
    e = lana.get("/administrativo/api/estado").json()
    assert e["gerid"]["auto"] is True and not e["gerid"].get("ultima")

    r = lana.post("/administrativo/api/gerid/buscar")
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["exigencias"] == 2 and j["movimentos"] == 1 and j["jaVeio"] is True and j["semCaso"] == 1
    # nada foi gravado no Tramitação: só list/get/feed
    assert all(a.get("command") in ("list", "get", "feed") for _, a in chamadas)

    caso = next(c for c in helena.get("/administrativo/api/estado").json()["casos"] if c["id"] == cid)
    assert caso["status"] == "Com exigência" and caso["resp"] == h
    ex = [x for x in caso["exigencias"] if x.get("geridId") == "exig:gx-1"]
    assert len(ex) == 1 and "CTPS" in ex[0]["texto"] and ex[0]["ciencia"] == "2026-12-28" and ex[0]["prazo"] == "2027-01-27"
    assert caso["prazo"] == "2027-01-27"
    # a segunda exigência (só com o id do processo) não tem caso: vai para "sem caso" com o protocolo do processo
    est = admin.get("/administrativo/api/estado").json()
    assert any(x["protocolo"] == "555666777" and x["origem"] == "gerid" for x in est["inssSemCaso"])
    assert est["gerid"]["ultimoResultado"]["exigencias"] == 2

    # buscar de novo não repete nada
    n = len(caso["exigencias"])
    j2 = lana.post("/administrativo/api/gerid/buscar").json()
    assert j2["exigencias"] == 0 and j2["movimentos"] == 0
    caso = next(c for c in helena.get("/administrativo/api/estado").json()["casos"] if c["id"] == cid)
    assert len(caso["exigencias"]) == n


def test_gerid_sem_nada_e_permissoes(env, admin, cb, gerid):
    chamadas, dados = gerid
    dados["exig"] = False
    (h, la), lana, helena = _helena_lana(env)
    # feed com protocolo sem caso: guardado; mas exigência nenhuma
    r = admin.post("/administrativo/api/gerid/buscar").json()
    assert r["exigencias"] == 0 and r["movimentos"] == 1
    # busca automática: só a gestão liga/desliga
    assert lana.put("/administrativo/api/gerid/config", json={"auto": False}).status_code == 403
    assert admin.put("/administrativo/api/gerid/config", json={"auto": False}).json()["auto"] is False
    # sem a permissão do Tramitação, não busca
    _set(env, "lana@x.com", perms={"administrativo": True, "tramitacao": False, "painel": True})
    assert lana.post("/administrativo/api/gerid/buscar").status_code == 403


def test_gerid_nunca_veio(env, admin, monkeypatch):
    """Conta sem sincronização do GerID (como hoje): a busca responde, e a tela mostra o passo a passo."""
    from app import tramitacao
    monkeypatch.setattr(tramitacao, "chamar", lambda tool, args: {"items": [], "rows": [], "pages": 1})
    monkeypatch.setattr(tramitacao, "estado", lambda: {"conectado": True})
    r = admin.post("/administrativo/api/gerid/buscar").json()
    assert r == {"exigencias": 0, "movimentos": 0, "semProtocolo": 0, "jaVeio": False, "casos": 0, "semCaso": 0}
    g = admin.get("/administrativo/api/estado").json()["gerid"]
    assert g["ultima"] and not g.get("jaVeio") and g["ultimoErro"] == ""


def test_leitura_tolerante():
    from app import gerid as G
    assert G._protocolo({}, "Protocolo: 1234.567.890") == "1234567890"
    assert G._protocolo({"requerimento": {"protocolo": "99887766"}}) == "99887766"
    assert G._dia("29/12/2026") == "2026-12-29" and G._dia("2026-12-29T10:00:00-03:00") == "2026-12-29"
