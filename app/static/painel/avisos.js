"use strict";
/* THANOS – avisos ao cliente pelo WhatsApp (24/12/2026). Usado pelo Meu Painel e pelo Processo Administrativo.
   O sistema monta o texto (perícia médica ou avaliação social marcada, documento faltando, exigência do INSS);
   a pessoa confere, abre o WhatsApp com a mensagem pronta e ENVIA ELA MESMA. Nada sai sozinho.
   Modelos: {variável} é trocada pelos dados do caso; um trecho entre [[ e ]] some quando falta alguma informação dele.
   Servidor: app/painel_avisos.py (telefone do cliente, registro "avisado", textos alterados pela gestão). */
(function () {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ASSINA = "Olá, {nome}! Aqui é {atendente}, do escritório Buss & Hackbarth Advogados.";
  const MODELOS = {
    pericia: { nome: "Perícia médica marcada", texto: `${ASSINA}

Sua *perícia médica do INSS* foi marcada:
📅 {quando}
[[📍 {local}]]

Chegue com 30 minutos de antecedência e leve:
• Documento com foto (RG ou CNH) e CPF
• Carteira(s) de trabalho
• Todos os laudos, atestados, exames e receitas que tiver (os novos e os antigos)

É muito importante comparecer: a falta pode fazer o INSS negar o benefício. Se tiver qualquer problema para ir, fale com a gente antes.

Por favor, responda esta mensagem confirmando que recebeu. Obrigado!` },
    avaliacao: { nome: "Avaliação social marcada", texto: `${ASSINA}

Sua *avaliação social do INSS* (com a assistente social) foi marcada:
📅 {quando}
[[📍 {local}]]

Chegue com 30 minutos de antecedência e leve:
• Documento com foto e CPF seu e de todos que moram com você
• Comprovantes de renda de todos da casa
• Comprovantes de despesas (luz, água, aluguel, remédios)
• Laudos e receitas médicas

É muito importante comparecer: a falta pode fazer o INSS negar o benefício. Se tiver qualquer problema para ir, fale com a gente antes.

Por favor, responda esta mensagem confirmando que recebeu. Obrigado!` },
    documentos: { nome: "Documento faltando", texto: `${ASSINA}

Para darmos andamento ao seu pedido de {beneficio}, ainda precisamos de:
{documentos}

Você pode trazer {escritorio} ou mandar fotos bem legíveis por aqui mesmo.
[[Se possível, até {ate}.]]

Qualquer dúvida, é só responder esta mensagem. Obrigado!` },
    exigencia: { nome: "Exigência do INSS", texto: `${ASSINA}

O INSS fez uma *exigência* no seu pedido de {beneficio}[[ (protocolo {protocolo})]] e precisamos da sua ajuda. Precisamos de:
{documentos}

[[O prazo do INSS termina em {prazo}. Por isso, precisamos receber até {ate}.]]
Você pode trazer {escritorio} ou mandar fotos bem legíveis por aqui mesmo.

Qualquer dúvida, é só responder esta mensagem. Obrigado!` },
    livre: { nome: "Outro aviso (texto livre)", texto: `${ASSINA}

` },
    audiencia_intimacao: { nome: "Audiência marcada (ao chegar a intimação)", aud: 1, texto: `${ASSINA}

Foi marcada a *audiência* do seu processo[[ ({tipo_audiencia})]]:
📅 {quando}
[[📍 {local}]]
[[💻 Por videoconferência. Link: {link}]]

Vamos lembrar você uma semana antes e na véspera. Anote na agenda: é muito importante comparecer, porque a falta pode prejudicar o seu processo. Se houver testemunhas, combine com elas desde já.

Por favor, responda esta mensagem confirmando que recebeu. Obrigado!` },
    audiencia_semana: { nome: "Audiência daqui a uma semana", aud: 1, texto: `${ASSINA}

Lembrete: a *audiência* do seu processo é {faltam}[[ ({tipo_audiencia})]]:
📅 {quando}
[[📍 {local}]]
[[💻 Por videoconferência. Link: {link}]]

Separe um documento com foto e, se houver testemunhas, confirme com elas. Qualquer dúvida ou imprevisto, fale com a gente.

Por favor, responda confirmando que recebeu. Obrigado!` },
    audiencia_vespera: { nome: "Audiência amanhã (véspera)", aud: 1, texto: `${ASSINA}

Lembrete: a sua *audiência* é {amanha}[[ ({tipo_audiencia})]]:
📅 {quando}
[[📍 {local} – chegue com 30 minutos de antecedência.]]
[[💻 Por videoconferência. Link: {link} – entre 15 minutos antes, em lugar silencioso, com o celular carregado.]]

Leve documento com foto. Se tiver algum imprevisto, avise-nos o quanto antes.

Contamos com você. Obrigado!` },
  };
  const TIPOS = Object.keys(MODELOS).filter(k => !MODELOS[k].aud);
  const TIPOS_AUD = Object.keys(MODELOS).filter(k => MODELOS[k].aud);
  const TODOS = Object.keys(MODELOS);
  const VARS = [["nome", "primeiro nome do cliente"], ["cliente", "nome completo do cliente"], ["atendente", "quem está enviando"],
    ["quando", "dia e horário da perícia/avaliação"], ["local", "local da perícia/avaliação"], ["documentos", "lista do que falta (um por linha)"],
    ["prazo", "prazo do INSS"], ["ate", "data para o cliente entregar (5 dias antes do prazo)"], ["beneficio", "benefício pedido"],
    ["protocolo", "protocolo do INSS"], ["escritorio", "“no nosso escritório de (cidade)”"],
    ["tipo_audiencia", "tipo da audiência"], ["link", "link da videoconferência"], ["amanha", "“amanhã” ou o dia da semana"], ["faltam", "“daqui a uma semana” ou “daqui a N dias”"]];

  /* ---------------- datas e nomes ---------------- */
  const isoLocal = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const hoje = () => isoLocal(new Date());
  const dObj = s => new Date(String(s).slice(0, 10) + "T12:00");
  const somaDias = (s, n) => { const d = dObj(s); d.setDate(d.getDate() + n); return isoLocal(d); };
  const dataBR = s => s ? String(s).slice(0, 10).split("-").reverse().join("/") : "";
  const dataLonga = s => dObj(s).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  const quando = t => { if (!t) return ""; const d = new Date(t); return d.toLocaleDateString("pt-BR") + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); };
  const TITULOS = /^(dr|dra|sr|sra|prof|profa)\.?$/i;
  const primeiroNome = n => { const p = String(n || "").replace(/\s*\(.*?\)\s*/g, " ").trim().split(/\s+/).filter(w => !TITULOS.test(w)); const w = p[0] || ""; return w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ""; };
  const listaDocs = t => String(t || "").split(/\n|;|,(?![^(]*\))/).map(x => x.replace(/^[\s•\-*·]+/, "").trim()).filter(Boolean);
  function dataEntrega(prazo) {   // 5 dias antes do prazo do INSS, nunca antes de amanhã
    if (!prazo) return "";
    const a = somaDias(prazo, -5), am = somaDias(hoje(), 1);
    if (prazo <= hoje()) return "";
    return a < am ? (am < prazo ? am : "") : a;
  }

  /* ---------------- telefone ---------------- */
  function numeroWa(tel) {
    let n = String(tel || "").replace(/\D/g, "").replace(/^0+/, "");
    if (!n) return "";
    if (n.length <= 11) n = "55" + n;
    return n;
  }
  const waLink = (tel, msg) => { const n = numeroWa(tel); return n ? `https://wa.me/${n}?text=${encodeURIComponent(msg)}` : ""; };

  /* ---------------- busca do telefone (caso → agenda → ficha → pelo CPF: fichas, base de clientes, Tramitação) ----------------
     Sem CPF no caso, o CPF é procurado pelo nome; com homônimos, a pessoa escolhe qual é o cliente. */
  const FONTE = { caso: "no caso", agenda: "no atendimento da agenda", ficha: "na ficha do cliente", base: "na base de clientes do THANOS",
    tramitacao: "no Tramitação", audiencia: "na audiência" };
  const cpfMasc = c => { const d = String(c || "").replace(/\D/g, ""); return d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : ""; };
  function buscarTelefone(o, url, aoEscolher) {
    const $ = s => document.querySelector(s), box = $("#avTelFonte");
    box.textContent = "Procurando o telefone na ficha, na base de clientes e no Tramitação…";
    o.api("GET", url).then(r => {
      const tel = $("#avTel"); if (!tel) return;
      const outros = (r.outros || []).map(x => `<button type="button" class="btn sm" data-tel="${esc(x.telefone)}">${esc(x.telefone)}</button> <span class="muted">${esc(FONTE[x.fonte] || "")}</span>`).join(" ");
      if (r.opcoes && r.opcoes.length) {
        box.innerHTML = `<b>Há ${r.opcoes.length} clientes com este nome.</b> Escolha qual é:<div style="margin-top:6px">${r.opcoes.map((x, i) => `<label style="display:block;margin:4px 0;cursor:pointer"><input type="radio" name="avOpc" value="${i}">
          ${esc(x.nome || "")} · CPF ${esc(cpfMasc(x.cpf))}${x.cidade ? " · " + esc(x.cidade) : ""}${x.nasc ? " · nasc. " + esc(dataBR(x.nasc)) : ""} · ${x.telefone ? `<b>${esc(x.telefone)}</b> <span class="muted">${esc(FONTE[x.fonte] || "")}</span>` : `<span class="muted">sem telefone</span>`}</label>`).join("")}</div>`;
        box.querySelectorAll("[name=avOpc]").forEach(rb => rb.onchange = () => { const x = r.opcoes[+rb.value]; tel.value = x.telefone || ""; aoEscolher(x.cpf); tel.dispatchEvent(new Event("input")); });
        return;
      }
      if (r.telefone && !tel.value) { tel.value = r.telefone; tel.dispatchEvent(new Event("input")); }
      if (r.cpf) aoEscolher(r.cpf);
      box.innerHTML = r.telefone ? `Achado ${esc(FONTE[r.fonte] || "")}${r.cpf ? ` (cliente achado pelo nome, CPF ${esc(cpfMasc(r.cpf))})` : ""}: confira.${outros ? `<br>Outros números: ${outros}` : ""}`
        : "Telefone não encontrado na ficha, na base de clientes nem no Tramitação: digite e ele fica guardado.";
      box.querySelectorAll("[data-tel]").forEach(b => b.onclick = () => { tel.value = b.dataset.tel; tel.dispatchEvent(new Event("input")); });
    }).catch(() => { box.textContent = ""; });
  }

  /* ---------------- montar o texto ---------------- */
  function montar(modelo, v) {
    const val = k => String(v[k] ?? "").trim();
    let t = String(modelo || "").replace(/\[\[([\s\S]*?)\]\]/g, (_, seg) => {
      const ks = [...seg.matchAll(/\{(\w+)\}/g)].map(m => m[1]);
      return ks.some(k => !val(k)) ? "" : seg;
    });
    t = t.replace(/\{(\w+)\}/g, (m, k) => k in v ? val(k) : m);
    return t.split("\n").map(l => l.replace(/[ \t]+$/, "")).join("\n").replace(/\n(?:[ \t]*\n){2,}/g, "\n\n").replace(/^\n+/, "");
  }
  const textoModelo = (tipo, custom) => (custom && custom[tipo]) || MODELOS[tipo].texto;

  /* ---------------- o que precisa de aviso ---------------- */
  const TIPO_ITEM = { "Perícia médica": "pericia", "Avaliação social": "avaliacao", "Exigência": "exigencia", "Outro": "exigencia" };
  const avisosDe = (c, f) => (c.avisos || []).filter(f).sort((a, b) => String(b.em).localeCompare(a.em));
  const avisoDoItem = (c, item) => avisosDe(c, a => a.item === item)[0] || null;
  const avisoDoPedido = (c, ped) => avisosDe(c, a => a.pedido === ped)[0] || null;
  const avisoDocs = c => avisosDe(c, a => a.tipo === "documentos" && !a.pedido)[0] || null;
  /* Lista de avisos: [{caso, tipo, item?, pedido?, dia, titulo, detalhe, aviso}] – pendentes primeiro (aviso = null). */
  function lista(casos, pedidos, { dias = 15 } = {}) {
    const out = [], h = hoje(), desde = new Date(Date.now() - dias * 864e5).toISOString();
    for (const c of casos) {
      if (c.etapa === "encerrado") continue;
      for (const e of (c.exigencias || []).filter(e => !e.cumpridaEm)) {
        const tipo = TIPO_ITEM[e.tipo] || "exigencia";
        if (!e.prazo || e.prazo < h) continue;   // perícia já passou / exigência vencida: não é hora de aviso
        out.push({ caso: c, tipo, item: e.id, dia: e.prazo, hora: e.hora || "", titulo: MODELOS[tipo].nome, detalhe: e.texto || "", aviso: avisoDoItem(c, e.id) });
      }
      const peds = (pedidos || []).filter(p => p.caso === c.id && p.status === "pendente");
      for (const p of peds) out.push({ caso: c, tipo: "documentos", pedido: p.id, dia: "", titulo: "Documento faltando", detalhe: p.docs, aviso: avisoDoPedido(c, p.id) });
      if (!peds.length && c.faltantes && (c.status === "Faltam documentos" || c.etapa === "administrativo")) {
        const a = avisoDocs(c);
        out.push({ caso: c, tipo: "documentos", dia: "", titulo: "Documento faltando", detalhe: c.faltantes, aviso: a && a.em >= desde ? a : null, antigo: a && a.em < desde ? a : null });
      }
    }
    return out;
  }

  /* ---------------- tela do aviso (modal) ----------------
     o = { caso, tipo, item, pedido, eu:{id,nome}, modelos, modal(html, aoAbrir), fechar(), toast(msg, erro),
           api(metodo, url, corpo) – rotas do Meu Painel (/painel/api), depois() – recarrega a tela } */
  function abrir(o) {
    const c = o.caso, $ = s => document.querySelector(s);
    const ex = (c.exigencias || []).find(e => e.id === o.item);
    const ped = o.pedido ? (o.pedidos || []).find(p => p.id === o.pedido) : null;
    let tipo = o.tipo || (ex ? (TIPO_ITEM[ex.tipo] || "exigencia") : "documentos");
    const docsIniciais = ped ? ped.docs : ex && tipo === "exigencia" ? ex.texto : c.faltantes || "";
    const ja = ex ? avisoDoItem(c, ex.id) : ped ? avisoDoPedido(c, ped.id) : null;
    let editado = false;
    o.modal(`<div class="row" style="justify-content:space-between;align-items:flex-start"><div><h2 style="margin-bottom:2px">Aviso para ${esc(c.cliente)}</h2>
        <div class="muted">${esc([c.servico, c.cidade, (c.inss || {}).protocolo ? "protocolo " + c.inss.protocolo : ""].filter(Boolean).join(" · "))}</div></div>
        <span class="tag">WhatsApp</span></div>
      ${ja ? `<div class="recado" style="margin-top:8px">✓ Cliente já avisado por <b>${esc(o.nomePessoa ? o.nomePessoa(ja.u) : "")}</b> em ${quando(ja.em)}${ja.tel ? " (" + esc(ja.tel) + ")" : ""}. Pode mandar de novo se precisar.</div>` : ""}
      <div class="g2"><div><label class="f">Modelo</label><select id="avTipo">${TIPOS.map(k => `<option value="${k}" ${k === tipo ? "selected" : ""}>${esc(MODELOS[k].nome)}</option>`).join("")}</select></div>
        <div><label class="f">Telefone / WhatsApp do cliente</label><input type="text" inputmode="tel" id="avTel" value="${esc(c.telefone || "")}" placeholder="(47) 9 9999-9999"><div class="muted" id="avTelFonte" style="font-size:13px"></div></div></div>
      <div id="avCampos"></div>
      <label class="f">Mensagem <span class="muted" style="font-weight:400">(confira e ajuste antes de enviar)</span></label>
      <textarea id="avMsg" style="min-height:260px;font-family:inherit"></textarea>
      <div class="row" style="justify-content:space-between;margin-top:4px"><span class="muted" id="avEd" style="font-size:13px"></span>
        <button class="btn sm" id="avRefazer" style="display:none">Refazer pelo modelo</button></div>
      <p class="muted" style="font-size:13px;margin:8px 0 0">O THANOS não envia nada sozinho: “Abrir no WhatsApp” abre a conversa com o texto pronto e você aperta enviar. Depois, marque como avisado para sair da lista.</p>
      <div class="acts"><button class="btn" data-fechar>Fechar</button><button class="btn" id="avCopiar">Copiar texto</button>
        <a class="btn" id="avWa" target="_blank" rel="noopener">Abrir no WhatsApp</a>
        <button class="btn primary" id="avOk">Marcar como avisado</button></div>`, () => {
      const campos = () => {
        const per = tipo === "pericia" || tipo === "avaliacao", docs = tipo === "documentos" || tipo === "exigencia";
        $("#avCampos").innerHTML = (per ? `<div class="g3"><div><label class="f">Dia</label><input type="date" id="avDia" value="${esc(ex ? ex.prazo || "" : "")}"></div>
            <div><label class="f">Horário</label><input type="time" id="avHora" step="300" value="${esc(ex ? ex.hora || "" : "")}"></div>
            <div><label class="f">Local</label><input type="text" id="avLocal" value="${esc(ex ? ex.local || "" : "")}" placeholder="Ex.: Agência do INSS de Blumenau – Rua…"></div></div>` : "")
          + (docs ? `<label class="f">${tipo === "exigencia" ? "O que o INSS pediu (em palavras simples para o cliente)" : "O que falta"} <span class="muted" style="font-weight:400">um por linha</span></label>
            <textarea id="avDocs" style="min-height:80px">${esc(listaDocs(docsIniciais).join("\n"))}</textarea>` : "")
          + (tipo === "exigencia" ? `<div class="g2"><div><label class="f">Prazo do INSS</label><input type="date" id="avPrazo" value="${esc(ex ? ex.prazo || "" : c.prazo || "")}"></div>
            <div><label class="f">Cliente entrega até</label><input type="date" id="avAte" value="${esc(dataEntrega(ex ? ex.prazo : c.prazo))}"></div></div>`
            : tipo === "documentos" ? `<div class="g2"><div><label class="f">Cliente entrega até <span class="muted" style="font-weight:400">opcional</span></label><input type="date" id="avAte" value=""></div><div></div></div>` : "");
        document.querySelectorAll("#avCampos input,#avCampos textarea").forEach(x => x.oninput = () => refazer());
        const pz = $("#avPrazo"); if (pz) pz.oninput = () => { $("#avAte").value = dataEntrega(pz.value); refazer(); };
      };
      const valores = () => {
        const g = s => ($(s) || {}).value || "", dia = g("#avDia"), hora = g("#avHora");
        const docs = listaDocs(g("#avDocs"));
        return { nome: primeiroNome(c.cliente), cliente: c.cliente, atendente: primeiroNome(o.eu.nome) || o.eu.nome,
          quando: dia ? dataLonga(dia) + (hora ? `, às ${hora.replace(":", "h")}` : "") : "", local: g("#avLocal"),
          documentos: docs.map(x => "• " + x).join("\n"), prazo: dataBR(g("#avPrazo")), ate: dataBR(g("#avAte")),
          beneficio: c.servico || "benefício", protocolo: (c.inss || {}).protocolo || "",
          escritorio: c.cidade ? `no nosso escritório de ${c.cidade}` : "no nosso escritório" };
      };
      const atualizaWa = () => { const w = $("#avWa"), l = waLink($("#avTel").value, $("#avMsg").value);
        if (l) { w.href = l; w.removeAttribute("aria-disabled"); w.style.opacity = ""; } else { w.removeAttribute("href"); w.setAttribute("aria-disabled", "true"); w.style.opacity = ".5"; } };
      const refazer = (forcar) => {
        if (editado && !forcar) { $("#avRefazer").style.display = ""; $("#avEd").textContent = "Você mudou o texto à mão; os campos acima não mexem mais nele."; return; }
        editado = false; $("#avRefazer").style.display = "none"; $("#avEd").textContent = "";
        $("#avMsg").value = montar(textoModelo(tipo, o.modelos), valores()); atualizaWa();
      };
      campos(); refazer();
      $("#avTipo").onchange = () => { tipo = $("#avTipo").value; editado = false; campos(); refazer(true); };
      $("#avMsg").oninput = () => { editado = true; atualizaWa(); };
      $("#avRefazer").onclick = () => refazer(true);
      $("#avTel").oninput = atualizaWa;
      let cpfEscolhido = "";
      if (!String(c.telefone || "").replace(/\D/g, "")) buscarTelefone(o, `/casos/${c.id}/telefone`, cpf => { cpfEscolhido = cpf || ""; });
      $("#avWa").onclick = e => {
        if (!$("#avWa").href) { e.preventDefault(); o.toast("Informe o telefone do cliente", true); return; }
        $("#avOk").textContent = "Já enviei: marcar como avisado";
      };
      $("#avCopiar").onclick = async () => {
        const t = $("#avMsg");
        try { await navigator.clipboard.writeText(t.value); o.toast("Texto copiado"); }
        catch (_) { t.select(); try { document.execCommand("copy"); o.toast("Texto copiado"); } catch (__) { o.toast("Selecione o texto e copie (Ctrl+C)", true); } }
      };
      $("#avOk").onclick = async () => {
        const g = s => ($(s) || {}).value || "";
        try {
          await o.api("POST", `/casos/${c.id}/avisos`, { tipo, item: ex ? ex.id : "", pedido: ped ? ped.id : "", telefone: $("#avTel").value, hora: g("#avHora"), local: g("#avLocal"), cpf: cpfEscolhido });
          o.fechar(); o.toast("Marcado: cliente avisado"); if (o.depois) await o.depois();
        } catch (e) { o.toast(e.message, true); }
      };
    });
  }

  /* ---------------- audiências: lembrete na intimação, uma semana antes e na véspera ---------------- */
  const diaUtil = s => { const w = dObj(s).getDay(); return w >= 1 && w <= 5; };
  const vesperaDe = s => { let d = somaDias(s, -1); while (!diaUtil(d)) d = somaDias(d, -1); return d; };   // dia útil anterior
  const ORDEM_M = ["intimacao", "semana", "vespera"];
  /* Qual lembrete vale agora para a audiência (o mais adiantado já devido) e se já foi dado. */
  function momentoAud(a) {
    const h = hoje();
    if (!a.data || a.data < h) return null;
    const m = a.data === h || h >= vesperaDe(a.data) ? "vespera" : h >= somaDias(a.data, -7) ? "semana" : "intimacao";
    // semana: vale qualquer aviso dado a partir de 8 dias antes (a intimação chegou em cima da hora); véspera: só o da véspera
    const vale = x => m === "semana" ? String(x.em).slice(0, 10) >= somaDias(a.data, -8) : ORDEM_M.indexOf(x.momento) >= ORDEM_M.indexOf(m);
    const feito = (a.avisos || []).filter(vale).sort((x, y) => String(y.em).localeCompare(x.em))[0] || null;
    const proximo = m === "intimacao" ? somaDias(a.data, -7) : m === "semana" ? vesperaDe(a.data) : "";
    return { m, aviso: feito, proximo };
  }
  function listaAud(auds) {
    return (auds || []).map(a => ({ a, ...momentoAud(a) })).filter(x => x.m);
  }
  /* o = { aud, momento, eu, modelos, modal, fechar, toast, api, nomePessoa, depois } */
  function abrirAudiencia(o) {
    const a = o.aud, $ = s => document.querySelector(s);
    let tipo = "audiencia_" + (o.momento || (momentoAud(a) || {}).m || "intimacao"), editado = false;
    o.modal(`<div class="row" style="justify-content:space-between;align-items:flex-start"><div><h2 style="margin-bottom:2px">Lembrete de audiência: ${esc(a.cliente)}</h2>
        <div class="muted">${esc([a.proc ? "processo " + a.proc : "", a.tipo, dataLonga(a.data) + (a.hora ? " às " + a.hora : ""), a.modalidade].filter(Boolean).join(" · "))}</div></div><span class="tag">WhatsApp</span></div>
      ${(a.avisos || []).length ? `<div class="recado" style="margin-top:8px">${a.avisos.map(x => `✓ ${esc(MODELOS["audiencia_" + x.momento].nome)}: ${esc(o.nomePessoa ? o.nomePessoa(x.u) : "")} em ${quando(x.em)}`).join("<br>")}</div>` : ""}
      <div class="g2"><div><label class="f">Lembrete</label><select id="avTipo">${TIPOS_AUD.map(k => `<option value="${k}" ${k === tipo ? "selected" : ""}>${esc(MODELOS[k].nome)}</option>`).join("")}</select></div>
        <div><label class="f">Telefone / WhatsApp do cliente</label><input type="text" inputmode="tel" id="avTel" value="${esc(a.telefone || "")}" placeholder="(47) 9 9999-9999"><div class="muted" id="avTelFonte" style="font-size:13px"></div></div></div>
      <label class="f">Mensagem <span class="muted" style="font-weight:400">(confira e ajuste antes de enviar)</span></label>
      <textarea id="avMsg" style="min-height:250px;font-family:inherit"></textarea>
      <p class="muted" style="font-size:13px;margin:8px 0 0">Para mudar dia, horário, local ou link, use “Editar audiência”. O THANOS não envia nada sozinho.</p>
      <div class="acts"><button class="btn" data-fechar>Fechar</button>${o.editar ? `<button class="btn" id="avEditar">Editar audiência</button>` : ""}<button class="btn" id="avCopiar">Copiar texto</button>
        <a class="btn" id="avWa" target="_blank" rel="noopener">Abrir no WhatsApp</a><button class="btn primary" id="avOk">Marcar como avisado</button></div>`, () => {
      const valores = () => ({ nome: primeiroNome(a.cliente), cliente: a.cliente, atendente: primeiroNome(o.eu.nome) || o.eu.nome,
        quando: dataLonga(a.data) + (a.hora ? `, às ${a.hora.replace(":", "h")}` : ""), local: a.modalidade === "Videoconferência" ? "" : a.local,
        link: a.modalidade === "Presencial" ? "" : a.link, tipo_audiencia: a.tipo, processo: a.proc,
        faltam: (n => n === 7 ? "daqui a uma semana" : n === 1 ? "amanhã" : `daqui a ${n} dias`)(Math.round((dObj(a.data) - dObj(hoje())) / 864e5)),
        amanha: a.data === somaDias(hoje(), 1) ? "amanhã" : a.data === hoje() ? "hoje" : dataLonga(a.data).replace(/^(\S+).*/, "na $1") });
      const atualizaWa = () => { const w = $("#avWa"), l = waLink($("#avTel").value, $("#avMsg").value);
        if (l) { w.href = l; w.style.opacity = ""; } else { w.removeAttribute("href"); w.style.opacity = ".5"; } };
      const refazer = () => { $("#avMsg").value = montar(textoModelo(tipo, o.modelos), valores()); editado = false; atualizaWa(); };
      refazer();
      $("#avTipo").onchange = () => { tipo = $("#avTipo").value; refazer(); };
      $("#avMsg").oninput = () => { editado = true; atualizaWa(); };
      $("#avTel").oninput = atualizaWa;
      if (o.editar) $("#avEditar").onclick = () => o.editar(a);
      if (!String(a.telefone || "").replace(/\D/g, "")) buscarTelefone(o, `/audiencias/${a.id}/telefone`, () => {});
      $("#avWa").onclick = e => { if (!$("#avWa").href) { e.preventDefault(); o.toast("Informe o telefone do cliente", true); return; } $("#avOk").textContent = "Já enviei: marcar como avisado"; };
      $("#avCopiar").onclick = async () => { const t = $("#avMsg");
        try { await navigator.clipboard.writeText(t.value); o.toast("Texto copiado"); } catch (_) { t.select(); try { document.execCommand("copy"); o.toast("Texto copiado"); } catch (__) { o.toast("Selecione o texto e copie (Ctrl+C)", true); } } };
      $("#avOk").onclick = async () => {
        try { await o.api("POST", `/audiencias/${a.id}/avisos`, { momento: tipo.replace("audiencia_", ""), telefone: $("#avTel").value });
          o.fechar(); o.toast("Marcado: cliente avisado"); if (o.depois) await o.depois(); } catch (e) { o.toast(e.message, true); }
      };
    });
  }
  /* cadastro / confirmação de audiência. pre = dados (da intimação detectada ou da audiência a editar) */
  function formAudiencia(o) {
    const a = o.pre || {}, $ = s => document.querySelector(s), ed = !!a.id;
    const casos = (o.casos || []).filter(c => c.etapa !== "encerrado").sort((x, y) => x.cliente.localeCompare(y.cliente, "pt-BR"));
    o.modal(`<h2>${ed ? "Editar audiência" : a.prazoItem ? "Confirmar audiência da intimação" : "Nova audiência"}</h2>
      ${a.texto ? `<div class="recado" style="font-size:13.5px"><b>Intimação:</b> ${esc(a.texto)}</div>${a.data ? "" : `<p class="muted">Não achei a data no texto da intimação: confira no processo e preencha.</p>`}` : ""}
      <div class="g3"><div><label class="f">Cliente *</label><input type="text" id="auCli" value="${esc(a.cliente || "")}"></div>
        <div><label class="f">Processo</label><input type="text" id="auProc" value="${esc(a.proc || "")}"></div>
        <div><label class="f">CPF</label><input type="text" id="auCpf" value="${esc(a.cpf || "")}"></div></div>
      <div class="g3"><div><label class="f">Dia *</label><input type="date" id="auData" value="${esc(a.data || "")}"></div>
        <div><label class="f">Horário</label><input type="time" id="auHora" step="300" value="${esc(a.hora || "")}"></div>
        <div><label class="f">Tipo</label><input type="text" id="auTipo" list="auTipos" value="${esc(a.tipo || "")}" placeholder="Ex.: Instrução e julgamento"></div></div>
      <datalist id="auTipos">${["Instrução e julgamento", "Conciliação", "Instrução", "Justificação administrativa"].map(t => `<option value="${t}">`).join("")}</datalist>
      <div class="g3"><div><label class="f">Modalidade</label><select id="auMod">${["Presencial", "Videoconferência", "Híbrida"].map(m => `<option ${m === (a.modalidade || "Presencial") ? "selected" : ""}>${m}</option>`).join("")}</select></div>
        <div><label class="f">Local</label><input type="text" id="auLocal" value="${esc(a.local || "")}" placeholder="Ex.: Vara Federal de Blumenau, sala 2"></div>
        <div><label class="f">Link da videoconferência</label><input type="text" id="auLink" value="${esc(a.link || "")}" placeholder="https://…"></div></div>
      <div class="g2"><div><label class="f">Telefone / WhatsApp do cliente</label><input type="text" inputmode="tel" id="auTel" value="${esc(a.telefone || "")}" placeholder="se ficar vazio, o THANOS procura no caso e na ficha"></div>
        <div><label class="f">Caso no Meu Painel</label><select id="auCaso"><option value="">— achar pelo número do processo —</option>${casos.map(c => `<option value="${esc(c.id)}" ${c.id === a.caso ? "selected" : ""}>${esc(c.cliente)}${c.servico ? " — " + esc(c.servico) : ""}</option>`).join("")}</select></div></div>
      ${ed && a.data ? `<p class="muted" style="font-size:13px">Se mudar o dia (audiência remarcada), os lembretes recomeçam.</p>` : ""}
      <div class="acts">${ed ? `<button class="btn perigo" id="auCanc">Audiência cancelada</button>` : ""}<button class="btn" data-fechar>Fechar</button><button class="btn primary" id="auOk">${ed ? "Salvar" : "Salvar e preparar o 1º aviso"}</button></div>`, () => {
      const g = s => $(s).value;
      $("#auOk").onclick = async () => {
        const d = { cliente: g("#auCli"), proc: g("#auProc"), cpf: g("#auCpf"), data: g("#auData"), hora: g("#auHora"), tipo: g("#auTipo"), modalidade: g("#auMod"),
          local: g("#auLocal"), link: g("#auLink"), telefone: g("#auTel"), caso: g("#auCaso"), prazoItem: a.prazoItem || "" };
        try { const r = await o.api(ed ? "PATCH" : "POST", ed ? `/audiencias/${a.id}` : "/audiencias", d);
          o.toast(ed ? "Audiência salva" : "Audiência registrada"); if (o.depois) await o.depois(); if (!ed && o.aoCriar) o.aoCriar(r); else o.fechar();
        } catch (e) { o.toast(e.message, true); }
      };
      if (ed) $("#auCanc").onclick = async () => { try { await o.api("PATCH", `/audiencias/${a.id}`, { cancelar: true }); o.fechar(); o.toast("Audiência marcada como cancelada"); if (o.depois) await o.depois(); } catch (e) { o.toast(e.message, true); } };
    });
  }

  /* ---------------- textos dos modelos (Configurar, só a gestão) ---------------- */
  function telaModelos(custom) {
    return `<p class="muted">Textos que aparecem prontos na hora de avisar o cliente. Use as variáveis abaixo; um trecho entre <b>[[</b> e <b>]]</b> some quando falta a informação dele (ex.: o local da perícia). Apague todo o texto e salve para voltar ao padrão.</p>
      <div class="muted" style="font-size:13px;margin-bottom:10px">${VARS.map(([k, d]) => `<code>{${k}}</code> ${esc(d)}`).join(" · ")}</div>
      ${TODOS.map(k => `<label class="f">${esc(MODELOS[k].nome)}${custom && custom[k] ? ` <span class="tag">alterado</span>` : ""}</label>
        <textarea data-avmod="${k}" style="min-height:${k === "livre" ? 70 : 200}px">${esc(textoModelo(k, custom))}</textarea>`).join("")}`;
  }
  function lerModelos() {
    const out = {};
    document.querySelectorAll("[data-avmod]").forEach(t => { const k = t.dataset.avmod; out[k] = t.value.trim() === MODELOS[k].texto.trim() ? "" : t.value; });
    return out;
  }

  window.AVISOS = { MODELOS, TIPOS, montar, lista, abrir, waLink, numeroWa, dataEntrega, listaDocs, primeiroNome,
    avisoDoItem, avisoDoPedido, avisoDocs, telaModelos, lerModelos, TIPO_ITEM, momentoAud, listaAud, abrirAudiencia, formAudiencia, vesperaDe };
})();
