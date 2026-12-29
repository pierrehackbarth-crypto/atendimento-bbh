"""THANOS – módulo ROXO (Meu Painel).

Painel de cada pessoa com os casos que estão com ela e o fluxo do escritório:
  Distribuição (Bruna) → Administrativo/INSS (Helena, Lana) → deferido: Prestação de contas
                                                             → indeferido: Petição inicial → Correção → Protocolo judicial
Cada passo tem um dono e um status; "Concluir e encaminhar" passa o caso adiante com um recado para a próxima pessoa.
Quem não é gestor encaminha para a etapa seguinte e o caso cai na fila "A distribuir" (a gestora escolhe quem faz),
a não ser que volte para uma etapa por onde já passou (reabertura, devolução): aí volta para quem cuidou dela.
Workflow (17/12/2026, painel novo): cada pessoa tem FUNÇÕES (gestão, recepção, atende clientes, requerimentos INSS,
petições iniciais, correção, protocolo judicial); cada etapa tem CHECKLIST e PRAZO (dias); alguns status levam o caso
sozinho para a próxima etapa, na fila da gestão (PASSOS AUTOMÁTICOS: deferido → prestação de contas, indeferido →
petição inicial, inicial concluída → correção, corrigida → protocolo, protocolado → encerrado).
Agenda própria (segunda a sexta) por cidade e por pessoa, com a escala fixa dos doutores: app/painel_agenda.py.
Pedidos de documento vão para a FILA DA CIDADE do cliente; qualquer pessoa da cidade assume.
Os e-mails do INSS ("o status do seu requerimento foi alterado") são lidos (colados na tela ou buscados na caixa
vinculada) e atualizam o caso pelo número do protocolo.

Dados em data/painel/ (dentro da pasta que já entra na cópia de segurança diária):
  painel.json ....... casos, pedidos de documento, agenda, e-mails do INSS sem caso e configuração
                      (cidades, funções, checklists, prazos das etapas, cores, escala dos doutores)
  email.json ........ caixa de e-mail vinculada (senha de app CRIPTOGRAFADA com a chave do servidor)
  atividade.jsonl ... quem fez o quê (aparece na Auditoria)
  backup/ ........... cópia do dia, feita antes da primeira alteração do dia (guarda 60)
"""
import email as email_lib, html, imaplib, json, os, re, secrets, shutil, threading, time, unicodedata
from datetime import date, datetime, timedelta, timezone
from email.header import decode_header, make_header
from email.utils import parsedate_to_datetime
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from .config import get_settings
from .models import User
from .security import get_db, current_user, optional_user
from .permissions import has
from . import avisos as AV

router = APIRouter(prefix="/painel/api")
FUSO = ZoneInfo("America/Sao_Paulo")
ID_RX = re.compile(r"^[a-z0-9]{8,40}$")
DIA_RX = re.compile(r"^\d{4}-\d{2}-\d{2}$")

# etapa -> (nome, status possíveis). O primeiro status é o inicial da etapa.
ETAPAS = {
    "distribuicao": ("Distribuição", ["A distribuir"]),
    "administrativo": ("Administrativo (INSS)", ["A fazer", "Faltam documentos", "Aguardando data", "Pronto para protocolo",
                                                 "Protocolado – em análise", "Com exigência", "Concluído – ver resultado",
                                                 "Concluído – deferido", "Concluído – indeferido", "Acompanhar implantação"]),
    "inicial": ("Petição inicial", ["Pendente", "Concluída"]),
    "correcao": ("Correção", ["Pendente", "Pronto para protocolo"]),
    "protocolo": ("Protocolo judicial", ["Pendente", "Protocolado"]),
    "prestacao": ("Prestação de contas", ["Pendente", "Concluída"]),
    "encerrado": ("Encerrado", ["Encerrado"]),
}
ORDEM = list(ETAPAS)
# (etapa, status) -> próxima etapa sugerida
PROXIMA = {
    ("distribuicao", None): "administrativo",
    ("administrativo", "Concluído – deferido"): "prestacao",
    ("administrativo", "Acompanhar implantação"): "prestacao",
    ("administrativo", "Concluído – indeferido"): "inicial",
    ("inicial", None): "correcao",
    ("correcao", None): "protocolo",
    ("protocolo", None): "encerrado",
    ("prestacao", None): "encerrado",
}
CIDADES_PADRAO = {  # passado pelo Dr Pierre em 16/12/2026; a gestora/o administrador ajusta na aba Configurar
    "Blumenau": ["Otavio", "Bianca", "Lana", "Helena", "Ariane", "Miguel", "Suyanne", "Jhuly", "Pierre", "Kamilla", "Kamila"],
    "Indaial": ["Paula", "Talita", "Thalita"],
    "Timbó": ["Yasmin", "Bruna", "Priscila", "Jorge"],
    "Presidente Getúlio": ["Beatriz"],
    "Ituporanga": ["Maria Eduarda"],
}
GESTORES_PADRAO = ["Bruna"]
TEXTO = {"cliente": 200, "cpf": 20, "cidade": 60, "servico": 200, "processo": 40, "obs": 4000, "protocolo": 30, "faltantes": 1000, "telefone": 40}
# espécies que a Bruna usa na planilha de controle (a tela sugere; aceita outra)
ESPECIES = ["Aposentadoria", "Aposentadoria especial", "Aposentadoria rural", "Auxílio-doença", "Auxílio-acidente", "BPC/LOAS",
            "Pensão por morte", "Revisão", "Acréscimo de 25%", "Reabertura", "Salário-maternidade"]
DATAS = ("prazo", "aguardar", "protocoloEm")
EXIGENCIA_DIAS = 30

# ---- workflow: funções, checklist e prazo de cada etapa (a gestão muda em Configurar)
FUNCOES = ["gestao", "recepcao", "atendimento", "administrativo", "inicial", "correcao", "protocolo", "prazos"]
FUNCOES_NOME = {"gestao": "Gestão (distribui)", "recepcao": "Recepção", "atendimento": "Atende clientes", "administrativo": "Requerimentos INSS",
                "inicial": "Petições iniciais", "correcao": "Correção de iniciais", "protocolo": "Protocolo judicial",
                "prazos": "Prazos judiciais"}  # equipe do Controle de Prazos (joia amarela); o Meu Painel mostra os prazos judiciais do dia (28/12/2026)
FUNCOES_PADRAO = {  # pelo primeiro nome, como no painel de demonstração aprovado em 17/12/2026
    "Bruna": ["gestao", "inicial", "protocolo"], "Helena": ["administrativo"], "Lana": ["administrativo"], "Paula": ["inicial"],
    "Yasmin": ["recepcao", "inicial", "protocolo"], "Otavio": ["correcao", "atendimento"], "Pierre": ["correcao", "atendimento", "prazos"],
    "Suyanne": ["prazos"], "Ariane": ["prazos"],
    "Jorge": ["correcao", "atendimento"], "Bianca": ["recepcao"], "Thalita": ["recepcao"], "Talita": ["recepcao"],
    "Maria Eduarda": ["recepcao", "inicial"], "Beatriz": ["recepcao"], "Priscila": ["inicial", "protocolo"],
}
CHECK_PADRAO = {
    "administrativo": ["Documentos do cliente conferidos", "CNIS analisado", "Requerimento protocolado e número anotado no caso",
                       "Exigências cumpridas (se houver)", "Decisão do INSS salva na pasta"],
    "inicial": ["Procuração e declaração de hipossuficiência assinadas", "Documentos pessoais e comprovante de residência na pasta",
                "Cópia do processo administrativo (PA)", "Laudos e provas anexados", "Valor da causa calculado", "Petição inicial salva na pasta"],
    "correcao": ["Fatos e pedidos conferidos", "Valor da causa e competência (JEF ou vara) conferidos", "Documentos citados estão anexos", "Inicial aprovada"],
    "protocolo": ["Anexos em PDF gerados e conferidos", "Protocolado no eproc", "Número do processo anotado no caso"],
    "prestacao": ["Valores recebidos conferidos", "Honorários calculados", "Prestação de contas enviada ao cliente"],
}
SLA_PADRAO = {"distribuicao": 1, "administrativo": 10, "inicial": 5, "correcao": 3, "protocolo": 2, "prestacao": 10}
ESCALA_PADRAO = [("Jorge", "Timbó", 1), ("Jorge", "Indaial", 3), ("Jorge", "Blumenau", 5), ("Pierre", "Blumenau", 4),
                 ("Otavio", "Presidente Getúlio", 3), ("Otavio", "Ituporanga", 4)]
