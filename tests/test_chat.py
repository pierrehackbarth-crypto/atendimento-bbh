"""Chat interno: conversas particulares, grupos, não lidas, permissões e o botão em todas as telas."""


def _dm(a, b):
    x, y = sorted((a, b))
    return f"dm:{x}:{y}"


def test_conversa_particular_e_nao_lidas(env, ca, cb):
    c = _dm(env["a"], env["b"])
    assert cb.get("/api/chat/resumo").json()["naoLidas"] == 0
    r = ca.post("/api/chat/mensagens", json={"c": c, "texto": "  Bom dia, Bruna! <b>oi</b>  "})
    assert r.status_code == 200, r.text
    assert r.json()["texto"] == "Bom dia, Bruna! <b>oi</b>"
    s = cb.get("/api/chat/resumo").json()
    assert s["naoLidas"] == 1 and s["porConversa"] == {c: 1}
    assert ca.get("/api/chat/resumo").json()["naoLidas"] == 0  # quem escreveu não conta
    lst = cb.get("/api/chat/conversas").json()
    p = [x for x in lst["pessoas"] if x["com"] == env["a"]][0]
    assert p["naoLidas"] == 1 and p["ultima"]["texto"].startswith("Bom dia")
    m = cb.get("/api/chat/mensagens", params={"c": c}).json()
    assert [x["texto"] for x in m["mensagens"]] == ["Bom dia, Bruna! <b>oi</b>"]
    assert m["vistoAte"] > 0  # A já "viu" a própria mensagem
    assert cb.post("/api/chat/lida", json={"c": c, "ate": m["mensagens"][-1]["id"]}).status_code == 200
    assert cb.get("/api/chat/resumo").json()["naoLidas"] == 0
    # ✓✓ para quem enviou
    assert ca.get("/api/chat/mensagens", params={"c": c}).json()["vistoAte"] == m["mensagens"][-1]["id"]
    # novas depois de um id
    ca.post("/api/chat/mensagens", json={"c": c, "texto": "segunda"})
    n = cb.get("/api/chat/mensagens", params={"c": c, "depois": m["mensagens"][-1]["id"]}).json()
    assert [x["texto"] for x in n["mensagens"]] == ["segunda"]


def test_terceiro_nao_le_conversa_dos_outros(env, ca, cb):
    from fastapi.testclient import TestClient
    from app.main import app
    from app.db import SessionLocal
    from app import models
    from app.security import hash_password
    from tests.conftest import login
    s = SessionLocal()
    adm = models.User(email="adm@x.com", name="Admin", password_hash=hash_password("senha-segura-9"), role="admin")
    s.add(adm); s.commit(); s.close()
    cc = login(TestClient(app), "adm@x.com", "senha-segura-9")
    c = _dm(env["a"], env["b"])
    ca.post("/api/chat/mensagens", json={"c": c, "texto": "particular"})
    assert cc.get("/api/chat/mensagens", params={"c": c}).status_code == 403
    assert cc.post("/api/chat/mensagens", json={"c": c, "texto": "x"}).status_code == 403
    assert cc.get("/api/chat/resumo").json()["naoLidas"] == 0
    # ids fora de ordem ou consigo mesmo não valem
    x, y = sorted((env["a"], env["b"]))
    assert ca.get("/api/chat/mensagens", params={"c": f"dm:{y}:{x}"}).status_code == 403
    assert ca.get("/api/chat/mensagens", params={"c": f"dm:{env['a']}:{env['a']}"}).status_code == 403
    # só apaga a própria
    mid = ca.get("/api/chat/mensagens", params={"c": c}).json()["mensagens"][0]["id"]
    assert cb.delete(f"/api/chat/mensagens/{mid}").status_code == 404
    assert ca.delete(f"/api/chat/mensagens/{mid}").status_code == 200
    m = cb.get("/api/chat/mensagens", params={"c": c}).json()["mensagens"][0]
    assert m["apagada"] and m["texto"] == ""  # o texto segue guardado (ver o histórico do administrador)


def test_grupo_todos_e_equipe(env, ca, cb):
    from app.db import SessionLocal
    from app import models
    s = SessionLocal()
    s.get(models.User, env["a"]).prazos_equipe = 2
    s.commit(); s.close()
    ga = {g["id"] for g in ca.get("/api/chat/conversas").json()["grupos"]}
    gb = {g["id"] for g in cb.get("/api/chat/conversas").json()["grupos"]}
    assert "todos" in ga and "eq2" in ga and "eq2" not in gb and "todos" in gb
    assert cb.get("/api/chat/mensagens", params={"c": "eq2"}).status_code == 403
    ca.post("/api/chat/mensagens", json={"c": "todos", "texto": "Reunião às 14h"})
    assert cb.get("/api/chat/resumo").json()["porConversa"] == {"todos": 1}
    m = cb.get("/api/chat/mensagens", params={"c": "todos"}).json()
    assert m["mensagens"][0]["nome"] == "Advogado A" and "Advogado B" in m["conversa"]["membros"]


