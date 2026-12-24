"""Senha do gov.br dos clientes: gravada CRIPTOGRAFADA nas fichas.

- O valor fica no banco como "cripto:v1:<token Fernet>"; o navegador só recebe esse texto embaralhado.
- Para ver a senha, a ficha pede ao servidor (botão "Mostrar"); cada consulta fica na Auditoria.
- A chave fica num arquivo próprio, FORA da pasta do sistema (padrão ~/.thanos/chave-senhas-govbr.key),
  para não entrar no backup diário junto com o banco. Sem ela as senhas não podem ser recuperadas:
  guarde uma cópia fora do servidor (pen drive, cofre de senhas).
- Na partida do servidor, senhas antigas em texto aberto são convertidas (ver converter_existentes).
"""
import copy, logging, os, threading
from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import select
from .config import get_settings
from .models import StoreDoc

log = logging.getLogger("atendimento")

PREFIXO = "cripto:v1:"
CAMPOS = ("senhaGovbr",)          # campos da ficha (dentro de "d") tratados como segredo
COLECOES = ("fichas", "lixeira")

_lock = threading.Lock()
_fernet = None


class SemChave(RuntimeError):
    pass


def caminho_chave() -> str:
    return os.path.abspath(os.path.expanduser(get_settings().govbr_key_file))


def reset():
    global _fernet
    _fernet = None


def cifrado(v) -> bool:
    return isinstance(v, str) and v.startswith(PREFIXO)


def _existe_cifrado(db) -> bool:
    for r in db.scalars(select(StoreDoc).where(StoreDoc.collection.in_(COLECOES))):
        d = (r.data or {}).get("d") if isinstance(r.data, dict) else None
        if isinstance(d, dict) and any(cifrado(d.get(c)) for c in CAMPOS):
            return True
    return False


def _f(db=None, criar=False):
    """Abre a chave. Só cria uma chave nova se não houver nenhuma senha já criptografada no banco
    (uma chave nova não abriria as antigas)."""
    global _fernet
    with _lock:
        if _fernet is not None:
            return _fernet
        p = caminho_chave()
        if not os.path.exists(p):
            if not criar or db is None:
                raise SemChave(f"Chave das senhas gov.br não encontrada ({p})")
            if _existe_cifrado(db):
                raise SemChave(f"Chave das senhas gov.br não encontrada ({p}); há senhas criptografadas com outra chave. "
                               "Recoloque a cópia guardada da chave nesse caminho.")
            os.makedirs(os.path.dirname(p), mode=0o700, exist_ok=True)
            tmp = p + ".tmp"
            fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "wb") as fh:
                fh.write(Fernet.generate_key() + b"\n")
            os.replace(tmp, p)
            log.warning("Criada a chave das senhas gov.br em %s – guarde uma cópia fora do servidor", p)
        with open(p, "rb") as fh:
            _fernet = Fernet(fh.read().strip())
        return _fernet


def cifrar(texto: str, db=None) -> str:
    return PREFIXO + _f(db, criar=True).encrypt(texto.encode("utf-8")).decode("ascii")


def decifrar(valor: str) -> str:
    if not cifrado(valor):
        return valor or ""
    try:
        return _f().decrypt(valor[len(PREFIXO):].encode("ascii")).decode("utf-8")
    except InvalidToken:
        raise SemChave("A chave atual não abre esta senha (chave trocada?)")


def proteger(data, db=None):
    """Devolve (documento, mudou). Criptografa os campos secretos que vierem em texto aberto."""
    if not isinstance(data, dict) or not isinstance(data.get("d"), dict):
        return data, False
    pend = [c for c in CAMPOS if isinstance(data["d"].get(c), str) and data["d"][c] and not cifrado(data["d"][c])]
    if not pend:
        return data, False
    data = copy.deepcopy(data)
    for c in pend:
        data["d"][c] = cifrar(data["d"][c], db)
    return data, True


def converter_existentes(db) -> int:
    """Converte as senhas gov.br ainda em texto aberto (fichas e lixeira). Pode rodar sempre: o que já está
    criptografado fica como está."""
    n = 0
    for r in db.scalars(select(StoreDoc).where(StoreDoc.collection.in_(COLECOES))).all():
        novo, mudou = proteger(r.data, db)
        if mudou:
            r.data = novo
            n += 1
    if n:
        from .ficha_api import _bump
        for col in COLECOES:
            _bump(db, col)
        db.commit()
    return n
