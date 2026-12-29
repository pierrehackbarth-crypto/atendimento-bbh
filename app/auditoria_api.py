"""Auditoria (tela Usuários, só o administrador): quem fez o quê no THANOS.

Não cria registro novo: junta e traduz o que cada módulo já anota.
  - Controle de Prazos ..... data/prazos/atividade.jsonl (exclusão, troca de equipe, responsável, providência, cumprido…)
  - Financeiro / RPV ....... data/financeiro/atividade.jsonl (importação e ajustes de mês)
  - Complemento Positivo ... data/financeiro/complemento/atividade.jsonl (criação, alteração, exclusão, recibos)
  - Acesso e cadastro ...... tabela audit_events (entradas, senhas erradas, usuários, fichas, petições)
Nunca mostra conteúdo de ficha, documento ou transcrição: só a ação, a pessoa, a data e a referência.
"""
import json, os
from datetime import datetime
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends
from sqlalchemy import select
from .config import get_settings
from .models import User, AuditEvent
from .security import get_db
from .admin_api import admin_user

router = APIRouter(prefix="/api/admin")
FUSO = ZoneInfo("America/Sao_Paulo")
EQUIPE = {1: "Beta", 2: "Alfa", None: "A definir"}
MODULOS = {"prazos": "Controle de Prazos", "rpv": "Financeiro · RPV Bancos", "complemento": "Financeiro · Complemento Positivo",
           "acesso": "Acesso e usuários", "atendimento": "Atendimento", "peticoes": "Petições Iniciais", "painel": "Meu Painel", "administrativo": "Processo Administrativo"}
LIMITE = 20000  # linhas lidas do fim de cada arquivo


def _brl(v):
    try:
        return "R$ " + f"{float(v):,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    except (TypeError, ValueError):
        return ""


def _jsonl(caminho):
    try:
        with open(caminho, encoding="utf-8") as f:
            linhas = f.read().splitlines()[-LIMITE:]
    except FileNotFoundError:
        return []
    out = []
    for l in linhas:
        try:
            out.append(json.loads(l))
        except ValueError:
            pass
    return out


def _dia(d):
    return "/".join(reversed(d.split("-"))) if d else ""


def _prazos(nomes):
    from .prazos_api import loja
    L = loja()
    pessoas = {p.get("id"): p.get("nome") for p in ((L.estado.get("config") or {}).get("pessoas") or [])}
    out = []
    for r in _jsonl(L.log):
        a, proc = r.get("a"), r.get("p") or ""
        cli = r.get("c") or ""
        if not cli and r.get("d") and r.get("id"):  # registros antigos: busca o cliente no próprio prazo, se ainda existir
            it = ((L.estado["dias"].get(r["d"]) or {}).get("items") or {}).get(r["id"])
            cli = (it or {}).get("cliente") or ""
        ref = " · ".join(x for x in (f"processo {proc}" if proc else "", cli, f"prazo de {_dia(r.get('d'))}" if r.get("d") else "") if x)
        quem = r.get("u")
        if a == "exclusao":
            txt = "Excluiu o prazo" + (f" (equipe {EQUIPE.get(r.get('eq'), '?')})" if "eq" in r else "")
        elif a == "equipe":
            txt = (f"Trocou a equipe do prazo: {EQUIPE.get(r.get('de'), '?')} → {EQUIPE.get(r.get('para'), '?')}"
                   if "para" in r else "Trocou a equipe do prazo")
        elif a == "responsavel":
            de, para = pessoas.get(r.get("de")) or r.get("de") or "ninguém", pessoas.get(r.get("para")) or r.get("para") or "ninguém"
            txt = f"Trocou o responsável do prazo: {de} → {para}"
        elif a == "providencia":
            txt = "Lançou ou alterou a providência"
        elif a == "obs":
            txt = "Alterou as observações"
        elif a == "ed":
            txt = "Marcou os embargos de declaração (ED) como vistos"
        elif a == "cumprido":
            txt = "Marcou o prazo como cumprido"
        elif a == "reaberto":
            txt = "Reabriu o prazo"
        elif a == "baixa":
            txt, quem = "Baixa automática do prazo (pela planilha importada)", r.get("por") or quem
        elif a == "importacao":
            n = int(r.get("n") or 0)
            txt, ref = f"Importou {n} {'prazo' if n == 1 else 'prazos'} da planilha do eproc", f"dia {_dia(r.get('d'))}" if r.get("d") else ""
        elif a == "apagar_lote":
            txt, ref = f"Apagou {r.get('n', 0)} prazos em lote", ""
        elif a == "config":
            txt, ref = "Alterou as configurações dos prazos", ""
        else:
            txt = a or "?"
        out.append({"t": r.get("t", ""), "u": quem, "m": "prazos", "a": a, "txt": txt, "ref": ref})
    return out