def test_validacoes_e_permissao(env, ca, cb):
    c = _dm(env["a"], env["b"])
    assert ca.post("/api/chat/mensagens", json={"c": c, "texto": "   "}).status_code == 400
    assert ca.post("/api/chat/mensagens", json={"c": c, "texto": "x" * 4001}).status_code == 413
    assert ca.post("/api/chat/mensagens", json={"c": "inventado", "texto": "x"}).status_code == 404
    # sem CSRF não envia
    h = ca.headers.pop("X-CSRF-Token")
    assert ca.post("/api/chat/mensagens", json={"c": c, "texto": "x"}).status_code == 403
    ca.headers["X-CSRF-Token"] = h
    # sem login
    from fastapi.testclient import TestClient
    from app.main import app
    assert TestClient(app).get("/api/chat/resumo").status_code == 401
    # administrador tira o chat de B
    from app.db import SessionLocal
    from app import models
    s = SessionLocal()
    s.get(models.User, env["b"]).perms = {"chat": False}
    s.commit(); s.close()
    assert cb.get("/api/chat/resumo").status_code == 403
    assert all(p["com"] != env["b"] for p in ca.get("/api/chat/conversas").json()["pessoas"])
    assert ca.post("/api/chat/mensagens", json={"c": c, "texto": "x"}).status_code in (200, 400)


def test_botao_em_todas_as_telas(env, ca):
    for url in ("/", "/usuarios", "/prazos/", "/painel/", "/administrativo/", "/ficha/"):
        r = ca.get(url)
        assert r.status_code == 200, url
        assert '<script src="/static/chat/chat.js" defer></script>' in r.text, url
        assert r.text.rstrip().lower().endswith("</html>"), url
    assert ca.get("/static/chat/chat.js").status_code == 200


def _admin_client():
    from fastapi.testclient import TestClient
    from app.main import app
    from app.db import SessionLocal
    from app import models
    from app.security import hash_password
    from tests.conftest import login
    s = SessionLocal()
    s.add(models.User(email="chefe@x.com", name="Chefe", password_hash=hash_password("senha-segura-8"), role="admin"))
    s.commit(); s.close()
    return login(TestClient(app), "chefe@x.com", "senha-segura-8")


def test_guardadas_30_dias_e_historico_do_admin(env, ca, cb):
    from datetime import timedelta
    from app.db import SessionLocal
    from app import models
    c = _dm(env["a"], env["b"])
    velha = ca.post("/api/chat/mensagens", json={"c": c, "texto": "mensagem de dois meses atrás"}).json()["id"]
    nova = ca.post("/api/chat/mensagens", json={"c": c, "texto": "mensagem de hoje"}).json()["id"]
    s = SessionLocal()
    m = s.get(models.ChatMensagem, velha)
    m.criado_em = m.criado_em - timedelta(days=60)
    s.commit(); s.close()
    # as pessoas da conversa veem só os últimos 30 dias
    for cl in (ca, cb):
        r = cl.get("/api/chat/mensagens", params={"c": c}).json()
        assert [x["id"] for x in r["mensagens"]] == [nova] and r["dias"] == 30
    assert cb.get("/api/chat/resumo").json()["naoLidas"] == 1  # a antiga não conta como não lida
    # apagar esconde das pessoas, mas o texto continua guardado
    assert ca.delete(f"/api/chat/mensagens/{nova}").status_code == 200
    assert cb.get("/api/chat/mensagens", params={"c": c}).json()["mensagens"][0]["texto"] == ""
    # o administrador vê tudo, inclusive conversa particular dos outros, e a consulta vai para a Auditoria
    adm = _admin_client()
    assert cb.get("/api/chat/admin/conversas").status_code == 403
    assert cb.get("/api/chat/admin/mensagens", params={"c": c}).status_code == 403
    lst = adm.get("/api/chat/admin/conversas").json()["conversas"]
    assert lst[0]["id"] == c and lst[0]["total"] == 2 and set(lst[0]["nome"].split(" e ")) == {"Advogado A", "Advogado B"}
    h = adm.get("/api/chat/admin/mensagens", params={"c": c}).json()["mensagens"]
    assert [x["texto"] for x in h] == ["mensagem de dois meses atrás", "mensagem de hoje"] and h[1]["apagada"]
    s = SessionLocal()
    ev = s.query(models.AuditEvent).filter_by(action="chat_historico").all()
    assert len(ev) == 1 and set(ev[0].meta["conversa"].split(" e ")) == {"Advogado A", "Advogado B"}
    assert all("hoje" not in str(e.meta) for e in ev)
    s.close()
    # o prazo é configurável
    from app.config import get_settings
    import os
    os.environ["CHAT_DIAS_VISIVEIS"] = "90"; get_settings.cache_clear()
    try:
        assert len(cb.get("/api/chat/mensagens", params={"c": c}).json()["mensagens"]) == 2
    finally:
        del os.environ["CHAT_DIAS_VISIVEIS"]; get_settings.cache_clear()
