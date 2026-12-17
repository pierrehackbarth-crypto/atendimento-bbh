"""Controle de usuários: só o administrador cadastra, bloqueia, troca senha e define o que cada pessoa acessa."""
import re
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select, delete
from .models import User, SessionToken
from .security import get_db, current_user, hash_password
from .permissions import PERMS, ROLES, ROLE_DEFAULTS, GRUPO, effective
from .audit import audit

router = APIRouter(prefix="/api/admin")
EMAIL_RX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MIN_PW = 10


def admin_user(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(403, "Somente o administrador")
    return user


def _view(u: User):
    return {"id": u.id, "email": u.email, "name": u.name, "role": u.role, "active": u.active,
            "custom": u.perms is not None, "perms": effective(u), "created_at": u.created_at,
            "prazos_equipe": u.prazos_equipe}


def _clean_perms(p):
    if p is None:
        return None
    if not isinstance(p, dict):
        raise HTTPException(400, "Permissões inválidas")
    return {k: bool(p[k]) for k in PERMS if k in p}


def _check_pw(pw: str, email: str = ""):
    from .protecao import problema_senha
    p = problema_senha(pw, email)
    if p:
        raise HTTPException(400, p)


def _drop_sessions(db, uid):
    db.execute(delete(SessionToken).where(SessionToken.user_id == uid))


def _admins_left(db, except_id):
    return db.scalars(select(User).where(User.role == "admin", User.active == True, User.id != except_id)).first()  # noqa: E712


@router.get("/permissions")
def catalog(user=Depends(admin_user)):
    return {"perms": [{"key": k, "label": v[0], "help": v[1], "group": GRUPO[k]} for k, v in PERMS.items()],
            "roles": list(ROLES), "defaults": {**ROLE_DEFAULTS, "admin": {k: True for k in PERMS}}}


@router.get("/users")
def list_users(user=Depends(admin_user), db=Depends(get_db)):
    return [_view(u) for u in db.scalars(select(User).order_by(User.active.desc(), User.name))]


class NewUser(BaseModel):
    email: str
    name: str
    role: str = "advogado"
    password: str
    perms: dict | None = None
    prazos_equipe: int | None = None


def _equipe(v):
    if v in (None, 0, ""):
        return None
    if v not in (1, 2):
        raise HTTPException(400, "Equipe inválida")
    return v


@router.post("/users")
def create_user(body: NewUser, user=Depends(admin_user), db=Depends(get_db)):
    email = body.email.strip().lower()
    if not EMAIL_RX.match(email):
        raise HTTPException(400, "E-mail inválido")
    if not body.name.strip():
        raise HTTPException(400, "Informe o nome")
    if body.role not in ROLES:
        raise HTTPException(400, "Papel inválido")
    _check_pw(body.password, email)
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "Já existe usuário com esse e-mail")
    u = User(email=email, name=body.name.strip()[:200], role=body.role, password_hash=hash_password(body.password),
             perms=_clean_perms(body.perms), prazos_equipe=_equipe(body.prazos_equipe))
    db.add(u)
    db.flush()
    audit(db, "user_created", user_id=user.id, target=u.id, role=u.role)
    db.commit()
    return _view(u)


class EditUser(BaseModel):
    name: str | None = None
    role: str | None = None
    active: bool | None = None
    perms: dict | None = None
    reset_perms: bool = False   # volta ao padrão do papel
    prazos_equipe: int | None = None


