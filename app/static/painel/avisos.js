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
  };
  const TIPOS = Object.keys(MODELOS);
  const VARS = [["nome", "primeiro nome do cliente"], ["cliente", "nome completo do cliente"], ["atendente", "quem está enviando"],
    ["quando", "dia e horário da perícia/avaliação"], ["local", "local da perícia/avaliação"], ["documentos", "lista do que falta (um por linha)"],
    ["prazo", "prazo do INSS"], ["ate", "data para o cliente entregar (5 dias antes do prazo)"], ["beneficio", "benefício pedido"],
    ["protocolo", "protocolo do INSS"], ["escritorio", "“no nosso escritório de (cidade)”"]];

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
      if (!String(c.telefone || "").replace(/\D/g, "")) {
        $("#avTelFonte").textContent = "Procurando o telefone na agenda e na ficha…";
        o.api("GET", `/casos/${c.id}/telefone`).then(r => {
          if (r.telefone && !$("#avTel").value) { $("#avTel").value = r.telefone; atualizaWa(); }
          $("#avTelFonte").textContent = r.telefone ? `Achado ${({ agenda: "no atendimento da agenda", ficha: "na ficha do cliente" })[r.fonte] || ""}: confira.` : "Telefone não encontrado: digite e ele fica guardado no caso.";
        }).catch(() => { $("#avTelFonte").textContent = ""; });
      }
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
          await o.api("POST", `/casos/${c.id}/avisos`, { tipo, item: ex ? ex.id : "", pedido: ped ? ped.id : "", telefone: $("#avTel").value, hora: g("#avHora"), local: g("#avLocal") });
          o.fechar(); o.toast("Marcado: cliente avisado"); if (o.depois) await o.depois();
        } catch (e) { o.toast(e.message, true); }
      };
    });
  }

  /* ---------------- textos dos modelos (Configurar, só a gestão) ---------------- */
  function telaModelos(custom) {
    return `<p class="muted">Textos que aparecem prontos na hora de avisar o cliente. Use as variáveis abaixo; um trecho entre <b>[[</b> e <b>]]</b> some quando falta a informação dele (ex.: o local da perícia). Apague todo o texto e salve para voltar ao padrão.</p>
      <div class="muted" style="font-size:13px;margin-bottom:10px">${VARS.map(([k, d]) => `<code>{${k}}</code> ${esc(d)}`).join(" · ")}</div>
      ${TIPOS.map(k => `<label class="f">${esc(MODELOS[k].nome)}${custom && custom[k] ? ` <span class="tag">alterado</span>` : ""}</label>
        <textarea data-avmod="${k}" style="min-height:${k === "livre" ? 70 : 200}px">${esc(textoModelo(k, custom))}</textarea>`).join("")}`;
  }
  function lerModelos() {
    const out = {};
    document.querySelectorAll("[data-avmod]").forEach(t => { const k = t.dataset.avmod; out[k] = t.value.trim() === MODELOS[k].texto.trim() ? "" : t.value; });
    return out;
  }

  window.AVISOS = { MODELOS, TIPOS, montar, lista, abrir, waLink, numeroWa, dataEntrega, listaDocs, primeiroNome,
    avisoDoItem, avisoDoPedido, avisoDocs, telaModelos, lerModelos, TIPO_ITEM };
})();
