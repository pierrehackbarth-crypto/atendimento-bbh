"use strict";
/* THANOS – módulo ROXO (Meu Painel), painel novo de 17/12/2026.
   Hoje, agenda (seg–sex, por cidade e por pessoa, escala fixa dos doutores, lembrete de WhatsApp), minhas tarefas,
   pedidos de documento por cidade e, para a gestão, Distribuir, Fluxo (gargalos e carga), Planilha e Quadro.
   Workflow: funções por pessoa, checklist e prazo por etapa, passos automáticos (o caso cai na fila da gestão).
   Ligações com as outras joias: fichas novas (vermelha), Processo Administrativo (laranja), Petições Iniciais (azul),
   prazos judiciais (amarela) e Complemento Positivo (verde).
   Servidor: app/painel_api.py e app/painel_agenda.py. A demonstração troca o servidor por window.PAINEL_API. */
(function () {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let CSRF = "", S = null, ABA = (location.hash.slice(1) || "hoje"), FILTRO = { pessoa: "", q: "", enc: false }, REV = 0;
  let AG = { cidade: "", semana: "", modo: "cidade" };   // estado da tela Agenda

  /* ---------------- servidor ---------------- */
  async function api(metodo, url, corpo) {
    if (window.PAINEL_API) return window.PAINEL_API(metodo, url, corpo);
    const o = { method: metodo, credentials: "same-origin", headers: {} };
    if (metodo !== "GET") o.headers["X-CSRF-Token"] = CSRF;
    if (corpo !== undefined) { o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(corpo); }
    const r = await fetch("/painel/api" + url, o);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof j.detail === "string" ? j.detail : ("Erro " + r.status));
    return j;
  }

  function toast(msg, erro) {
    const t = $("#toast"); t.textContent = msg; t.className = "on" + (erro ? " erro" : "");
    clearTimeout(toast.h); toast.h = setTimeout(() => { t.className = ""; }, erro ? 6000 : 3000);
  }
  async function acao(f, ok) {
    try { const r = await f(); if (ok) toast(ok); await carregar(); return r; }
    catch (e) { toast(e.message, true); throw e; }
  }

  /* ---------------- dados auxiliares ---------------- */
  const nome = id => (S.pessoas.find(p => p.id === id) || {}).nome || (id ? "(usuário removido)" : "");
  const TITULOS = /^(dr|dra|sr|sra|prof|profa)\.?$/i;
  const palavras = id => nome(id).replace(/\s*\(.*?\)\s*/g, " ").trim().split(/\s+/).filter(Boolean);
  const primeiro = id => { const p = palavras(id); return p.length > 1 && (TITULOS.test(p[0]) || /^(maria|ana|joão|josé)$/i.test(p[0])) ? (TITULOS.test(p[0]) ? p[0].replace(/\.?$/, ".") : p[0]) + " " + p[1] : (p[0] || ""); };
  const etapa = k => S.etapas.find(e => e.k === k) || { nome: k, status: [] };
  const isoLocal = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const hoje = () => isoLocal(new Date());
  const pl = (n, s, p) => `${n} ${n === 1 ? s : p}`;
  const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  const dObj = s => new Date(s + "T12:00");
  const somaDias = (s, n) => { const d = dObj(s); d.setDate(d.getDate() + n); return isoLocal(d); };
  const segundaDe = s => { const d = dObj(s), w = d.getDay(); d.setDate(d.getDate() + (w === 0 ? 1 : w === 6 ? 2 : 1 - w)); return isoLocal(d); };
  const diaUtil = s => { const w = dObj(s).getDay(); return w >= 1 && w <= 5; };
  const dataLonga = s => dObj(s).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  const dataBR = d => d ? d.slice(0, 10).split("-").reverse().join("/") : "";
  const quando = t => { if (!t) return ""; const d = new Date(t); return d.toLocaleDateString("pt-BR") + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); };
  const meus = () => S.casos.filter(c => c.resp === S.eu.id && c.etapa !== "encerrado");
  const aDistribuir = () => S.casos.filter(c => !c.resp && c.etapa !== "encerrado");
  const filaCidade = () => S.pedidos.filter(p => p.status === "pendente" && S.eu.cidades.includes(p.cidade));
  const meusPedidos = () => S.pedidos.filter(p => p.criadoPor === S.eu.id);
  const pedidosDoCaso = id => S.pedidos.filter(p => p.caso === id);
  const vencido = c => c.prazo && c.prazo < hoje();
  const pertoDoPrazo = c => c.prazo && !vencido(c) && (new Date(c.prazo) - new Date(hoje())) / 864e5 <= 5;
  const mods = () => S.eu.mods || {};
  function proxima(c) {
    const r = S.proxima.find(x => x.etapa === c.etapa && x.status === c.status) || S.proxima.find(x => x.etapa === c.etapa && x.status === null);
    return r ? r.para : "";
  }
  /* Poucas cores, cada uma com um sentido: cinza = parado/a começar, roxo = andando, laranja = precisa de ação,
     verde = deu certo, vermelho = deu errado. */
  const TOM = { neutro: ["#c2cae0", "rgba(148,163,184,.14)", "rgba(148,163,184,.35)"], anda: ["#cdb6ff", "rgba(139,92,246,.18)", "#8b5cf6"],
    acao: ["#f8c25c", "rgba(245,158,11,.15)", "#f59e0b"], ok: ["#74e0a3", "rgba(34,197,94,.14)", "#22c55e"], erro: ["#ffa3a3", "rgba(239,68,68,.15)", "#ef4444"] };
  const TOM_DE = {
    "A fazer": "neutro", "Pendente": "neutro", "Aguardando data": "neutro", "A distribuir": "neutro", "Encerrado": "neutro",
    "Pronto para protocolo": "anda", "Protocolado – em análise": "anda", "Concluído – ver resultado": "anda",
    "Faltam documentos": "acao", "Com exigência": "acao",
    "Concluído – deferido": "ok", "Acompanhar implantação": "ok", "Concluída": "ok", "Protocolado": "ok",
    "Concluído – indeferido": "erro",
  };
  const cor = st => TOM[TOM_DE[st] || "anda"];
  const stVar = st => `--st:${cor(st)[0]};--sb:${cor(st)[1]};--bd:${cor(st)[2]}`;
  const chip = st => `<span class="st" style="${stVar(st)}">${esc(st)}</span>`;
  const GRUPOS_ST = { administrativo: [["Preparando", ["A fazer", "Faltam documentos", "Aguardando data", "Pronto para protocolo"]],
    ["No INSS", ["Protocolado – em análise", "Com exigência"]], ["Resultado", ["Concluído – ver resultado", "Concluído – deferido", "Concluído – indeferido", "Acompanhar implantação"]]] };
  const optStatus = (k, sel) => {
    const op = s => `<option ${s === sel ? "selected" : ""}>${esc(s)}</option>`, g = GRUPOS_ST[k], todos = etapa(k).status;
    if (!g) return todos.map(op).join("");
    const usados = g.flatMap(x => x[1]);
    return g.map(([n, l]) => `<optgroup label="${esc(n)}">${l.filter(s => todos.includes(s)).map(op).join("")}</optgroup>`).join("") + todos.filter(s => !usados.includes(s)).map(op).join("");
  };
  const ini = id => { const p = palavras(id).filter(w => !TITULOS.test(w) && /^[A-Za-zÀ-ú]/.test(w)); return esc(((p[0] || "?")[0] + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase()); };
  const pessoa = id => id ? `<span class="pes"><span class="av">${ini(id)}</span>${esc(primeiro(id))}</span>` : `<span class="tag livre">a distribuir</span>`;
  /* agenda */
  const ST_AG = { agendado: ["Agendado", "anda"], realizado: ["Realizado", "ok"], faltou: ["Faltou", "erro"], remarcado: ["Remarcado", "neutro"], "a fazer": ["A fazer", "neutro"], feita: ["Feita", "ok"] };
  const agChip = a => { const [t, k] = ST_AG[a.status] || [a.status, "neutro"]; return `<span class="st" style="--st:${TOM[k][0]};--sb:${TOM[k][1]}">${t}</span>`; };
  const agenda = () => S.agenda || [];
  const corDe = u => ((S.config || {}).cores || {})[u] || "#7c3aed";
  const pcVar = u => `--pc:${corDe(u)}`;
  const agOrdem = (a, b) => String(a.data).localeCompare(b.data) || (a.tipo === b.tipo ? 0 : a.tipo === "tarefa" ? 1 : -1) || String(a.hora).localeCompare(b.hora);
  const agTitulo = a => a.tipo === "tarefa" ? a.titulo : a.cliente;
  const meusHoje = () => agenda().filter(a => a.usuario === S.eu.id && a.data === hoje()).sort(agOrdem);
  const pessoasDaCidade = c => ((S.config.cidades.find(x => x.nome === c) || {}).usuarios || []);
  /* ---- documentos sugeridos por benefício (lista de partida: o advogado confere e ajusta) ---- */
  const DOCS_BASE = ["Documento com foto (RG ou CNH) e CPF", "Comprovante de residência atualizado", "Todas as carteiras de trabalho (CTPS)", "Celular com acesso ao gov.br / Meu INSS"];
  const MED = ["Laudos, atestados e exames médicos (os mais recentes e os antigos)", "Receitas dos remédios em uso"];
  const DOCS = {
    "Auxílio por incapacidade temporária (auxílio-doença)": [...MED, "Carta de indeferimento ou de cessação do INSS (se houver)", "CAT, se foi acidente de trabalho"],
    "Aposentadoria por incapacidade permanente": [...MED, "Relatório do médico com CID e tempo de tratamento", "Cartas de decisão do INSS (indeferimento/cessação)"],
    "Auxílio-acidente": ["CAT ou boletim de ocorrência do acidente", "Prontuário do atendimento do acidente", "Laudos e exames sobre a sequela", "Carta de cessação do auxílio-doença (se houver)"],
    "BPC/LOAS – pessoa com deficiência": [...MED, "RG e CPF de todos que moram na casa", "Comprovante de renda de todos da casa", "Folha resumo do CadÚnico atualizado (NIS)"],
    "BPC/LOAS – idoso": ["RG e CPF de todos que moram na casa", "Comprovante de renda de todos da casa", "Folha resumo do CadÚnico atualizado (NIS)"],
    "Aposentadoria especial": ["PPP de cada empresa onde trabalhou exposto a agente nocivo", "LTCAT ou laudos técnicos (se tiver)", "Carnês e comprovantes de contribuição"],
    "Aposentadoria da pessoa com deficiência": [...MED, "Relatório médico com a data de início da deficiência", "Comprovantes de barreiras e adaptações (escola, trabalho, órteses)", "Carnês e comprovantes de contribuição"],
    "Aposentadoria rural": ["Autodeclaração do segurado especial", "Notas de produtor rural, ITR, CCIR ou contrato de arrendamento", "Certidões (casamento, nascimento dos filhos) que indiquem lavrador(a)", "Ficha ou carteira do sindicato rural"],
    "Aposentadoria por idade": ["Carnês e comprovantes de contribuição", "Certidão de casamento ou nascimento"],
    "Aposentadoria por tempo de contribuição": ["Carnês e comprovantes de contribuição", "PPP, se trabalhou em atividade insalubre ou perigosa", "Certificado de reservista (homens) e documentos de período rural, se houver"],
    "Pensão por morte": ["Certidão de óbito", "RG, CPF e carteiras de trabalho de quem faleceu", "Certidão de casamento ou provas da união estável (contas, fotos, endereço comum)", "Certidão de nascimento dos filhos", "Carta de concessão, se quem faleceu era aposentado"],
    "Salário-maternidade": ["Certidão de nascimento da criança (ou termo de guarda/adoção)", "Comprovante do último vínculo ou das contribuições", "Documentos rurais, se for segurada especial"],
    "Revisão de benefício": ["Carta de concessão do benefício", "Cópia do processo administrativo", "Extrato do CNIS"],
  };
  const BENEF = Object.keys(DOCS);
  const docsDe = b => DOCS[b] ? [...DOCS_BASE, ...DOCS[b]].join("\n") : "";
  /* ---- lembrete de WhatsApp ---- */
  const nomeCliente = n => String(n || "").replace(/\s*\(.*?\)\s*/g, " ").trim().split(/\s+/)[0] || "";
  const proxDiaUtil = s => { let d = somaDias(s, 1); while (!diaUtil(d)) d = somaDias(d, 1); return d; };
  function msgLembrete(a) {
    const qd = a.data === somaDias(hoje(), 1) ? `amanhã (${dataLonga(a.data)})` : `${dataLonga(a.data).replace(/^(\S+)/, "na $1")}`;
    const docs = (a.docs || docsDe(a.beneficio)).split("\n").map(x => x.trim()).filter(Boolean);
    return `Olá, ${nomeCliente(a.cliente)}! Aqui é do escritório Buss & Hackbarth Advogados.\n`
      + `Lembramos do seu atendimento ${qd}, às ${a.hora}, no nosso escritório de ${a.cidade}, com ${primeiro(a.usuario)}.\n`
      + (docs.length ? `\nPor favor, traga:\n${docs.map(x => "• " + x).join("\n")}\n` : "")
      + `\nSe não puder vir, responda esta mensagem para remarcarmos. Obrigado!`;
  }
  const waLink = (a, msg) => { let n = String(a.telefone || "").replace(/\D/g, ""); if (!n) return ""; if (!n.startsWith("55")) n = "55" + n; return `https://wa.me/${n}?text=${encodeURIComponent(msg)}`; };
  /* ---- escala fixa dos doutores ---- */
  const escala = () => (S.config.escala || []);
  const minutos = t => { const [h, m] = String(t || "0:0").split(":").map(Number); return h * 60 + (m || 0); };
  const hhmm = n => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
  function horarios(e) {
    const [ai, af] = (S.config.almoco || ["12:00", "13:30"]).map(minutos), out = [], passo = Math.max(15, +e.intervalo || 60);
    for (let t = minutos(e.inicio); t + passo <= minutos(e.fim); t += passo) {
      if (t < af && t + passo > ai) { t = af - passo; continue; }   // pula o almoço
      out.push(hhmm(t));
    }
    return out;
  }
  const NOMEDIA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  const escalaTxt = u => escala().filter(e => e.usuario === u).sort((x, y) => x.dia - y.dia).map(e => `${e.cidade} (${NOMEDIA[e.dia].slice(0, 3)})`).join(", ");
  /* ---- alertas do INSS ---- */
  const diasAte = d => Math.round((dObj(d) - dObj(hoje())) / 864e5);
  const dataDeBR = s => { const m = String(s || "").match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ""; };
  function diasEmAnalise(c) {
    if (c.status !== "Protocolado – em análise" || c.etapa !== "administrativo") return 0;
    const h = [...(c.hist || [])].reverse().find(x => x.para_status === c.status);
    const base = c.protocoloEm || dataDeBR((c.inss || {}).data) || (h ? h.t.slice(0, 10) : "") || String(c.criado || "").slice(0, 10);
    return base ? -diasAte(base) : 0;
  }
  const parado = c => { const n = diasEmAnalise(c); return n >= 90 ? [n, "erro", "avaliar mandado de segurança"] : n >= 45 ? [n, "aviso", "verificar no Meu INSS"] : null; };
  const requerLogo = c => c.status === "Aguardando data" && c.aguardar && diasAte(c.aguardar) <= 15;
  const exigencia = c => c.status === "Com exigência" && c.prazo;
  const faltamTxt = d => { const n = diasAte(d); return n < 0 ? `venceu há ${pl(-n, "dia", "dias")}` : n === 0 ? "vence hoje" : `faltam ${pl(n, "dia", "dias")}`; };
  /* ---- workflow: funções, checklist e prazo de cada etapa ---- */
  const FUNCOES = [["gestao", "Gestão (distribui)"], ["recepcao", "Recepção"], ["atendimento", "Atende clientes"], ["administrativo", "Requerimentos INSS"],
    ["inicial", "Petições iniciais"], ["correcao", "Correção de iniciais"], ["protocolo", "Protocolo judicial"], ["prazos", "Prazos judiciais"]];
  const FUNCAO_DA_ETAPA = { distribuicao: "administrativo", administrativo: "administrativo", inicial: "inicial", correcao: "correcao", protocolo: "protocolo", prestacao: "gestao" };
  const funcoesDe = u => ((S.config.funcoes || {})[u] || []);
  const destinoDe = c => c.etapa === "distribuicao" ? "administrativo" : c.etapa;   // ficha nova vai para o Administrativo
  const elegiveis = k => S.pessoas.filter(p => funcoesDe(p.id).includes(FUNCAO_DA_ETAPA[k] || "")).map(p => p.id);
  const carga = u => S.casos.filter(c => c.resp === u && c.etapa !== "encerrado").length;
  const checklist = k => ((S.config.checklists || {})[k] || []);
  const checkFeito = c => { const l = checklist(c.etapa), v = (c.check || {})[c.etapa] || []; return [l.filter((_, i) => v[i]).length, l.length]; };
  const checkOk = c => { const [a, b] = checkFeito(c); return a === b; };
  const CONTA_SLA = { administrativo: ["A fazer", "Faltam documentos", "Pronto para protocolo"] };   // no INSS, só conta enquanto está com a gente
  function sla(c) {
    const lim = +((S.config.sla || {})[c.etapa] || 0); if (!lim || c.etapa === "encerrado" || !c.desde) return null;
    if (CONTA_SLA[c.etapa] && !CONTA_SLA[c.etapa].includes(c.status)) return null;
    const n = -diasAte(isoLocal(new Date(c.desde)));
    return { n, lim, k: n > lim ? "erro" : n >= lim * .8 ? "aviso" : "" };
  }
  const slaTxt = s => s.n > s.lim ? `${pl(s.n, "dia", "dias")} na etapa · limite ${s.lim}` : `${pl(s.n, "dia", "dias")} de ${s.lim} na etapa`;
  const meusCasos = () => S.casos.filter(c => c.etapa !== "encerrado" && (S.eu.gestor || c.resp === S.eu.id));
  const lembretes = () => { const d = proxDiaUtil(hoje());
    return agenda().filter(a => a.data === d && a.tipo === "atendimento" && a.status === "agendado" && (S.eu.gestor || a.usuario === S.eu.id || S.eu.cidades.includes(a.cidade))).sort((x, y) => x.cidade.localeCompare(y.cidade) || x.hora.localeCompare(y.hora)); };
  const alertasInss = () => meusCasos().filter(c => exigencia(c) || parado(c) || requerLogo(c));
  const minhasCidades = () => S.eu.gestor ? S.config.cidades.map(c => c.nome) : S.eu.cidades;
  function corStatus(st) {
    if (/exig|falta/i.test(st)) return "aviso";
    if (/deferido$|conclu|pronto|protocolado$|encerrado/i.test(st) && !/indeferido/i.test(st)) return "ok";
    if (/indeferido/i.test(st)) return "erro";
    return "";
  }
  /* ---- outras joias ---- */
  const prazosJud = () => S.prazosJud || [];
  /* função "Prazos": prazos do dia do Controle de Prazos (os que vencem hoje e os atrasados) */
  const prazosDia = () => (S.prazosDia && S.prazosDia.itens) || [];
  /* assinatura eletrônica (Tramitação): envelopes do kit da ficha aguardando o cliente ou recém-assinados */
  const assin = () => S.assinaturas || [];
  const assFinal = () => assin().filter(r => r.status === "finalizado" && !r.visto);
  async function apiAss(url) {
    const r = await fetch("/api/assinaturas" + url, { method: "POST", credentials: "same-origin", headers: { "X-CSRF-Token": CSRF, "Content-Type": "application/json" }, body: "{}" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof j.detail === "string" ? j.detail : ("Erro " + r.status));
    return j;
  }
  const miniAss = r => { const fal = (r.signatarios || []).filter(x => !x.assinou).map(x => x.nome);
    return `<div class="mini"><div><b>${esc(r.cliente || r.nome)}</b><span class="muted"> · ${esc(r.nome)}${r.criadoPor !== S.eu.id && r.criadoPorNome ? " · " + esc(r.criadoPorNome) : ""}</span>
      ${r.status === "aguardando_assinaturas" && fal.length ? `<div class="muted">Falta assinar: ${esc(fal.join(", "))}</div>` : ""}</div>
      <div class="row"><span class="tag ${r.status === "finalizado" ? "ok" : r.status === "rascunho" ? "livre" : "aviso"}">${esc(r.statusTxt)}</span>
      ${r.url ? `<a class="btn sm" href="${esc(r.url)}" target="_blank" rel="noopener">Tramitação</a>` : ""}
      ${r.status === "finalizado" ? `<button class="btn sm primary" data-ass-visto="${esc(r.id)}">Ciente</button>` : `<button class="btn sm" data-ass-atu="${esc(r.id)}">Atualizar</button>`}</div></div>`; };
  const idsPrazosDia = () => new Set(prazosDia().map(p => p.id));
  const meusPrazosJud = () => { const ja = idsPrazosDia(); return prazosJud().filter(p => p.meu && !ja.has(p.id)); };
  const PD_KEY = () => "painel-prazos-dia-" + S.eu.id;
  let PD_F = null;
  const pdFiltro = () => { if (PD_F == null) { try { PD_F = localStorage.getItem(PD_KEY()) || ""; } catch (_) { PD_F = ""; } } return PD_F; };
  const fichasNovas = () => S.fichasNovas || [];
  const joia = (cls, txt, href, extra) => `<a class="joia ${cls}" href="${esc(href)}" ${extra || ""}><i></i>${esc(txt)}</a>`;
  function joiasDoCaso(c) {
    const m = mods(), out = [];
    if (c.etapa === "administrativo" && m.administrativo) out.push(joia("laranja", "Abrir no Processo Administrativo", "/administrativo/"));
    if (["inicial", "correcao"].includes(c.etapa) && m.peticoes) out.push(joia("azul", "Montar a petição inicial", "/peticoes/?" + (c.ficha ? "ficha=" + encodeURIComponent(c.ficha) : "busca=" + encodeURIComponent(c.cpf || c.cliente))));
    if (c.ficha && m.ficha) out.push(joia("vermelha", "Ficha do atendimento", "/ficha/"));
    if (prazosJud().some(p => p.caso === c.id) && m.prazos) out.push(joia("amarela", "Controle de Prazos", "/prazos/"));
    if (c.etapa === "prestacao" || c.complemento) {
      if (c.complemento && m.complemento) out.push(joia("verde", "Abrir no Complemento Positivo", "/financeiro/complemento/?id=" + encodeURIComponent(c.complemento)));
      else if (m.complementoEditar) out.push(`<button class="joia verde" id="cComp"><i></i>Lançar no Complemento Positivo</button>`);
      else if (m.complemento) out.push(joia("verde", "Procurar no Complemento Positivo", "/financeiro/complemento/?q=" + encodeURIComponent(c.cliente)));
    }
    return out.join("");
  }

  /* ---------------- carregamento ---------------- */
  async function carregar() {
    S = await api("GET", "/estado");
    REV = S.rev;
    desenhar();
  }

  async function iniciar() {
    let s;
    try { s = await api("GET", "/sessao"); } catch (e) { $("#app").innerHTML = `<p class="vazio">${esc(e.message)}</p>`; return; }
    if (!s.usuario) {
      if (s.semAcesso) { $("#app").innerHTML = `<p class="vazio">Seu usuário ainda não tem acesso ao Meu Painel. Peça ao administrador.</p>`; return; }
      location.href = s.login || "/?next=/painel/"; return;
    }
    CSRF = s.csrf || ""; $("#quem").textContent = s.usuario.nome;
    await carregar();
    ligarBusca();
    const doAviso = new URLSearchParams(location.search).get("caso");  // vindo do sininho: abre o caso
    if (doAviso) { history.replaceState(null, "", location.pathname + location.hash); abrirCaso(doAviso); }
    if (!window.PAINEL_API) setInterval(async () => {   // atualiza sozinho quando alguém mexe
      if (!$("#modal").hidden || document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
      try { const r = await api("GET", "/rev"); if (r.rev !== REV) await carregar(); } catch (_) { /* sem rede: tenta de novo */ }
    }, 20000);
  }

  /* ---------------- tela ---------------- */
  function cartao(c) {
    const pend = pedidosDoCaso(c.id).filter(p => p.status === "pendente").length;
    const e = etapa(c.etapa), novo = c.novidade && c.resp === S.eu.id;
    const rec = c.recado && c.recado.txt ? `<div class="rec ${c.recado.inss ? "inss" : ""}"><span class="rt">${c.recado.inss || !c.recado.u ? "" : `<b>${esc(primeiro(c.recado.u))}:</b> `}${esc(c.recado.txt)}</span></div>` : "";
    const s = sla(c);
    return `<div class="caso ${novo ? "novo" : ""} ${c.resp ? "" : "semresp"} ${vencido(c) ? "atrasado" : ""}" style="${stVar(c.status)}" data-caso="${esc(c.id)}" tabindex="0">
      ${novo ? `<span class="bolinha">novo</span>` : ""}
      <div class="nm">${esc(c.cliente)}</div>
      <div class="meta">${esc([c.servico, c.cidade, ABA === "minhas" || ABA === "quadro" || ABA === "distribuir" ? "" : e.nome].filter(Boolean).join(" · "))}</div>
      <div class="row" style="justify-content:space-between">${chip(c.status)}${ABA === "distribuir" ? "" : pessoa(c.resp)}</div>
      ${pend || c.prazo || c.aguardar || c.protocoloEm || s || checklist(c.etapa).length ? `<div class="tags">${s && s.k ? `<span class="tag ${s.k}">${slaTxt(s)}</span>` : ""}
        ${checklist(c.etapa).length && c.resp ? `<span class="tag ${checkOk(c) ? "ok" : ""}">☑ ${checkFeito(c).join("/")}</span>` : ""}${exigencia(c) ? `<span class="tag ${diasAte(c.prazo) <= 7 ? "erro" : "aviso"}">exigência · ${faltamTxt(c.prazo)}</span>` : ""}
        ${parado(c) ? `<span class="tag ${parado(c)[1]}">${parado(c)[0]} dias em análise</span>` : ""}
        ${requerLogo(c) ? `<span class="tag aviso">requerer ${diasAte(c.aguardar) <= 0 ? "já" : "em " + pl(diasAte(c.aguardar), "dia", "dias")}</span>` : ""}${pend ? `<span class="tag aviso">${pl(pend, "pedido", "pedidos")} de documento</span>` : ""}
        ${c.prazo && !exigencia(c) ? `<span class="tag ${vencido(c) ? "erro" : pertoDoPrazo(c) ? "aviso" : ""}">${vencido(c) ? "venceu" : "prazo"} ${dataBR(c.prazo)}</span>` : ""}
        ${c.aguardar && !requerLogo(c) ? `<span class="tag">aguardar ${dataBR(c.aguardar)}</span>` : ""}
        ${c.protocoloEm && !parado(c) ? `<span class="tag">protocolado ${dataBR(c.protocoloEm)}</span>` : ""}</div>` : ""}
      ${c.faltantes ? `<div class="falta">Falta: ${esc(c.faltantes)}</div>` : ""}
      ${rec}${extraCartao ? extraCartao(c) : ""}</div>`;
  }
  let extraCartao = null;   // a tela Distribuir põe aqui o seletor "quem faz"
  const lista = (cs, vazio) => cs.length ? `<div class="lst">${cs.map(cartao).join("")}</div>` : `<div class="vazio">${vazio}</div>`;

  function desenhar() {
    const g = S.eu.gestor;
    const m = meus(), fila = filaCidade(), dist = aDistribuir();
    const novos = m.filter(c => c.novidade).length;
    const atencao = S.casos.filter(c => c.etapa !== "encerrado" && (g || c.resp === S.eu.id) && (vencido(c) || pertoDoPrazo(c))).length;
    const respondidos = meusPedidos().filter(p => p.status === "atendido" && !p.visto).length;
    const agHoje = meusHoje().filter(a => a.status === "agendado" || a.status === "a fazer").length;
    const nAv = avisosPend().length, nAssF = assFinal().length;
    const abas = [["hoje", "Hoje", 0], ["agenda", "Agenda", agHoje], ["minhas", "Minhas tarefas", m.length], ["pedidos", "Pedidos de documento", fila.length + respondidos], ["avisos", "Avisos ao cliente", nAv]];
    if (g) abas.push(["distribuir", "Distribuir", dist.length + fichasNovas().length], ["fluxo", "Fluxo", 0], ["lista", "Planilha", 0], ["quadro", "Quadro", 0]);
    const abas2 = [["inss", "E-mails do INSS", (S.inssSemCaso || []).length]];
    if (g || S.eu.admin) abas2.push(["config", "Configurar", 0]);
    if (![...abas, ...abas2].find(a => a[0] === ABA)) ABA = "hoje";
    const em = S.email || {};
    const nInss = alertasInss().length, nLemb = lembretes().filter(a => !a.lembrete).length;
    const pj = meusPrazosJud().filter(p => p.dia <= somaDias(hoje(), 5)).length;
    const pdH = prazosDia().filter(p => p.dia === hoje()).length, pdA = prazosDia().length - pdH;
    const alertas = [
      pdH && ["hoje", "erro", pl(pdH, "prazo judicial vence hoje", "prazos judiciais vencem hoje")],
      pdA && ["hoje", "erro", pl(pdA, "prazo judicial atrasado", "prazos judiciais atrasados")],
      atencao && ["hoje", "erro", pl(atencao, "prazo administrativo de caso vencido ou em até 5 dias", "prazos administrativos de casos vencidos ou em até 5 dias")],
      pj && ["hoje", "erro", pl(pj, "prazo judicial seu nos próximos dias", "prazos judiciais seus nos próximos dias")],
      agHoje && ["agenda", "", pl(agHoje, "compromisso seu hoje", "compromissos seus hoje")],
      novos && ["minhas", "novo", pl(novos, "novidade para você", "novidades para você")],
      fila.length && ["pedidos", "", pl(fila.length, "pedido de documento da sua cidade", "pedidos de documento da sua cidade")],
      respondidos && ["pedidos", "", pl(respondidos, "pedido seu foi atendido", "pedidos seus foram atendidos")],
      g && dist.length && ["distribuir", "", pl(dist.length, "caso a distribuir", "casos a distribuir")],
      fichasNovas().length && [g ? "distribuir" : "hoje", "novo", pl(fichasNovas().length, "ficha nova do atendimento sem caso", "fichas novas do atendimento sem caso")],
      nInss && ["hoje", "", pl(nInss, "alerta do INSS", "alertas do INSS")],
      nAssF && ["hoje", "novo", pl(nAssF, "cliente terminou de assinar os documentos", "clientes terminaram de assinar os documentos")],
      nLemb && ["hoje", "novo", pl(nLemb, "lembrete de WhatsApp para enviar", "lembretes de WhatsApp para enviar")],
      nAv && ["avisos", "novo", pl(nAv, "cliente para avisar no WhatsApp (audiência, perícia, exigência ou documento)", "clientes para avisar no WhatsApp (audiência, perícia, exigência ou documento)")],
    ].filter(Boolean);
    const bt = (k, t, n) => `<button data-aba="${k}" class="${ABA === k ? "on" : ""}">${t}${n ? `<span class="n">${n}</span>` : ""}</button>`;
    $("#app").innerHTML = `<section class="hero"><div class="in"><div class="hl">
      <div><h1>Olá, ${esc(primeiro(S.eu.id))}.</h1>
      <div class="sub">${S.eu.cidades.length ? esc(S.eu.cidades.join(", ")) : "Sem cidade definida (a gestão define em Configurar)"} · ${esc(dataLonga(hoje()))}</div>
      ${(S.eu.funcoes || []).length ? `<div class="faz">Você faz: ${(S.eu.funcoes || []).map(f => `<span>${esc((FUNCOES.find(x => x[0] === f) || [f, f])[1])}</span>`).join("")}</div>` : ""}</div>
      <div class="acoes">
        ${g ? `<button class="btn primary" id="start">＋ Novo caso</button>` : ""}
        <button class="btn" id="novoAg">＋ Agendar</button>
        ${em.vinculada ? `<button class="btn" id="emailBuscar2">Buscar e-mails da caixa ${esc(em.usuario)}</button>` : ""}
      </div></div>
      <div class="alertas">${alertas.length ? alertas.map(([k, c, t]) => `<button data-ir="${k}" class="${c}">${esc(t)}</button>`).join("") : `<span class="emdia">✓ Tudo em dia por aqui.</span>`}</div>
      </div></section>
      <main class="wrap"><nav class="abas"><div>${abas.map(a => bt(...a)).join("")}</div><div class="sec2">${abas2.map(a => bt(...a)).join("")}</div></nav>
      <section id="conteudo"></section></main>`;
    const C = $("#conteudo");
    extraCartao = null;
    if (ABA === "hoje") C.innerHTML = telaHoje();
    else if (ABA === "agenda") C.innerHTML = telaAgenda();
    else if (ABA === "minhas") C.innerHTML = telaMinhas();
    else if (ABA === "distribuir") C.innerHTML = telaDistribuir();
    else if (ABA === "fluxo") C.innerHTML = telaFluxo();
    else if (ABA === "pedidos") C.innerHTML = telaPedidos();
    else if (ABA === "avisos") C.innerHTML = telaAvisos();
    else if (ABA === "lista") C.innerHTML = telaLista();
    else if (ABA === "quadro") C.innerHTML = telaQuadro();
    else if (ABA === "inss") C.innerHTML = telaInss();
    else if (ABA === "config") C.innerHTML = telaConfig();
    ligar();
    resumoChat();
  }

  /* resumo do chat interno (o chat em si é o botão redondo, em todas as telas: /static/chat/chat.js) */
  let CHAT_NL = 0;
  function resumoChat() {
    const el = document.getElementById("pnChat");
    if (!el) return;
    el.innerHTML = CHAT_NL && window.ThanosChat ? `<div class="bl"><h3>Mensagens não lidas no chat <span class="qt">${CHAT_NL}</span></h3>
      <button class="btn sm primary" id="pnChatAbrir">💬 Abrir o chat</button></div>` : "";
    const b = document.getElementById("pnChatAbrir");
    if (b) b.onclick = () => window.ThanosChat.abrir();
  }
  window.addEventListener("thanos-chat", e => { if (e.detail.naoLidas !== CHAT_NL) { CHAT_NL = e.detail.naoLidas; resumoChat(); } });

  /* ---------------- Hoje: a tela de entrada ---------------- */
  function miniCaso(c, extra) {
    return `<div class="mini" data-caso="${esc(c.id)}" tabindex="0"><div><b>${esc(c.cliente)}</b><span class="muted"> · ${esc([c.servico, c.cidade].filter(Boolean).join(" · "))}</span></div>
      <div class="row">${chip(c.status)}${extra || ""}</div></div>`;
  }
  function itemAg(a, comBotoes) {
    const pend = a.status === "agendado" || a.status === "a fazer";
    return `<div class="agl ${a.tipo} st-${a.status.replace(" ", "-")}" style="${pcVar(a.usuario)}" data-ag="${esc(a.id)}" tabindex="0">
      <div class="hr">${a.tipo === "tarefa" ? "Tarefa" : esc(a.hora)}</div>
      <div class="cx"><b>${esc(agTitulo(a))}</b><div class="muted">${esc([a.tipo === "atendimento" ? a.assunto : "", a.cidade, a.usuario !== S.eu.id ? primeiro(a.usuario) : ""].filter(Boolean).join(" · "))}</div>
        ${a.obs ? `<div class="obs">${esc(a.obs)}</div>` : ""}</div>
      <div class="bx">${a.prazo && a.status === "a fazer" ? `<span class="tag ${diasAte(a.prazo) <= 7 ? "erro" : "aviso"}">${faltamTxt(a.prazo)}</span>` : ""}${agChip(a)}${comBotoes && pend ? (a.tipo === "tarefa" ? `<button class="btn sm" data-agst="${esc(a.id)}" data-v="feita">Feita</button>`
        : `<button class="btn sm" data-agst="${esc(a.id)}" data-v="realizado">Realizado</button><button class="btn sm" data-agst="${esc(a.id)}" data-v="faltou">Faltou</button>`) : ""}</div></div>`;
  }
  const miniFicha = f => `<div class="mini"><div><b>${esc(f.nome)}</b><span class="muted"> · ${esc([f.servico, f.cidade, f.atendente ? "atendido por " + primeiro(f.atendente) : "", f.em ? dataBR(f.em.slice(0, 10)) : ""].filter(Boolean).join(" · "))}</span></div>
    <div class="row"><span class="joia vermelha"><i></i>Ficha</span><button class="btn sm primary" data-fthanos="${esc(f.id)}">${S.eu.gestor ? "Criar caso" : "Enviar para a gestão"}</button></div></div>`;
  const miniPrazo = p => { const n = diasAte(p.dia), caso = p.caso && S.casos.find(c => c.id === p.caso);
    return `<div class="mini" ${caso ? `data-caso="${esc(caso.id)}"` : `data-prazos="1"`} tabindex="0"><div><b>${esc(p.cliente || p.proc)}</b><span class="muted"> · ${esc(p.proc)}${p.evento ? " · " + esc(p.evento.slice(0, 80)) : ""}</span></div>
      <div class="row"><span class="tag ${n < 0 ? "erro" : n <= 2 ? "erro" : "aviso"}">${n < 0 ? "venceu " : "vence "}${dataBR(p.dia)}</span>${p.resp && !p.meu ? `<span class="muted">${esc(p.resp)}</span>` : ""}</div></div>`; };
  function telaPrazosDia() {
    const r = S.prazosDia;
    if (!r) return "";
    const lk = mods().prazos ? `<a class="joia amarela" href="/prazos/"><i></i>Abrir o Controle de Prazos</a>` : "";
    if (r.semAcesso) return `<div class="painel pdia"><div class="ph"><h2>Prazos judiciais do dia</h2></div><div class="vazio">Você tem a função Prazos judiciais, mas seu usuário não abre o Controle de Prazos. Peça ao administrador para liberar em Usuários e permissões.</div></div>`;
    const todos = prazosDia(), h = hoje();
    const temEq = !!r.equipe && todos.some(p => p.eq === r.equipe), temMeu = todos.some(p => p.meu);
    let f = pdFiltro(); if ((f === "eq" && !temEq) || (f === "meu" && !temMeu)) f = "";
    const xs = todos.filter(p => f === "meu" ? p.meu : f === "eq" ? p.minhaEq : true);
    const vh = xs.filter(p => p.dia === h), at = xs.filter(p => p.dia < h);
    const ch = (k, t, n) => `<button data-pdf="${k}" class="${f === k ? "on" : ""}">${esc(t)}<b>${n}</b></button>`;
    const item = p => { const n = -diasAte(p.dia);
      return `<div class="mini" data-prazos="1" tabindex="0"><div><b>${esc(p.cliente || p.proc)}</b><span class="muted"> · ${esc(p.proc)}${p.trib ? " · " + esc(p.trib) : ""}</span>${p.evento ? `<div class="muted">${esc(p.evento.slice(0, 140))}</div>` : ""}</div>
      <div class="row"><span class="tag ${n > 0 ? "erro" : "aviso"}">${n > 0 ? `venceu ${dataBR(p.dia)} · há ${pl(n, "dia", "dias")}` : "vence hoje"}</span>${p.orig ? `<span class="tag livre">prorrogado (era ${dataBR(p.orig)})</span>` : ""}
      ${p.equipe ? `<span class="tag">${esc(p.equipe)}</span>` : `<span class="tag livre">equipe a definir</span>`}${p.resp ? `<span class="tag ${p.meu ? "ok" : ""}">${p.meu ? "você" : esc(p.resp)}${p.respAuto ? " (sugestão)" : ""}</span>` : `<span class="tag livre">sem responsável</span>`}</div></div>`; };
    const lista = (t, l) => l.length ? `<div class="bl"><h3>${t} <span class="qt">${l.length}</span></h3>${l.slice(0, 60).map(item).join("")}${l.length > 60 ? `<div class="muted">… e mais ${l.length - 60}. Veja todos no Controle de Prazos.</div>` : ""}</div>` : "";
    return `<div class="painel pdia"><div class="ph"><h2><span class="jd"></span>Prazos judiciais do dia · ${esc(dataLonga(h))}</h2>${lk}</div>
      ${todos.length ? `<div class="agchips">${ch("", "Todos", todos.length)}${temEq ? ch("eq", "Minha equipe", todos.filter(p => p.minhaEq).length) : ""}${temMeu ? ch("meu", "Só os meus", todos.filter(p => p.meu).length) : ""}</div>` : ""}
      ${lista("Vencem hoje", vh)}${lista("Atrasados", at)}
      ${!xs.length ? `<div class="vazio">✓ ${todos.length ? "Nada neste filtro." : "Nenhum prazo judicial pendente vence hoje e não há atrasados."}</div>` : ""}</div>`;
  }
  function telaHoje() {
    const g = S.eu.gestor, h = hoje(), util = diaUtil(h);
    const meusAg = meusHoje();
    const prazos = meusCasos().filter(c => !exigencia(c) && (vencido(c) || pertoDoPrazo(c))).sort((a, b) => a.prazo.localeCompare(b.prazo));
    const exig = meusCasos().filter(exigencia).sort((a, b) => a.prazo.localeCompare(b.prazo));
    const parados = meusCasos().filter(parado).sort((a, b) => diasEmAnalise(b) - diasEmAnalise(a));
    const requer = meusCasos().filter(requerLogo).sort((a, b) => a.aguardar.localeCompare(b.aguardar));
    const lemb = lembretes(), dLemb = proxDiaUtil(h);
    const atras = meusCasos().filter(c => c.resp && sla(c) && sla(c).k === "erro").sort((a, b) => sla(b).n - sla(b).lim - (sla(a).n - sla(a).lim));
    const fz = S.eu.funcoes || [];
    const semFicha = (g || fz.includes("recepcao") || fz.includes("atendimento")) ? agenda().filter(a => a.tipo === "atendimento" && a.status === "realizado" && !a.caso && a.assunto === "Primeiro atendimento"
      && (g || a.usuario === S.eu.id || S.eu.cidades.includes(a.cidade))) : [];
    const novos = meus().filter(c => c.novidade);
    const fila = filaCidade(), resp = meusPedidos().filter(p => p.status === "atendido" && !p.visto), dist = g ? aDistribuir() : [];
    const pj = meusPrazosJud(), fn = fichasNovas();
    const cidadeHoje = S.eu.cidades.map(cid => { const xs = agenda().filter(a => a.cidade === cid && a.data === h);
      return xs.length ? `<div class="muted"><b>${esc(cid)} hoje:</b> ${pessoasDaCidade(cid).map(u => [u, xs.filter(a => a.usuario === u).length]).filter(x => x[1]).map(([u, n]) => `${esc(primeiro(u))} ${n}`).join(" · ")}</div>` : ""; }).join("");
    const bloco = (t, n, corpo, ir) => n ? `<div class="bl"><h3>${t} <span class="qt">${n}</span>${ir ? `<button class="lnk" data-ir="${ir}">ver tudo</button>` : ""}</h3>${corpo}</div>` : "";
    /* prazos separados por natureza (28/12/2026): judiciais = joia amarela (Controle de Prazos); administrativos = INSS e casos do fluxo */
    const secao = (cls, t, corpo) => corpo ? `<div class="secao ${cls}"><div class="st"><i></i>${t}</div>${corpo}</div>` : "";
    const judiciais = bloco("Seus prazos judiciais (Controle de Prazos)", pj.length, pj.slice(0, 8).map(miniPrazo).join("") + (mods().prazos ? `<a class="joia amarela" href="/prazos/"><i></i>Abrir o Controle de Prazos</a>` : ""));
    const administrativos = bloco("Prazos dos casos vencidos ou em até 5 dias", prazos.length, prazos.slice(0, 8).map(c => miniCaso(c, `<span class="tag ${vencido(c) ? "erro" : "aviso"}">${vencido(c) ? "venceu" : "prazo"} ${dataBR(c.prazo)}</span>${c.resp !== S.eu.id ? pessoa(c.resp) : ""}`)).join(""), g ? "lista" : "minhas")
      + bloco("Exigências do INSS (30 dias)", exig.length, exig.map(c => miniCaso(c, `<span class="tag ${diasAte(c.prazo) <= 7 ? "erro" : "aviso"}">${faltamTxt(c.prazo)}</span>${pessoa(c.resp)}`)).join(""))
      + bloco("Parados no INSS", parados.length, parados.slice(0, 6).map(c => { const [n, k, t] = parado(c); return miniCaso(c, `<span class="tag ${k}">${n} dias em análise · ${t}</span>`); }).join(""))
      + bloco("Data para requerer chegando", requer.length, requer.map(c => miniCaso(c, `<span class="tag aviso">${diasAte(c.aguardar) <= 0 ? "já pode requerer" : "requerer em " + pl(diasAte(c.aguardar), "dia", "dias")} · ${dataBR(c.aguardar)}</span>`)).join(""));
    const atencao = secao("judicial", "Prazos judiciais", judiciais) + secao("administrativo", "Prazos administrativos (INSS e casos)", administrativos)
      + bloco("Assinaturas eletrônicas (Tramitação)", assin().length, assFinal().concat(assin().filter(r => r.status !== "finalizado")).slice(0, 10).map(miniAss).join(""))
      + bloco("Novidades para você", novos.length, novos.slice(0, 6).map(c => miniCaso(c)).join(""), "minhas")
      + bloco("Pedidos de documento da sua cidade", fila.length, fila.slice(0, 4).map(p => `<div class="mini" data-ir="pedidos"><div><b>${esc(p.cliente)}</b><span class="muted"> · pedido por ${esc(primeiro(p.criadoPor))}</span></div><div class="muted">${esc(p.docs)}</div></div>`).join(""), "pedidos")
      + bloco("Pedidos seus que foram atendidos", resp.length, resp.slice(0, 4).map(p => `<div class="mini" data-ir="pedidos"><div><b>${esc(p.cliente)}</b><span class="muted"> · ${esc(p.cidade)}</span></div>${p.resposta ? `<div class="muted">${esc(p.resposta)}</div>` : ""}</div>`).join(""), "pedidos")
      + bloco("Fichas novas do Atendimento sem caso", fn.length, fn.slice(0, 5).map(miniFicha).join(""), g ? "distribuir" : "")
      + bloco("Fila para distribuir", dist.length, `<div class="filas">${["distribuicao", "inicial", "correcao", "protocolo", "prestacao", "administrativo"].map(k => [k, dist.filter(c => c.etapa === k).length]).filter(x => x[1])
          .map(([k, n]) => `<span><b>${n}</b> ${esc(TIT_FILA[k])}</span>`).join("")}</div><button class="btn sm primary" data-ir="distribuir">Distribuir agora</button>`)
      + bloco(g ? "Fora do prazo da etapa" : "Seus casos fora do prazo da etapa", atras.length, atras.slice(0, 8).map(c => miniCaso(c, `<span class="tag erro">${slaTxt(sla(c))}</span>${c.resp && c.resp !== S.eu.id ? pessoa(c.resp) : ""}`)).join(""), g ? "fluxo" : "minhas")
      + bloco("Atendimentos sem ficha", semFicha.length, semFicha.map(a => `<div class="mini"><div><b>${esc(a.cliente)}</b><span class="muted"> · ${esc(DIAS[dObj(a.data).getDay()])} ${dataBR(a.data).slice(0, 5)} · ${esc(a.cidade)} · ${esc(primeiro(a.usuario))}</span></div><button class="btn sm" data-ficha="${esc(a.id)}">Enviar ficha para a gestão</button></div>`).join(""));
    const comecar = g && !S.casos.length ? `<div class="comecar"><div><h2>Comece pela sua planilha</h2><p class="muted">O painel está vazio. Importe a planilha do Excel com os casos do escritório: você escolhe qual coluna é o cliente, o CPF, a cidade, o benefício, o status e o responsável.</p></div>
      <button class="btn primary" id="importar2">📄 Importar planilha do Excel</button></div>` : "";
    return `${comecar}${telaPrazosDia()}<div class="hoje">
      <div class="painel"><div class="ph"><h2>Sua agenda de hoje</h2><button class="btn sm" data-novo-ag="${esc(h)}">＋ Agendar</button></div>
        ${!util ? `<div class="vazio">Hoje não é dia útil. A agenda vai de segunda a sexta. <button class="lnk" data-ir="agenda">Ver a próxima semana</button></div>`
          : meusAg.length ? `<div class="agls">${meusAg.map(a => itemAg(a, true)).join("")}</div>` : `<div class="vazio">Nada agendado para você hoje.</div>`}
        ${cidadeHoje ? `<div style="margin-top:12px">${cidadeHoje}</div>` : ""}
        <div class="bl lemb"><h3>Lembretes de WhatsApp · ${esc(dataLonga(dLemb))} <span class="qt">${lemb.filter(a => !a.lembrete).length}</span></h3>
          ${lemb.length ? lemb.map(a => `<div class="mini lem ${a.lembrete ? "feito" : ""}" style="${pcVar(a.usuario)}"><div><b>${esc(a.hora)} · ${esc(a.cliente)}</b><span class="muted"> · ${esc(a.cidade)} · ${esc(primeiro(a.usuario))}${a.telefone ? "" : " · sem telefone"}</span></div>
            ${a.lembrete ? `<span class="tag ok">enviado ✓</span>` : `<button class="btn sm" data-lembrete="${esc(a.id)}">Preparar lembrete</button>`}</div>`).join("")
            : `<div class="muted">Nenhum atendimento marcado para o próximo dia útil.</div>`}</div></div>
      <div class="painel"><div class="ph"><h2>Precisa de atenção</h2></div><div id="pnChat"></div>${atencao || `<div class="vazio">✓ Nada pendente agora. Bom trabalho!</div>`}</div>
    </div>`;
  }

  /* ---------------- Agenda: semana (seg–sex) por cidade ou por pessoa ---------------- */
  const chaveF = () => "painel-ag-filtro-" + S.eu.id;
  const agFiltro = () => { if (AG.filtro) return AG.filtro; try { AG.filtro = JSON.parse(localStorage.getItem(chaveF()) || "[]"); } catch (_) { AG.filtro = []; } return AG.filtro; };
  const salvaFiltro = f => { AG.filtro = f; try { localStorage.setItem(chaveF(), JSON.stringify(f)); } catch (_) {} };
  const artigo = u => /^dra/i.test(primeiro(u)) ? "da" : /^dr/i.test(primeiro(u)) ? "do" : "de";
  const AG_KEY = () => "painel-ag-modo-" + S.eu.id;
  function lembraAg() { try { localStorage.setItem(AG_KEY(), JSON.stringify({ modo: AG.modo, pessoa: AG.pessoa })); } catch (_) {} }
  function telaAgenda() {
    const cids = minhasCidades();
    if (!AG.lido) { AG.lido = true; try { Object.assign(AG, JSON.parse(localStorage.getItem(AG_KEY()) || "{}")); } catch (_) {} }
    if (AG.modo === "minha") { AG.modo = "pessoa"; AG.pessoa = S.eu.id; }
    if (!AG.cidade || !cids.includes(AG.cidade)) AG.cidade = S.eu.cidades[0] || cids[0] || "";
    if (!AG.semana) AG.semana = segundaDe(hoje());
    const dias = [0, 1, 2, 3, 4].map(i => somaDias(AG.semana, i)), h = hoje();
    const porPessoa = AG.modo === "pessoa";
    const visiveis = [...new Set([S.eu.id, ...cids.flatMap(pessoasDaCidade), ...agenda().map(a => a.usuario)])].filter(u => S.pessoas.some(p => p.id === u));
    if (porPessoa && !visiveis.includes(AG.pessoa)) AG.pessoa = S.eu.id;
    let us = porPessoa ? [AG.pessoa] : pessoasDaCidade(AG.cidade).slice();
    let itens = agenda().filter(a => dias.includes(a.data) && (porPessoa ? a.usuario === AG.pessoa : a.cidade === AG.cidade));
    if (!porPessoa) for (const a of itens) if (!us.includes(a.usuario)) us.push(a.usuario);
    if (!porPessoa) for (const e of escala()) if (e.cidade === AG.cidade && !us.includes(e.usuario)) us.push(e.usuario);
    const filtro = porPessoa ? [] : agFiltro().filter(u => us.includes(u));
    if (filtro.length) itens = itens.filter(a => filtro.includes(a.usuario));
    const semana = a => dias.includes(a.data);
    const chips = porPessoa
      ? `<div class="agchips"><span class="muted">Agenda de:</span>${visiveis.map(u => `<button data-agp="${esc(u)}" class="${AG.pessoa === u ? "on" : ""}" style="${pcVar(u)}"><i></i>${u === S.eu.id ? "Eu (" + esc(primeiro(u)) + ")" : esc(primeiro(u))}<b>${agenda().filter(a => semana(a) && a.usuario === u).length}</b></button>`).join("")}</div>`
      : `<div class="agchips"><span class="muted">Ver:</span><button data-agf="" class="${filtro.length ? "" : "on"}">Todos</button>
      ${us.map(u => `<button data-agf="${esc(u)}" class="${filtro.includes(u) ? "on" : ""}" style="${pcVar(u)}"><i></i>${esc(primeiro(u))}<b>${agenda().filter(a => semana(a) && a.cidade === AG.cidade && a.usuario === u).length}</b></button>`).join("")}
      ${filtro.length ? `<span class="muted">Mostrando ${filtro.map(u => esc(primeiro(u))).join(", ")}. Clique de novo para tirar.</span>` : ""}</div>`;
    const nAt = itens.filter(a => a.tipo === "atendimento").length, nTa = itens.length - nAt;
    const cab = dias.map(d => `<div class="ag-c ag-dia ${d === h ? "hj" : ""}">${DIAS[dObj(d).getDay()]} <b>${dataBR(d).slice(0, 5)}</b>${d === h ? ` <span class="tag">hoje</span>` : ""}</div>`).join("");
    const itAg = a => `<button class="ag-it ${a.tipo} st-${a.status.replace(" ", "-")}" style="${pcVar(a.usuario)}" data-ag="${esc(a.id)}">
          <span class="t">${a.tipo === "tarefa" ? "☐ Tarefa" : esc(a.hora)}${a.status !== "agendado" && a.status !== "a fazer" ? " · " + (ST_AG[a.status] || [a.status])[0] : ""}${a.lembrete && a.status === "agendado" ? " · lembrete ✓" : ""}</span>
          <span class="c">${esc(agTitulo(a))}</span><span class="s">${esc([a.tipo === "atendimento" ? a.assunto : a.prazo && a.status === "a fazer" ? faltamTxt(a.prazo) : "", porPessoa ? a.cidade : primeiro(a.usuario)].filter(Boolean).join(" · "))}</span></button>`;
    /* escala fixa: o dia do doutor já abre com os horários dele; a recepção só preenche os livres */
    const linhas = dias.map(d => {
      const wd = dObj(d).getDay(), usados = new Set();
      const escs = escala().filter(e => e.dia === wd && (porPessoa ? e.usuario === AG.pessoa : e.cidade === AG.cidade && (!filtro.length || filtro.includes(e.usuario))));
      const blocos = escs.map(e => {
        const ms = itens.filter(a => a.data === d && a.usuario === e.usuario && a.cidade === e.cidade && a.tipo === "atendimento");
        const hs = horarios(e);
        const slots = hs.map(t => {
          const a = ms.find(x => x.hora === t && x.status !== "remarcado");
          if (a) { usados.add(a.id); return itAg(a); }
          return d < h ? "" : `<button class="ag-livre" style="${pcVar(e.usuario)}" data-novo-ag="${esc(d)}" data-u="${esc(e.usuario)}" data-cid="${esc(e.cidade)}" data-h="${t}">${t} · livre</button>`;
        }).join("");
        const extras = ms.filter(a => !usados.has(a.id)).sort(agOrdem).map(a => (usados.add(a.id), itAg(a))).join("");
        const livres = d < h ? 0 : hs.filter(t => !ms.some(x => x.hora === t && x.status !== "remarcado")).length;
        return `<div class="esc" style="${pcVar(e.usuario)}"><div class="esc-h"><b>${esc(primeiro(e.usuario))}</b>${porPessoa ? " · " + esc(e.cidade) : ""}<span>${esc(e.inicio)}–${esc(e.fim)}${d >= h ? ` · ${pl(livres, "livre", "livres")}` : ""}</span></div>${slots}${extras}</div>`;
      }).join("");
      const resto = itens.filter(a => a.data === d && !usados.has(a.id)).sort(agOrdem).map(itAg).join("");
      return `<div class="ag-c ag-cel ${d === h ? "hj" : ""} ${d < h ? "passado" : ""}">${blocos}${resto}
        <button class="ag-add" data-novo-ag="${esc(d)}" ${porPessoa ? `data-u="${esc(AG.pessoa)}"` : ""} title="Agendar em ${dataBR(d)}">＋</button></div>`;
    }).join("");
    let lado = "";
    if (porPessoa) {
      const p = AG.pessoa, abertos = agenda().filter(a => a.usuario === p && a.tipo === "tarefa" && a.status === "a fazer").sort(agOrdem);
      const prox = agenda().filter(a => a.usuario === p && a.tipo === "atendimento" && a.status === "agendado" && a.data >= h && !semana(a)).sort(agOrdem).slice(0, 6);
      lado = `<div class="agpes">
        <div class="painel"><div class="ph"><h2>A fazer ${artigo(p)} ${esc(primeiro(p))} <span class="qt">${abertos.length}</span></h2><button class="btn sm" data-novo-tarefa="${esc(p)}">＋ Tarefa</button></div>
          ${abertos.length ? `<div class="agls">${abertos.map(a => itemAg(a, true).replace('<div class="hr">Tarefa</div>', `<div class="hr">${dataBR(a.data).slice(0, 5)}</div>`)).join("")}</div>` : `<div class="vazio">Nenhuma tarefa em aberto.</div>`}</div>
        <div class="painel"><div class="ph"><h2>Próximos atendimentos</h2></div>
          ${prox.length ? `<div class="agls">${prox.map(a => itemAg(a, false).replace(`<div class="hr">${esc(a.hora)}</div>`, `<div class="hr"><small>${DIAS[dObj(a.data).getDay()]} ${dataBR(a.data).slice(0, 5)}</small>${esc(a.hora)}</div>`)).join("")}</div>` : `<div class="vazio">Nada marcado depois desta semana.</div>`}</div></div>`;
    }
    return `<div class="filtro agf">
        <div class="seg"><button class="${!porPessoa ? "on" : ""}" data-agmodo="cidade">Por cidade</button><button class="${porPessoa ? "on" : ""}" data-agmodo="pessoa">Por pessoa</button></div>
        ${!porPessoa ? `<select id="agCid">${cids.map(c => `<option ${c === AG.cidade ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>`
          : `<h2 class="agtit" style="${pcVar(AG.pessoa)}"><i></i>Agenda ${artigo(AG.pessoa)} ${esc(primeiro(AG.pessoa))}</h2>`}
        <div class="seg"><button data-agsem="-7" title="Semana anterior">◀</button><button data-agsem="0" class="${AG.semana === segundaDe(h) ? "on" : ""}">Esta semana</button><button data-agsem="7" title="Próxima semana">▶</button></div>
        <span class="muted">${dataBR(dias[0]).slice(0, 5)} a ${dataBR(dias[4])} · ${pl(nAt, "atendimento", "atendimentos")} · ${pl(nTa, "tarefa", "tarefas")}</span>
        <button class="btn primary" data-novo-ag="${esc(dias.includes(h) ? h : dias[0])}" ${porPessoa ? `data-u="${esc(AG.pessoa)}"` : ""} style="margin-left:auto">＋ Agendar</button></div>
      ${chips}${us.length || !cids.length ? `<div class="ag-wrap"><div class="ag-grid" style="grid-template-columns:repeat(5,minmax(170px,1fr))">${cab}${linhas}</div></div>
        <div class="legenda"><span class="muted">☐ = tarefa · clique num compromisso para abrir, ou no ＋ para agendar naquele dia · ${porPessoa ? "mostra a pessoa em todas as cidades" : "o filtro acima fica guardado para você"}</span></div>${lado}`
        : `<div class="vazio">Ninguém está ligado a ${esc(AG.cidade)}. A gestão adiciona as pessoas em <b>Configurar</b>.</div>`}`;
  }

  /* ---------------- Distribuir: a gestão entrega cada caso sem responsável ---------------- */
  const TIT_FILA = { distribuicao: "Fichas novas → Requerimento no INSS", administrativo: "Requerimento no INSS", inicial: "Petições iniciais", correcao: "Correções",
    protocolo: "Protocolos judiciais", prestacao: "Prestação de contas" };
  function sugestao(c, k) {   // correção: o doutor que atende na cidade do cliente
    if (k === "correcao") { const e = escala().find(x => x.cidade === c.cidade && funcoesDe(x.usuario).includes("correcao")); if (e) return e.usuario; }
    return "";
  }
  function telaDistribuir() {
    const fila = aDistribuir(), fn = fichasNovas();
    extraCartao = c => {
      const k = destinoDe(c), ok = elegiveis(k), sug = sugestao(c, k), resto = S.pessoas.filter(p => !ok.includes(p.id));
      return `<div class="dist" data-parar="1"><select data-dsel="${esc(c.id)}" data-et="${esc(k)}"><option value="">Quem faz?</option>
        <optgroup label="${esc((FUNCOES.find(f => f[0] === FUNCAO_DA_ETAPA[k]) || [0, "Pessoas"])[1])}">${ok.map(u => `<option value="${esc(u)}" ${u === sug ? "selected" : ""}>${esc(nome(u))} · ${pl(carga(u), "caso", "casos")}${u === sug ? " · atende em " + esc(c.cidade) : ""}</option>`).join("")}</optgroup>
        <optgroup label="Outras pessoas">${resto.map(p => `<option value="${esc(p.id)}">${esc(p.nome)}</option>`).join("")}</optgroup></select>
        <button class="btn sm primary" data-dok="${esc(c.id)}">Entregar</button></div>`;
    };
    const etapas = ["distribuicao", "administrativo", "inicial", "correcao", "protocolo", "prestacao"].filter(k => fila.some(c => c.etapa === k));
    return `<p class="muted" style="margin-top:0">Tudo que avança no fluxo cai aqui. Escolha quem faz e clique em <b>Entregar</b>: a lista já mostra quem faz aquela etapa e quantos casos cada um tem agora.</p>
      ${fn.length ? `<div class="grupo"><h2>Fichas novas do Atendimento (joia vermelha) <span class="qt">${fn.length}</span></h2>
        <p class="muted" style="margin-top:-6px">Fichas dos últimos 45 dias que ainda não viraram caso. <b>Criar caso</b> põe o cliente aqui na Distribuição.</p>${fn.map(miniFicha).join("")}</div>` : ""}
      ${etapas.length ? etapas.map(k => { const xs = fila.filter(c => c.etapa === k).sort((a, b) => String(a.desde).localeCompare(String(b.desde)));
        return `<div class="grupo"><h2>${esc(TIT_FILA[k])} <span class="qt">${xs.length}</span></h2>${lista(xs, "")}</div>`; }).join("")
        : `<div class="vazio">✓ Fila vazia: todo caso tem responsável.</div>`}`;
  }

  /* Fluxo: onde os casos estão, onde travam e a carga de cada pessoa */
  function telaFluxo() {
    const abertos = S.casos.filter(c => c.etapa !== "encerrado");
    const ets = S.etapas.filter(e => e.k !== "encerrado");
    const dados = ets.map(e => { const xs = abertos.filter(c => c.etapa === e.k);
      const at = xs.filter(c => sla(c) && sla(c).k === "erro").length, fila = xs.filter(c => !c.resp).length;
      const med = xs.length ? Math.round(xs.reduce((s, c) => s + Math.max(0, -diasAte(isoLocal(new Date(c.desde || c.criado)))), 0) / xs.length) : 0;
      return { e, n: xs.length, at, fila, med, lim: (S.config.sla || {})[e.k] }; });
    const pior = dados.slice().sort((a, b) => (b.at * 3 + b.fila) - (a.at * 3 + a.fila))[0];
    const max = Math.max(1, ...dados.map(d => d.n));
    const quem = S.pessoas.filter(p => funcoesDe(p.id).some(f => ["administrativo", "inicial", "correcao", "protocolo", "gestao"].includes(f)) || abertos.some(c => c.resp === p.id))
      .map(p => { const xs = abertos.filter(c => c.resp === p.id); return { p, n: xs.length, at: xs.filter(c => sla(c) && sla(c).k === "erro").length }; })
      .sort((a, b) => b.n - a.n);
    const maxP = Math.max(1, ...quem.map(q => q.n));
    return `${pior && (pior.at || pior.fila) ? `<div class="gargalo"><b>Maior gargalo agora: ${esc(pior.e.nome)}</b> — ${pl(pior.n, "caso", "casos")}${pior.fila ? `, ${pior.fila} sem responsável` : ""}${pior.at ? `, ${pl(pior.at, "fora do prazo", "fora do prazo")}` : ""}.
        ${pior.fila ? `<button class="lnk" data-ir="distribuir">Distribuir</button>` : ""}</div>` : `<div class="gargalo ok">✓ Nenhuma etapa travada agora.</div>`}
      <div class="fluxo">${dados.map((d, i) => `${i ? `<span class="seta">→</span>` : ""}<div class="et ${d.at ? "ruim" : d.fila ? "fila" : ""}">
        <span class="nm">${esc(d.e.nome)}</span><b>${d.n}</b>
        <span class="mt">${d.fila ? `${d.fila} na fila` : "sem fila"}${d.at ? ` · <em>${d.at} atrasado${d.at > 1 ? "s" : ""}</em>` : ""}</span>
        <span class="mt">média ${pl(d.med, "dia", "dias")}${d.lim ? ` · limite ${d.lim}` : ""}</span></div>`).join("")}</div>
      <div class="hoje" style="margin-top:20px">
        <div class="painel"><div class="ph"><h2>Casos por etapa</h2></div>${dados.map(d => `<div class="barra"><span>${esc(d.e.nome)}</span><div><i style="width:${d.n / max * 100}%"></i>${d.at ? `<i class="r" style="width:${d.at / max * 100}%"></i>` : ""}</div><b>${d.n}</b></div>`).join("")}
          <p class="muted" style="margin:10px 0 0"><span class="lg2"></span> casos <span class="lg2 r"></span> fora do prazo da etapa</p></div>
        <div class="painel"><div class="ph"><h2>Carga de cada pessoa</h2></div>${quem.map(q => `<div class="barra" style="${pcVar(q.p.id)}"><span>${esc(primeiro(q.p.id))}</span><div><i class="p" style="width:${q.n / maxP * 100}%"></i></div><b>${q.n}${q.at ? ` <em>${q.at}⚠</em>` : ""}</b></div>`).join("")}
          <p class="muted" style="margin:10px 0 0">⚠ = casos dessa pessoa fora do prazo da etapa.</p></div></div>`;
  }

  /* vista "planilha": como a planilha de controle da Bruna, com filtro por status */
  let LST = { st: "", q: "", pessoa: "", etapa: "administrativo" };
  function telaLista() {
    const q = LST.q.toLowerCase();
    const base = S.casos.filter(c => (!LST.etapa || c.etapa === LST.etapa) && (!LST.pessoa || (LST.pessoa === "-" ? !c.resp : c.resp === LST.pessoa))
      && (!q || [c.cliente, c.cpf, c.servico, c.cidade, c.faltantes, c.obs, (c.inss || {}).protocolo].join(" ").toLowerCase().includes(q)));
    const sts = LST.etapa ? etapa(LST.etapa).status : [...new Set(base.map(c => c.status))];
    const cont = st => base.filter(c => c.status === st).length;
    const cs = base.filter(c => !LST.st || c.status === LST.st).sort((a, b) => a.cliente.localeCompare(b.cliente, "pt-BR"));
    return `<div class="filtro"><select id="lEt"><option value="">Todas as etapas</option>${S.etapas.map(e => `<option value="${e.k}" ${LST.etapa === e.k ? "selected" : ""}>${esc(e.nome)}</option>`).join("")}</select>
        <select id="lPes"><option value="">Todas as pessoas</option><option value="-" ${LST.pessoa === "-" ? "selected" : ""}>Sem responsável</option>${S.pessoas.map(p => `<option value="${esc(p.id)}" ${LST.pessoa === p.id ? "selected" : ""}>${esc(p.nome)}</option>`).join("")}</select>
        <input type="search" id="lBusca" placeholder="Buscar cliente, espécie, documento…" value="${esc(LST.q)}">
        ${S.eu.gestor ? `<button class="btn sm primary" id="importar" style="margin-left:auto">📄 Importar planilha do Excel</button>` : ""}</div>
      <div class="chips"><button data-lst="" class="${!LST.st ? "on" : ""}" style="--st:#fff;--sb:rgba(139,92,246,.28)">Todos<b>${base.length}</b></button>
        ${sts.filter(st => cont(st)).map(st => `<button data-lst="${esc(st)}" class="${LST.st === st ? "on" : ""}" style="${stVar(st)}">${esc(st)}<b>${cont(st)}</b></button>`).join("")}</div>
      ${cs.length ? `<div class="tabela"><table><thead><tr><th>Cliente</th><th>Espécie</th><th>Status</th><th>Com quem</th><th>Protocolo</th><th>Documentos faltantes</th><th>Prazo / aguardar</th></tr></thead><tbody>
        ${cs.slice(0, 600).map(c => `<tr class="lin" data-caso="${esc(c.id)}"><td><span class="cli">${esc(c.cliente)}</span>${c.cidade ? `<br><span class="muted">${esc(c.cidade)}</span>` : ""}</td>
          <td>${esc(c.servico)}</td>
          <td><select class="stSel" data-id="${esc(c.id)}" style="${stVar(c.status)}">${optStatus(c.etapa, c.status)}</select></td>
          <td>${pessoa(c.resp)}</td><td>${c.protocoloEm ? dataBR(c.protocoloEm) : ""}${(c.inss || {}).protocolo ? `<br><span class="muted">${esc(c.inss.protocolo)}</span>` : ""}</td>
          <td>${esc(c.faltantes || "")}</td><td>${c.prazo ? `<span class="tag ${vencido(c) ? "erro" : pertoDoPrazo(c) ? "aviso" : ""}">${dataBR(c.prazo)}</span>` : ""}${c.aguardar ? `<span class="tag">${dataBR(c.aguardar)}</span>` : ""}</td></tr>`).join("")}
        </tbody></table></div>${cs.length > 600 ? `<p class="muted">Mostrando 600 de ${cs.length}. Use a busca.</p>` : ""}`
        : `<div class="vazio">Nenhum caso com esse filtro.${S.casos.length ? "" : " Comece por <b>Importar planilha do Excel</b> ou <b>＋ Novo caso</b>."}</div>`}`;
  }

  function telaMinhas() {
    const m = meus();
    const porEtapa = S.etapas.filter(e => m.some(c => c.etapa === e.k));
    let h = m.length ? porEtapa.map(e => `<div class="grupo"><h2>${esc(e.nome)} <span class="qt">${m.filter(c => c.etapa === e.k).length}</span></h2>${lista(m.filter(c => c.etapa === e.k).sort(ordem), "")}</div>`).join("")
      : `<div class="vazio">Nenhum caso com você agora. Quando alguém encaminhar um caso para você, ele aparece aqui.</div>`;
    const d = S.eu.gestor ? aDistribuir().length : 0;
    if (d) h += `<p class="muted">Há ${pl(d, "caso", "casos")} sem responsável. <button class="lnk" data-ir="distribuir">Distribuir</button></p>`;
    return h;
  }
  const ordem = (a, b) => (b.novidade - a.novidade) || String(a.prazo || "9").localeCompare(String(b.prazo || "9")) || String(b.atualizado).localeCompare(String(a.atualizado));

  function pedido(p, modo) {
    const caso = S.casos.find(c => c.id === p.caso);
    const st = p.status === "pendente" ? `<span class="tag aviso">pendente</span>` : p.status === "atendido" ? `<span class="tag ok">atendido</span>` : `<span class="tag">cancelado</span>`;
    let bts = "";
    if (modo === "cidade") bts = (p.assumido ? `<span class="muted">Assumido por ${esc(primeiro(p.assumido))}</span>` : `<button class="btn sm" data-ped="${p.id}" data-pa="assumir">Assumir</button>`)
      + ` <button class="btn sm primary" data-ped="${p.id}" data-pa="atendido">Marcar como atendido</button>`;
    if (modo === "meu" && p.status === "pendente") bts = `<button class="btn sm perigo" data-ped="${p.id}" data-pa="cancelar">Cancelar</button>`;
    if (modo === "meu" && p.status === "atendido" && !p.visto) bts = `<button class="btn sm" data-ped="${p.id}" data-pa="visto">Ok, visto</button>`;
    return `<div class="ped"><div class="row" style="justify-content:space-between"><b>${esc(p.cliente || (caso || {}).cliente || "")}</b>${st}</div>
      <div class="muted">${esc(p.cidade)} · pedido por ${esc(primeiro(p.criadoPor))} em ${quando(p.em)}</div>
      <div class="docs">${esc(p.docs)}</div>
      ${p.resposta ? `<div class="recado"><b>${esc(primeiro(p.assumido))}:</b> ${esc(p.resposta)}</div>` : ""}
      <div class="row">${bts}${caso ? ` <button class="btn sm" data-caso="${esc(caso.id)}">Abrir caso</button>` : ""}
        ${caso && p.status === "pendente" && AV() ? (AV().avisoDoPedido(caso, p.id) ? ` <span class="tag ok">cliente avisado ✓</span>` : ` <button class="btn sm" data-avisar="${esc(caso.id)}" data-tipo="documentos" data-pedido="${esc(p.id)}">Avisar cliente no WhatsApp</button>`) : ""}</div></div>`;
  }

  function telaPedidos() {
    const fila = filaCidade(), meusP = meusPedidos().filter(p => p.status !== "cancelado").sort((a, b) => String(b.em).localeCompare(a.em));
    const outros = S.eu.gestor ? S.pedidos.filter(p => p.status === "pendente" && !S.eu.cidades.includes(p.cidade)) : [];
    return `<div class="grupo"><h2>Fila da sua cidade${S.eu.cidades.length ? " (" + esc(S.eu.cidades.join(", ")) + ")" : ""}</h2>
        ${fila.length ? `<div class="lst">${fila.map(p => pedido(p, "cidade")).join("")}</div>` : `<div class="vazio">Nenhum pedido de documento pendente para a sua cidade.</div>`}</div>
      ${outros.length ? `<div class="grupo"><h2>Pendentes nas outras cidades</h2><div class="lst">${outros.map(p => pedido(p, "cidade")).join("")}</div></div>` : ""}
      <div class="grupo"><h2>Pedidos que você fez</h2>
        ${meusP.length ? `<div class="lst">${meusP.slice(0, 60).map(p => pedido(p, "meu")).join("")}</div>` : `<div class="vazio">Você ainda não pediu documentos.</div>`}</div>`;
  }

  /* ---------------- avisos ao cliente pelo WhatsApp (app/static/painel/avisos.js) ---------------- */
  const AV = () => window.AVISOS;
  const avisosTodos = () => AV() ? AV().lista(S.casos, S.pedidos) : [];
  const audsTodas = () => AV() ? AV().listaAud(S.audiencias) : [];
  const avisosPend = () => [...avisosTodos().filter(x => !x.aviso), ...audsTodas().filter(x => !x.aviso), ...(S.audDetectadas || [])];
  let AVF = "pend";
  function linhaAviso(x) {
    const c = x.caso, a = x.aviso, n = x.dia ? diasAte(x.dia) : null;
    const cor = { pericia: "anda", avaliacao: "ok", exigencia: "acao", documentos: "neutro" }[x.tipo] || "neutro";
    return `<div class="mini avl" data-caso="${esc(c.id)}" tabindex="0"><div><span class="st" style="--st:${TOM[cor][0]};--sb:${TOM[cor][1]}">${esc(x.titulo)}</span>
        <b>${esc(c.cliente)}</b><span class="muted"> · ${esc([c.servico, c.cidade].filter(Boolean).join(" · "))}</span>
        <div class="muted" style="margin-top:2px">${x.dia ? `<b>${esc(dataLonga(x.dia))}${x.hora ? " às " + esc(x.hora) : ""}</b> (${n === 0 ? "hoje" : n === 1 ? "amanhã" : "em " + n + " dias"}) · ` : ""}${esc(String(x.detalhe || "").replace(/\s*\n\s*/g, " · ").slice(0, 160))}</div></div>
      <div class="row">${a ? `<span class="tag ok">avisado ✓ ${esc(primeiro(a.u))} ${quando(a.em)}</span>` : x.antigo ? `<span class="tag">último aviso ${dataBR(x.antigo.em)}</span>` : ""}
        ${c.telefone ? "" : (c.telefoneBusca || {}).escolher ? `<span class="tag aviso">homônimos: escolher o cliente</span>` : (c.telefoneBusca || {}).em && !(c.telefoneBusca || {}).achou ? `<span class="tag">telefone não encontrado</span>` : `<span class="tag">telefone a buscar</span>`}
        <button class="btn sm ${a ? "" : "primary"}" data-avisar="${esc(c.id)}" data-tipo="${x.tipo}" data-item="${esc(x.item || "")}" data-pedido="${esc(x.pedido || "")}">${a ? "Avisar de novo" : "Preparar aviso"}</button></div></div>`;
  }
  function telaAvisos() {
    if (!AV()) return `<div class="vazio">Não foi possível carregar os avisos. Recarregue a página.</div>`;
    const todos = avisosTodos(), ordem = (a, b) => String(a.dia || "9").localeCompare(String(b.dia || "9")) || a.caso.cliente.localeCompare(b.caso.cliente, "pt-BR");
    const ver = todos.filter(x => AVF === "pend" ? !x.aviso : !!x.aviso).sort(ordem);
    const sec = (t, f, dica) => { const xs = ver.filter(f); return xs.length ? `<div class="grupo"><h2>${t} <span class="qt">${xs.length}</span></h2>${dica ? `<p class="muted" style="margin-top:-4px">${dica}</p>` : ""}<div class="lst1">${xs.slice(0, 300).map(linhaAviso).join("")}</div></div>` : ""; };
    const auds = audsTodas(), det = S.audDetectadas || [];
    const semTel = [...new Set(todos.filter(x => !x.aviso && !x.caso.telefone && !(x.caso.telefoneBusca || {}).em).map(x => x.caso.id))].length;
    const nF = todos.filter(x => x.aviso).length + auds.filter(x => x.aviso).length, nP = todos.length + auds.length - nF + det.length;
    const MOM = { intimacao: "Avisar que foi marcada", semana: "Lembrete de 1 semana", vespera: "Lembrete da véspera" };
    const audVer = auds.filter(x => AVF === "pend" ? !x.aviso : !!x.aviso);
    const linhaAud = x => { const a = x.a, n = diasAte(a.data);
      return `<div class="mini avl" data-aud="${esc(a.id)}" tabindex="0"><div><span class="st" style="--st:${TOM.erro[0]};--sb:${TOM.erro[1]}">Audiência · ${esc(MOM[x.m])}</span>
        <b>${esc(a.cliente)}</b><span class="muted"> · ${esc([a.proc, a.tipo, a.modalidade].filter(Boolean).join(" · "))}</span>
        <div class="muted" style="margin-top:2px"><b>${esc(dataLonga(a.data))}${a.hora ? " às " + esc(a.hora) : ""}</b> (${n === 0 ? "hoje" : n === 1 ? "amanhã" : "em " + n + " dias"})${a.local && a.modalidade !== "Videoconferência" ? " · " + esc(a.local) : ""}${x.proximo ? ` · próximo lembrete em ${dataBR(x.proximo)}` : ""}</div></div>
        <div class="row">${x.aviso ? `<span class="tag ok">avisado ✓ ${esc(primeiro(x.aviso.u))} ${quando(x.aviso.em)}</span>` : ""}
          <button class="btn sm ${x.aviso ? "" : "primary"}" data-avaud="${esc(a.id)}" data-m="${x.m}">${x.aviso ? "Avisar de novo" : "Preparar lembrete"}</button></div></div>`; };
    const secAud = (audVer.length || (AVF === "pend" && det.length)) ? `<div class="grupo"><h2>Audiências <span class="qt">${audVer.length + (AVF === "pend" ? det.length : 0)}</span></h2>
      <p class="muted" style="margin-top:-4px">Três lembretes: quando chega a intimação, uma semana antes e na véspera (dia útil anterior). Cada um aparece aqui no dia certo.</p>
      ${AVF === "pend" && det.length ? `<div class="recado" style="margin-bottom:8px"><b>Intimações com audiência no Controle de Prazos</b> (confira a data e confirme para começar os lembretes)</div>${det.map(d => `<div class="mini avl"><div><span class="st" style="--st:${TOM.acao[0]};--sb:${TOM.acao[1]}">Intimação de audiência</span>
        <b>${esc(d.cliente || "Cliente não informado")}</b><span class="muted"> · ${esc(d.proc)}</span><div class="muted" style="margin-top:2px">${d.data ? `<b>${esc(dataLonga(d.data))}${d.hora ? " às " + esc(d.hora) : ""}</b> (data lida na intimação) · ` : "data não encontrada no texto · "}${esc(d.texto.slice(0, 160))}</div></div>
        <div class="row"><button class="btn sm primary" data-audconf="${esc(d.prazoItem)}">Confirmar audiência</button></div></div>`).join("")}` : ""}
      <div class="lst1">${audVer.map(linhaAud).join("")}</div></div>` : "";
    return `<div class="recado">Texto pronto para o WhatsApp: clique em <b>Preparar aviso</b>, confira a mensagem, abra o WhatsApp e envie. Depois marque como avisado. O THANOS não manda nada sozinho.</div>
      <div class="filtro"><div class="seg"><button data-avf="pend" class="${AVF === "pend" ? "on" : ""}">A avisar (${nP})</button><button data-avf="feito" class="${AVF === "feito" ? "on" : ""}">Já avisados (${nF})</button></div>
        <button class="btn sm" id="avAvulso">＋ Aviso para outro cliente</button><button class="btn sm" id="avNovaAud">＋ Audiência</button>
        ${semTel ? `<button class="btn sm" id="avBuscarTel" title="Procura pelo CPF na ficha, na base de clientes do THANOS e no Tramitação">Buscar telefones (${semTel})</button>` : ""}</div>
      ${secAud + sec("Perícias e avaliações sociais marcadas", x => x.tipo === "pericia" || x.tipo === "avaliacao", "Do Processo Administrativo: itens de perícia médica e avaliação social com data a partir de hoje.")
      + sec("Exigências do INSS", x => x.tipo === "exigencia", "Exigências em aberto, dentro do prazo, registradas no THANOS (as importadas da planilha antiga não entram).")
      + sec("Documentos faltando", x => x.tipo === "documentos", "Pedidos de documento pendentes e casos com documentos faltantes no Administrativo.")
      || `<div class="vazio">${AVF === "pend" ? "✓ Nenhum cliente para avisar agora." : "Nenhum aviso registrado nos últimos dias."}</div>`}`;
  }
  function formAviso(cid, tipo, item, pedido) {
    const c = S.casos.find(x => x.id === cid); if (!c) return;
    AV().abrir({ caso: c, tipo, item, pedido, pedidos: S.pedidos, eu: { id: S.eu.id, nome: nome(S.eu.id) }, modelos: S.avisosModelos || {},
      modal, fechar, toast, api, nomePessoa: id => primeiro(id), depois: carregar });
  }
  const ctxAud = () => ({ eu: { id: S.eu.id, nome: nome(S.eu.id) }, modelos: S.avisosModelos || {}, modal, fechar, toast, api, nomePessoa: id => primeiro(id), depois: carregar, casos: S.casos });
  function formAvisoAud(id, momento) {
    const a = (S.audiencias || []).find(x => x.id === id); if (!a) return;
    AV().abrirAudiencia({ ...ctxAud(), aud: a, momento, editar: x => formAud(x) });
  }
  function formAud(pre) {
    AV().formAudiencia({ ...ctxAud(), pre, aoCriar: a => { const n = (S.audiencias || []).find(x => x.id === a.id) || a; AV().abrirAudiencia({ ...ctxAud(), aud: n, momento: "intimacao", editar: x => formAud(x) }); } });
  }
  function formAvisoAvulso() {
    const cs = S.casos.filter(c => c.etapa !== "encerrado").sort((a, b) => a.cliente.localeCompare(b.cliente, "pt-BR"));
    modal(`<h2>Aviso para qual cliente?</h2><label class="f">Cliente</label><input type="text" id="avBusca" list="avCasos" placeholder="Digite o nome">
      <datalist id="avCasos">${cs.map(c => `<option value="${esc(c.cliente)}${c.servico ? " — " + esc(c.servico) : ""}">`).join("")}</datalist>
      <div class="acts"><button class="btn" data-fechar>Cancelar</button><button class="btn primary" id="avIr">Continuar</button></div>`, () => {
      $("#avIr").onclick = () => { const v = $("#avBusca").value, c = cs.find(x => v === x.cliente + (x.servico ? " — " + x.servico : "")) || cs.find(x => x.cliente === v);
        if (!c) return toast("Escolha um cliente da lista", true); formAviso(c.id, "livre"); };
    });
  }

  function telaQuadro() {
    const q = FILTRO.q.toLowerCase();
    const cs = S.casos.filter(c => (!FILTRO.pessoa || (FILTRO.pessoa === "-" ? !c.resp : c.resp === FILTRO.pessoa))
      && (!q || [c.cliente, c.cpf, c.servico, c.cidade, c.processo, (c.inss || {}).protocolo].join(" ").toLowerCase().includes(q)));
    const ets = S.etapas.filter(e => (e.k !== "distribuicao" || cs.some(c => c.etapa === e.k)) && (e.k !== "encerrado" || FILTRO.enc));
    const cols = ets.map(e => {
      const x = cs.filter(c => c.etapa === e.k).sort(ordem);
      return `<div class="coluna ${x.length ? "" : "vaz"}"><h3><span>${esc(e.nome)}</span><span>${x.length}</span></h3>${x.slice(0, e.k === "encerrado" ? 30 : 500).map(cartao).join("")}</div>`;
    }).join("");
    const sem = cs.filter(c => !c.resp && c.etapa !== "encerrado").length;
    return `<div class="filtro"><select id="fPessoa"><option value="">Todas as pessoas</option><option value="-" ${FILTRO.pessoa === "-" ? "selected" : ""}>Sem responsável</option>
        ${S.pessoas.map(p => `<option value="${esc(p.id)}" ${FILTRO.pessoa === p.id ? "selected" : ""}>${esc(p.nome)}</option>`).join("")}</select>
        <input type="search" id="fBusca" placeholder="Buscar cliente, CPF, protocolo…" value="${esc(FILTRO.q)}">
        <label class="chk"><input type="checkbox" id="fEnc" ${FILTRO.enc ? "checked" : ""}> Mostrar encerrados</label>
        ${sem ? `<span class="muted"><span class="lg semresp"></span> ${pl(sem, "caso sem responsável", "casos sem responsável")}</span>` : ""}</div>
      <div class="quadro">${cols}</div>`;
  }

  function telaInss() {
    const sem = S.inssSemCaso || [];
    const e = S.email;
    return `<div class="grupo"><h2>Colar e-mail do INSS</h2>
        <p class="muted">Cole aqui um ou vários e-mails "o status do seu requerimento foi alterado". O sistema acha o caso pelo número do protocolo e atualiza o status. Exigência abre prazo de 30 dias e vira tarefa na agenda de quem cuida das exigências; deferido ou indeferido leva o caso sozinho para a próxima etapa.</p>
        <textarea id="inssTexto" style="min-height:140px" placeholder="Cole o e-mail inteiro aqui…"></textarea>
        <div class="acts" style="justify-content:flex-start"><button class="btn primary" id="inssLer">Ler e atualizar os casos</button></div>
        <div id="inssRes"></div></div>
      ${e ? `<div class="grupo"><h2>Caixa de e-mail vinculada</h2><div class="inss">
        ${e.vinculada ? `Vinculada: <b>${esc(e.usuario)}</b> · busca automática ${e.auto ? "a cada " + e.minutos + " min" : "desligada"}
          ${e.ultimaBusca ? `<br><span class="muted">Última busca: ${quando(e.ultimaBusca)}</span>` : ""}
          ${e.ultimoErro ? `<br><span class="tag erro">Erro: ${esc(e.ultimoErro)}</span>` : ""}
          <div class="row" style="margin-top:8px"><button class="btn sm primary" id="emailBuscar">Buscar agora</button>${S.eu.admin ? ` <button class="btn sm" id="emailCfg">Alterar</button>` : ""}</div>`
        : `Nenhuma caixa vinculada. ${S.eu.admin ? `<button class="btn sm primary" id="emailCfg">Vincular caixa de e-mail</button>` : "O administrador vincula em Configurar."}`}
        </div></div>` : ""}
      <div class="grupo"><h2>E-mails sem caso (${sem.length})</h2>
        ${sem.length ? `<div class="lst">${sem.slice().reverse().map(x => `<div class="inss"><b>Protocolo ${esc(x.protocolo)}</b> · <span class="tag ${corStatus(x.status)}">${esc(x.status)}</span><br>
          ${esc(x.servico)}<br><span class="muted">${esc(x.data)} · ${esc(x.unidade)}</span>
          ${x.despacho ? `<pre>${esc(x.despacho)}</pre>` : ""}
          <div class="row" style="margin-top:6px"><button class="btn sm primary" data-ligar="${esc(x.id)}">Ligar a um caso</button>
          ${S.eu.gestor ? `<button class="btn sm" data-novo-inss="${esc(x.id)}">Criar caso</button><button class="btn sm perigo" data-descartar="${esc(x.id)}">Descartar</button>` : ""}</div></div>`).join("")}</div>`
        : `<div class="vazio">Nenhum. Todo e-mail lido achou o seu caso.</div>`}</div>`;
  }

  function telaConfig() {
    const cfg = S.config;
    return `${cfg.padrao ? `<div class="recado">Esta é a lista que o Dr Pierre passou. As pessoas foram ligadas pelo primeiro nome aos usuários do THANOS: confira e clique em <b>Salvar</b>.</div>` : ""}
      <div class="grupo"><h2>Funções de cada pessoa</h2><div class="cid"><div class="muted">Define o que cada um faz no fluxo. Na hora de distribuir, a lista mostra primeiro quem tem a função daquela etapa. Quem tem "Gestão" distribui e vê o fluxo inteiro.
        As pessoas são os usuários do THANOS${S.eu.admin ? ` (cadastre gente nova em <a href="/usuarios">Usuários</a>)` : ""}.</div>
        <div class="scroll"><table class="fun"><thead><tr><th>Pessoa</th>${FUNCOES.map(f => `<th>${esc(f[1])}</th>`).join("")}</tr></thead><tbody>
        ${S.pessoas.map(p => `<tr><td style="${pcVar(p.id)}"><span class="pdot"></span>${esc(p.nome)}</td>${FUNCOES.map(f => `<td><input type="checkbox" class="cFun" data-u="${esc(p.id)}" value="${f[0]}" ${funcoesDe(p.id).includes(f[0]) ? "checked" : ""} aria-label="${esc(p.nome)}: ${esc(f[1])}"></td>`).join("")}</tr>`).join("")}
        </tbody></table></div></div></div>
      <div class="grupo"><h2>Etapas: checklist e prazo</h2><div class="cid"><div class="muted">Um item por linha. O caso só avança com o checklist completo (a gestão pode forçar). O prazo conta os dias desde que o caso entrou na etapa (no Administrativo, só enquanto o caso está com a gente, antes de protocolar).</div>
        <div class="etcfg">${["distribuicao", "administrativo", "inicial", "correcao", "protocolo", "prestacao"].map(k => `<div><div class="row"><b>${esc(etapa(k).nome)}</b><span class="muted">prazo</span><input type="number" class="cSla" data-k="${k}" min="0" max="365" value="${esc((cfg.sla || {})[k] ?? "")}"><span class="muted">dias</span></div>
          ${k === "distribuicao" ? `<p class="muted" style="margin:6px 0 0">A Distribuição não tem checklist: é só a gestão escolher quem faz.</p>` : `<textarea class="cChkl" data-k="${k}" style="min-height:110px">${esc(((cfg.checklists || {})[k] || []).join("\n"))}</textarea>`}</div>`).join("")}</div></div></div>
      <div class="grupo"><h2>Cores na agenda</h2><div class="cid"><div class="muted">Cada pessoa aparece na agenda com a sua cor, em todas as cidades. Clique no quadradinho para trocar e depois em <b>Salvar</b>.</div>
        <div class="pess cores">${S.pessoas.map(p => `<label><input type="color" class="cCor" data-u="${esc(p.id)}" value="${esc(corDe(p.id))}"> ${esc(p.nome)}</label>`).join("")}</div></div></div>
      <div class="grupo"><h2>Escala fixa dos doutores</h2><div class="cid"><div class="muted">Em cada dia da escala, a agenda da cidade já abre com os horários do doutor, para a recepção só preencher os clientes. Almoço de
        <input type="time" id="almIni" value="${esc((cfg.almoco || ["12:00"])[0])}" class="tm"> às <input type="time" id="almFim" value="${esc((cfg.almoco || [0, "13:30"])[1])}" class="tm"> (sem horários).</div>
        <div id="escala">${(cfg.escala || []).map(escalaHTML).join("")}</div>
        <button class="btn sm" id="addEsc" style="margin-top:8px">＋ Adicionar dia na escala</button></div></div>
      <div class="grupo"><h2>Cidades</h2><div class="muted" style="margin-bottom:8px">Os pedidos de documento vão para a fila da cidade; qualquer pessoa marcada nela pode assumir.</div>
        <div id="cidades">${cfg.cidades.map((c, i) => cidadeHTML(c, i)).join("")}</div>
        <div class="row"><input type="text" id="novaCidade" placeholder="Nova cidade" style="max-width:260px"><button class="btn" id="addCidade">Adicionar cidade</button></div></div>
      <div class="acts" style="justify-content:flex-start"><button class="btn primary" id="salvarCfg">Salvar</button></div>
      ${AV() ? `<div class="grupo sec"><h2>Textos dos avisos de WhatsApp</h2><div class="cid">${AV().telaModelos(S.avisosModelos)}
        <div class="acts" style="justify-content:flex-start"><button class="btn primary" id="salvarAvisos">Salvar textos dos avisos</button></div></div></div>` : ""}
      ${S.eu.admin ? `<div class="grupo sec"><h2>Caixa de e-mail do INSS</h2><button class="btn" id="emailCfg">${S.email && S.email.vinculada ? "Alterar a caixa vinculada (" + esc(S.email.usuario) + ")" : "Vincular caixa de e-mail"}</button></div>` : ""}`;
  }
  const escalaHTML = e => `<div class="escl row"><select class="eU">${S.pessoas.map(p => `<option value="${esc(p.id)}" ${p.id === e.usuario ? "selected" : ""}>${esc(p.nome)}</option>`).join("")}</select>
    <select class="eC">${S.config.cidades.map(c => `<option ${c.nome === e.cidade ? "selected" : ""}>${esc(c.nome)}</option>`).join("")}</select>
    <select class="eD">${[1, 2, 3, 4, 5].map(d => `<option value="${d}" ${d === +e.dia ? "selected" : ""}>${NOMEDIA[d]}-feira</option>`).join("")}</select>
    das <input type="time" class="eI tm" value="${esc(e.inicio || "08:30")}"> às <input type="time" class="eF tm" value="${esc(e.fim || "17:30")}">
    a cada <select class="eM">${[30, 45, 60, 90].map(m => `<option value="${m}" ${m === +(e.intervalo || 60) ? "selected" : ""}>${m} min</option>`).join("")}</select>
    <button class="btn sm perigo" data-tirar-esc>Tirar</button></div>`;
  const cidadeHTML = (c, i) => `<div class="cid" data-cidade="${i}"><div class="row" style="justify-content:space-between"><b class="cNome">${esc(c.nome)}</b><button class="btn sm perigo" data-tirar-cidade="${i}">Remover</button></div>
    <div class="pess">${S.pessoas.map(p => `<label><input type="checkbox" class="cPess" value="${esc(p.id)}" ${c.usuarios.includes(p.id) ? "checked" : ""}> ${esc(p.nome)}</label>`).join("")}</div></div>`;

  /* ---------------- eventos ---------------- */
  function ligar() {
    document.querySelectorAll("[data-aba]").forEach(b => b.onclick = () => { ABA = b.dataset.aba; desenhar(); });
    document.querySelectorAll("[data-ir]").forEach(b => b.onclick = () => { if (b.dataset.ir) { ABA = b.dataset.ir; desenhar(); } });
    document.querySelectorAll(".caso[data-caso],.mini[data-caso],button[data-caso],tr[data-caso]").forEach(el => {
      el.onclick = () => abrirCaso(el.dataset.caso);
      el.onkeydown = e => { if (e.key === "Enter") abrirCaso(el.dataset.caso); };
    });
    document.querySelectorAll("[data-prazos]").forEach(el => el.onclick = () => { if (mods().prazos) location.href = "/prazos/"; });
    document.querySelectorAll("[data-pdf]").forEach(b => b.onclick = () => { PD_F = b.dataset.pdf; try { localStorage.setItem(PD_KEY(), PD_F); } catch (_) {} desenhar(); });
    document.querySelectorAll("[data-ass-visto]").forEach(b => b.onclick = e => { e.stopPropagation(); acao(() => apiAss(`/${encodeURIComponent(b.dataset.assVisto)}/visto`)); });
    document.querySelectorAll("[data-ass-atu]").forEach(b => b.onclick = e => { e.stopPropagation(); acao(() => apiAss(`/${encodeURIComponent(b.dataset.assAtu)}/atualizar`), "Situação atualizada"); });
    document.querySelectorAll("[data-fthanos]").forEach(b => b.onclick = e => { e.stopPropagation(); fichaThanos(b.dataset.fthanos); });
    /* agenda */
    const na = $("#novoAg"); if (na) na.onclick = () => formAgenda({ data: diaUtil(hoje()) ? hoje() : segundaDe(hoje()) });
    document.querySelectorAll("[data-novo-ag]").forEach(b => b.onclick = e => { e.stopPropagation();
      const u = b.dataset.u || S.eu.id;
      formAgenda({ data: b.dataset.novoAg, usuario: u, hora: b.dataset.h || "", assunto: b.dataset.h ? "Primeiro atendimento" : "",
        cidade: b.dataset.cid || (ABA === "agenda" && AG.modo !== "pessoa" ? AG.cidade : (S.config.cidades.find(x => x.usuarios.includes(u)) || {}).nome || "") }); });
    document.querySelectorAll("[data-ficha]").forEach(b => b.onclick = e => { e.stopPropagation(); formFicha(b.dataset.ficha); });
    document.querySelectorAll("[data-lembrete]").forEach(b => b.onclick = e => { e.stopPropagation(); formLembrete(b.dataset.lembrete); });
    document.querySelectorAll("[data-ag]").forEach(el => { el.onclick = () => abrirAg(el.dataset.ag); el.onkeydown = e => { if (e.key === "Enter" && e.target === el) abrirAg(el.dataset.ag); }; });
    document.querySelectorAll("[data-agst]").forEach(b => b.onclick = e => { e.stopPropagation();
      acao(() => api("PATCH", "/agenda/" + b.dataset.agst, { status: b.dataset.v, forcar: true }), b.dataset.v === "faltou" ? "Marcado: cliente faltou" : "Feito ✓").catch(() => {}); });
    document.querySelectorAll("[data-agmodo]").forEach(b => b.onclick = () => { AG.modo = b.dataset.agmodo; if (AG.modo === "pessoa" && !AG.pessoa) AG.pessoa = S.eu.id; lembraAg(); desenhar(); });
    document.querySelectorAll("[data-agp]").forEach(b => b.onclick = () => { AG.pessoa = b.dataset.agp; lembraAg(); desenhar(); });
    document.querySelectorAll("[data-novo-tarefa]").forEach(b => b.onclick = () => formAgenda({ tipo: "tarefa", usuario: b.dataset.novoTarefa, cidade: (S.config.cidades.find(x => x.usuarios.includes(b.dataset.novoTarefa)) || {}).nome || "", data: diaUtil(hoje()) ? hoje() : segundaDe(hoje()) }));
    document.querySelectorAll("[data-agsem]").forEach(b => b.onclick = () => { const n = +b.dataset.agsem; AG.semana = n ? somaDias(AG.semana, n) : segundaDe(hoje()); desenhar(); });
    const agc = $("#agCid"); if (agc) agc.onchange = () => { AG.cidade = agc.value; desenhar(); };
    /* distribuir */
    document.querySelectorAll(".dist").forEach(el => { el.onclick = e => e.stopPropagation(); el.onkeydown = e => e.stopPropagation(); });
    document.querySelectorAll("[data-dok]").forEach(b => b.onclick = e => {
      e.stopPropagation(); const id = b.dataset.dok, u = document.querySelector(`[data-dsel="${id}"]`).value;
      if (!u) return toast("Escolha quem vai fazer", true);
      const c = S.casos.find(x => x.id === id);
      acao(() => api("POST", `/casos/${id}/encaminhar`, { etapa: destinoDe(c), resp: u, recado: "" }), `Entregue para ${primeiro(u)}`).catch(() => {});
    });
    const fe = $("#fEnc"); if (fe) fe.onchange = () => { FILTRO.enc = fe.checked; desenhar(); };
    const st = $("#start"); if (st) st.onclick = () => formStart();
    const im = $("#importar"); if (im) im.onclick = formImportar;
    const im2 = $("#importar2"); if (im2) im2.onclick = formImportar;
    const eb2 = $("#emailBuscar2"); if (eb2) eb2.onclick = buscarCaixa;
    document.querySelectorAll("[data-lst]").forEach(b => b.onclick = () => { LST.st = b.dataset.lst; desenhar(); });
    const le = $("#lEt"); if (le) le.onchange = () => { LST.etapa = le.value; LST.st = ""; desenhar(); };
    const lp = $("#lPes"); if (lp) lp.onchange = () => { LST.pessoa = lp.value; desenhar(); };
    const lb = $("#lBusca"); if (lb) lb.oninput = () => { LST.q = lb.value; clearTimeout(lb.h); lb.h = setTimeout(() => { desenhar(); const n = $("#lBusca"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 300); };
    document.querySelectorAll(".stSel").forEach(sel => { sel.onclick = e => e.stopPropagation(); sel.onchange = () => mudarStatus(sel.dataset.id, sel.value); });
    document.querySelectorAll("[data-ped]").forEach(b => b.onclick = () => mexerPedido(b.dataset.ped, b.dataset.pa));
    document.querySelectorAll("[data-avisar]").forEach(b => b.onclick = e => { e.stopPropagation(); formAviso(b.dataset.avisar, b.dataset.tipo, b.dataset.item, b.dataset.pedido); });
    document.querySelectorAll("[data-avf]").forEach(b => b.onclick = () => { AVF = b.dataset.avf; desenhar(); });
    const avv = $("#avAvulso"); if (avv) avv.onclick = formAvisoAvulso;
    const ana = $("#avNovaAud"); if (ana) ana.onclick = () => formAud({});
    const abt = $("#avBuscarTel"); if (abt) abt.onclick = async () => {
      const ids = [...new Set(avisosTodos().filter(x => !x.aviso && !x.caso.telefone && !(x.caso.telefoneBusca || {}).em).map(x => x.caso.id))];
      let g = 0, cf = 0, nd = 0; abt.disabled = true;
      try {
        for (let i = 0; i < ids.length; i += 20) {
          abt.textContent = `Buscando… ${Math.min(i + 20, ids.length)} de ${ids.length}`;
          const r = await api("POST", "/avisos/buscar-telefones", { casos: ids.slice(i, i + 20) }); g += r.gravados; cf += r.conferir; nd += r.semTelefone;
        }
        toast(`${pl(g, "telefone achado e guardado", "telefones achados e guardados")}${cf ? ` · ${cf} para conferir no aviso (achados pelo nome ou homônimos)` : ""}${nd ? ` · ${nd} sem telefone em nenhum lugar` : ""}`);
      } catch (e) { toast(e.message, true); }
      await carregar();
    };
    document.querySelectorAll("[data-avaud]").forEach(b => b.onclick = e => { e.stopPropagation(); formAvisoAud(b.dataset.avaud, b.dataset.m); });
    document.querySelectorAll(".mini[data-aud]").forEach(el => el.onclick = () => formAvisoAud(el.dataset.aud));
    document.querySelectorAll("[data-audconf]").forEach(b => b.onclick = e => { e.stopPropagation(); formAud({ ...(S.audDetectadas || []).find(d => d.prazoItem === b.dataset.audconf) }); });
    const avm = $("#salvarAvisos"); if (avm) avm.onclick = async () => {
      try { await api("PUT", "/avisos/modelos", AV().lerModelos()); toast("Textos dos avisos salvos"); await carregar(); } catch (e) { toast(e.message, true); } };
    const fp = $("#fPessoa"); if (fp) fp.onchange = () => { FILTRO.pessoa = fp.value; desenhar(); };
    const fb = $("#fBusca"); if (fb) fb.oninput = () => { FILTRO.q = fb.value; clearTimeout(fb.h); fb.h = setTimeout(() => { desenhar(); const n = $("#fBusca"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 300); };
    const il = $("#inssLer"); if (il) il.onclick = lerInss;
    const eb = $("#emailBuscar"); if (eb) eb.onclick = buscarCaixa;
    const ec = $("#emailCfg"); if (ec) ec.onclick = formEmail;
    document.querySelectorAll("[data-ligar]").forEach(b => b.onclick = () => ligarInss(b.dataset.ligar));
    document.querySelectorAll("[data-descartar]").forEach(b => b.onclick = () => confirmar("Descartar este e-mail do INSS?", () => acao(() => api("POST", "/inss/ligar", { id: b.dataset.descartar, descartar: true }), "Descartado").catch(() => {})));
    document.querySelectorAll("[data-novo-inss]").forEach(b => b.onclick = () => {
      const x = S.inssSemCaso.find(y => y.id === b.dataset.novoInss);
      formStart({ servico: x.servico, protocolo: x.protocolo, inssId: x.id });
    });
    const ac = $("#addCidade"); if (ac) ac.onclick = () => {
      const n = $("#novaCidade").value.trim(); if (!n) return;
      const div = document.createElement("div"); div.innerHTML = cidadeHTML({ nome: n, usuarios: [] }, document.querySelectorAll(".cid[data-cidade]").length);
      $("#cidades").appendChild(div.firstChild); $("#novaCidade").value = ""; ligarTirarCidade();
    };
    ligarTirarCidade();
    const ae = $("#addEsc"); if (ae) ae.onclick = () => { const d = document.createElement("div"); d.innerHTML = escalaHTML({ usuario: S.eu.id, cidade: (S.config.cidades[0] || {}).nome, dia: 1 }); $("#escala").appendChild(d.firstChild); ligarEsc(); };
    ligarEsc();
    document.querySelectorAll("[data-agf]").forEach(b => b.onclick = () => {
      const u = b.dataset.agf; let f = agFiltro();
      f = u === "" ? [] : f.includes(u) ? f.filter(x => x !== u) : [...f, u];
      salvaFiltro(f); desenhar();
    });
    const sc = $("#salvarCfg"); if (sc) sc.onclick = () => {
      const cidades = [...document.querySelectorAll(".cid[data-cidade]")].map(d => ({ nome: d.querySelector(".cNome").textContent, usuarios: [...d.querySelectorAll(".cPess:checked")].map(x => x.value) }));
      const funcoes = {}; S.pessoas.forEach(p => { funcoes[p.id] = [...document.querySelectorAll(`.cFun[data-u="${p.id}"]:checked`)].map(x => x.value); });
      const gestores = Object.keys(funcoes).filter(u => funcoes[u].includes("gestao"));
      if (!gestores.length) return toast("Marque ao menos uma pessoa com a função Gestão", true);
      const checklists = Object.fromEntries([...document.querySelectorAll(".cChkl")].map(t => [t.dataset.k, t.value.split("\n").map(x => x.trim()).filter(Boolean)]));
      const sla = Object.fromEntries([...document.querySelectorAll(".cSla")].map(x => [x.dataset.k, +x.value || 0]));
      const cores = Object.fromEntries([...document.querySelectorAll(".cCor")].map(x => [x.dataset.u, x.value]));
      const escala = [...document.querySelectorAll(".escl")].map(r => ({ usuario: r.querySelector(".eU").value, cidade: r.querySelector(".eC").value, dia: +r.querySelector(".eD").value,
        inicio: r.querySelector(".eI").value || "08:30", fim: r.querySelector(".eF").value || "17:30", intervalo: +r.querySelector(".eM").value }));
      const almoco = [$("#almIni").value || "12:00", $("#almFim").value || "13:30"];
      acao(() => api("PUT", "/config", { cidades, gestores, cores, escala, almoco, funcoes, checklists, sla }), "Configuração salva").catch(() => {});
    };
  }
  async function mudarStatus(id, st) {
    try { const r = await api("PATCH", "/casos/" + id, { status: st }); toast(r.autoMovido ? `Passo automático: o caso foi para ${r.autoMovido}, na fila da gestão` : "Status atualizado"); }
    catch (e) {
      if (/^Checklist/.test(e.message) && S.eu.gestor) confirmar(e.message + " Avançar mesmo assim?", async () => { try { await api("PATCH", "/casos/" + id, { status: st, forcar: true }); } catch (x) { toast(x.message, true); } await carregar(); });
      else toast(e.message, true);
    }
    await carregar();
  }
  async function buscarCaixa(ev) {
    const b = ev && ev.currentTarget; if (b) { b.disabled = true; b.textContent = "Buscando…"; }
    try { const r = await acao(() => api("POST", "/email/buscar")); toast(`${r.mensagens} e-mail(s) novo(s) · ${r.atualizados.length} caso(s) atualizado(s) · ${r.semCaso.length} sem caso`); } catch (_) { /* já avisou */ }
  }
  function ligarEsc() { document.querySelectorAll("[data-tirar-esc]").forEach(b => b.onclick = () => b.closest(".escl").remove()); }
  function ligarTirarCidade() { document.querySelectorAll("[data-tirar-cidade]").forEach(b => b.onclick = () => b.closest(".cid").remove()); }
  async function fichaThanos(fid) {
    const f = fichasNovas().find(x => x.id === fid); if (!f) return;
    confirmar(`Criar o caso de ${f.nome} na Distribuição (fila da gestão)?`, async () => {
      try { await api("POST", "/fichas", { ficha: fid, recado: `Ficha do atendimento${f.atendente ? " com " + primeiro(f.atendente) : ""}${f.servico ? " · " + f.servico : ""}.` });
        toast("Caso criado na Distribuição"); await carregar(); } catch (e) { toast(e.message, true); }
    });
  }

  /* ---------------- janelas ---------------- */
  function modal(html, aoAbrir) {
    $("#modalCorpo").innerHTML = html + `<datalist id="especies">${(S.especies || []).map(e => `<option value="${esc(e)}">`).join("")}</datalist>`; $("#modal").hidden = false;
    $("#modal").onclick = e => { if (e.target.id === "modal") fechar(); };
    document.querySelectorAll("#modalCorpo [data-fechar]").forEach(b => b.onclick = fechar);
    if (aoAbrir) aoAbrir();
    const f = $("#modalCorpo input,#modalCorpo textarea,#modalCorpo select"); if (f) f.focus();
  }
  function fechar() { $("#modal").hidden = true; $("#modalCorpo").innerHTML = ""; }
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#modal").hidden) fechar(); });
  function confirmar(txt, f) {
    modal(`<h2>Confirmar</h2><p>${esc(txt)}</p><div class="acts"><button class="btn" data-fechar>Voltar</button><button class="btn primary" id="sim">Sim</button></div>`,
      () => { $("#sim").onclick = async () => { fechar(); await f(); }; });
  }
  const optPessoas = (sel, vazio = "— a distribuir —") => `<option value="">${vazio}</option>` + S.pessoas.map(p => `<option value="${esc(p.id)}" ${sel === p.id ? "selected" : ""}>${esc(p.nome)}</option>`).join("");
  const optCidades = sel => `<option value="">—</option>` + S.config.cidades.map(c => `<option ${sel === c.nome ? "selected" : ""}>${esc(c.nome)}</option>`).join("");
  const optEtapas = (sel, sem = []) => S.etapas.filter(e => !sem.includes(e.k)).map(e => `<option value="${e.k}" ${sel === e.k ? "selected" : ""}>${esc(e.nome)}</option>`).join("");

  function formStart(pre = {}) {
    modal(`<h2>Novo caso (Start)</h2>
      <div class="g2"><div><label class="f">Cliente *</label><input type="text" id="sCli" value="${esc(pre.cliente || "")}"></div><div><label class="f">CPF</label><input type="text" id="sCpf" value="${esc(pre.cpf || "")}"></div></div>
      <div class="g3"><div><label class="f">Cidade do cliente</label><select id="sCid">${optCidades(pre.cidade || "")}</select></div>
        <div><label class="f">Espécie / benefício</label><input type="text" id="sServ" list="especies" value="${esc(pre.servico || "")}" placeholder="Ex.: Aposentadoria"></div>
        <div><label class="f">Protocolo do INSS</label><input type="text" id="sProt" value="${esc(pre.protocolo || "")}"></div></div>
      <div class="g2"><div><label class="f">Primeira etapa</label><select id="sEt">${optEtapas("administrativo", ["distribuicao", "encerrado"])}</select></div>
        <div><label class="f">Quem faz</label><select id="sResp">${optPessoas("")}</select></div></div>
      <div class="g2"><div><label class="f">Documentos faltantes</label><input type="text" id="sFalt" placeholder="Ex.: PPPs, docs médicos"></div>
        <div><label class="f">Aguardar até (data para requerer)</label><input type="date" id="sAg"></div></div>
      <label class="f">Recado para quem vai receber</label><textarea id="sRec" placeholder="Ex.: Cliente já trouxe RG e laudo; falta comprovante de residência."></textarea>
      <label class="f">Observações do caso</label><textarea id="sObs" style="min-height:50px"></textarea>
      <div class="acts"><button class="btn" data-fechar>Cancelar</button><button class="btn primary" id="sOk">Dar o Start</button></div>`, () => {
      $("#sOk").onclick = async () => {
        const d = { cliente: $("#sCli").value, cpf: $("#sCpf").value, cidade: $("#sCid").value, servico: $("#sServ").value, protocolo: $("#sProt").value,
          etapa: $("#sEt").value, resp: $("#sResp").value || null, recado: $("#sRec").value, obs: $("#sObs").value, faltantes: $("#sFalt").value, aguardar: $("#sAg").value,
          agendaId: pre.agendaId || undefined };
        try {
          const c = await api("POST", "/casos", d);
          if (pre.inssId) await api("POST", "/inss/ligar", { id: pre.inssId, caso: c.id });
          fechar(); toast("Caso criado"); await carregar();
        } catch (e) { toast(e.message, true); }
      };
    });
  }

  function linhaHist(h) {
    const quem = h.u ? primeiro(h.u) : "Sistema";
    let t = "";
    if (h.a === "start") t = `deu o Start → ${esc(etapa(h.etapaPara).nome)}${h.para ? " com " + esc(primeiro(h.para)) : ""}`;
    else if (h.a === "encaminhar") t = `encaminhou: ${esc(etapa(h.etapaDe).nome)} → ${esc(etapa(h.etapaPara).nome)}${h.para ? " para " + esc(primeiro(h.para)) : " (fila da gestão)"}`;
    else if (h.a === "auto") t = `passo automático: ${esc(etapa(h.etapaDe).nome)} → ${esc(etapa(h.etapaPara).nome)} (fila da gestão)`;
    else if (h.a === "atribuir") t = h.para ? `passou para ${esc(primeiro(h.para))}` : "deixou na fila da gestão";
    else if (h.a === "importado") t = `importou da planilha${h.para ? " para " + esc(primeiro(h.para)) : ""}`;
    else if (h.a === "cpf") t = `completou o CPF a partir de outro registro (${esc({ casos: "outro requerimento", saidos: "caso que já saiu do Administrativo", cumpridas: "exigências cumpridas" }[h.fonte] || h.fonte || "")})`;
    else if (h.a === "ficha") t = "enviou a ficha do atendimento para a gestão";
    else if (h.a === "status") t = `status: ${esc(h.de)} → ${esc(h.para_status)}`;
    else if (h.a === "pedido") t = `pediu documento à cidade ${esc(h.cidade)}`;
    else if (h.a === "pedido_atendido") t = `atendeu o pedido de documento (${esc(h.cidade)})`;
    else if (h.a === "inss") t = `e-mail do INSS: ${esc(h.status)}${h.de !== h.para_status ? ` (status ${esc(h.de)} → ${esc(h.para_status)})` : ""}`;
    else if (h.a === "tarefa_exig") t = `exigência virou tarefa na agenda de ${esc(primeiro(h.para))}${h.prazo ? " (prazo " + dataBR(h.prazo) + ")" : ""}`;
    else if (h.a === "complemento") t = "lançou a prestação no Complemento Positivo";
    else if (h.a === "aviso") t = `avisou o cliente no WhatsApp (${esc((((window.AVISOS || {}).MODELOS || {})[h.tipo] || {}).nome || h.tipo)})`;
    else if (h.a === "aviso_desfeito") t = "desfez um “cliente avisado”";
    else if (h.a === "audiencia") t = `registrou audiência para ${dataBR(h.data)}`;
    else t = esc(h.a);
    return `<div><b>${esc(quem)}</b> ${t} <i>${quando(h.t)}</i>${h.recado ? `<br><span class="muted">“${esc(h.recado)}”</span>` : ""}</div>`;
  }

  function abrirCaso(id) {
    const c = S.casos.find(x => x.id === id); if (!c) return;
    const meu = c.resp === S.eu.id, g = S.eu.gestor, pode = meu || g;
    if (meu && c.novidade) api("PATCH", "/casos/" + id, { visto: true }).then(() => { c.novidade = false; }).catch(() => {});
    const e = etapa(c.etapa), inss = c.inss || {};
    const peds = pedidosDoCaso(id);
    const agsCaso = agenda().filter(a => a.caso === id).sort(agOrdem).reverse();
    const pjs = prazosJud().filter(p => p.caso === id);
    const jo = joiasDoCaso(c);
    modal(`<div class="row" style="justify-content:space-between"><h2>${esc(c.cliente)}</h2><button class="btn sm" data-fechar>Fechar</button></div>
      <div><span class="tag">${esc(e.nome)}</span>${chip(c.status)}
        ${c.resp ? `<span class="tag">com ${esc(nome(c.resp))}</span>` : `<span class="tag aviso">a distribuir</span>`}</div>
      ${jo ? `<div class="joias">${jo}</div>` : ""}
      ${c.recado && c.recado.txt ? `<div class="recado ${c.recado.inss ? "inss" : ""}"><b>${c.recado.inss ? "E-mail do INSS" : c.recado.u ? "Recado de " + esc(nome(c.recado.u)) : "Sistema"}</b> <span class="muted">${quando(c.recado.em)}</span><br>${esc(c.recado.txt)}</div>` : ""}
      <div class="g3"><div><label class="f">Cliente</label><input type="text" id="cCli" value="${esc(c.cliente)}" ${pode ? "" : "disabled"}></div>
        <div><label class="f">CPF</label><input type="text" id="cCpf" value="${esc(c.cpf)}" ${pode ? "" : "disabled"}></div>
        <div><label class="f">Cidade</label><select id="cCid" ${pode ? "" : "disabled"}>${optCidades(c.cidade)}</select></div></div>
      <div class="g3"><div><label class="f">Serviço / benefício</label><input type="text" id="cServ" value="${esc(c.servico)}" ${pode ? "" : "disabled"}></div>
        <div><label class="f">Protocolo do INSS</label><input type="text" id="cProt" value="${esc(inss.protocolo || "")}" ${pode ? "" : "disabled"}></div>
        <div><label class="f">Processo judicial</label><input type="text" id="cProc" value="${esc(c.processo)}" ${pode ? "" : "disabled"}></div></div>
      <div class="g3"><div><label class="f">Status nesta etapa</label><select id="cSt" ${pode ? "" : "disabled"}>${optStatus(c.etapa, c.status)}</select></div>
        <div><label class="f">Prazo</label><input type="date" id="cPrazo" value="${esc(c.prazo || "")}" ${pode ? "" : "disabled"}></div>
        <div><label class="f">Aguardar até</label><input type="date" id="cAg" value="${esc(c.aguardar || "")}" ${pode ? "" : "disabled"}></div></div>
      <div class="g3"><div><label class="f">Documentos faltantes</label><input type="text" id="cFalt" value="${esc(c.faltantes || "")}" ${pode ? "" : "disabled"}></div>
        <div><label class="f">Data do protocolo no INSS</label><input type="date" id="cProtEm" value="${esc(c.protocoloEm || "")}" ${pode ? "" : "disabled"}></div>
        <div><label class="f">Telefone / WhatsApp do cliente</label><input type="text" inputmode="tel" id="cTel" value="${esc(c.telefone || "")}" placeholder="(47) 9…" ${pode ? "" : "disabled"}></div></div>
      <label class="f">Observações</label><textarea id="cObs" style="min-height:50px" ${pode ? "" : "disabled"}>${esc(c.obs)}</textarea>
      ${inss.status ? `<div class="sec"><h3>INSS</h3><div class="inss"><b>${esc(inss.status)}</b> · ${esc(inss.servico || "")}<br><span class="muted">Protocolo ${esc(inss.protocolo)} · ${esc(inss.data || "")} · ${esc(inss.unidade || "")} · lido em ${quando(inss.em)}</span>${inss.despacho ? `<pre>${esc(inss.despacho)}</pre>` : ""}</div></div>` : ""}
      ${checklist(c.etapa).length ? `<div class="sec"><h3>Checklist de ${esc(e.nome)} <span class="qt">${checkFeito(c).join("/")}</span>${sla(c) ? ` <span class="tag ${sla(c).k}">${slaTxt(sla(c))}</span>` : ""}</h3>
        <div class="chk-l">${checklist(c.etapa).map((t, i) => `<label><input type="checkbox" class="cChk" ${((c.check || {})[c.etapa] || [])[i] ? "checked" : ""} ${pode ? "" : "disabled"}> ${esc(t)}</label>`).join("")}</div>
        <p class="muted" style="margin:6px 0 0">O caso só avança para a próxima etapa com o checklist completo.</p></div>` : ""}
      ${pjs.length ? `<div class="sec"><h3>Prazos judiciais do processo <span class="qt">${pjs.length}</span></h3>${pjs.map(p => `<div style="margin-bottom:6px"><span class="tag ${diasAte(p.dia) <= 2 ? "erro" : "aviso"}">${dataBR(p.dia)}</span> ${esc(p.evento || "prazo")}${p.resp ? ` <span class="muted">· ${esc(p.resp)}</span>` : ""}</div>`).join("")}</div>` : ""}
      <div class="sec"><h3>Pedidos de documento</h3>${peds.length ? peds.map(p => `<div style="margin-bottom:6px"><span class="tag ${p.status === "pendente" ? "aviso" : p.status === "atendido" ? "ok" : ""}">${p.status}</span> <b>${esc(p.cidade)}</b>: ${esc(p.docs)}${p.resposta ? `<br><span class="muted">${esc(primeiro(p.assumido))}: ${esc(p.resposta)}</span>` : ""}</div>`).join("") : `<span class="muted">Nenhum.</span>`}</div>
      <div class="sec"><h3>Agenda</h3>${agsCaso.length ? `<div class="agls">${agsCaso.map(a => itemAg(a, false)).join("")}</div>` : `<span class="muted">Nenhum atendimento marcado.</span>`}
        <div class="row" style="margin-top:8px"><button class="btn sm" id="cAg2">＋ Agendar atendimento</button></div></div>
      <div class="sec"><h3>Histórico</h3><div class="hist">${(c.hist || []).slice().reverse().map(linhaHist).join("")}</div></div>
      <div class="acts">${g ? `<button class="btn perigo" id="cExc">Excluir</button>` : ""}
        ${AV() ? `<button class="btn" id="cAvisar">Avisar cliente (WhatsApp)</button>` : ""}
        ${pode ? `<button class="btn" id="cPed">Pedir documento</button><button class="btn" id="cSalvar">Salvar alterações</button><button class="btn primary" id="cEnc">Concluir e encaminhar</button>` : ""}</div>`, () => {
      const dados = () => ({ cliente: $("#cCli").value, cpf: $("#cCpf").value, cidade: $("#cCid").value, servico: $("#cServ").value, protocolo: $("#cProt").value,
        processo: $("#cProc").value, status: $("#cSt").value, prazo: $("#cPrazo").value, obs: $("#cObs").value,
        aguardar: $("#cAg").value, faltantes: $("#cFalt").value, protocoloEm: $("#cProtEm").value, telefone: $("#cTel").value,
        ...(document.querySelector(".cChk") ? { check: [...document.querySelectorAll(".cChk")].map(x => x.checked) } : {}) });
      const salvar = async forcar => { const r = await api("PATCH", "/casos/" + id, { ...dados(), forcar }); if (r.autoMovido) toast(`Passo automático: o caso foi para ${r.autoMovido}, na fila da gestão`); return r; };
      if ($("#cSalvar")) $("#cSalvar").onclick = async () => {
        try { const r = await salvar(); fechar(); if (!r.autoMovido) toast("Salvo"); await carregar(); }
        catch (e) { if (/^Checklist/.test(e.message) && g) confirmar(e.message + " Avançar mesmo assim?", async () => { try { await salvar(true); await carregar(); } catch (x) { toast(x.message, true); } }); else toast(e.message, true); }
      };
      if ($("#cEnc")) $("#cEnc").onclick = async () => {
        if (!checkOk({ ...c, check: { ...(c.check || {}), [c.etapa]: [...document.querySelectorAll(".cChk")].map(x => x.checked) } }) && !g && c.etapa !== "distribuicao") return toast("Complete o checklist desta etapa antes de encaminhar", true);
        try { const r = await salvar(); await carregar(); if (r.autoMovido) fechar(); else formEncaminhar(id); } catch (e) { toast(e.message, true); } };
      if ($("#cAvisar")) $("#cAvisar").onclick = async () => {
        try { if (pode) { await salvar(); await carregar(); } } catch (e) { return toast(e.message, true); }
        const ab = (S.casos.find(x => x.id === id) || c), it = (ab.exigencias || []).filter(e => !e.cumpridaEm && e.prazo >= hoje()).sort((a, b) => a.prazo.localeCompare(b.prazo))[0];
        formAviso(id, it ? undefined : (ab.faltantes || pedidosDoCaso(id).some(p => p.status === "pendente") ? "documentos" : "livre"), it ? it.id : "", (pedidosDoCaso(id).find(p => p.status === "pendente") || {}).id || "");
      };
      if ($("#cPed")) $("#cPed").onclick = async () => { try { await salvar(); await carregar(); formPedido(id); } catch (e) { toast(e.message, true); } };
      $("#cAg2").onclick = () => formAgenda({ tipo: "atendimento", caso: c.id, cliente: c.cliente, cidade: c.cidade, usuario: c.resp || S.eu.id, data: diaUtil(hoje()) ? hoje() : segundaDe(hoje()) });
      document.querySelectorAll("#modalCorpo [data-ag]").forEach(el => el.onclick = () => abrirAg(el.dataset.ag));
      if ($("#cComp")) $("#cComp").onclick = async () => {
        try { const r = await api("POST", `/casos/${id}/complemento`); toast(r.existia ? "Já estava no Complemento Positivo" : "Prestação aberta no Complemento Positivo");
          location.href = "/financeiro/complemento/?id=" + encodeURIComponent(r.id); } catch (e) { toast(e.message, true); }
      };
      if ($("#cExc")) $("#cExc").onclick = () => confirmar(`Excluir o caso de ${c.cliente}? Os pedidos de documento dele também somem.`, () => acao(() => api("DELETE", "/casos/" + id), "Caso excluído").catch(() => {}));
    });
  }

  /* ---------------- agenda: novo compromisso / abrir compromisso ---------------- */
  function abrirAg(id) { const a = agenda().find(x => x.id === id); if (a) formAgenda(a, true); }
  function formAgenda(a = {}, editar = false) {
    const cids = minhasCidades();
    if (!cids.length) return toast("Você ainda não está em nenhuma cidade. A gestão define em Configurar.", true);
    const cid = a.cidade && cids.includes(a.cidade) ? a.cidade : (cids.includes(AG.cidade) ? AG.cidade : (S.eu.cidades[0] || cids[0] || ""));
    const g = S.eu.gestor, pode = !editar || g || a.usuario === S.eu.id || S.eu.cidades.includes(a.cidade);
    let tipo = a.tipo || "atendimento";
    const dis = pode ? "" : "disabled";
    const optQuem = (c, sel) => { const da = pessoasDaCidade(c), out = S.pessoas.filter(p => !da.includes(p.id));
      return (da.length ? `<optgroup label="Em ${esc(c)}">${da.map(u => `<option value="${esc(u)}" ${u === sel ? "selected" : ""}>${esc(nome(u))}</option>`).join("")}</optgroup>` : "")
        + `<optgroup label="Outras pessoas">${out.map(p => `<option value="${esc(p.id)}" ${p.id === sel ? "selected" : ""}>${esc(p.nome)}</option>`).join("")}</optgroup>`; };
    const optSt = (t, sel) => (t === "tarefa" ? ["a fazer", "feita"] : ["agendado", "realizado", "faltou", "remarcado"]).map(s => `<option value="${s}" ${s === sel ? "selected" : ""}>${ST_AG[s][0]}</option>`).join("");
    const casos = S.casos.filter(c => c.etapa !== "encerrado" || c.id === a.caso).sort((x, y) => x.cliente.localeCompare(y.cliente, "pt-BR"));
    const caso = S.casos.find(c => c.id === a.caso);
    modal(`<div class="row" style="justify-content:space-between"><h2>${editar ? esc(agTitulo(a)) : "Agendar"}</h2><div class="row">${a.prazo && a.status === "a fazer" ? `<span class="tag ${diasAte(a.prazo) <= 7 ? "erro" : "aviso"}">prazo ${dataBR(a.prazo)} · ${faltamTxt(a.prazo)}</span>` : ""}${editar ? agChip(a) : ""}</div></div>
      <div id="agForm" data-tipo="${tipo}">
      <div class="seg" style="margin:6px 0 4px"><button type="button" data-tp="atendimento" ${dis}>Atendimento de cliente</button><button type="button" data-tp="tarefa" ${dis}>Tarefa do dia</button></div>
      <div class="g3"><div><label class="f">Dia *</label><input type="date" id="aData" value="${esc(a.data || hoje())}" ${dis}></div>
        <div class="so-at"><label class="f">Horário *</label><input type="time" id="aHora" step="900" value="${esc(a.hora || "")}" ${dis}></div>
        <div><label class="f">Cidade *</label><select id="aCid" ${dis}>${cids.map(c => `<option ${c === cid ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></div></div>
      <div id="aAviso"></div>
      <div class="g2"><div><label class="f">Com quem fica *</label><select id="aUsu" ${dis}>${optQuem(cid, a.usuario || S.eu.id)}</select></div>
        <div><label class="f">Situação</label><select id="aSt" ${dis}>${optSt(tipo, a.status)}</select></div></div>
      <div class="so-ta"><label class="f">O que fazer *</label><input type="text" id="aTit" value="${esc(a.titulo || "")}" placeholder="Ex.: Ligar para os clientes com exigência no INSS" ${dis}></div>
      <div class="g2 so-at"><div><label class="f">Cliente *</label><input type="text" id="aCli" list="clientesAg" value="${esc(a.cliente || "")}" placeholder="Nome do cliente" ${dis}></div>
        <div><label class="f">Telefone</label><input type="text" id="aTel" value="${esc(a.telefone || "")}" placeholder="(47) 9…" ${dis}></div></div>
      <div class="g2"><div class="so-at"><label class="f">Tipo de atendimento</label><select id="aAss" ${dis}>${(S.tiposAtendimento || []).map(t => `<option ${t === a.assunto ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>
        <div><label class="f">Caso ligado</label><select id="aCaso" ${dis}><option value="">— nenhum (cliente novo) —</option>${casos.map(c => `<option value="${esc(c.id)}" ${c.id === a.caso ? "selected" : ""}>${esc(c.cliente)}${c.servico ? " — " + esc(c.servico) : ""}</option>`).join("")}</select></div></div>
      <div class="so-at"><div class="g2"><div><label class="f">Benefício</label><select id="aBen" ${dis}><option value="">—</option>${BENEF.map(b => `<option ${b === a.beneficio ? "selected" : ""}>${esc(b)}</option>`).join("")}</select></div><div></div></div>
        <label class="f">Documentos para o cliente trazer <span class="dica">lista sugerida pelo benefício: confira e ajuste</span></label>
        <textarea id="aDocs" style="min-height:96px" placeholder="Escolha o benefício para sugerir a lista, ou escreva aqui (um por linha)." ${dis}>${esc(a.docs || docsDe(a.beneficio))}</textarea></div>
      <label class="f">Observações</label><textarea id="aObs" style="min-height:60px" placeholder="Ex.: Trazer CTPS e laudos. Cliente prefere contato por WhatsApp." ${dis}>${esc(a.obs || "")}</textarea>
      <datalist id="clientesAg">${[...new Set(S.casos.map(c => c.cliente))].map(n => `<option value="${esc(n)}">`).join("")}</datalist></div>
      ${editar && a.criadoPor ? `<p class="muted" style="margin:8px 0 0">Marcado por ${esc(primeiro(a.criadoPor))} em ${quando(a.em)}</p>` : ""}
      <div class="acts">${editar && pode ? `<button class="btn perigo" id="aExc" style="margin-right:auto">Excluir</button>` : ""}
        ${editar && a.tipo === "atendimento" && a.status === "agendado" ? `<button class="btn" id="aLemb">${a.lembrete ? "Lembrete ✓" : "Lembrete WhatsApp"}</button>` : ""}
        ${editar && caso ? `<button class="btn" id="aAbrir">Abrir caso</button><button class="btn" id="aPend">Pedir documento</button>` : ""}
        ${editar && !caso && a.tipo === "atendimento" ? `<button class="btn" id="aNovoCaso">Enviar ficha para a gestão</button>` : ""}
        <button class="btn" data-fechar>${pode ? "Cancelar" : "Fechar"}</button>${pode ? `<button class="btn primary" id="aOk">${editar ? "Salvar" : "Agendar"}</button>` : ""}</div>`, () => {
      const F = $("#agForm");
      const marcaTipo = () => { F.dataset.tipo = tipo; document.querySelectorAll("[data-tp]").forEach(b => b.classList.toggle("on", b.dataset.tp === tipo)); };
      document.querySelectorAll("[data-tp]").forEach(b => b.onclick = () => { tipo = b.dataset.tp; $("#aSt").innerHTML = optSt(tipo, ""); marcaTipo(); aviso(); });
      marcaTipo();
      /* avisos: dia útil, escala do doutor e horários livres dele nesse dia */
      const aviso = () => {
        const d = $("#aData").value, u = $("#aUsu").value, ci = $("#aCid").value; let h = "";
        if (d && !diaUtil(d)) h = `<div class="tag erro" style="margin-top:8px">A agenda é de segunda a sexta. ${esc(dataLonga(d))} não é dia útil.</div>`;
        else if (d && tipo === "atendimento" && escala().some(e => e.usuario === u)) {
          const e = escala().find(x => x.usuario === u && x.cidade === ci && x.dia === dObj(d).getDay());
          if (!e) h = `<div class="aviso-esc">${esc(primeiro(u))} não tem escala em ${esc(ci)} na ${esc(NOMEDIA[dObj(d).getDay()])}-feira. Escala: ${esc(escalaTxt(u))}.</div>`;
          else { const ocup = agenda().filter(x => x.id !== a.id && x.usuario === u && x.data === d && x.tipo === "atendimento" && x.status !== "remarcado").map(x => x.hora);
            const liv = horarios(e).filter(t => !ocup.includes(t));
            h = `<div class="aviso-esc ok">Horários livres de ${esc(primeiro(u))} nesse dia: ${liv.length ? liv.map(t => `<button type="button" class="hlivre" data-hl="${t}">${t}</button>`).join("") : "nenhum"}</div>`; }
        }
        $("#aAviso").innerHTML = h;
        document.querySelectorAll("[data-hl]").forEach(b => b.onclick = () => { $("#aHora").value = b.dataset.hl; });
      };
      $("#aData").onchange = aviso; $("#aUsu").onchange = aviso; aviso();
      $("#aCid").onchange = () => { const u = $("#aUsu").value; $("#aUsu").innerHTML = optQuem($("#aCid").value, u); aviso(); };
      let auto = docsDe(a.beneficio);
      $("#aBen").onchange = () => { const t = $("#aDocs"), v = t.value.trim(); if (!v || v === auto.trim()) { auto = docsDe($("#aBen").value); t.value = auto; } };
      if ($("#aLemb")) $("#aLemb").onclick = () => formLembrete(a.id);
      $("#aCli").oninput = () => { const v = $("#aCli").value.trim().toLowerCase(); const c = S.casos.find(x => x.cliente.toLowerCase() === v); if (c) { $("#aCaso").value = c.id; if (c.cidade && cids.includes(c.cidade)) { $("#aCid").value = c.cidade; $("#aCid").onchange(); } } };
      $("#aCaso").onchange = () => { const c = S.casos.find(x => x.id === $("#aCaso").value); if (c && !$("#aCli").value.trim()) $("#aCli").value = c.cliente; };
      const dados = () => ({ tipo, data: $("#aData").value, hora: tipo === "atendimento" ? $("#aHora").value : "", cidade: $("#aCid").value, usuario: $("#aUsu").value,
        status: $("#aSt").value, cliente: tipo === "atendimento" ? $("#aCli").value : "", telefone: $("#aTel").value, assunto: tipo === "atendimento" ? $("#aAss").value : "",
        titulo: tipo === "tarefa" ? $("#aTit").value : "", caso: $("#aCaso").value || null, obs: $("#aObs").value,
        beneficio: tipo === "atendimento" ? $("#aBen").value : "", docs: tipo === "atendimento" ? $("#aDocs").value : "", prazo: a.prazo || "", exig: !!a.exig,
        lembrete: !!a.lembrete && $("#aData").value === a.data && $("#aHora").value === a.hora });
      const enviar = async (d, forcar) => {
        try { await api(editar ? "PATCH" : "POST", editar ? "/agenda/" + a.id : "/agenda", { ...d, forcar }); fechar(); toast(editar ? "Salvo" : "Agendado ✓"); AG.semana = segundaDe(d.data); await carregar(); }
        catch (e) {
          if (/^Conflito:/.test(e.message)) confirmar(e.message.replace(/^Conflito:\s*/, "") + " Agendar mesmo assim?", () => enviar(d, true));
          else toast(e.message, true);
        }
      };
      if ($("#aOk")) $("#aOk").onclick = () => enviar(dados(), false);
      if ($("#aExc")) $("#aExc").onclick = () => confirmar(`Excluir este compromisso de ${dataBR(a.data)}?`, () => acao(() => api("DELETE", "/agenda/" + a.id), "Compromisso excluído").catch(() => {}));
      if ($("#aAbrir")) $("#aAbrir").onclick = () => abrirCaso(a.caso);
      if ($("#aPend")) $("#aPend").onclick = () => formPedido(a.caso);
      if ($("#aNovoCaso")) $("#aNovoCaso").onclick = () => formFicha(a.id);
    });
  }

  /* ---------------- busca global (topo): cliente, CPF, protocolo, processo, telefone ---------------- */
  const norm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  function ligarBusca() {
    const inp = $("#buscaG"), out = $("#buscaR"); if (!inp) return;
    let itens = [];
    const fechaB = () => { out.hidden = true; };
    const achar = q => {
      const t = norm(q).trim(), dig = q.replace(/\D/g, "");
      if (t.length < 2 && dig.length < 3) return [];
      const bate = (txts, nums) => txts.some(x => norm(x).includes(t)) || (dig.length >= 3 && nums.some(x => String(x || "").replace(/\D/g, "").includes(dig)));
      const cs = S.casos.filter(c => bate([c.cliente, c.servico, c.cidade, c.processo], [c.cpf, (c.inss || {}).protocolo, c.processo])).slice(0, 8)
        .map(c => ({ k: "caso", id: c.id, t: c.cliente, s: [c.servico, c.cidade, etapa(c.etapa).nome, c.status].filter(Boolean).join(" · "), x: (c.inss || {}).protocolo ? "protocolo " + c.inss.protocolo : c.cpf ? "CPF " + c.cpf : "" }));
      const ag = agenda().filter(a => bate([a.cliente, a.titulo], [a.telefone])).sort((a, b) => (b.data >= hoje()) - (a.data >= hoje()) || a.data.localeCompare(b.data)).slice(0, 6)
        .map(a => ({ k: "ag", id: a.id, t: agTitulo(a), s: `${DIAS[dObj(a.data).getDay()]} ${dataBR(a.data)}${a.hora ? " " + a.hora : ""} · ${a.cidade} · ${primeiro(a.usuario)}`, x: (ST_AG[a.status] || [""])[0] }));
      const pd = S.pedidos.filter(p => p.status === "pendente" && bate([p.cliente, p.docs], [])).slice(0, 4)
        .map(p => ({ k: "ped", id: p.id, t: p.cliente, s: "Pedido de documento · " + p.cidade, x: p.docs.slice(0, 50) }));
      return [["Casos", cs], ["Agenda", ag], ["Pedidos de documento", pd]].filter(g => g[1].length);
    };
    const mostra = () => {
      const gs = achar(inp.value); itens = gs.flatMap(g => g[1]);
      if (!inp.value.trim()) return fechaB();
      out.innerHTML = gs.length ? gs.map(([n, xs]) => `<div class="bg">${esc(n)}</div>` + xs.map(r => `<button class="br" data-k="${r.k}" data-id="${esc(r.id)}"><b>${esc(r.t)}</b><span>${esc(r.s)}</span>${r.x ? `<i>${esc(r.x)}</i>` : ""}</button>`).join("")).join("")
        : `<div class="bv">Nada encontrado para “${esc(inp.value)}”.</div>`;
      out.hidden = false;
      out.querySelectorAll(".br").forEach(b => b.onclick = () => abre(b.dataset.k, b.dataset.id));
    };
    const abre = (k, id) => { fechaB(); inp.blur(); if (k === "caso") abrirCaso(id); else if (k === "ag") abrirAg(id); else { ABA = "pedidos"; desenhar(); } };
    inp.oninput = mostra; inp.onfocus = () => { if (inp.value.trim()) mostra(); };
    inp.onkeydown = e => { if (e.key === "Escape") { inp.value = ""; fechaB(); inp.blur(); } if (e.key === "Enter" && itens[0]) abre(itens[0].k, itens[0].id); };
    document.addEventListener("click", e => { if (!e.target.closest(".busca")) fechaB(); });
    document.addEventListener("keydown", e => { if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && $("#modal").hidden) { e.preventDefault(); inp.focus(); } });
  }

  /* ---------------- ficha do atendimento da agenda → fila da gestão ---------------- */
  function formFicha(agId) {
    const a = agenda().find(x => x.id === agId); if (!a) return;
    modal(`<h2>Enviar ficha para a gestão</h2><div class="muted">${esc(a.cliente)} · atendido em ${dataBR(a.data)} por ${esc(primeiro(a.usuario))} · ${esc(a.cidade)}. A ficha cai na Distribuição e a gestão escolhe quem faz o requerimento.</div>
      <div class="g2"><div><label class="f">Cliente *</label><input type="text" id="fCli" value="${esc(a.cliente.replace(/\s*\(.*?\)\s*/g, " ").trim())}"></div><div><label class="f">CPF</label><input type="text" id="fCpf"></div></div>
      <div class="g2"><div><label class="f">Benefício</label><input type="text" id="fServ" list="especies" value="${esc(a.beneficio || "")}"></div><div><label class="f">Cidade</label><select id="fCid">${optCidades(a.cidade)}</select></div></div>
      <label class="f">Resumo do atendimento (vai como recado para a gestão)</label><textarea id="fRec" placeholder="Ex.: Afastada desde março, INSS negou em junho. Trouxe laudos; falta CTPS.">${esc(a.obs || "")}</textarea>
      <div class="acts"><button class="btn" data-fechar>Cancelar</button><button class="btn primary" id="fOk">Enviar ficha</button></div>`, () => {
      $("#fOk").onclick = async () => {
        try { await api("POST", "/fichas", { cliente: $("#fCli").value, cpf: $("#fCpf").value, servico: $("#fServ").value, cidade: $("#fCid").value, recado: $("#fRec").value, agenda: a.id });
          fechar(); toast("Ficha enviada para a fila da gestão"); await carregar(); } catch (e) { toast(e.message, true); }
      };
    });
  }

  /* ---------------- lembrete de WhatsApp da véspera ---------------- */
  function formLembrete(id) {
    const a = agenda().find(x => x.id === id); if (!a) return;
    modal(`<h2>Lembrete para ${esc(a.cliente)}</h2>
      <div class="muted">${esc(dataLonga(a.data))} às ${esc(a.hora)} · ${esc(a.cidade)} · ${esc(primeiro(a.usuario))}${a.telefone ? " · " + esc(a.telefone) : " · sem telefone cadastrado"}</div>
      <label class="f">Mensagem (pode editar antes de enviar)</label><textarea id="lMsg" style="min-height:220px">${esc(msgLembrete(a))}</textarea>
      ${a.docs || a.beneficio ? "" : `<p class="muted">Dica: escolha o benefício no atendimento para a lista de documentos entrar na mensagem.</p>`}
      <div class="acts"><button class="btn" data-fechar>Fechar</button><button class="btn" id="lCopiar">Copiar mensagem</button>
        ${a.telefone ? `<a class="btn" id="lWa" href="${esc(waLink(a, msgLembrete(a)))}" target="_blank" rel="noopener">Abrir no WhatsApp</a>` : ""}
        <button class="btn primary" id="lOk">${a.lembrete ? "Já enviado ✓" : "Marcar como enviado"}</button></div>`, () => {
      const t = $("#lMsg");
      t.oninput = () => { const w = $("#lWa"); if (w) w.href = waLink(a, t.value); };
      $("#lCopiar").onclick = async () => {
        try { await navigator.clipboard.writeText(t.value); toast("Mensagem copiada"); }
        catch (_) { t.select(); try { document.execCommand("copy"); toast("Mensagem copiada"); } catch (__) { toast("Selecione o texto e copie (Ctrl+C)", true); } }
      };
      $("#lOk").onclick = async () => { try { await api("PATCH", "/agenda/" + a.id, { lembrete: true, forcar: true }); fechar(); toast("Lembrete marcado como enviado"); await carregar(); } catch (e) { toast(e.message, true); } };
    });
  }

  /* ---------------- importar planilha do Excel (lida aqui no navegador) ---------------- */
  const titulo = n => /[a-zà-ú]/.test(n) && /[A-ZÀ-Ú]/.test(n) ? n : n.toLowerCase().replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toUpperCase()).replace(/ (Da|De|Do|Das|Dos|E) /g, x => x.toLowerCase());
  const ESP = [[/aux\.?\s*aci/i, "Auxílio-acidente"], [/aux\.?\s*doen/i, "Auxílio-doença"], [/loas|bpc/i, "BPC/LOAS"], [/pens/i, "Pensão por morte"],
    [/revis|\brevi\b/i, "Revisão"], [/acr[eé]scimo|25\s*%/i, "Acréscimo de 25%"], [/apos|\bap\b/i, "Aposentadoria"], [/reab/i, "Reabertura"], [/matern/i, "Salário-maternidade"]];
  const especieDe = t => { for (const [rx, n] of ESP) if (rx.test(t || "")) return n; return ""; };
  const dataDe = v => {
    if (v instanceof Date && !isNaN(v)) return v.getFullYear() > 1910 ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}` : "";
    const m = String(v || "").match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
  };
  const statusDe = t => { t = String(t || "").toLowerCase();
    if (/falta/.test(t)) return "Faltam documentos"; if (/pronto/.test(t)) return "Pronto para protocolo"; if (/fazer|protocolar/.test(t)) return "A fazer";
    if (/implant/.test(t)) return "Acompanhar implantação"; return ""; };
  async function carregarXLSX() {
    if (window.XLSX) return;
    await new Promise((ok, erro) => { const sc = document.createElement("script"); sc.src = "/ficha/vendor/xlsx.full.min.js"; sc.onload = ok; sc.onerror = () => erro(new Error("Não consegui carregar o leitor de planilhas")); document.head.appendChild(sc); });
  }
  /* você diz qual coluna é qual campo (o painel já sugere pelo nome da coluna) */
  const CAMPOS_IMP = [
    ["cliente", "Cliente *", /client|nome|segurad|autor|requerente/], ["cpf", "CPF", /cpf/], ["cidade", "Cidade", /cidade|filial|unidade|munic/],
    ["protocoloEm", "Data do protocolo no INSS", /data.*(protoc|req)|protocolad/], ["protocolo", "Nº do protocolo INSS", /protoc|n.? ?req/],
    ["processo", "Processo judicial", /processo|autos|n.? ?proc/], ["etapa", "Etapa", /etapa|fase|setor/], ["status", "Status", /status|situa/],
    ["resp", "Responsável", /respons|com quem|advog|colabor|quem faz/], ["servico", "Benefício / espécie", /benef|esp.cie|servi|assunto|tipo/],
    ["faltantes", "Documentos faltantes", /falta|pend|document/], ["aguardar", "Data para requerer", /aguard|requerer|carencia|car.ncia/],
    ["prazo", "Prazo", /prazo|venc/], ["telefone", "Telefone", /telefone|fone|celular|whats|contato/], ["obs", "Observações", /obs|anota|coment|nota/],
  ];
  const etapaDe = v => { const t = norm(v); if (!t) return "";
    return /distrib/.test(t) ? "distribuicao" : /corre/.test(t) ? "correcao" : /inicial|peti/.test(t) ? "inicial" : /ajuiz|protocolo jud|judicial/.test(t) ? "protocolo"
      : /presta|rpv|financ|honor/.test(t) ? "prestacao" : /encerr|arquiv|finaliz/.test(t) ? "encerrado" : /admin|inss|requer/.test(t) ? "administrativo" : ""; };
  const pessoaDe = v => { const t = norm(v).replace(/^(dra?|sr)\.?\s+/, "").trim(); if (!t) return "";
    const p = S.pessoas.find(p => norm(p.nome).replace(/\s*\(.*\)/, "").replace(/^(dra?)\s+/, "") === t) || S.pessoas.find(p => norm(palavras(p.id).filter(w => !TITULOS.test(w))[0] || "") === t.split(" ")[0]);
    return p ? p.id : ""; };
  const cidadeDe = v => { const t = norm(v); return (S.config.cidades.find(c => norm(c.nome) === t || t.includes(norm(c.nome))) || {}).nome || String(v || "").trim(); };
  const servicoDe = v => { const lst = [...(S.especies || []), ...BENEF], ex = lst.find(e => norm(e) === norm(v)); if (ex) return ex;
    return (/\./.test(v) || v.length <= 12) ? (especieDe(v) || titulo(v)) : titulo(v); };
  function converter(r, mapa) {
    const v = k => mapa[k] >= 0 ? r[mapa[k]] : "", s = k => String(v(k) ?? "").trim();
    let cli = s("cliente"), nota = ""; if (!cli) return null;
    if (/\s+-\s+/.test(cli)) { const [n, ...rest] = cli.split(/\s+-\s+/); cli = n; nota = rest.join(" - "); }
    const x = { cliente: titulo(cli.trim()), cpf: s("cpf"), cidade: s("cidade") ? cidadeDe(s("cidade")) : "", protocolo: s("protocolo").replace(/\D/g, ""), processo: s("processo"),
      protocoloEm: dataDe(v("protocoloEm")), faltantes: s("faltantes"), aguardar: dataDe(v("aguardar")), prazo: dataDe(v("prazo")), resp: pessoaDe(s("resp")),
      servico: s("servico") ? servicoDe(s("servico")) : (especieDe(nota) || ""), etapa: etapaDe(s("etapa")) || "administrativo", status: "" };
    const st = s("status"), lst = etapa(x.etapa).status;
    x.status = lst.find(z => norm(z) === norm(st)) || (dataDe(v("status")) ? (x.aguardar = x.aguardar || dataDe(v("status")), "Aguardando data") : "") || statusDe(st)
      || (x.etapa === "administrativo" ? (x.protocoloEm || x.protocolo ? "Protocolado – em análise" : x.faltantes && !/^ok$/i.test(x.faltantes) ? "Faltam documentos" : x.aguardar ? "Aguardando data" : "A fazer") : "");
    if (/^ok$/i.test(x.faltantes)) x.faltantes = "";
    x.telefone = s("telefone");
    x.obs = [nota && "Planilha: " + nota, s("obs"), st && !lst.includes(x.status) && norm(st) !== norm(x.status) ? "Status na planilha: " + st : ""].filter(Boolean).join(" · ");
    return x;
  }
  function formImportar() {
    let wb = null, rows = [], cab = [], linhas = [], mapa = {};
    modal(`<h2>Importar planilha do Excel</h2>
      <p class="muted" style="margin-top:0">A planilha é lida aqui mesmo, no computador. Cada linha com nome de cliente vira um caso. Clientes que já têm caso com o mesmo benefício são pulados.</p>
      <label class="arq"><input type="file" id="iArq" accept=".xlsx,.xls,.xlsm,.csv"><span>📄 Escolher planilha (.xlsx, .xls ou .csv)</span><i id="iNome">nenhum arquivo escolhido</i></label>
      <div id="iAba"></div><div id="iMapa"></div><div id="iPrev"></div>
      <label class="f">Quem fica com os casos sem responsável na planilha</label><select id="iResp">${optPessoas("", "— fila da gestão (distribuir depois) —")}</select>
      <div class="acts"><button class="btn" data-fechar>Cancelar</button><button class="btn primary" id="iOk" disabled>Importar</button></div>`, () => {
      const prever = () => {
        linhas = rows.map(r => converter(r, mapa)).filter(Boolean);
        const vazias = rows.length - linhas.length, porEt = {};
        linhas.forEach(x => { const k = etapa(x.etapa).nome; porEt[k] = (porEt[k] || 0) + 1; });
        $("#iPrev").innerHTML = mapa.cliente >= 0 ? `<h3 class="imp-h">Prévia</h3><p class="muted">${pl(linhas.length, "caso", "casos")} para importar${vazias ? ` · ${pl(vazias, "linha sem nome de cliente ignorada", "linhas sem nome de cliente ignoradas")}` : ""} · ${Object.entries(porEt).map(([k, n]) => `${n} em ${esc(k)}`).join(", ")}</p>
          <div class="scroll"><table class="imp"><thead><tr><th>Cliente</th><th>Benefício</th><th>Cidade</th><th>Etapa · status</th><th>Responsável</th><th>Protocolo</th><th>Faltantes</th></tr></thead><tbody>
          ${linhas.slice(0, 6).map(x => `<tr><td><b>${esc(x.cliente)}</b>${x.cpf ? `<br><span class="muted">${esc(x.cpf)}</span>` : ""}</td><td>${esc(x.servico)}</td><td>${esc(x.cidade)}</td>
            <td>${esc(etapa(x.etapa).nome)} · ${chip(x.status || etapa(x.etapa).status[0])}</td><td>${x.resp ? esc(primeiro(x.resp)) : `<span class="muted">fila</span>`}</td>
            <td>${esc(x.protocolo)}${x.protocoloEm ? `<br><span class="muted">${dataBR(x.protocoloEm)}</span>` : ""}</td><td>${esc(x.faltantes)}</td></tr>`).join("")}</tbody></table></div>
          ${linhas.length > 6 ? `<p class="muted">… e mais ${linhas.length - 6}.</p>` : ""}` : `<p class="tag erro">Escolha a coluna do cliente.</p>`;
        $("#iOk").disabled = !linhas.length; $("#iOk").textContent = linhas.length ? `Importar ${pl(linhas.length, "caso", "casos")}` : "Importar";
      };
      const montaMapa = () => {
        mapa = {}; const usadas = new Set();
        for (const [k, , rx] of CAMPOS_IMP) { const i = cab.findIndex((h, n) => !usadas.has(n) && h && rx.test(norm(h))); mapa[k] = i; if (i >= 0) usadas.add(i); }
        $("#iMapa").innerHTML = `<h3 class="imp-h">Qual coluna é cada campo?</h3><p class="muted" style="margin:0 0 6px">Já liguei pelo nome das colunas; confira e troque o que precisar.</p>
          <div class="mapa">${CAMPOS_IMP.map(([k, rot]) => `<label><span>${esc(rot)}</span><select data-campo="${k}"><option value="-1">— não tem —</option>${cab.map((h, i) => `<option value="${i}" ${mapa[k] === i ? "selected" : ""}>${esc(h || "Coluna " + (i + 1))}</option>`).join("")}</select></label>`).join("")}</div>`;
        document.querySelectorAll("[data-campo]").forEach(s => s.onchange = () => { mapa[s.dataset.campo] = +s.value; prever(); });
        prever();
      };
      const usaAba = nomeAba => {
        const todas = XLSX.utils.sheet_to_json(wb.Sheets[nomeAba], { header: 1, raw: true, cellDates: true, defval: "" });
        const hi = Math.max(0, todas.slice(0, 15).findIndex(r => r.filter(x => String(x).trim()).length >= 2));
        cab = (todas[hi] || []).map(x => String(x).trim()); rows = todas.slice(hi + 1).filter(r => r.some(x => String(x).trim()));
        montaMapa();
      };
      $("#iArq").onchange = async () => {
        const f = $("#iArq").files[0]; if (!f) return; $("#iNome").textContent = f.name;
        try {
          await carregarXLSX();
          wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: true });
          $("#iAba").innerHTML = wb.SheetNames.length > 1 ? `<label class="f">Aba da planilha</label><select id="iAbaSel">${wb.SheetNames.map(n => `<option>${esc(n)}</option>`).join("")}</select>
            <p class="muted" style="margin:4px 0 0">Para importar outra aba, importe esta e depois abra a importação de novo.</p>` : "";
          if ($("#iAbaSel")) $("#iAbaSel").onchange = () => usaAba($("#iAbaSel").value);
          usaAba(wb.SheetNames[0]);
        } catch (e) { toast(e.message, true); }
      };
      $("#iOk").onclick = async () => {
        $("#iOk").disabled = true; $("#iOk").textContent = "Importando…";
        try { const r = await api("POST", "/casos/importar", { linhas, resp: $("#iResp").value || null }); fechar(); toast(`${pl(r.criados, "caso importado", "casos importados")}${r.pulados ? ` · ${r.pulados} já existiam` : ""}`); ABA = "lista"; LST.etapa = ""; await carregar(); }
        catch (e) { toast(e.message, true); $("#iOk").disabled = false; $("#iOk").textContent = "Importar"; }
      };
    });
  }

  function formEncaminhar(id) {
    const c = S.casos.find(x => x.id === id); const g = S.eu.gestor;
    const sug = proxima(c) || c.etapa;
    modal(`<h2>Concluir e encaminhar</h2><div class="muted">${esc(c.cliente)} · agora em ${esc(etapa(c.etapa).nome)} (${esc(c.status)})</div>
      <div class="g2"><div><label class="f">Próxima etapa</label><select id="eEt">${optEtapas(sug, ["distribuicao"])}</select></div>
        <div><label class="f">Para quem</label>${g ? `<select id="eResp"></select>`
          : `<div class="muted" id="eQuem" style="padding-top:6px"></div>`}</div></div>
      <label class="f">Recado para a próxima etapa</label><textarea id="eRec" placeholder="Ex.: Petição pronta, falta só conferir o CID. Cliente pediu retorno por WhatsApp."></textarea>
      <div class="acts"><button class="btn" data-fechar>Cancelar</button><button class="btn primary" id="eOk">Encaminhar</button></div>`, () => {
      const quem = () => {
        if (g) { const et = $("#eEt").value, ok = elegiveis(et);
          $("#eResp").innerHTML = `<option value="">— fila da gestão (distribuir depois) —</option>` + (ok.length ? `<optgroup label="Fazem esta etapa">${ok.map(u => `<option value="${esc(u)}">${esc(nome(u))} · ${pl(carga(u), "caso", "casos")}</option>`).join("")}</optgroup>` : "")
            + `<optgroup label="Outras pessoas">${S.pessoas.filter(p => !ok.includes(p.id)).map(p => `<option value="${esc(p.id)}">${esc(p.nome)}</option>`).join("")}</optgroup>`; return; }
        const et = $("#eEt").value;
        $("#eQuem").textContent = et === "encerrado" ? "O caso será encerrado." : et === c.etapa ? "Escolha outra etapa." : "Vai para a fila da gestão, que escolhe quem faz.";
      };
      $("#eEt").onchange = quem; quem();
      $("#eOk").onclick = async () => {
        const et = $("#eEt").value, rec = $("#eRec").value, resp = g ? ($("#eResp").value || null) : undefined;
        try {
          await api("POST", `/casos/${id}/encaminhar`, { etapa: et, resp, recado: rec });
          fechar(); toast(resp ? "Encaminhado" : "Encaminhado para a fila da gestão"); await carregar();
        } catch (e) {
          if (/^Checklist/.test(e.message) && g) confirmar(e.message + " Avançar mesmo assim?", async () => { try { await api("POST", `/casos/${id}/encaminhar`, { etapa: et, resp, recado: rec, forcar: true }); await carregar(); } catch (x) { toast(x.message, true); } });
          else toast(e.message, true); }
      };
    });
  }

  function formPedido(id) {
    const c = S.casos.find(x => x.id === id);
    modal(`<h2>Pedir documento</h2><div class="muted">${esc(c.cliente)}. O pedido vai para a fila da cidade e qualquer pessoa de lá pode assumir.</div>
      <label class="f">Cidade que vai providenciar</label><select id="pCid">${optCidades(c.cidade)}</select>
      <label class="f">Quais documentos faltam *</label><textarea id="pDocs" placeholder="Ex.: Comprovante de residência atualizado; laudo do ortopedista de 2026."></textarea>
      <div class="acts"><button class="btn" data-fechar>Cancelar</button><button class="btn primary" id="pOk">Enviar pedido</button></div>`, () => {
      $("#pOk").onclick = async () => {
        try { await api("POST", `/casos/${id}/pedidos`, { cidade: $("#pCid").value, docs: $("#pDocs").value }); fechar(); toast("Pedido enviado para a fila da cidade"); await carregar(); }
        catch (e) { toast(e.message, true); }
      };
    });
  }

  function mexerPedido(pid, a) {
    if (a === "atendido") {
      modal(`<h2>Pedido atendido</h2><label class="f">Resposta para quem pediu (opcional)</label><textarea id="rTxt" placeholder="Ex.: Documento escaneado na pasta do cliente."></textarea>
        <div class="acts"><button class="btn" data-fechar>Cancelar</button><button class="btn primary" id="rOk">Marcar como atendido</button></div>`, () => {
        $("#rOk").onclick = async () => { try { await api("PATCH", "/pedidos/" + pid, { acao: "atendido", resposta: $("#rTxt").value }); fechar(); toast("Pedido atendido"); await carregar(); } catch (e) { toast(e.message, true); } };
      });
      return;
    }
    if (a === "cancelar") return confirmar("Cancelar este pedido de documento?", () => acao(() => api("PATCH", "/pedidos/" + pid, { acao: "cancelar" }), "Pedido cancelado").catch(() => {}));
    acao(() => api("PATCH", "/pedidos/" + pid, { acao: a }), a === "assumir" ? "Pedido assumido" : "").catch(() => {});
  }

  async function lerInss() {
    const t = $("#inssTexto").value;
    if (!t.trim()) return toast("Cole o e-mail do INSS", true);
    try {
      const r = await api("POST", "/inss/colar", { texto: t });
      await carregar();
      $("#inssRes").innerHTML = `<div class="recado">${r.lidos.length} e-mail(s) lido(s). ${r.atualizados.length ? "Atualizados: " + r.atualizados.map(x => `<b>${esc(x.cliente)}</b> (${esc(x.status)})`).join(", ") + "." : ""} ${r.semCaso.length ? r.semCaso.length + " sem caso (veja abaixo, em E-mails sem caso)." : ""}</div>`;
    } catch (e) { toast(e.message, true); }
  }

  function ligarInss(iid) {
    const x = S.inssSemCaso.find(y => y.id === iid);
    const cs = S.casos.filter(c => c.etapa !== "encerrado" && (S.eu.gestor || c.resp === S.eu.id));
    modal(`<h2>Ligar ao caso</h2><div class="muted">Protocolo ${esc(x.protocolo)} · ${esc(x.servico)}</div>
      <label class="f">Caso</label><select id="lCaso">${cs.map(c => `<option value="${esc(c.id)}">${esc(c.cliente)} — ${esc(etapa(c.etapa).nome)}</option>`).join("")}</select>
      <div class="muted" style="margin-top:6px">O protocolo passa a ser deste caso; os próximos e-mails dele atualizam o caso sozinhos.</div>
      <div class="acts"><button class="btn" data-fechar>Cancelar</button><button class="btn primary" id="lOk" ${cs.length ? "" : "disabled"}>Ligar</button></div>`, () => {
      $("#lOk").onclick = async () => { try { await api("POST", "/inss/ligar", { id: iid, caso: $("#lCaso").value }); fechar(); toast("Ligado ao caso"); await carregar(); } catch (e) { toast(e.message, true); } };
    });
  }

  function formEmail() {
    const e = S.email || {};
    modal(`<h2>Caixa de e-mail do INSS</h2>
      <p class="muted">O THANOS lê (sem apagar e sem marcar como lida) os e-mails "o status do seu requerimento foi alterado". A senha fica criptografada no servidor.</p>
      <ol class="passos"><li>Entre no Gmail da caixa (ex.: bbhinss@gmail.com) e abra <b>myaccount.google.com/security</b>.</li>
        <li>Ligue a <b>Verificação em duas etapas</b> (se ainda não estiver).</li>
        <li>Abra <b>myaccount.google.com/apppasswords</b>, dê o nome "THANOS" e clique em Criar.</li>
        <li>Copie a senha de 16 letras que aparece e cole abaixo. (No Gmail, em Configurações › Encaminhamento e POP/IMAP, o IMAP deve estar ativado.)</li></ol>
      <div class="g2"><div><label class="f">E-mail</label><input type="email" id="mUser" value="${esc(e.usuario || "")}" placeholder="bbhinss@gmail.com"></div>
        <div><label class="f">Senha de app ${e.vinculada ? "(deixe em branco para manter)" : ""}</label><input type="password" id="mSenha" autocomplete="new-password"></div></div>
      <div class="row" style="margin-top:8px"><label><input type="checkbox" id="mAuto" ${e.auto ? "checked" : ""}> Buscar sozinho a cada</label>
        <input type="number" id="mMin" min="5" max="1440" value="${esc(e.minutos || 20)}" style="width:80px"> minutos</div>
      <div class="acts">${e.vinculada ? `<button class="btn perigo" id="mDes">Desvincular</button>` : ""}<button class="btn" data-fechar>Cancelar</button><button class="btn primary" id="mOk">Salvar</button></div>`, () => {
      $("#mOk").onclick = async () => {
        try { await api("PUT", "/email", { usuario: $("#mUser").value, senha: $("#mSenha").value, auto: $("#mAuto").checked, minutos: parseInt($("#mMin").value, 10) || 20 }); fechar(); toast("Caixa vinculada"); await carregar(); }
        catch (er) { toast(er.message, true); }
      };
      if ($("#mDes")) $("#mDes").onclick = async () => { try { await api("PUT", "/email", { desvincular: true }); fechar(); toast("Caixa desvinculada"); await carregar(); } catch (er) { toast(er.message, true); } };
    });
  }

  iniciar();
})();