ALMOCO_PADRAO = ["12:00", "13:30"]
PALETA = ["#eab308", "#2563eb", "#db2777", "#16a34a", "#ea580c", "#0d9488", "#9333ea", "#64748b", "#0891b2", "#65a30d",
          "#c026d3", "#a16207", "#4f46e5", "#047857"]
# passos automáticos: este status leva o caso para esta etapa (na fila da gestão)
AUTO = {("administrativo", "Concluído – deferido"): "prestacao", ("administrativo", "Acompanhar implantação"): "prestacao",
        ("administrativo", "Concluído – indeferido"): "inicial", ("inicial", "Concluída"): "correcao",
        ("correcao", "Pronto para protocolo"): "protocolo", ("protocolo", "Protocolado"): "encerrado", ("prestacao", "Concluída"): "encerrado"}
AUTO_MSG = {"prestacao": "Deferido pelo INSS: distribuir a prestação de contas.", "inicial": "Indeferido pelo INSS: distribuir a petição inicial.",
            "correcao": "Inicial concluída: distribuir a correção.", "protocolo": "Inicial corrigida: distribuir o protocolo.",
            "encerrado": "Fluxo concluído."}
COR_RX = re.compile(r"^#[0-9a-fA-F]{6}$")
HORA_RX = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


def _agora():
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _sem_acento(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", str(s or "")) if unicodedata.category(c) != "Mn").lower().strip()


# ---------------------------------------------------------------- armazenamento
class Loja:
    def __init__(self, pasta: str):
        self.pasta = os.path.abspath(pasta)
        self.arq = os.path.join(self.pasta, "painel.json")
        self.log = os.path.join(self.pasta, "atividade.jsonl")
        self.bkp = os.path.join(self.pasta, "backup")
        os.makedirs(self.bkp, exist_ok=True)
        self.trava = threading.RLock()
        self.estado = {"casos": {}, "pedidos": {}, "inss_sem_caso": [], "inss_vistos": [], "config": None, "rev": 1}
        if os.path.exists(self.arq):
            with open(self.arq, encoding="utf-8") as f:
                self.estado.update(json.load(f))

    def gravar(self):
        hoje = datetime.now(FUSO).date().isoformat()
        dia = os.path.join(self.bkp, f"painel-{hoje}.json")
        if os.path.exists(self.arq) and not os.path.exists(dia):
            shutil.copy2(self.arq, dia)
        self.estado["rev"] = int(self.estado.get("rev") or 1) + 1
        tmp = self.arq + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self.estado, f, ensure_ascii=False)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, self.arq)
        for velho in sorted(x for x in os.listdir(self.bkp) if x.startswith("painel-"))[:-60]:
            os.remove(os.path.join(self.bkp, velho))

    def registrar(self, u, acao, **extra):
        with open(self.log, "a", encoding="utf-8") as f:
            f.write(json.dumps({"t": _agora(), "u": u.id if u else None, "a": acao, **extra}, ensure_ascii=False) + "\n")


_loja: Loja | None = None
_loja_trava = threading.Lock()


def loja() -> Loja:
    global _loja
    pasta = os.path.abspath(get_settings().painel_dir)
    with _loja_trava:
        if _loja is None or _loja.pasta != pasta:
            _loja = Loja(pasta)
        return _loja


def _config(L: Loja, db) -> dict:
    """Configuração (cidades e gestores). Na primeira vez, monta a partir da lista do escritório,
    ligando cada nome ao usuário do THANOS com o mesmo primeiro nome (o administrador confere em Configurar)."""
    c = L.estado.get("config")
    users = None

    def acha(nome):
        nonlocal users
        if users is None:
            users = list(db.scalars(select(User).where(User.active == True)))  # noqa: E712
        n = _sem_acento(nome)
        return [u.id for u in users if _sem_acento(u.name) == n or _sem_acento(u.name).startswith(n + " ")]
    if not c:
        c = {"cidades": [{"nome": cid, "usuarios": sorted({i for n in nomes for i in acha(n)})} for cid, nomes in CIDADES_PADRAO.items()],
             "gestores": sorted({i for n in GESTORES_PADRAO for i in acha(n)}), "padrao": True}
    if "funcoes" not in c:  # configuração anterior ao painel novo: completa com o padrão (salva quando a gestão clicar em Salvar)
        c = dict(c)
        fun = {}
        for nome, fs in FUNCOES_PADRAO.items():
            for uid in acha(nome):
                fun[uid] = sorted(set(fun.get(uid, [])) | set(fs), key=FUNCOES.index)
        for uid in c.get("gestores") or []:
            fun[uid] = sorted(set(fun.get(uid, [])) | {"gestao"}, key=FUNCOES.index)
        c["funcoes"] = fun
        c["gestores"] = sorted(u for u, fs in fun.items() if "gestao" in fs)
    if "checklists" not in c:
        c = {**c, "checklists": {k: list(v) for k, v in CHECK_PADRAO.items()}}
    if "sla" not in c:
        c = {**c, "sla": dict(SLA_PADRAO)}
    if "escala" not in c:
        esc = []
        for nome, cid, dia in ESCALA_PADRAO:
            for uid in acha(nome)[:1]:
                esc.append({"id": secrets.token_hex(6), "usuario": uid, "cidade": cid, "dia": dia, "inicio": "08:30", "fim": "17:30", "intervalo": 60})
        c = {**c, "escala": esc}
    if "almoco" not in c:
        c = {**c, "almoco": list(ALMOCO_PADRAO)}
    if "cores" not in c:
        c = {**c, "cores": {}}
    return c


def funcoes_de(cfg: dict, uid) -> list:
    return list((cfg.get("funcoes") or {}).get(uid) or [])


def check_ok(cfg: dict, caso: dict) -> bool:
    lista = (cfg.get("checklists") or {}).get(caso.get("etapa")) or []
    feito = ((caso.get("check") or {}).get(caso.get("etapa")) or [])
    return all(i < len(feito) and feito[i] for i in range(len(lista)))


def mover(caso: dict, para: str, u, recado: str | None = None, acao: str = "auto"):
    """Passa o caso para outra etapa, SEM responsável: cai na fila da gestão, que escolhe quem faz."""
    de = caso.get("etapa")
    caso["etapa"], caso["status"], caso["resp"] = para, ETAPAS[para][1][0], None
    caso["desde"], caso["novidade"] = _agora(), False
    if de == "administrativo":
        caso["prazo"] = ""
    txt = recado or AUTO_MSG.get(para, "")
    caso["recado"] = {"txt": txt, "u": u.id if u else None, "em": _agora(), "de": de}
    _hist(caso, u, acao, etapaDe=de, etapaPara=para, para=None, recado=txt)


def passo_automatico(caso: dict, u) -> str | None:
    """Se o status atual leva a outra etapa, move o caso (fila da gestão). Devolve o nome da etapa nova."""
    prox = AUTO.get((caso.get("etapa"), caso.get("status")))
    if not prox:
        return None
    mover(caso, prox, u)
    return ETAPAS[prox][0]


