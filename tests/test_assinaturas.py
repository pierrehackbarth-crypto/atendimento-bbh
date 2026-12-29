"""Assinatura eletrônica do kit da ficha pelo Tramitação (envelope em rascunho, envio com confirmação, acompanhamento)."""
import pytest
from tests.test_prazos import admin, _set  # noqa: F401  (fixture)

ENV = {"id": 501, "name": "FICHA DE ATENDIMENTO – MARIA TESTE", "status": "rascunho", "url": "https://x/assinaturas/501",
       "signers": [{"full_name": "MARIA TESTE", "signer_type": "customer", "signature_type": "assinante", "email": "m@x.com",
                    "signed_all_documents": False, "signature_link": "https://x/assinar/abc"}],
       "documents": [{"name": "1 FICHA DE ATENDIMENTO"}, {"name": "2 CONTRATO DE HONORÁRIOS"}]}


@pytest.fixture()
def tram(monkeypatch):
    from app import tramitacao
    chamadas, estado = [], {"status": "rascunho", "assinou": False}

    def chamar(tool, args):
        chamadas.append((tool, args))
        if tool == "customer_analytics":
            return {"rows": [{"id": 77, "name": "MARIA TESTE"}]} if args["filters"][0]["value"][0] == "12345678909" else {"rows": []}
        if tool == "customers" and args["command"] == "get":
            return {"id": 77, "name": "MARIA TESTE", "email": "m@x.com"}
        if tool == "customers" and args["command"] == "create":
            assert args["cpf_cnpj"] == "111.444.777-35" and args["idempotency_key"] == "thanos-cliente-11144477735"
            return {"id": 88, "name": args["name"]}
        if tool == "blocks":
            assert args["command"] == "create" and args["customer_id"] == 77
            assert "<script" not in args["content_html"] and "onclick" not in args["content_html"]
            return {"id": 1000 + len([c for c in chamadas if c[0] == "blocks"])}
        if tool == "signatures":
            c = args["command"]
            if c == "create":
                assert args["block_id"] == 1001 and args["signers"][0]["customer_id"] == 77 and args["signers"][0]["selfie_required"]
                return dict(ENV)
            if c == "add_documents":
                assert args["id"] == 501 and args["block_id"] == 1002
                return dict(ENV)
            if c == "send":
                assert args["confirm"] is True
                estado["status"] = "aguardando_assinaturas"
                return dict(ENV, status="aguardando_assinaturas")
            if c == "get":
                s = dict(ENV["signers"][0], signed_all_documents=estado["assinou"])
                return dict(ENV, id=args["id"], status=estado["status"], signers=[s])
            if c == "list":
                assert args["customer_id"] == 77
                return {"items": [{"id": 501, "status": "rascunho", "created_at": "2099-12-29T10:00:00-03:00"},
                                  {"id": 200, "status": "finalizado", "created_at": "2020-01-01T10:00:00-03:00"},
                                  {"id": 400, "status": "finalizado", "created_at": "2099-12-01T10:00:00-03:00"},
                                  {"id": 300, "status": "cancelado", "created_at": "2099-12-01T10:00:00-03:00"}]}
        raise AssertionError((tool, args))
    monkeypatch.setattr(tramitacao, "chamar", chamar)
    monkeypatch.setattr(tramitacao, "estado", lambda: {"conectado": True})
    return chamadas, estado


DOCS = [{"titulo": "1 FICHA DE ATENDIMENTO", "html": '<p style="text-align:center" onclick="x()"><b>FICHA</b></p><script>alert(1)</script>'},
        {"titulo": "2 CONTRATO DE HONORÁRIOS", "html": "<p>Contrato</p><table><tr><td>____</td><td>____</td></tr></table>"}]


def test_permissao_fechada_por_padrao(env, ca):
    assert ca.post("/api/assinaturas/cliente/buscar", json={"cpf": "123.456.789-09"}).status_code == 403
    assert ca.get("/api/ficha/me").json()["perms"]["assinatura"] is False


