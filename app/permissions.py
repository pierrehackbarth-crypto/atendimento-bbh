"""Permissões por usuário.

O administrador define, para cada pessoa, o que ela pode fazer. Quem não tem ajuste próprio
segue o padrão do papel (admin, advogado ou assistente). O administrador sempre pode tudo.
"""
from fastapi import HTTPException

# chave -> (rótulo mostrado na tela de usuários, explicação)
PERMS = {
    "fichas_ver": ("Ver fichas", "Abrir e consultar fichas de atendimento"),
    "fichas_todas": ("Ver fichas de todos", "Sem isso, vê só as fichas que criou ou em que é o atendente"),
    "fichas_editar": ("Criar e editar fichas", "Criar fichas novas e alterar as existentes"),
    "fichas_excluir": ("Excluir fichas", "Mandar fichas para a lixeira"),
    "lixeira": ("Lixeira", "Ver a lixeira e restaurar fichas excluídas"),
    "backup": ("Backup", "Exportar e importar o backup das fichas"),
    "base_clientes": ("Base de clientes", "Buscar clientes na base do escritório (17 mil cadastros)"),
    "ia": ("Usar IA", "Ler documentos e transcrições com a IA"),
    "tramitacao": ("Tramitação Inteligente", "Buscar cliente e processos no Tramitação"),
    "assinatura": ("Assinatura eletrônica", "Mandar o kit da ficha para o cliente assinar pelo Tramitação (envelope) e acompanhar quem assinou"),
    "gravacao": ("Gravação e análise", "Usar o módulo de gravação, transcrição e análise de documentos"),
    "docs_sensiveis": ("Documentos médicos", "Abrir documentos médicos e outros sensíveis"),
    # módulo amarelo – Controle de Prazos
    "prazos": ("Abrir o Controle de Prazos", "Ver todos os prazos e lançar providência, observações e ED nos da própria equipe (e nos \"A definir\")"),
    "prazos_importar": ("Importar planilhas do eproc", "Trazer para o sistema as planilhas de intimações do eproc"),
    "prazos_exportar": ("Exportar Excel", "Baixar os prazos em planilha"),
    "prazos_equipe": ("Definir a equipe do prazo", "Escolher Alfa ou Beta em cada prazo"),
    "prazos_editar_outra": ("Editar prazos da outra equipe", "Providência, observações e ED nos prazos da outra equipe"),
    "prazos_excluir_propria": ("Excluir prazos da própria equipe", "Apagar um prazo da própria equipe"),
    "prazos_excluir_outra": ("Excluir prazos da outra equipe", "Apagar um prazo da outra equipe"),
    "prazos_baixa": ("Marcar prazo como cumprido", "Marcar como cumprido ou reabrir um prazo"),
    "prazos_configurar": ("Configurações dos prazos", "Regras de equipe, feriados, comarcas e links dos tribunais"),
    "prazos_produtividade": ("Ver a produtividade", "Relatório do que cada pessoa fez nos prazos"),
    # módulo verde – Financeiro (RPV Bancos e Complemento Positivo)
    "financeiro": ("Abrir o RPV Bancos", "Ver os levantamentos de RPV, os pedidos ao BB e à Caixa, a contabilidade e baixar os PDFs"),
    "financeiro_importar": ("Importar meses", "Importar o pacote do mês gerado pelo GERAR RPV BANCOS (substitui o mês, se já existir)"),
    "financeiro_editar": ("Conferir e ajustar", "Marcar levantamentos como conferidos e ajustar valores, IR e observações da contabilidade"),
    "financeiro_complemento": ("Abrir o Complemento Positivo", "Ver as prestações de contas e os honorários por cliente, os comprovantes e gerar relatórios"),
    "financeiro_complemento_editar": ("Lançar no Complemento Positivo", "Criar, editar, importar e excluir prestações de contas e anexar comprovantes"),
    "financeiro_complemento_recibo": ("Gerar recibos de pagamento", "Preencher e baixar o recibo de pagamento ao cliente e lançá-lo no histórico do cliente"),
    # módulo azul – Petições Iniciais
    "peticoes": ("Abrir as Petições Iniciais", "Montar petições iniciais a partir da ficha e dos documentos do cliente e baixar o Word"),
    # módulo roxo – Meu Painel
    "painel": ("Abrir o Meu Painel", "Ver os casos que estão com a pessoa, encaminhar para a próxima etapa e atender os pedidos de documento da cidade"),
    "painel_gestor": ("Gestão do fluxo", "Dar o Start nos casos, distribuir para as pessoas, ver todos os casos e configurar cidades (a Bruna já é gestora pela aba Configurar)"),
    # módulo laranja – Processo Administrativo
    "administrativo": ("Abrir o Processo Administrativo", "Requerimentos iniciais do INSS, exigências e prazos administrativos (Lana e Helena)"),
    "administrativo_tramitacao": ("Gravar no Tramitação", "Criar o processo administrativo do requerimento no Tramitação Inteligente e o prazo da exigência"),
    # chat interno (botão redondo em todas as telas)
    "chat": ("Usar o chat interno", "Conversar com as pessoas do escritório, com a equipe e com a cidade pelo botão de mensagens"),
}

