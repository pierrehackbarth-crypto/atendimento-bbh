"""Meu Painel (joia roxa): Start, encaminhamento com recado, fila da cidade, e-mails do INSS."""
import email.message
from fastapi.testclient import TestClient
from tests.conftest import login
from tests.test_prazos import admin, _set  # noqa: F401  (fixture)

EMAIL_INSS = """##### Esta é uma mensagem automática. Favor não responder esse e-mail. #####

Prezado(a) Sr(a) PIERRE HACKBARTH,

Informamos que o status do seu requerimento foi alterado, conforme detalhes abaixo:

Protocolo: 4992724343984
Serviço: BENEFÍCIO ASSISTENCIAL À PESSOA COM DEFICIÊNCIA - BPC/LOAS
Data do Protocolo: Optional[16/12/2026]
Unidade responsável: SERVIÇO DE CENTRALIZAÇÃO DA ANÁLISE DE MANUTENÇÃO DE BENEFÍCIOS
Status atual: EXIGÊNCIA


Despacho:
Prezado(a) Senhor(a),

Você deve ter registro de biometria para que o INSS analise o seu pedido.

É possível acompanhar o andamento do seu requerimento ligando para o telefone 135

Atenciosamente,

Instituto Nacional do Seguro Social - INSS
"""


def _cfg(admin, env, cidade_b="Indaial"):
    r = admin.put("/painel/api/config", json={"cidades": [{"nome": "Blumenau", "usuarios": [env["a"]]}, {"nome": cidade_b, "usuarios": [env["b"]]}],
                                             "gestores": [env["a"]]})
    assert r.status_code == 200, r.text


def test_pagina_e_permissao(env, cb):
    from app.main import app
    assert TestClient(app).get("/painel/", follow_redirects=False).status_code == 303
    assert cb.get("/painel/").status_code == 200
    assert cb.get("/painel/api/estado").json()["eu"]["gestor"] is False
    assert "Meu Painel" in cb.get("/static/thanos/thanos.js").text


def test_cidades_padrao_ligam_pelo_primeiro_nome(env):
    from app.db import SessionLocal
    from app import models
    from app.security import hash_password
    s = SessionLocal()
    s.add(models.User(email="bruna@x.com", name="Bruna Souza", password_hash=hash_password("senha-segura-9"), role="assistente"))
    s.add(models.User(email="lana@x.com", name="Lana", password_hash=hash_password("senha-segura-9"), role="assistente"))
    s.commit(); s.close()
    from app.main import app
    c = login(TestClient(app), "bruna@x.com", "senha-segura-9")
    e = c.get("/painel/api/estado").json()
    assert e["eu"]["gestor"] is True and e["eu"]["cidades"] == ["Timbó"]
    blu = next(x for x in e["config"]["cidades"] if x["nome"] == "Blumenau")
    assert len(blu["usuarios"]) == 1 and e["config"]["padrao"]


