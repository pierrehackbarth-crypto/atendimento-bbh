"""Prazos: publicações do Tramitação comparadas com o controle (conferência, somente leitura no Tramitação)."""
import json
import pytest
from fastapi.testclient import TestClient
from tests.conftest import login
from tests.test_prazos import _set, ITEM

PUBS = [
    # mesmo processo de um prazo do controle, prazo depois da publicação -> no controle
    {"id": 10, "disponibilizacao_date": "2026-12-18", "inicio_do_prazo_date": "2027-01-21", "tribunal": "JFSC",
     "orgao": "1ª Vara Federal de Itajaí", "numero_processo": "5001234-56.2024.4.04.7205",
     "url": "https://planilha.tramitacaointeligente.com.br/publicacoes/10", "lawsuit_tags": []},
    # processo do controle, mas só com prazo antigo -> sem prazo novo
    {"id": 11, "disponibilizacao_date": "2026-12-19", "inicio_do_prazo_date": "2027-01-21", "tribunal": "TJSC",
     "orgao": "1ª Turma Recursal", "numero_processo": "5015263-80.2024.8.24.0008", "url": "javascript:alert(1)"},
    # processo que não aparece em nenhum prazo -> fora do controle
    {"id": 12, "disponibilizacao_date": "2026-12-21", "inicio_do_prazo_date": "2027-01-21", "tribunal": "STJ",
     "orgao": "Coordenadoria", "numero_processo": "5002847-35.2025.8.24.0141", "texto": "<html>texto longo</html>"},
]


@pytest.fixture()
def admin(env):
    _set(env, "a@x.com", role="admin")
    from app.main import app
    c = login(TestClient(app), "a@x.com", "senha-segura-1")
    c.headers["X-CSRF-Token"] = c.get("/prazos/api/sessao").json()["csrf"]
    return c


@pytest.fixture()
def tram(monkeypatch):
    from app import tramitacao as T
    chamadas = []

    def chamar(tool, args):
        chamadas.append((tool, dict(args)))
        assert tool == "publications" and args["command"] == "list"  # só leitura
        if not args.get("cursor"):
            return {"items": PUBS[:2], "nextCursor": "p2", "total_count": 3}
        return {"items": PUBS[2:], "nextCursor": None}

    monkeypatch.setattr(T, "chamar", chamar)
    monkeypatch.setattr(T, "estado", lambda: {"conectado": True})
    return chamadas


def _prazos(c):
    a = c.post("/prazos/api/dias/2027-02-10", json={"origem": "importacao", "items": {"p1": dict(ITEM)}})
    b = c.post("/prazos/api/dias/2026-10-01", json={"origem": "importacao", "items": {
        "p2": dict(ITEM, proc="5015263-80.2024.8.24.0008", cliente="Maria Antiga", trib="TJSC")}})
    assert a.status_code == 200 and b.status_code == 200


def test_busca_e_confere(admin, tram, env, tmp_path):
    _prazos(admin)
    r = admin.post("/prazos/api/publicacoes/buscar")
    assert r.status_code == 200 and r.json()["lidas"] == 3
    assert [a.get("cursor") for _, a in tram] == [None, "p2"] and tram[0][1]["status"] == "all"

    j = admin.get("/prazos/api/publicacoes", params={"de": "2026-12-01", "ate": "2026-12-31"}).json()
    sit = {x["id"]: x for x in j["itens"]}
    assert sit[10]["situacao"] == "ok" and sit[10]["prazo"] == "2027-02-10" and sit[10]["cliente"] == "Cliente Teste"
    assert sit[11]["situacao"] == "sem_prazo" and sit[11]["prazo"] == "2026-10-01" and sit[11]["url"] == ""  # link inseguro descartado
    assert sit[12]["situacao"] == "fora"
    assert j["contagem"] == {"total": 3, "ok": 1, "sem_prazo": 1, "fora": 1, "pendentes": 2}
    guardado = (tmp_path / "prazos" / "publicacoes.json").read_text()
    assert "texto longo" not in guardado  # o texto da intimação não é guardado

    # marcar como conferida (só no THANOS) e desfazer
    assert admin.post("/prazos/api/publicacoes/12/conferida", json={"conferida": True}).status_code == 200
    j = admin.get("/prazos/api/publicacoes", params={"de": "2026-12-01", "ate": "2026-12-31"}).json()
    x = {x["id"]: x for x in j["itens"]}[12]
    assert x["conferida"]["por"] == "Advogado A" and j["contagem"]["pendentes"] == 1
    admin.post("/prazos/api/publicacoes/12/conferida", json={"conferida": False})
    assert admin.get("/prazos/api/publicacoes", params={"de": "2026-12-01"}).json()["contagem"]["pendentes"] == 2
    assert admin.post("/prazos/api/publicacoes/999/conferida", json={}).status_code == 404

    # segunda busca repassa só a última semana
    admin.post("/prazos/api/publicacoes/buscar")
    assert tram[-2][1]["start_date"] == "2026-12-14"


def test_sem_conexao(admin, env, monkeypatch):
    from app import tramitacao as T

    def falha(tool, args):
        raise T.TramErro(503, T.NAO_CONECTADO)

    monkeypatch.setattr(T, "chamar", falha)
    r = admin.post("/prazos/api/publicacoes/buscar")
    assert r.status_code == 503 and "Conectar" in r.json()["detail"]
    j = admin.get("/prazos/api/publicacoes").json()
    assert j["erro"]["msg"].startswith("O Tramitação") and j["itens"] == []


def test_csrf_e_login(env):
    from app.main import app
    assert TestClient(app).get("/prazos/api/publicacoes").status_code == 401