def desde(caso: dict) -> str:
    """Quando o caso entrou na etapa atual (casos antigos não guardavam: vem do histórico)."""
    if caso.get("desde"):
        return caso["desde"]
    for h in reversed(caso.get("hist") or []):
        if h.get("etapaPara") == caso.get("etapa"):
            return h.get("t") or ""
    return caso.get("criado") or ""


def cores(cfg: dict, pessoas: list) -> dict:
    """Cor de cada pessoa na agenda: a escolhida em Configurar ou a primeira cor da paleta ainda livre."""
    out = {k: v for k, v in (cfg.get("cores") or {}).items() if COR_RX.match(str(v))}
    usadas = {v.lower() for v in out.values()}
    for p in pessoas:
        if p["id"] not in out:
            cor = next((x for x in PALETA if x not in usadas), "#7c3aed")
            out[p["id"]] = cor
            usadas.add(cor)
    return out


# ---------------------------------------------------------------- permissões
def painel_user(user: User = Depends(current_user)) -> User:
    if not has(user, "painel"):
        raise HTTPException(403, "Seu usuário não tem acesso ao Meu Painel. Peça ao administrador.")
    return user


def gestor(u: User, cfg: dict) -> bool:
    return u.role == "admin" or has(u, "painel_gestor") or u.id in (cfg.get("gestores") or [])


def minhas_cidades(u: User, cfg: dict) -> list:
    return [c["nome"] for c in cfg.get("cidades") or [] if u.id in (c.get("usuarios") or [])]


def _ve_caso(u: User, cfg: dict, caso: dict, pedidos: dict) -> bool:
    if gestor(u, cfg) or caso.get("resp") == u.id or caso.get("criadoPor") == u.id:
        return True
    if any(h.get("u") == u.id or h.get("para") == u.id for h in caso.get("hist") or []):
        return True
    cids = set(minhas_cidades(u, cfg))
    return any(p["caso"] == caso["id"] and p["cidade"] in cids for p in pedidos.values())


# ---------------------------------------------------------------- utilidades
def _hist(caso, u, acao, **extra):
    caso.setdefault("hist", []).append({"t": _agora(), "u": u.id if u else None, "a": acao, **extra})
    caso["hist"] = caso["hist"][-300:]
    caso["atualizado"] = _agora()


def _texto(v, campo):
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", str(v or "")).strip()[:TEXTO[campo]]


def _usuario_valido(db, uid):
    if uid in (None, ""):
        return None
    u = db.get(User, str(uid))
    if not u or not u.active:
        raise HTTPException(400, "Pessoa inválida")
    return u.id


async def _corpo(request: Request, limite=200_000):
    if int(request.headers.get("content-length") or 0) > limite:
        raise HTTPException(413, "Dados grandes demais")
    try:
        d = await request.json()
    except ValueError:
        raise HTTPException(400, "Dados inválidos")
    if not isinstance(d, dict):
        raise HTTPException(400, "Dados inválidos")
    return d


def _caso(L, cid):
    if not ID_RX.match(cid or "") or cid not in L.estado["casos"]:
        raise HTTPException(404, "Caso não encontrado")
    return L.estado["casos"][cid]


def _ultimo_resp(caso, etapa):
    """Quem cuidou desta etapa por último (para devolver o caso na reabertura)."""
    for h in reversed(caso.get("hist") or []):
        if h.get("etapaPara") == etapa and h.get("para"):
            return h["para"]
        if h.get("a") == "atribuir" and h.get("etapa") == etapa and h.get("para"):
            return h["para"]
    return None


# ---------------------------------------------------------------- leitura dos e-mails do INSS
CAMPOS_INSS = {
    "protocolo": r"Protocolo:\s*([0-9][0-9./-]{5,25})",
    "servico": r"Servi[cç]o:\s*(.+)",
    "data": r"Data do Protocolo:\s*(?:Optional\[)?\s*(\d{2}/\d{2}/\d{4})",
    "unidade": r"Unidade respons[aá]vel:\s*(.+)",
    "status": r"Status atual:\s*(.+)",
}


def ler_email_inss(texto: str) -> list:
    """Tira de um ou mais e-mails do INSS: protocolo, serviço, data, unidade, status e despacho."""
    texto = html.unescape(str(texto or "")).replace("\r", "")
    partes = [m.start() for m in re.finditer(r"(?im)^\s*Protocolo:\s*\d", texto)]
    out = []
    for i, ini in enumerate(partes):
        fim = partes[i + 1] if i + 1 < len(partes) else len(texto)
        bloco = texto[ini:fim]
        d = {}
        for k, rx in CAMPOS_INSS.items():
            m = re.search(rx, bloco, re.I)
            d[k] = m.group(1).strip()[:300] if m else ""
        d["protocolo"] = re.sub(r"\D", "", d["protocolo"])
        d["status"] = d["status"].upper()
        m = re.search(r"Despacho:\s*(.+?)(?:\n\s*É possível acompanhar|\n\s*Atenciosamente|\Z)", bloco, re.I | re.S)
        desp = re.sub(r"\n{3,}", "\n\n", (m.group(1) if m else "")).strip()
        desp = re.sub(r"(?i)^prezad[oa]\s*\(a\)\s*senhor\s*\(a\)\s*,?\s*", "", desp).strip()
        d["despacho"] = desp[:4000]
        if d["protocolo"]:
            out.append(d)
    return out


def _status_por_email(st: str) -> str | None:
    s = _sem_acento(st)
    if "exig" in s:
        return "Com exigência"
    if "analise" in s or "pendente" in s or "protocol" in s:
        return "Protocolado – em análise"
    if "conclu" in s or "deferid" in s or "indeferid" in s:
        if "indeferid" in s:
            return "Concluído – indeferido"
        if "deferid" in s:
            return "Concluído – deferido"
        return "Concluído – ver resultado"
    return None


def aplicar_inss(L: Loja, u, itens: list, origem: str, quando: str | None = None) -> dict:
    """Atualiza os casos pelo protocolo. Sem caso: guarda em "inss_sem_caso" para alguém ligar."""
    atualizados, sem = [], []
    por_prot = {re.sub(r"\D", "", (c.get("inss") or {}).get("protocolo") or ""): c for c in L.estado["casos"].values()}
    por_prot.pop("", None)
    for d in itens:
        caso = por_prot.get(d["protocolo"])
        if not caso:
            chave = (d["protocolo"], d["status"])
            if not any((x["protocolo"], x["status"]) == chave for x in L.estado["inss_sem_caso"]):
                L.estado["inss_sem_caso"].append({**d, "id": secrets.token_hex(8), "em": quando or _agora(), "origem": origem})
                L.estado["inss_sem_caso"] = L.estado["inss_sem_caso"][-500:]
            sem.append(d)
            continue
        _aplicar_no_caso(caso, u, d, origem, quando)
        atualizados.append({"caso": caso["id"], "cliente": caso.get("cliente"), "status": caso.get("status"), "protocolo": d["protocolo"]})
    return {"atualizados": atualizados, "semCaso": sem}


def _aplicar_no_caso(caso, u, d, origem, quando=None):
    resp_antes = caso.get("resp")
    _aplicar_no_caso2(caso, u, d, origem, quando)
    AV.caso_mudou(None, u, caso, resp_antes, f"INSS informou “{d.get('status') or 'status alterado'}”")


