"""Senha do gov.br dos clientes: criptografada no banco, aberta só pelo botão "Mostrar" (com Auditoria)."""
import json, os, stat


def _bruto(env, col, doc_id):
    from app.db import SessionLocal
    from app.models import StoreDoc
    s = SessionLocal()
    try:
        return s.get(StoreDoc, (col, doc_id)).data
    finally:
        s.close()


def test_grava_criptografada_e_mostra_com_auditoria(ca, cb, env):
    assert ca.put("/api/ficha/db/fichas/f1", json={"d": {"nome": "MARIA", "senhaGovbr": "Segredo@123"}, "updatedAt": 1}).status_code == 200
    bruto = _bruto(env, "fichas", "f1")
    assert bruto["d"]["senhaGovbr"].startswith("cripto:v1:")
    assert "Segredo@123" not in json.dumps(bruto)
    # o navegador recebe só o texto embaralhado
    lista = cb.get("/api/ficha/db/fichas").json()["docs"]
    assert "Segredo@123" not in json.dumps(lista)
    # chave fora da pasta do sistema, só o dono lê
    from app import segredos
    p = segredos.caminho_chave()
    assert os.path.exists(p) and stat.S_IMODE(os.stat(p).st_mode) == 0o600
    # Mostrar: todos que veem a ficha podem; fica na Auditoria
    r = cb.post("/api/ficha/segredo/fichas/f1", json={"campo": "senhaGovbr"})
    assert r.status_code == 200 and r.json()["valor"] == "Segredo@123"
    assert r.headers["cache-control"] == "no-store"
    from app.db import SessionLocal
    from app.models import AuditEvent
    s = SessionLocal()
    ev = [e for e in s.query(AuditEvent).all() if e.action == "ficha_govbr_vista"]
    s.close()
    assert len(ev) == 1 and ev[0].user_id == env["b"] and ev[0].meta["cliente"] == "MARIA"
    # salvar de novo com o valor criptografado (ficha sem mexer na senha) mantém a mesma senha
    cb.put("/api/ficha/db/fichas/f1", json={"d": {"nome": "MARIA B", "senhaGovbr": bruto["d"]["senhaGovbr"]}, "updatedAt": 2})
    assert cb.post("/api/ficha/segredo/fichas/f1", json={}).json()["valor"] == "Segredo@123"
    # trocar a senha
    cb.put("/api/ficha/db/fichas/f1", json={"d": {"nome": "MARIA B", "senhaGovbr": "Nova#456"}, "updatedAt": 3})
    assert ca.post("/api/ficha/segredo/fichas/f1", json={}).json()["valor"] == "Nova#456"


def test_mostrar_respeita_permissoes(ca, env):
    assert ca.post("/api/ficha/segredo/fichas/naoexiste", json={}).status_code == 404
    assert ca.post("/api/ficha/segredo/clientes/1", json={}).status_code == 404
    ca.put("/api/ficha/db/fichas/f2", json={"d": {"nome": "JOSE", "senhaGovbr": "x1"}})
    assert ca.post("/api/ficha/segredo/fichas/f2", json={"campo": "nome"}).status_code == 400
    tok = ca.headers.pop("X-CSRF-Token")
    assert ca.post("/api/ficha/segredo/fichas/f2", json={}).status_code == 403   # sem CSRF
    ca.headers["X-CSRF-Token"] = tok


def test_converte_senhas_antigas_e_backup(env):
    from app.db import SessionLocal
    from app.models import StoreDoc
    from app import segredos
    s = SessionLocal()
    s.add(StoreDoc(collection="fichas", doc_id="v1", data={"d": {"nome": "ANA", "senhaGovbr": "antiga1"}}))
    s.add(StoreDoc(collection="lixeira", doc_id="v2", data={"d": {"nome": "BIA", "senhaGovbr": "antiga2"}}))
    s.add(StoreDoc(collection="fichas", doc_id="v3", data={"d": {"nome": "CAIO"}}))
    s.commit()
    assert segredos.converter_existentes(s) == 2
    assert segredos.converter_existentes(s) == 0      # rodar de novo não mexe
    s.close()
    for col, i, senha in (("fichas", "v1", "antiga1"), ("lixeira", "v2", "antiga2")):
        v = _bruto(env, col, i)["d"]["senhaGovbr"]
        assert v.startswith("cripto:v1:") and segredos.decifrar(v) == senha
    assert "senhaGovbr" not in _bruto(env, "fichas", "v3")["d"]


def test_sem_chave_nao_cria_outra_por_cima(ca, env):
    from app import segredos
    ca.put("/api/ficha/db/fichas/f3", json={"d": {"nome": "LUIZ", "senhaGovbr": "abc"}})
    os.remove(segredos.caminho_chave())
    segredos.reset()
    # não grava senha nova em texto aberto nem cria chave que não abriria as antigas
    r = ca.put("/api/ficha/db/fichas/f4", json={"d": {"nome": "RUI", "senhaGovbr": "def"}})
    assert r.status_code == 503 and not os.path.exists(segredos.caminho_chave())
    assert ca.post("/api/ficha/segredo/fichas/f3", json={}).status_code == 503
    # fichas sem senha continuam salvando
    assert ca.put("/api/ficha/db/fichas/f5", json={"d": {"nome": "SEM"}}).status_code == 200