@router.patch("/users/{uid}")
def edit_user(uid: str, body: EditUser, user=Depends(admin_user), db=Depends(get_db)):
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, "Usuário não encontrado")
    losing_admin = (body.role is not None and body.role != "admin") or body.active is False
    if u.role == "admin" and losing_admin and not _admins_left(db, u.id):
        raise HTTPException(400, "Precisa haver ao menos um administrador ativo")
    if body.name is not None:
        if not body.name.strip():
            raise HTTPException(400, "Informe o nome")
        u.name = body.name.strip()[:200]
    if body.role is not None:
        if body.role not in ROLES:
            raise HTTPException(400, "Papel inválido")
        u.role = body.role
    if body.reset_perms:
        u.perms = None
    elif body.perms is not None:
        u.perms = _clean_perms(body.perms)
    if "prazos_equipe" in body.model_fields_set:
        u.prazos_equipe = _equipe(body.prazos_equipe)
    if body.active is not None and body.active != u.active:
        u.active = body.active
        if not u.active:
            _drop_sessions(db, u.id)   # bloqueado sai na hora de todos os aparelhos
    audit(db, "user_updated", user_id=user.id, target=u.id)
    db.commit()
    return _view(u)


class NewPassword(BaseModel):
    password: str


@router.post("/users/{uid}/password")
def set_password(uid: str, body: NewPassword, user=Depends(admin_user), db=Depends(get_db)):
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, "Usuário não encontrado")
    _check_pw(body.password, u.email)
    u.password_hash = hash_password(body.password)
    if u.id != user.id:
        _drop_sessions(db, u.id)
    audit(db, "user_password_set", user_id=user.id, target=u.id)
    db.commit()
    return {"ok": True}


# ---------- Tramitação Inteligente: o administrador conecta uma vez com o login dele (OAuth) ----------
from fastapi import Request  # noqa: E402
from fastapi.responses import RedirectResponse  # noqa: E402
from . import tramitacao as _tram  # noqa: E402


def _retorno(request: Request) -> str:
    from .config import get_settings
    pub = (get_settings().public_url or "").strip().rstrip("/")
    if pub:
        return pub + "/api/admin/tramitacao/retorno"
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or "localhost"
    proto = request.headers.get("x-forwarded-proto") or ("http" if host.split(":")[0] in ("localhost", "127.0.0.1") else "https")
    return f"{proto}://{host}/api/admin/tramitacao/retorno"


@router.get("/tramitacao")
def tram_estado(user: User = Depends(admin_user)):
    return _tram.estado()


@router.get("/tramitacao/conectar")
def tram_conectar(request: Request, user: User = Depends(admin_user)):
    try:
        return RedirectResponse(_tram.inicio_login(_retorno(request), {"id": user.id, "nome": user.name}), status_code=303)
    except _tram.TramErro as e:
        return RedirectResponse("/usuarios?tram=" + _q(str(e)), status_code=303)


def _volta(msg):
    """Página intermediária: o retorno vem do site do Tramitação, e o cookie de sessão (SameSite=strict)
    só volta a ser enviado numa navegação iniciada aqui."""
    from fastapi.responses import HTMLResponse
    import html
    url = "/usuarios?tram=" + _q(msg)
    return HTMLResponse(f'''<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url={html.escape(url)}">
<title>Tramitação</title><p style="font-family:sans-serif">{html.escape("Tramitação conectado." if msg == "ok" else msg)}
<a href="{html.escape(url)}">Voltar para Usuários</a></p>''', headers={"Cache-Control": "no-store"})


@router.get("/tramitacao/retorno")
def tram_retorno(state: str = "", code: str = "", error: str = "", db=Depends(get_db)):
    # sem login aqui: o cookie é SameSite=strict; quem autoriza é o "state" aleatório, de uso único,
    # criado quando o administrador logado clicou em Conectar
    if error:
        return _volta("O Tramitação não autorizou: " + error)
    try:
        quem = _tram.fim_login(state, code)
    except _tram.TramErro as e:
        return _volta(str(e))
    audit(db, "tramitacao_conectado", user_id=quem.get("id"))
    return _volta("ok")


@router.post("/tramitacao/desconectar")
def tram_desconectar(user: User = Depends(admin_user), db=Depends(get_db)):
    _tram.desconectar()
    audit(db, "tramitacao_desconectado", user_id=user.id)
    return {"ok": True}