def _aplicar_no_caso2(caso, u, d, origem, quando=None):
    inss = caso.setdefault("inss", {})
    for k in ("servico", "data", "unidade", "status", "despacho"):
        if d.get(k):
            inss[k] = d[k]
    inss["protocolo"] = d["protocolo"]
    inss["em"] = quando or _agora()
    m = re.match(r"(\d{2})/(\d{2})/(\d{4})$", d.get("data") or "")
    if m and not caso.get("protocoloEm"):
        caso["protocoloEm"] = f"{m.group(3)}-{m.group(2)}-{m.group(1)}"
    novo = _status_por_email(d.get("status", ""))
    antes = caso.get("status")
    if caso.get("etapa") == "administrativo" and novo and novo != antes:
        caso["status"] = novo
    movido = passo_automatico(caso, u) if caso.get("etapa") == "administrativo" and novo and novo != antes else None
    if novo == "Com exigência":
        base = datetime.now(FUSO).date()
        try:
            base = datetime.fromisoformat((quando or "").replace("Z", "+00:00")).astimezone(FUSO).date()
        except ValueError:
            pass
        caso["prazo"] = (base + timedelta(days=EXIGENCIA_DIAS)).isoformat()
    caso["novidade"] = True
    if novo == "Com exigência" and antes != novo:
        from .administrativo_api import nova_exig, recalc
        base_dia = (date.fromisoformat(caso["prazo"]) - timedelta(days=EXIGENCIA_DIAS)).isoformat() if caso.get("prazo") else ""
        nova_exig(caso, (d.get("despacho") or "Exigência do INSS")[:4000], caso.get("prazo", ""), base_dia, None, None, email=True)
        recalc(caso)
    caso["recado"] = {"txt": f"INSS: {d.get('status') or 'status alterado'}" + (f" – {d['despacho'][:400]}" if d.get("despacho") else ""),
                      "u": None, "em": _agora(), "inss": True}
    _hist(caso, u, "inss", status=d.get("status"), de=antes, para_status=caso.get("status"), origem=origem)
    if novo == "Com exigência" and antes != novo:  # exigência vai para quem cuida das exigências (Processo Administrativo)
        from .administrativo_api import passar_exigencia
        from .painel_agenda import tarefa_exigencia
        passar_exigencia(loja(), caso, u)
        tarefa_exigencia(loja(), caso, u, (d.get("despacho") or "")[:300])
    if movido:  # deferido/indeferido: o recado do INSS fica, e o caso vai para a fila da gestão na etapa nova
        caso["recado"]["txt"] = f"INSS: {d.get('status')} – " + AUTO_MSG.get(caso["etapa"], "")


# ---------------------------------------------------------------- caixa de e-mail vinculada (IMAP)
def _email_arq():
    return os.path.join(loja().pasta, "email.json")


def email_cfg() -> dict:
    p = _email_arq()
    if not os.path.exists(p):
        return {}
    from .storage import _f
    try:
        return json.loads(_f().decrypt(open(p, "rb").read()))
    except Exception:  # noqa: BLE001 – chave trocada ou arquivo corrompido
        return {}


def _email_gravar(d):
    from .storage import _f
    p = _email_arq()
    tmp = p + ".tmp"
    with open(tmp, "wb") as fh:
        fh.write(_f().encrypt(json.dumps(d).encode()))
    os.chmod(tmp, 0o600)
    os.replace(tmp, p)


IMAP = imaplib.IMAP4_SSL  # trocado nos testes
_busca_trava = threading.Lock()


def _texto_da_mensagem(msg) -> str:
    partes = []
    for p in (msg.walk() if msg.is_multipart() else [msg]):
        if p.get_content_maintype() != "text" or p.get_filename():
            continue
        try:
            t = p.get_payload(decode=True).decode(p.get_content_charset() or "utf-8", errors="replace")
        except Exception:  # noqa: BLE001
            continue
        if p.get_content_subtype() == "html":
            t = re.sub(r"(?i)<br\s*/?>|</p>|</div>|</li>|</tr>", "\n", t)
            t = re.sub(r"<[^>]+>", "", t)
        partes.append((p.get_content_subtype() == "plain", t))
    partes.sort(key=lambda x: not x[0])
    return partes[0][1] if partes else ""


def remetente_inss_ok(msg) -> bool:
    """O e-mail só mexe nos casos se vier de um endereço do governo (gov.br) e, quando o servidor de e-mail
    informa a autenticação (o Gmail sempre informa), se ela confirmou o remetente (DMARC ou DKIM do gov.br).
    Assim um e-mail falso, com "Protocolo:" e "Status atual:" copiados, não muda o status de um caso."""
    from email.utils import parseaddr
    rem = parseaddr(str(msg.get("From") or ""))[1].lower()
    dom = rem.rsplit("@", 1)[-1] if "@" in rem else ""
    if not (dom == "gov.br" or dom.endswith(".gov.br")):
        return False
    auts = [str(a).lower() for a in (msg.get_all("Authentication-Results") or [])]
    if not auts:
        return True
    for a in auts:
        if "dmarc=pass" in a:
            return True
        if re.search(r"dkim=pass[^;]*header\.(?:d|i)=@?(?:[\w-]+\.)*gov\.br\b", a):
            return True
    return False


def buscar_emails(u=None) -> dict:
    """Lê a caixa vinculada (somente leitura; não marca como lida) e aplica os e-mails do INSS novos."""
    cfg = email_cfg()
    if not cfg.get("usuario") or not cfg.get("senha"):
        raise HTTPException(400, "Nenhuma caixa de e-mail vinculada")
    if not _busca_trava.acquire(blocking=False):
        raise HTTPException(409, "Já há uma busca em andamento")
    L = loja()
    try:
        desde = (datetime.now(timezone.utc) - timedelta(days=int(cfg.get("dias") or 30))).strftime("%d-%b-%Y")
        novos, rejeitados = [], []
        try:
            M = IMAP(cfg.get("servidor") or "imap.gmail.com", 993, timeout=60)
            try:
                M.login(cfg["usuario"], cfg["senha"])
                M.select(cfg.get("pasta") or "INBOX", readonly=True)
                typ, data = M.search(None, "SINCE", desde, "BODY", '"status do seu requerimento"')
                ids = (data[0] or b"").split() if typ == "OK" else []
                with L.trava:
                    vistos = set(L.estado.get("inss_vistos") or [])
                for i in ids[-300:]:
                    typ, md = M.fetch(i, "(BODY.PEEK[])")
                    if typ != "OK" or not md or not isinstance(md[0], tuple):
                        continue
                    msg = email_lib.message_from_bytes(md[0][1])
                    mid = (msg.get("Message-ID") or "").strip() or f"{cfg['usuario']}:{i.decode()}"
                    if mid in vistos:
                        continue
                    if not remetente_inss_ok(msg):
                        rejeitados.append(mid)
                        continue
                    try:
                        quando = parsedate_to_datetime(msg.get("Date")).astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
                    except Exception:  # noqa: BLE001
                        quando = _agora()
                    novos.append((mid, quando, _texto_da_mensagem(msg)))
            finally:
                try:
                    M.logout()
                except Exception:  # noqa: BLE001
                    pass
        except HTTPException:
            raise
        except Exception as e:  # noqa: BLE001 – senha errada, sem rede etc.
            cfg["ultimoErro"] = f"{_agora()} – {type(e).__name__}: {str(e)[:200]}"
            _email_gravar(cfg)
            raise HTTPException(502, "Não consegui ler a caixa de e-mail. Confira o e-mail e a senha de app. (" + str(e)[:150] + ")")
        res = {"atualizados": [], "semCaso": [], "mensagens": len(novos), "recusados": len(rejeitados)}
        with L.trava:
            if rejeitados:  # remetente fora do gov.br ou sem autenticação: ignorados (e não lidos de novo)
                L.estado.setdefault("inss_vistos", []).extend(rejeitados)
                L.registrar(u, "inss_caixa_recusados", n=len(rejeitados))
            for mid, quando, txt in sorted(novos, key=lambda x: x[1]):
                r = aplicar_inss(L, u, ler_email_inss(txt), "caixa", quando)
                res["atualizados"] += r["atualizados"]
                res["semCaso"] += r["semCaso"]
                L.estado.setdefault("inss_vistos", []).append(mid)
            L.estado["inss_vistos"] = L.estado["inss_vistos"][-5000:]
            if novos or rejeitados:
                L.gravar()
                L.registrar(u, "inss_caixa", n=len(novos), casos=len(res["atualizados"]))
        cfg["ultimaBusca"] = _agora()
        cfg["ultimoErro"] = ""
        _email_gravar(cfg)
        return res
    finally:
        _busca_trava.release()