def _rpv():
    pasta = os.path.abspath(get_settings().financeiro_dir)
    out = []
    for r in _jsonl(os.path.join(pasta, "atividade.jsonl")):
        a, mes = r.get("a"), r.get("mes", "")
        txt = {"importacao": f"Importou o mês ({r.get('contas', 0)} contas)", "alteracao": "Conferiu ou ajustou lançamentos"}.get(a, a)
        out.append({"t": r.get("t", ""), "u": r.get("u"), "m": "rpv", "a": a, "txt": txt, "ref": f"mês {mes[5:]}/{mes[:4]}" if mes else ""})
    return out


def _complemento():
    pasta = os.path.join(os.path.abspath(get_settings().financeiro_dir), "complemento")
    out = []
    for r in _jsonl(os.path.join(pasta, "atividade.jsonl")):
        a = r.get("a")
        txt = {"criacao": "Criou a prestação de contas", "alteracao": "Alterou a prestação de contas",
               "exclusao": "Excluiu a prestação de contas", "importacao": f"Importou {r.get('quantidade', 0)} {'prestação' if r.get('quantidade') == 1 else 'prestações'} de contas",
               "recibo": f"Lançou o recibo nº {r.get('numero', '')} de {_brl(r.get('valor'))}"}.get(a, a)
        out.append({"t": r.get("t", ""), "u": r.get("u"), "m": "complemento", "a": a, "txt": txt, "ref": r.get("cliente") or ""})
    return out


def _painel():
    pasta = os.path.abspath(get_settings().painel_dir)
    from .painel_api import ETAPAS
    nome = lambda k: ETAPAS.get(k, (k or "?",))[0]
    out = []
    for r in _jsonl(os.path.join(pasta, "atividade.jsonl")):
        a = r.get("a")
        txt = {"start": "Deu o Start em um caso", "editar": "Alterou o caso (" + ", ".join(r.get("campos") or []) + ")",
               "encaminhar": f"Encaminhou o caso: {nome(r.get('de'))} → {nome(r.get('para'))}", "excluir": "Excluiu o caso",
               "pedido": f"Pediu documento à cidade {r.get('cidade', '')}", "pedido_assumir": f"Assumiu pedido de documento ({r.get('cidade', '')})",
               "pedido_atendido": f"Atendeu pedido de documento ({r.get('cidade', '')})", "pedido_cancelar": "Cancelou pedido de documento",
               "pedido_reabrir": "Reabriu pedido de documento", "inss_colado": f"Leu {r.get('n', 0)} e-mail(s) do INSS colado(s)",
               "inss_caixa": f"Leu {r.get('n', 0)} e-mail(s) do INSS na caixa vinculada", "inss_ligar": f"Ligou e-mail do INSS (protocolo {r.get('protocolo', '')}) a um caso",
               "email_vinculado": "Vinculou a caixa de e-mail do INSS", "email_desvinculado": "Desvinculou a caixa de e-mail do INSS",
               "config": "Alterou a configuração do Meu Painel (funções, etapas, agenda, cidades)", "importacao": f"Importou {r.get('n', 0)} casos da planilha de controle",
               "adm_config": "Alterou quem faz requerimentos e exigências (Processo Administrativo)",
               "exigencia": f"Registrou exigência do INSS (prazo {r.get('prazo', '')})", "exigencia_cumprida": "Marcou exigência como cumprida",
               "tram_vincular": "Ligou o requerimento a um processo do Tramitação", "tram_criar": "Criou o processo administrativo no Tramitação",
               "tram_prazo": "Lançou o prazo da exigência no Tramitação",
               "auto": f"Passo automático: o caso foi para {nome(r.get('para'))}", "ficha": "Enviou ficha do atendimento para a gestão",
               "agenda_nova": f"Agendou {('tarefa' if r.get('tipo') == 'tarefa' else 'atendimento')} em {r.get('cidade', '')} ({r.get('data', '')})",
               "agenda_status": f"Marcou compromisso de {r.get('data', '')} como {r.get('status', '')}",
               "agenda_excluir": f"Excluiu compromisso de {r.get('data', '')}", "complemento": "Lançou a prestação no Complemento Positivo",
               "adm_importar": f"Importou planilha do Administrativo ({r.get('tipo', '')}): {r.get('n', 0)} nova(s), {r.get('atualizados', 0)} atualizada(s)"}.get(a, a)
        m = "administrativo" if r.get("origem") == "administrativo" or a in ("adm_config", "adm_importar", "exigencia", "exigencia_cumprida", "tram_vincular", "tram_criar", "tram_prazo") else "painel"
        out.append({"t": r.get("t", ""), "u": r.get("u"), "m": m, "a": a, "txt": txt, "ref": r.get("cliente") or ""})
    return out