# em que módulo do THANOS cada permissão aparece na tela de usuários
GRUPO = {k: ("Controle de Prazos (joia amarela)" if k.startswith("prazos") else
            "Financeiro (joia verde)" if k.startswith("financeiro") else
            "Petições Iniciais (joia azul)" if k.startswith("peticoes") else
            "Meu Painel (joia roxa)" if k.startswith("painel") else
            "Processo Administrativo (joia laranja)" if k.startswith("administrativo") else
            "Chat interno" if k == "chat" else "Atendimento (joia vermelha)") for k in PERMS}
# padrão do sistema de prazos antigo: todos veem e exportam; o resto o administrador libera pessoa por pessoa
_PRAZOS_PADRAO = {k: k in ("prazos", "prazos_exportar") for k in PERMS if k.startswith("prazos")}
# financeiro: dados de honorários e contas do escritório; fechado por padrão, o administrador libera pessoa por pessoa
_FIN_PADRAO = {k: False for k in PERMS if k.startswith("financeiro")}
# meu painel: todos abrem o próprio painel; a gestão do fluxo é liberada pessoa por pessoa (ou pela aba Configurar)
_FIN_PADRAO["painel_gestor"] = False
# processo administrativo: todos abrem; gravar no Tramitação (sistema de fora) o administrador libera pessoa por pessoa
_FIN_PADRAO["administrativo_tramitacao"] = False
# assinatura eletrônica: o envelope chega ao cliente; o administrador libera pessoa por pessoa
_FIN_PADRAO["assinatura"] = False

ROLE_DEFAULTS = {
    "advogado": {**{k: True for k in PERMS}, **_PRAZOS_PADRAO, **_FIN_PADRAO},
    "assistente": {**{k: True for k in PERMS}, "fichas_excluir": False, "lixeira": False, "backup": False,
                   "docs_sensiveis": False, **_PRAZOS_PADRAO, **_FIN_PADRAO},
}
ROLES = ("admin", "advogado", "assistente")


def effective(user) -> dict:
    if user.role == "admin":
        return {k: True for k in PERMS}
    base = dict(ROLE_DEFAULTS.get(user.role, {k: False for k in PERMS}))
    if user.perms is None:
        # contas antigas: respeita o ajuste de documentos sensíveis que já existia
        base["docs_sensiveis"] = base["docs_sensiveis"] and bool(user.can_view_sensitive)
    else:
        base.update({k: bool(v) for k, v in user.perms.items() if k in PERMS})
    return base


def has(user, perm: str) -> bool:
    return effective(user).get(perm, False)


def require(user, perm: str):
    if not has(user, perm):
        raise HTTPException(403, f"Sem permissão: {PERMS[perm][0]}")