def laco_email(parar: threading.Event):
    """Busca automática a cada N minutos, se o administrador ligou."""
    while not parar.wait(60):
        try:
            cfg = email_cfg()
            if not cfg.get("auto") or not cfg.get("usuario"):
                continue
            ult = cfg.get("ultimaBusca") or ""
            minutos = max(5, int(cfg.get("minutos") or 20))
            if ult:
                passado = datetime.now(timezone.utc) - datetime.fromisoformat(ult.replace("Z", "+00:00"))
                if passado < timedelta(minutes=minutos):
                    continue
            buscar_emails(None)
        except Exception:  # noqa: BLE001 – o erro fica anotado em email.json e aparece na tela
            pass


# ---------------------------------------------------------------- rotas
def _publico(u: User):
    return {"id": u.id, "nome": u.name}


@router.get("/sessao")
def sessao(request: Request, db=Depends(get_db)):
    u = optional_user(request, db)
    if not u:
        return {"usuario": None, "login": "/?next=/painel/"}
    if not has(u, "painel"):
        return {"usuario": None, "semAcesso": True, "nome": u.name}
    from .security import _th, COOKIE
    from .models import SessionToken
    st = db.get(SessionToken, _th(request.cookies.get(COOKIE, "")))
    return {"usuario": _publico(u), "csrf": st.csrf if st else ""}


@router.get("/estado")
def estado(user=Depends(painel_user), db=Depends(get_db)):
    L = loja()
    pessoas = sorted((_publico(x) for x in db.scalars(select(User).where(User.active == True))), key=lambda x: x["nome"])  # noqa: E712
    with L.trava:
        cfg = _config(L, db)
        g = gestor(user, cfg)
        pedidos = L.estado["pedidos"]
        casos = [c for c in L.estado["casos"].values() if _ve_caso(user, cfg, c, pedidos)]
        ids = {c["id"] for c in casos}
        cids = set(minhas_cidades(user, cfg))
        peds = [p for p in pedidos.values() if g or p["caso"] in ids or p["cidade"] in cids or p.get("criadoPor") == user.id]
        e = email_cfg() if user.role == "admin" or g else {}
        from . import painel_agenda as A, painel_avisos as AV
        casos = [{**c, "desde": desde(c)} for c in casos]
        return {
            "eu": {**_publico(user), "gestor": g, "admin": user.role == "admin", "cidades": sorted(cids),
                   "funcoes": funcoes_de(cfg, user.id), "mods": A.modulos(user)},
            "etapas": [{"k": k, "nome": ETAPAS[k][0], "status": ETAPAS[k][1]} for k in ORDEM], "especies": ESPECIES,
            "proxima": [{"etapa": a, "status": b, "para": c} for (a, b), c in PROXIMA.items()],
            "pessoas": pessoas,
            "config": {"cidades": cfg.get("cidades") or [], "gestores": cfg.get("gestores") or [], "padrao": bool(cfg.get("padrao")),
                       "funcoes": cfg.get("funcoes") or {}, "checklists": cfg.get("checklists") or {}, "sla": cfg.get("sla") or {},
                       "escala": cfg.get("escala") or [], "almoco": cfg.get("almoco") or ALMOCO_PADRAO, "cores": cores(cfg, pessoas)},
            "casos": casos, "pedidos": peds,
            "agenda": A.visiveis(L, user, cfg), "tiposAtendimento": A.TIPOS_AT, "backup": None,
            "fichasNovas": A.fichas_novas(L, user, cfg, db), "prazosJud": A.prazos_judiciais(user, casos),
            "prazosDia": A.prazos_do_dia(user, cfg),
            "assinaturas": _assinaturas(user),
            "inssSemCaso": L.estado.get("inss_sem_caso") or [],
            "avisosModelos": L.estado.get("avisos_modelos") or {},
            "audiencias": AV._visiveis_auds(L), "audDetectadas": AV.detectadas(L, user),
            "email": {"usuario": e.get("usuario", ""), "auto": bool(e.get("auto")), "minutos": e.get("minutos") or 20,
                      "ultimaBusca": e.get("ultimaBusca", ""), "ultimoErro": e.get("ultimoErro", ""), "vinculada": bool(e.get("senha"))} if (g or user.role == "admin") else None,
            "rev": L.estado["rev"],
        }


def _assinaturas(user):
    """Envelopes de assinatura eletrônica (Tramitação) que o Meu Painel mostra; ver app/assinaturas_api.py."""
    from . import assinaturas_api as AS
    try:
        return AS.para_painel(user)
    except Exception:  # noqa: BLE001 – o painel abre mesmo se o arquivo das assinaturas tiver problema
        return []


@router.get("/rev")
def rev(user=Depends(painel_user)):
    return {"rev": loja().estado["rev"]}


@router.post("/casos")
async def novo_caso(request: Request, user=Depends(painel_user), db=Depends(get_db)):
    """START: a gestora abre o caso e já pode mandar para a pessoa do Administrativo, com um recado."""
    d = await _corpo(request)
    L = loja()
    with L.trava:
        cfg = _config(L, db)
        if not gestor(user, cfg):
            raise HTTPException(403, "Só a gestão (Bruna ou o administrador) dá o Start em um caso")
        cli = _texto(d.get("cliente"), "cliente")
        if not cli:
            raise HTTPException(400, "Informe o cliente")
        etapa = d.get("etapa") or "administrativo"
        if etapa not in ETAPAS or etapa == "encerrado":
            raise HTTPException(400, "Etapa inválida")
        resp = _usuario_valido(db, d.get("resp"))
        cid = secrets.token_hex(8)
        caso = {"id": cid, "cliente": cli, **{k: _texto(d.get(k), k) for k in ("cpf", "cidade", "servico", "processo", "obs", "faltantes", "telefone")},
                **{k: d.get(k) if DIA_RX.match(str(d.get(k) or "")) else "" for k in ("aguardar", "protocoloEm")},
                "etapa": etapa, "status": ETAPAS[etapa][1][0], "resp": resp, "criado": _agora(), "criadoPor": user.id,
                "inss": {"protocolo": re.sub(r"\D", "", _texto(d.get("protocolo"), "protocolo"))} if d.get("protocolo") else {},
                "prazo": d.get("prazo") if DIA_RX.match(str(d.get("prazo") or "")) else "", "hist": [],
                "desde": _agora(), "check": {}}
        rec = _texto(d.get("recado"), "obs")
        if rec:
            caso["recado"] = {"txt": rec, "u": user.id, "em": _agora()}
        caso["novidade"] = bool(resp and resp != user.id)
        _hist(caso, user, "start", etapaPara=etapa, para=resp, recado=rec)
        L.estado["casos"][cid] = caso
        ag = d.get("agendaId")
        if ag and ag in (L.estado.get("agenda") or {}):
            L.estado["agenda"][ag]["caso"] = cid
        L.gravar()
        L.registrar(user, "start", caso=cid, cliente=cli)
        AV.caso_mudou(db, user, caso, None)
        return caso