def test_fluxo_completo(env, admin, ca, cb, tram):
    chamadas, estado = tram
    _set(env, "a@x.com", perms={"assinatura": True, "painel": True})
    r = ca.post("/api/assinaturas/cliente/buscar", json={"cpf": "123.456.789-09"})
    assert r.status_code == 200 and r.json()["cliente"]["id"] == 77
    assert ca.post("/api/assinaturas/cliente/buscar", json={"cpf": "111.444.777-35"}).json()["cliente"] is None
    r = ca.post("/api/assinaturas/cliente/cadastrar", json={"cpf": "111.444.777-35", "nome": "JOAO NOVO", "celular": "(47) 99999-0000",
                                                             "nascimento": "1970-01-02"})
    assert r.status_code == 200 and r.json()["cliente"]["id"] == 88
    # cria o envelope em rascunho: nada é enviado ao cliente
    r = ca.post("/api/assinaturas/criar", json={"clienteId": 77, "cliente": "MARIA TESTE", "cpf": "12345678909", "docs": DOCS})
    assert r.status_code == 200, r.text
    reg = r.json()
    assert reg["status"] == "rascunho" and reg["envelope"] == 501 and len(reg["docs"]) == 2
    assert not any(t == "signatures" and a["command"] == "send" for t, a in chamadas)
    html = [a for t, a in chamadas if t == "blocks"][0]["content_html"]
    assert html == '<p style="text-align:center"><b>FICHA</b></p>'
    # enviar exige a confirmação
    assert ca.post(f"/api/assinaturas/{reg['id']}/enviar", json={}).status_code == 400
    # outra pessoa sem a permissão não envia nem vê
    assert cb.post(f"/api/assinaturas/{reg['id']}/enviar", json={"confirmo": True}).status_code == 403
    r = ca.post(f"/api/assinaturas/{reg['id']}/enviar", json={"confirmo": True})
    assert r.status_code == 200 and r.json()["status"] == "aguardando_assinaturas"
    assert r.json()["signatarios"][0]["link"] == "https://x/assinar/abc"
    assert ca.post(f"/api/assinaturas/{reg['id']}/enviar", json={"confirmo": True}).status_code == 400  # não envia duas vezes
    # Meu Painel mostra o envelope aguardando
    p = ca.get("/painel/api/estado").json()["assinaturas"]
    assert [x["id"] for x in p] == [reg["id"]] and p[0]["statusTxt"] == "Aguardando assinatura"
    assert cb.get("/painel/api/estado").json()["assinaturas"] == []
    # o cliente assina: a conferência de fundo marca finalizado e o painel avisa até a pessoa dar ciência
    estado.update(status="finalizado", assinou=True)
    from app import assinaturas_api as AS
    assert AS.conferir_pendentes(forcar=True) == 1
    p = ca.get("/painel/api/estado").json()["assinaturas"]
    assert p[0]["status"] == "finalizado" and p[0]["visto"] is False and p[0]["signatarios"][0]["assinou"]
    assert admin.get("/painel/api/estado").json()["assinaturas"][0]["id"] == reg["id"]  # administrador vê todos
    assert ca.post(f"/api/assinaturas/{reg['id']}/visto").status_code == 200
    assert ca.get("/painel/api/estado").json()["assinaturas"] == []


def test_acompanhar_envelopes_feitos_no_tramitacao(env, ca, tram):
    _set(env, "a@x.com", perms={"assinatura": True})
    r = ca.post("/api/assinaturas/acompanhar", json={"clienteId": 77, "cliente": "MARIA TESTE", "ficha": "f1"})
    assert r.status_code == 200
    ids = sorted(x["envelope"] for x in r.json()["novos"])
    assert ids == [400, 501]  # o cancelado e o muito antigo ficam de fora
    fin = [x for x in r.json()["novos"] if x["envelope"] == 400][0]
    assert fin["visto"] is True  # já estava assinado: não vira aviso no painel
    assert ca.post("/api/assinaturas/acompanhar", json={"clienteId": 77}).json()["novos"] == []  # não duplica
    assert [x["envelope"] for x in ca.get("/api/assinaturas?ficha=f1").json()["envelopes"]] != []