def test_fluxo_completo(admin, env, cb):
    _cfg(admin, env)
    # só a gestão dá o Start
    assert cb.post("/painel/api/casos", json={"cliente": "X"}).status_code == 403
    r = admin.post("/painel/api/casos", json={"cliente": "Maria Teste", "cidade": "Indaial", "servico": "BPC/LOAS", "etapa": "administrativo",
                                             "resp": env["b"], "recado": "Conferir laudo", "protocolo": "4992724343984"})
    assert r.status_code == 200, r.text
    cid = r.json()["id"]
    e = cb.get("/painel/api/estado").json()
    caso = e["casos"][0]
    assert caso["resp"] == env["b"] and caso["novidade"] and caso["recado"]["txt"] == "Conferir laudo"
    # B muda status e pede documento à cidade de A
    assert cb.patch(f"/painel/api/casos/{cid}", json={"status": "Protocolado – em análise", "faltantes": "PPP", "aguardar": "2027-03-16"}).status_code == 200
    assert cb.patch(f"/painel/api/casos/{cid}", json={"status": "Inventado"}).status_code == 400
    p = cb.post(f"/painel/api/casos/{cid}/pedidos", json={"cidade": "Blumenau", "docs": "Comprovante de residência"})
    assert p.status_code == 200
    pid = p.json()["id"]
    # B não é de Blumenau: não atende
    assert cb.patch(f"/painel/api/pedidos/{pid}", json={"acao": "atendido"}).status_code == 403
    assert admin.patch(f"/painel/api/pedidos/{pid}", json={"acao": "atendido", "resposta": "Escaneado"}).status_code == 200
    # e-mail do INSS colado: exigência com prazo de 30 dias
    r = cb.post("/painel/api/inss/colar", json={"texto": EMAIL_INSS})
    assert r.status_code == 200, r.text
    assert r.json()["atualizados"][0]["status"] == "Com exigência"
    caso = next(c for c in cb.get("/painel/api/estado").json()["casos"] if c["id"] == cid)
    assert caso["inss"]["unidade"].startswith("SERVIÇO DE CENTRALIZAÇÃO") and caso["prazo"] and "biometria" in caso["inss"]["despacho"]
    assert "Atenciosamente" not in caso["inss"]["despacho"]
    # a exigência virou tarefa na agenda de quem está com o caso
    ag = cb.get("/painel/api/estado").json()["agenda"]
    assert any(a["exig"] and a["caso"] == cid and a["usuario"] == env["b"] for a in ag)
    # indeferido: sem o checklist completo não avança
    r = cb.patch(f"/painel/api/casos/{cid}", json={"status": "Concluído – indeferido"})
    assert r.status_code == 400 and r.json()["detail"].startswith("Checklist")
    # checklist completo: passo automático para a Petição inicial, na fila da gestão
    r = cb.patch(f"/painel/api/casos/{cid}", json={"check": [True] * 5, "status": "Concluído – indeferido"})
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["autoMovido"] == "Petição inicial" and j["etapa"] == "inicial" and j["resp"] is None and j["prazo"] == ""
    # B não tem mais o caso
    assert cb.patch(f"/painel/api/casos/{cid}", json={"obs": "x"}).status_code == 403
    # gestora distribui para B; B encaminha sem checklist: barrado; a gestão pode forçar
    assert admin.post(f"/painel/api/casos/{cid}/encaminhar", json={"etapa": "inicial", "resp": env["b"]}).json()["resp"] == env["b"]
    assert cb.post(f"/painel/api/casos/{cid}/encaminhar", json={"etapa": "correcao"}).status_code == 400
    assert cb.patch(f"/painel/api/casos/{cid}", json={"check": [True] * 6}).status_code == 200
    r = cb.post(f"/painel/api/casos/{cid}/encaminhar", json={"etapa": "correcao", "recado": "Inicial pronta", "resp": env["a"]})
    assert r.status_code == 200 and r.json()["resp"] is None and r.json()["etapa"] == "correcao"  # não gestor: sempre para a fila da gestão
    r = admin.post(f"/painel/api/casos/{cid}/encaminhar", json={"etapa": "protocolo", "resp": env["a"], "forcar": True})
    assert r.status_code == 200 and r.json()["resp"] == env["a"] and r.json()["desde"]


def test_email_sem_caso_e_ligar(admin, env):
    _cfg(admin, env)
    r = admin.post("/painel/api/inss/colar", json={"texto": EMAIL_INSS})
    assert r.json()["semCaso"]
    e = admin.get("/painel/api/estado").json()
    item = e["inssSemCaso"][0]
    cid = admin.post("/painel/api/casos", json={"cliente": "João"}).json()["id"]
    assert admin.post("/painel/api/inss/ligar", json={"id": item["id"], "caso": cid}).status_code == 200
    e = admin.get("/painel/api/estado").json()
    assert not e["inssSemCaso"] and e["casos"][0]["inss"]["protocolo"] == "4992724343984"
    assert admin.post("/painel/api/inss/colar", json={"texto": "nada aqui"}).status_code == 400


def test_caixa_de_email(admin, env, monkeypatch, cb):
    from app import painel_api
    msg = email.message.EmailMessage()
    msg["Message-ID"] = "<m1@inss>"; msg["Date"] = "Wed, 16 Dec 2026 10:00:00 -0300"
    msg["From"] = "INSS <naoresponda@inss.gov.br>"
    msg["Authentication-Results"] = "mx.google.com; dkim=pass header.i=@inss.gov.br; spf=pass; dmarc=pass (p=REJECT) header.from=inss.gov.br"
    msg.set_content(EMAIL_INSS)

    class Falso:
        def __init__(self, *a, **k): pass
        def login(self, u, s): assert s == "abcdabcdabcdabcd"
        def select(self, *a, **k): return "OK", [b"1"]
        def search(self, *a): return "OK", [b"1"]
        def fetch(self, i, q): assert "PEEK" in q; return "OK", [(b"1", msg.as_bytes())]
        def logout(self): pass
    monkeypatch.setattr(painel_api, "IMAP", Falso)
    assert cb.put("/painel/api/email", json={"usuario": "bbhinss@gmail.com", "senha": "x"}).status_code == 403
    assert admin.put("/painel/api/email", json={"usuario": "bbhinss@gmail.com", "senha": "abcd abcd abcd abcd", "auto": True}).status_code == 200
    import os
    assert b"abcd" not in open(os.path.join(os.path.dirname(env["storage"]), "painel", "email.json"), "rb").read()
    cid = admin.post("/painel/api/casos", json={"cliente": "Ana", "protocolo": "4992724343984"}).json()["id"]
    r = admin.post("/painel/api/email/buscar")
    assert r.status_code == 200, r.text
    assert r.json()["atualizados"][0]["caso"] == cid
    # a mesma mensagem não é lida duas vezes
    assert admin.post("/painel/api/email/buscar").json()["mensagens"] == 0
    e = admin.get("/painel/api/estado").json()
    assert e["email"]["vinculada"] and e["email"]["usuario"] == "bbhinss@gmail.com" and "senha" not in e["email"]