@router.post("/casos/importar")
async def importar(request: Request, user=Depends(painel_user), db=Depends(get_db)):
    """Traz a planilha de controle da Bruna (lida no navegador): uma linha = um caso no Administrativo.
    Pula quem já tem caso aberto com o mesmo nome e espécie."""
    d = await _corpo(request, 5_000_000)
    linhas = d.get("linhas")
    if not isinstance(linhas, list) or len(linhas) > 5000:
        raise HTTPException(400, "Planilha inválida")
    L = loja()
    with L.trava:
        cfg = _config(L, db)
        if not gestor(user, cfg):
            raise HTTPException(403, "Só a gestão importa a planilha")
        resp = _usuario_valido(db, d.get("resp"))
        chave = lambda cli, esp: (_sem_acento(cli), _sem_acento(esp))
        abertos = {chave(c.get("cliente"), c.get("servico")) for c in L.estado["casos"].values() if c.get("etapa") != "encerrado"}
        criados, pulados = 0, 0
        for x in linhas:
            if not isinstance(x, dict):
                continue
            cli = _texto(x.get("cliente"), "cliente")
            if not cli:
                continue
            esp = _texto(x.get("servico"), "servico")
            if chave(cli, esp) in abertos:
                pulados += 1
                continue
            et = x.get("etapa") if x.get("etapa") in ETAPAS else "administrativo"
            st = x.get("status") if x.get("status") in ETAPAS[et][1] else ETAPAS[et][1][0]
            quem = resp
            if x.get("resp"):
                try:
                    quem = _usuario_valido(db, x.get("resp"))
                except HTTPException:
                    quem = resp
            prot = re.sub(r"\D", "", _texto(x.get("protocolo"), "protocolo"))
            cid = secrets.token_hex(8)
            caso = {"id": cid, "cliente": cli, "servico": esp, "cpf": _texto(x.get("cpf"), "cpf"), "cidade": _texto(x.get("cidade"), "cidade"),
                    "processo": _texto(x.get("processo"), "processo"),
                    "obs": _texto(x.get("obs"), "obs"), "faltantes": _texto(x.get("faltantes"), "faltantes"), "telefone": _texto(x.get("telefone"), "telefone"),
                    **{k: x.get(k) if DIA_RX.match(str(x.get(k) or "")) else "" for k in DATAS},
                    "etapa": et, "status": st, "resp": quem, "criado": _agora(), "criadoPor": user.id, "desde": _agora(), "check": {},
                    "inss": {"protocolo": prot} if prot else {}, "hist": [], "novidade": bool(quem and quem != user.id)}
            _hist(caso, user, "importado", etapaPara=et, para=quem)
            L.estado["casos"][cid] = caso
            abertos.add(chave(cli, esp))
            criados += 1
        L.gravar()
        L.registrar(user, "importacao", n=criados)
        return {"criados": criados, "pulados": pulados}


@router.patch("/casos/{cid}")
async def editar_caso(cid: str, request: Request, user=Depends(painel_user), db=Depends(get_db)):
    """Dados do caso e status DENTRO da etapa (ex.: Pendente → Protocolado). Só quem está com o caso ou a gestão."""
    d = await _corpo(request)
    L = loja()
    with L.trava:
        cfg = _config(L, db)
        caso = _caso(L, cid)
        g = gestor(user, cfg)
        if not (g or caso.get("resp") == user.id):
            raise HTTPException(403, "O caso não está com você")
        resp_antes = caso.get("resp")
        mud = []
        for k in ("cliente", "cpf", "cidade", "servico", "processo", "obs", "faltantes", "telefone"):
            if k in d:
                v = _texto(d[k], k)
                if k == "cliente" and not v:
                    raise HTTPException(400, "Informe o cliente")
                if v != caso.get(k, ""):
                    caso[k] = v
                    mud.append(k)
        if "protocolo" in d:
            p = re.sub(r"\D", "", _texto(d["protocolo"], "protocolo"))
            if p != (caso.get("inss") or {}).get("protocolo", ""):
                caso.setdefault("inss", {})["protocolo"] = p
                mud.append("protocolo")
        for k in DATAS:
            if k in d:
                p = str(d[k] or "")
                if p and not DIA_RX.match(p):
                    raise HTTPException(400, "Data inválida")
                if p != caso.get(k, ""):
                    caso[k] = p
                    mud.append(k)
        if isinstance(d.get("check"), list):
            lista = (cfg.get("checklists") or {}).get(caso["etapa"]) or []
            novo = [bool(x) for x in d["check"][:len(lista)]]
            if novo != ((caso.get("check") or {}).get(caso["etapa"]) or []):
                caso.setdefault("check", {})[caso["etapa"]] = novo
                mud.append("checklist")
        movido = None
        if "status" in d and d["status"] != caso.get("status"):
            if d["status"] not in ETAPAS[caso["etapa"]][1]:
                raise HTTPException(400, "Status inválido para esta etapa")
            prox = AUTO.get((caso["etapa"], d["status"]))
            if prox and not check_ok(cfg, caso) and not (d.get("forcar") and g):
                raise HTTPException(400, f"Checklist incompleto: para marcar \"{d['status']}\", complete o checklist de {ETAPAS[caso['etapa']][0]}.")
            _hist(caso, user, "status", de=caso.get("status"), para_status=d["status"], etapa=caso["etapa"])
            caso["status"] = d["status"]
            mud.append("status")
            movido = passo_automatico(caso, user)
        if d.get("visto") and caso.get("resp") == user.id:
            caso["novidade"] = False
        if mud:
            caso["atualizado"] = _agora()
            L.registrar(user, "editar", caso=cid, cliente=caso.get("cliente"), campos=mud)
        if movido:
            L.registrar(user, "auto", caso=cid, cliente=caso.get("cliente"), para=caso["etapa"])
        L.gravar()
        AV.caso_mudou(db, user, caso, resp_antes, AV.descrever(mud, caso))
        return {**caso, "autoMovido": movido} if movido else caso


@router.post("/casos/{cid}/encaminhar")
async def encaminhar(cid: str, request: Request, user=Depends(painel_user), db=Depends(get_db)):
    """Concluir e encaminhar: muda de etapa e/ou de pessoa, com recado para quem recebe.
    A gestão escolhe a pessoa. Os demais encaminham para a próxima etapa e o caso cai na fila da gestão
    (a Bruna escolhe quem faz). Mudar de etapa exige o checklist da etapa atual completo (a gestão pode forçar)."""
    d = await _corpo(request)
    L = loja()
    with L.trava:
        cfg = _config(L, db)
        caso = _caso(L, cid)
        g = gestor(user, cfg)
        if not (g or caso.get("resp") == user.id):
            raise HTTPException(403, "O caso não está com você")
        etapa = d.get("etapa") or caso["etapa"]
        if etapa not in ETAPAS:
            raise HTTPException(400, "Etapa inválida")
        if etapa != caso["etapa"] and caso["etapa"] != "distribuicao" and not check_ok(cfg, caso) and not (d.get("forcar") and g):
            raise HTTPException(400, f"Checklist incompleto em {ETAPAS[caso['etapa']][0]}. Marque os itens antes de encaminhar.")
        if g:
            para = _usuario_valido(db, d.get("resp"))
        else:
            if etapa == caso["etapa"]:
                raise HTTPException(400, "Escolha a próxima etapa")
            para = None  # vai para a fila da gestão
        if etapa == "encerrado":
            para = None
        rec = _texto(d.get("recado"), "obs")
        de_etapa, de_resp = caso["etapa"], caso.get("resp")
        if etapa != de_etapa:
            caso["etapa"] = etapa
            caso["status"] = ETAPAS[etapa][1][0]
            caso["desde"] = _agora()
            if etapa != "administrativo":
                caso["prazo"] = "" if de_etapa == "administrativo" else caso.get("prazo", "")
        caso["resp"] = para
        caso["recado"] = {"txt": rec, "u": user.id, "em": _agora(), "de": de_etapa} if rec else caso.get("recado") if etapa == de_etapa else None
        caso["novidade"] = bool(para and para != user.id)
        _hist(caso, user, "encaminhar" if etapa != de_etapa else "atribuir", etapaDe=de_etapa, etapaPara=etapa,
              etapa=etapa, deResp=de_resp, para=para, recado=rec)
        L.gravar()
        L.registrar(user, "encaminhar", caso=cid, cliente=caso.get("cliente"), de=de_etapa, para=etapa, resp=para)
        AV.caso_mudou(db, user, caso, de_resp, f"passou para {ETAPAS[etapa][0]}" if etapa != de_etapa else "")
        return caso