def _q(t):
    import urllib.parse
    return urllib.parse.quote(t[:300])


# ---------------------------------------------------------------- cadastro em lote
class Lote(BaseModel):
    texto: str
    role: str = "assistente"


_MINUSC = {"da", "de", "do", "das", "dos", "e"}


def _nome_bonito(n: str) -> str:
    """"YASMIN LARISSA PACHECO" -> "Yasmin Larissa Pacheco"; nomes já escritos com maiúsculas e minúsculas ficam como estão."""
    n = re.sub(r"\s+", " ", n).strip(" -–—;,:\t")
    if n.isupper() or n.islower():
        n = " ".join(p.lower() if i and p.lower() in _MINUSC else p.capitalize() for i, p in enumerate(n.split(" ")))
    return n[:200]


_PALAVRAS = ("sol", "lua", "mar", "rio", "flor", "casa", "bola", "gato", "pato", "vela", "mesa", "rosa", "uva", "pera", "cafe", "bolo",
             "doce", "azul", "verde", "ouro", "neve", "ceu", "trem", "barco", "pipa", "sino", "folha", "pedra", "ponte", "praia")


def _senha_provisoria() -> str:
    """Fácil de decorar (duas palavras e dois números), com 10+ caracteres, letras e números."""
    import secrets
    while True:
        a, b = secrets.SystemRandom().sample(_PALAVRAS, 2)
        s = f"{a.capitalize()}-{b}-{secrets.randbelow(90) + 10}"
        if len(s) >= 10 and len(set(s)) >= 5:
            return s


@router.post("/users/lote")
def create_users_batch(body: Lote, user=Depends(admin_user), db=Depends(get_db)):
    """Cadastra várias pessoas de uma vez: uma por linha, "Nome - e-mail" ou "Nome - e-mail - senha".
    Cada uma recebe uma senha provisória, mostrada UMA vez ao administrador para entregar; depois a pessoa troca em "Minha senha"."""
    if body.role not in ROLES or body.role == "admin":
        raise HTTPException(400, "Papel inválido para cadastro em lote")
    if len(body.texto) > 100_000:
        raise HTTPException(413, "Lista grande demais")
    criados, ignorados, vistos = [], [], set()
    for linha in body.texto.splitlines():
        if not linha.strip():
            continue
        m = re.search(r"[^\s<>;,()]+@[^\s<>;,()]+\.[^\s<>;,()]+", linha)
        if not m:
            ignorados.append({"linha": linha.strip()[:200], "motivo": "sem e-mail"})
            continue
        email = m.group(0).strip().lower().strip(".")
        depois = linha[m.end():].strip(" -–;,\t>")
        senha = ""
        if depois and " " not in depois:  # "Nome - e-mail - senha": a senha escolhida vem depois do e-mail
            senha, depois = depois, ""
        nome = _nome_bonito((linha[:m.start()] + " " + depois).replace("<", " ").replace(">", " "))
        if not EMAIL_RX.match(email) or not nome:
            ignorados.append({"linha": linha.strip()[:200], "motivo": "nome ou e-mail inválido"})
            continue
        if email in vistos or db.scalar(select(User).where(User.email == email)):
            ignorados.append({"linha": linha.strip()[:200], "motivo": "já cadastrado"})
            continue
        if senha:
            from .protecao import problema_senha
            prob = problema_senha(senha, email)
            if prob:
                ignorados.append({"linha": f"{nome} - {email}", "motivo": prob})
                continue
        vistos.add(email)
        senha = senha or _senha_provisoria()
        u = User(email=email, name=nome, role=body.role, password_hash=hash_password(senha))
        db.add(u)
        db.flush()
        audit(db, "user_created", user_id=user.id, target=u.id, role=u.role)
        criados.append({"id": u.id, "nome": nome, "email": email, "senha": senha})
    db.commit()
    return {"criados": criados, "ignorados": ignorados}