def test_auditoria_mostra_painel(admin, env):
    admin.post("/painel/api/casos", json={"cliente": "Maria"})
    itens = admin.get("/api/admin/auditoria?modulo=painel").json()["itens"]
    assert itens and itens[0]["txt"] == "Deu o Start em um caso" and itens[0]["ref"] == "Maria"


def test_cadastro_em_lote(admin, env, cb):
    txt = "YASMIN LARISSA PACHECO - yasmin.teste@gmail.com\nThalita Diandra da Silva - thalita.teste@gmail.com\n\nsem email aqui\nAdvogado B - b@x.com\nKamilla Teste - kamilla.t@gmail.com - Bola-azul-27\nFraca - fraca@gmail.com - 123\n"
    assert cb.post("/api/admin/users/lote", json={"texto": txt}).status_code == 403
    r = admin.post("/api/admin/users/lote", json={"texto": txt, "role": "assistente"})
    assert r.status_code == 200, r.text
    j = r.json()
    assert [x["nome"] for x in j["criados"]] == ["Yasmin Larissa Pacheco", "Thalita Diandra da Silva", "Kamilla Teste"]
    assert j["criados"][2]["senha"] == "Bola-azul-27" and j["criados"][0]["senha"].count("-") == 2
    assert {x["motivo"] for x in j["ignorados"]} == {"sem e-mail", "já cadastrado", "A senha precisa ter pelo menos 10 caracteres"}
    from app.protecao import problema_senha
    assert all(problema_senha(x["senha"], x["email"]) is None for x in j["criados"])
    # entra com a senha provisória, troca, e já cai na cidade certa do Meu Painel (Thalita = Talita, Indaial)
    from app.main import app
    c = login(TestClient(app), "thalita.teste@gmail.com", j["criados"][1]["senha"])
    assert c.post("/api/minha-senha", json={"atual": j["criados"][1]["senha"], "nova": "nova-senha-123"}).status_code == 200
    assert c.get("/painel/api/estado").json()["eu"]["cidades"] == ["Indaial"]
    k = login(TestClient(app), "kamilla.t@gmail.com", "Bola-azul-27")
    assert k.get("/painel/api/estado").json()["eu"]["cidades"] == ["Blumenau"]
    assert admin.post("/api/admin/users/lote", json={"texto": txt, "role": "admin"}).status_code == 400


def test_importar_planilha(admin, env, cb):
    _cfg(admin, env)
    linhas = [{"cliente": "Fulano Teste", "servico": "Aposentadoria", "status": "Faltam documentos", "faltantes": "PPPS"},
              {"cliente": "Ciclano Teste", "servico": "BPC/LOAS", "status": "Aguardando data", "aguardar": "2027-02-04"},
              {"cliente": "Beltrana", "servico": "Revisão", "status": "Protocolado – em análise", "protocoloEm": "2026-08-28"},
              {"cliente": "fulano teste", "servico": "aposentadoria"}, {"cliente": ""}]
    assert cb.post("/painel/api/casos/importar", json={"linhas": linhas}).status_code == 403
    r = admin.post("/painel/api/casos/importar", json={"linhas": linhas, "resp": env["b"]})
    assert r.status_code == 200 and r.json() == {"criados": 3, "pulados": 1}
    cs = {c["cliente"]: c for c in cb.get("/painel/api/estado").json()["casos"]}
    assert cs["Fulano Teste"]["faltantes"] == "PPPS" and cs["Ciclano Teste"]["aguardar"] == "2027-02-04" and cs["Beltrana"]["protocoloEm"] == "2026-08-28"
    assert all(c["resp"] == env["b"] for c in cs.values())
    assert admin.post("/painel/api/casos/importar", json={"linhas": linhas}).json()["criados"] == 0


def test_email_inss_falso_e_recusado():
    import email as em
    from app.painel_api import remetente_inss_ok
    def m(frm, aut=None):
        x = em.message.EmailMessage(); x["From"] = frm
        if aut: x["Authentication-Results"] = aut
        return x
    assert remetente_inss_ok(m("INSS <naoresponda@inss.gov.br>", "mx.google.com; dkim=pass header.i=@inss.gov.br; dmarc=pass"))
    assert remetente_inss_ok(m("naoresponda@inss.gov.br"))
    assert not remetente_inss_ok(m("INSS <inss@golpe.com>"))
    assert not remetente_inss_ok(m("INSS <naoresponda@inss.gov.br.golpe.com>"))
    assert not remetente_inss_ok(m("naoresponda@inss.gov.br", "mx.google.com; dkim=none; spf=fail; dmarc=fail (p=REJECT)"))