@router.delete("/casos/{cid}")
def excluir_caso(cid: str, user=Depends(painel_user), db=Depends(get_db)):
    L = loja()
    with L.trava:
        cfg = _config(L, db)
        if not gestor(user, cfg):
            raise HTTPException(403, "Só a gestão exclui casos")
        caso = _caso(L, cid)
        del L.estado["casos"][cid]
        for pid in [k for k, p in L.estado["pedidos"].items() if p["caso"] == cid]:
            del L.estado["pedidos"][pid]
        for a in (L.estado.get("agenda") or {}).values():
            if a.get("caso") == cid:
                a["caso"] = None
        L.gravar()
        L.registrar(user, "excluir", caso=cid, cliente=caso.get("cliente"))
        return {"ok": True}


# ---- pedidos de documento (fila da cidade)
@router.post("/casos/{cid}/pedidos")
async def pedir_documento(cid: str, request: Request, user=Depends(painel_user), db=Depends(get_db)):
    d = await _corpo(request)
    L = loja()
    with L.trava:
        cfg = _config(L, db)
        caso = _caso(L, cid)
        if not (gestor(user, cfg) or caso.get("resp") == user.id):
            raise HTTPException(403, "O caso não está com você")
        cidade = _texto(d.get("cidade") or caso.get("cidade"), "cidade")
        if cidade not in [c["nome"] for c in cfg.get("cidades") or []]:
            raise HTTPException(400, "Escolha a cidade que vai providenciar o documento")
        docs = _texto(d.get("docs"), "obs")
        if not docs:
            raise HTTPException(400, "Diga quais documentos faltam")
        pid = secrets.token_hex(8)
        p = {"id": pid, "caso": cid, "cliente": caso.get("cliente"), "cidade": cidade, "docs": docs, "status": "pendente",
             "criadoPor": user.id, "em": _agora(), "assumido": None, "resposta": ""}
        L.estado["pedidos"][pid] = p
        _hist(caso, user, "pedido", cidade=cidade, recado=docs)
        L.gravar()
        L.registrar(user, "pedido", caso=cid, cliente=caso.get("cliente"), cidade=cidade)
        da_cidade = next((c.get("usuarios") or [] for c in cfg.get("cidades") or [] if c["nome"] == cidade), [])
        AV.avisar(da_cidade, user, "painel", f"{AV._primeiro(user)} pediu à cidade {cidade} documentos de {(caso.get('cliente') or '')[:80]}: {docs[:160]}",
                  "/painel/?caso=" + cid)
        return p


@router.patch("/pedidos/{pid}")
async def mexer_pedido(pid: str, request: Request, user=Depends(painel_user), db=Depends(get_db)):
    """assumir | atendido (com resposta) | cancelar (quem pediu ou a gestão) | reabrir"""
    d = await _corpo(request)
    L = loja()
    with L.trava:
        cfg = _config(L, db)
        if not ID_RX.match(pid) or pid not in L.estado["pedidos"]:
            raise HTTPException(404, "Pedido não encontrado")
        p = L.estado["pedidos"][pid]
        g = gestor(user, cfg)
        da_cidade = p["cidade"] in minhas_cidades(user, cfg)
        acao = d.get("acao")
        caso = L.estado["casos"].get(p["caso"])
        if acao == "assumir":
            if not (da_cidade or g):
                raise HTTPException(403, "O pedido é de outra cidade")
            p["assumido"], p["assumidoEm"] = user.id, _agora()
        elif acao == "atendido":
            if not (da_cidade or g):
                raise HTTPException(403, "O pedido é de outra cidade")
            p["status"], p["resposta"], p["atendidoEm"] = "atendido", _texto(d.get("resposta"), "obs"), _agora()
            p["assumido"] = p.get("assumido") or user.id
            p["visto"] = False
            if caso:
                caso["novidade"] = True
                _hist(caso, user, "pedido_atendido", cidade=p["cidade"], recado=p["resposta"])
        elif acao == "cancelar":
            if not (g or p.get("criadoPor") == user.id):
                raise HTTPException(403, "Só quem pediu ou a gestão cancela")
            p["status"] = "cancelado"
        elif acao == "reabrir":
            if not (g or p.get("criadoPor") == user.id or da_cidade):
                raise HTTPException(403, "Sem permissão")
            p["status"] = "pendente"
        elif acao == "visto":
            p["visto"] = True
        else:
            raise HTTPException(400, "Ação inválida")
        L.gravar()
        if acao != "visto":
            L.registrar(user, "pedido_" + acao, caso=p["caso"], cliente=p.get("cliente"), cidade=p["cidade"])
        if acao == "atendido":
            AV.avisar([p.get("criadoPor"), (caso or {}).get("resp")], user, "painel",
                      f"{AV._primeiro(user)} atendeu o pedido de documentos de {(p.get('cliente') or '')[:80]} ({p['cidade']})"
                      + (f": {p['resposta'][:160]}" if p.get("resposta") else "."), "/painel/?caso=" + p["caso"])
        return p


# ---- e-mails do INSS
@router.post("/inss/colar")
async def colar_email(request: Request, user=Depends(painel_user), db=Depends(get_db)):
    d = await _corpo(request, 2_000_000)
    itens = ler_email_inss(d.get("texto") or "")
    if not itens:
        raise HTTPException(400, "Não achei o protocolo no texto. Cole o e-mail inteiro do INSS.")
    L = loja()
    with L.trava:
        r = aplicar_inss(L, user, itens, "colado")
        L.gravar()
        L.registrar(user, "inss_colado", n=len(itens), casos=len(r["atualizados"]))
    return {"lidos": itens, **r}


@router.post("/inss/ligar")
async def ligar_email(request: Request, user=Depends(painel_user), db=Depends(get_db)):
    """Liga um e-mail sem caso a um caso existente (o protocolo passa a ser do caso) ou o descarta."""
    d = await _corpo(request)
    L = loja()
    with L.trava:
        cfg = _config(L, db)
        item = next((x for x in L.estado["inss_sem_caso"] if x.get("id") == d.get("id")), None)
        if not item:
            raise HTTPException(404, "E-mail não encontrado")
        if d.get("descartar"):
            if not gestor(user, cfg):
                raise HTTPException(403, "Só a gestão descarta")
            L.estado["inss_sem_caso"].remove(item)
        else:
            caso = _caso(L, d.get("caso") or "")
            if not (gestor(user, cfg) or caso.get("resp") == user.id):
                raise HTTPException(403, "O caso não está com você")
            prot = item["protocolo"]
            for outro in [x for x in L.estado["inss_sem_caso"] if x["protocolo"] == prot]:
                _aplicar_no_caso(caso, user, outro, "ligado", outro.get("em"))
                L.estado["inss_sem_caso"].remove(outro)
        L.gravar()
        L.registrar(user, "inss_ligar", caso=d.get("caso"), protocolo=item["protocolo"])
        return {"ok": True}