ACOES_BD = {
    "login_ok": ("acesso", "Entrou no sistema"), "login_failed": ("acesso", "Tentativa de entrada com senha errada"),
    "user_created": ("acesso", "Cadastrou um usuário"), "user_updated": ("acesso", "Alterou um usuário (papel, permissões ou bloqueio)"),
    "user_password_set": ("acesso", "Definiu a senha de um usuário"), "user_password_changed": ("acesso", "Trocou a própria senha"),
    "tramitacao_conectado": ("acesso", "Conectou o Tramitação Inteligente"), "tramitacao_desconectado": ("acesso", "Desconectou o Tramitação Inteligente"),
    "ficha_revised": ("atendimento", "Salvou uma ficha de atendimento"), "ficha_ai_call": ("atendimento", "Usou a IA na ficha"),
    "ficha_asset_uploaded": ("atendimento", "Anexou um arquivo à ficha"), "ficha_asset_deleted": ("atendimento", "Removeu um arquivo da ficha"),
    "ficha_govbr_vista": ("atendimento", "Viu a senha do gov.br de um cliente"),
    "assinatura_criada": ("atendimento", "Criou um envelope de assinatura no Tramitação (rascunho)"),
    "assinatura_enviada": ("atendimento", "Enviou um envelope de assinatura ao cliente"),
    "assinatura_cliente_cadastrado": ("atendimento", "Cadastrou um cliente no Tramitação (assinatura eletrônica)"),
    "peticao_salva": ("peticoes", "Salvou uma petição"), "peticao_excluida": ("peticoes", "Excluiu uma petição"),
    "chat_historico": ("acesso", "Abriu o histórico do chat (administrador)"),
}


def _banco(db, nomes):
    out = []
    q = select(AuditEvent).order_by(AuditEvent.at.desc()).limit(LIMITE)
    for e in db.scalars(q):
        m, txt = ACOES_BD.get(e.action, ("atendimento", e.action.replace("_", " ")))
        meta = e.meta or {}
        ref = ""
        if meta.get("target"):
            ref = "usuário " + (nomes.get(meta["target"]) or meta["target"])
        elif meta.get("cliente"):
            ref = "cliente " + str(meta["cliente"])
        elif meta.get("conversa"):
            ref = "conversa " + str(meta["conversa"])
        elif meta.get("ip"):
            ref = "IP " + str(meta["ip"])
        at = e.at if e.at.tzinfo else e.at.replace(tzinfo=ZoneInfo("UTC"))
        out.append({"t": at.isoformat().replace("+00:00", "Z"), "u": e.user_id, "m": m, "a": e.action, "txt": txt, "ref": ref})
    return out


def _local(t: str) -> datetime | None:
    try:
        return datetime.fromisoformat(str(t).replace("Z", "+00:00")).astimezone(FUSO)
    except (ValueError, TypeError):
        return None


@router.get("/auditoria")
def auditoria(modulo: str = "", usuario: str = "", de: str = "", ate: str = "", q: str = "", acao: str = "",
              pagina: int = 1, user=Depends(admin_user), db=Depends(get_db)):
    nomes = {u.id: u.name for u in db.scalars(select(User))}
    fontes = {"prazos": lambda: _prazos(nomes), "rpv": _rpv, "complemento": _complemento, "painel": _painel}
    ev = []
    for m, f in fontes.items():
        if not modulo or modulo == m:
            ev += f()
    if not modulo or modulo in ("acesso", "atendimento", "peticoes"):
        ev += [x for x in _banco(db, nomes) if not modulo or x["m"] == modulo]
    q = q.strip().lower()
    out = []
    for x in ev:
        dt = _local(x["t"])
        if not dt:
            continue
        dia = dt.date().isoformat()
        if (de and dia < de) or (ate and dia > ate) or (usuario and x["u"] != usuario) or (acao and x["a"] != acao):
            continue
        x["quem"] = nomes.get(x["u"]) or ("(sistema)" if not x["u"] else "(usuário removido)")
        if q and q not in (x["txt"] + " " + x["ref"] + " " + x["quem"]).lower():
            continue
        x["quando"] = dt.strftime("%d/%m/%Y %H:%M")
        x["modulo"] = MODULOS.get(x["m"], x["m"])
        out.append((dt, x))
    out.sort(key=lambda y: y[0], reverse=True)
    pagina = max(1, pagina)
    por = 200
    itens = [x for _, x in out[(pagina - 1) * por: pagina * por]]
    return {"total": len(out), "pagina": pagina, "porPagina": por, "itens": itens,
            "modulos": MODULOS, "usuarios": sorted(({"id": k, "nome": v} for k, v in nomes.items()), key=lambda u: u["nome"])}