@router.put("/email")
async def configurar_email(request: Request, user=Depends(painel_user), db=Depends(get_db)):
    if user.role != "admin":
        raise HTTPException(403, "Só o administrador vincula a caixa de e-mail")
    d = await _corpo(request)
    cfg = email_cfg()
    if d.get("desvincular"):
        if os.path.exists(_email_arq()):
            os.remove(_email_arq())
        loja().registrar(user, "email_desvinculado")
        return {"ok": True}
    usuario = str(d.get("usuario") or "").strip()[:200]
    if usuario and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", usuario):
        raise HTTPException(400, "E-mail inválido")
    if usuario:
        cfg["usuario"] = usuario
    senha = re.sub(r"\s", "", str(d.get("senha") or ""))[:100]
    if senha:
        cfg["senha"] = senha
    if not cfg.get("usuario") or not cfg.get("senha"):
        raise HTTPException(400, "Informe o e-mail e a senha de app")
    cfg["auto"] = bool(d.get("auto"))
    m = d.get("minutos")
    cfg["minutos"] = m if isinstance(m, int) and not isinstance(m, bool) and 5 <= m <= 1440 else 20
    _email_gravar(cfg)
    loja().registrar(user, "email_vinculado", usuario=cfg["usuario"])
    return {"ok": True}


@router.post("/email/buscar")
def buscar_agora(user=Depends(painel_user), db=Depends(get_db)):
    L = loja()
    with L.trava:
        cfg = _config(L, db)
    if not (user.role == "admin" or gestor(user, cfg)):
        raise HTTPException(403, "Só a gestão busca os e-mails")
    return buscar_emails(user)


# ---- configuração (cidades e gestores)
@router.put("/config")
async def configurar(request: Request, user=Depends(painel_user), db=Depends(get_db)):
    d = await _corpo(request)
    L = loja()
    with L.trava:
        cfg = _config(L, db)
        if not (user.role == "admin" or gestor(user, cfg)):
            raise HTTPException(403, "Só a gestão altera a configuração")
        validos = {u.id for u in db.scalars(select(User))}
        cids, vistos = [], set()
        for c in (d.get("cidades") or [])[:50]:
            if not isinstance(c, dict):
                continue
            nome = _texto(c.get("nome"), "cidade")
            if not nome or nome in vistos:
                continue
            vistos.add(nome)
            cids.append({"nome": nome, "usuarios": sorted({str(x) for x in (c.get("usuarios") or []) if str(x) in validos})})
        fun = cfg.get("funcoes") or {}
        if isinstance(d.get("funcoes"), dict):
            fun = {}
            for uid, fs in list(d["funcoes"].items())[:500]:
                if str(uid) in validos and isinstance(fs, list):
                    v = sorted({f for f in fs if f in FUNCOES}, key=FUNCOES.index)
                    if v:
                        fun[str(uid)] = v
            gest = sorted(u for u, fs in fun.items() if "gestao" in fs)
        else:
            gest = sorted({str(x) for x in (d.get("gestores") or []) if str(x) in validos})
        if user.role != "admin" and user.id in (cfg.get("gestores") or []) and user.id not in gest:
            gest = sorted(set(gest) | {user.id})  # a gestora não tira a gestão de si mesma
            fun[user.id] = sorted(set(fun.get(user.id, [])) | {"gestao"}, key=FUNCOES.index)
        for uid in gest:  # quem é gestor tem a função gestão
            if "gestao" not in fun.get(uid, []):
                fun[uid] = sorted(set(fun.get(uid, [])) | {"gestao"}, key=FUNCOES.index)
        chk = cfg.get("checklists") or {}
        if isinstance(d.get("checklists"), dict):
            chk = {k: [_texto(x, "faltantes")[:200] for x in (v or [])[:30] if _texto(x, "faltantes")]
                   for k, v in d["checklists"].items() if k in ETAPAS and k not in ("distribuicao", "encerrado") and isinstance(v, list)}
        sla = cfg.get("sla") or {}
        if isinstance(d.get("sla"), dict):
            sla = {k: v for k, v in d["sla"].items() if k in ETAPAS and isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= 365}
        cor = dict(cfg.get("cores") or {})
        if isinstance(d.get("cores"), dict):
            cor.update({str(k): v for k, v in d["cores"].items() if str(k) in validos and COR_RX.match(str(v))})
        esc = cfg.get("escala") or []
        if isinstance(d.get("escala"), list):
            esc = []
            for e in d["escala"][:100]:
                if not isinstance(e, dict) or str(e.get("usuario")) not in validos or e.get("cidade") not in vistos:
                    continue
                dia = e.get("dia")
                ini, fim = str(e.get("inicio") or "08:30"), str(e.get("fim") or "17:30")
                iv = e.get("intervalo")
                if dia not in (1, 2, 3, 4, 5) or isinstance(dia, bool) or not HORA_RX.match(ini) or not HORA_RX.match(fim) or fim <= ini:
                    continue
                esc.append({"id": secrets.token_hex(6), "usuario": str(e["usuario"]), "cidade": e["cidade"], "dia": dia, "inicio": ini, "fim": fim,
                            "intervalo": iv if iv in (15, 20, 30, 45, 60, 90, 120) else 60})
        alm = cfg.get("almoco") or ALMOCO_PADRAO
        if isinstance(d.get("almoco"), list) and len(d["almoco"]) == 2 and all(HORA_RX.match(str(x)) for x in d["almoco"]):
            alm = [str(x) for x in d["almoco"]]
        L.estado["config"] = {"cidades": cids, "gestores": gest, "funcoes": fun, "checklists": chk, "sla": sla,
                              "cores": cor, "escala": esc, "almoco": alm}
        L.gravar()
        L.registrar(user, "config")
        return L.estado["config"]


# ---- tela Usuários (só o administrador): cidade e funções de cada pessoa no Meu Painel, sem passar pela aba Configurar
def _admin(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(403, "Somente o administrador")
    return user


@router.get("/pessoas")
def pessoas_config(user=Depends(_admin), db=Depends(get_db)):
    L = loja()
    with L.trava:
        cfg = _config(L, db)
    por = {}
    for c in cfg.get("cidades") or []:
        for uid in c.get("usuarios") or []:
            por.setdefault(uid, {"cidades": [], "funcoes": []})["cidades"].append(c["nome"])
    for uid, fs in (cfg.get("funcoes") or {}).items():
        por.setdefault(uid, {"cidades": [], "funcoes": []})["funcoes"] = list(fs)
    return {"funcoes": [[k, FUNCOES_NOME[k]] for k in FUNCOES], "cidades": [c["nome"] for c in cfg.get("cidades") or []], "por": por}


@router.patch("/pessoas/{uid}")
async def pessoa_config(uid: str, request: Request, user=Depends(_admin), db=Depends(get_db)):
    d = await _corpo(request)
    if not db.get(User, uid):
        raise HTTPException(404, "Usuário não encontrado")
    L = loja()
    with L.trava:
        cfg = {k: v for k, v in _config(L, db).items() if k != "padrao"}
        if isinstance(d.get("cidades"), list):
            quer = {str(x) for x in d["cidades"]}
            novas = []
            for c in cfg.get("cidades") or []:
                us = set(c.get("usuarios") or [])
                (us.add if c["nome"] in quer else us.discard)(uid)
                novas.append({**c, "usuarios": sorted(us)})
            cfg["cidades"] = novas
        if isinstance(d.get("funcoes"), list):
            fun = dict(cfg.get("funcoes") or {})
            v = sorted({f for f in d["funcoes"] if f in FUNCOES}, key=FUNCOES.index)
            if v:
                fun[uid] = v
            else:
                fun.pop(uid, None)
            cfg["funcoes"] = fun
            cfg["gestores"] = sorted(u for u, fs in fun.items() if "gestao" in fs)
        L.estado["config"] = cfg
        L.gravar()
        L.registrar(user, "config", alvo=uid)
        return {"cidades": [c["nome"] for c in cfg["cidades"] if uid in c.get("usuarios", [])], "funcoes": (cfg.get("funcoes") or {}).get(uid, [])}
