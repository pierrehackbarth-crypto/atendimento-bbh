/* Chat interno do THANOS – entra em todas as telas (ver SCRIPTS_GLOBAIS em app/main.py).
   Botão redondo no canto inferior direito com o número de mensagens não lidas; abre uma janela ao lado,
   sem sair do que se está fazendo. Conversas por pessoa, pela equipe dos Prazos, pela cidade e com o escritório todo.
   Sem sessão (tela de login) o botão não aparece; ele surge sozinho depois da entrada.
   Para outras telas: window.ThanosChat.abrir(idDaConversa) e o evento "thanos-chat" (detail = {naoLidas}). */
(function () {
  "use strict";
  if (window.ThanosChat || window.top !== window) return;

  const PAUSA_FECHADO = 20000, PAUSA_ABERTO = 4000, PAUSA_OCULTO = 60000;
  let CSRF = "", EU = null, LISTA = null, CONV = null, MSGS = [], VISTO = 0, MAIS = false, TOTAL = 0, ULTIMO = -1;
  let aberto = false, timer = null, ativo = false, busca = "", enviando = false, raiz, botao, num, janela;

  /* ---------- servidor (a demonstração troca por window.ThanosChatApi) ---------- */
  async function api(metodo, caminho, corpo) {
    if (window.ThanosChatApi) return window.ThanosChatApi(metodo, caminho, corpo);
    const o = { method: metodo, credentials: "same-origin", headers: {} };
    if (corpo !== undefined) { o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(corpo); }
    if (metodo !== "GET") o.headers["X-CSRF-Token"] = CSRF;
    const r = await fetch("/api/chat" + caminho, o);
    if (!r.ok) { let d = ""; try { d = (await r.json()).detail; } catch (e) { /* sem corpo */ } const er = new Error(d || ("Erro " + r.status)); er.status = r.status; throw er; }
    return r.json();
  }
  async function pegaCsrf() {
    if (window.ThanosChatApi || CSRF) return;
    try { const r = await fetch("/api/me", { credentials: "same-origin" }); if (r.ok) CSRF = (await r.json()).csrf || ""; } catch (e) { /* tenta de novo depois */ }
  }

  /* ---------- utilidades ---------- */
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const linkar = s => esc(s).replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g, u => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
  const CORES = ["#7c3aed", "#2563eb", "#0891b2", "#059669", "#d97706", "#db2777", "#dc2626", "#4f46e5", "#0d9488", "#9333ea"];
  const cor = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return CORES[h % CORES.length]; };
  const iniciais = n => String(n || "?").trim().split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join("").toUpperCase();
  const dt = s => new Date(s);
  const mesmoDia = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const hora = d => d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  function quando(s) {
    const d = dt(s), h = new Date(), ontem = new Date(h); ontem.setDate(h.getDate() - 1);
    if (mesmoDia(d, h)) return hora(d);
    if (mesmoDia(d, ontem)) return "ontem";
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  }
  function rotuloDia(d) {
    const h = new Date(), ontem = new Date(h); ontem.setDate(h.getDate() - 1);
    if (mesmoDia(d, h)) return "Hoje";
    if (mesmoDia(d, ontem)) return "Ontem";
    return d.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" });
  }
  const ICONE_GRUPO = { grupo: "★", equipe: "⚖", cidade: "⌂" };
  const avatar = (it) => it.tipo === "pessoa"
    ? `<span class="tc-av${it.online ? " tc-on" : ""}" style="background:${cor(it.com || it.nome)}" aria-hidden="true">${esc(iniciais(it.nome))}</span>`
    : `<span class="tc-av" style="background:linear-gradient(135deg,#b8913f,#e9c46a);color:#1a1405;font-size:18px" aria-hidden="true">${ICONE_GRUPO[it.tipo] || "★"}</span>`;

  /* ---------- montagem ---------- */
  function montar() {
    if (raiz) return;
    if (!document.querySelector('link[href="/static/chat/chat.css"]') && !window.ThanosChatApi) {
      const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "/static/chat/chat.css"; document.head.appendChild(l);
    }
    raiz = document.createElement("div"); raiz.className = "tc-raiz";
    raiz.innerHTML = `
      <button type="button" class="tc-botao" aria-label="Chat do escritório" title="Chat do escritório" aria-expanded="false">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21 12a8.5 8.5 0 0 1-12.4 7.6L3 21l1.4-5.3A8.5 8.5 0 1 1 21 12z"/><path d="M8 10.5h8M8 14h5"/></svg>
        <span class="tc-num" hidden></span>
      </button>
      <section class="tc-janela" role="dialog" aria-label="Chat do escritório" hidden></section>`;
    document.body.appendChild(raiz);
    botao = raiz.querySelector(".tc-botao"); num = raiz.querySelector(".tc-num"); janela = raiz.querySelector(".tc-janela");
    botao.addEventListener("click", () => (aberto ? fechar() : abrir()));
    document.addEventListener("keydown", e => { if (e.key === "Escape" && aberto) { e.stopPropagation(); CONV ? voltar() : fechar(); } }, true);
  }

  function contar(total, porConv) {
    const mudou = total > TOTAL && ULTIMO >= 0;
    TOTAL = total;
    num.hidden = !total; num.textContent = total > 99 ? "99+" : String(total);
    botao.setAttribute("aria-label", total ? `Chat do escritório: ${total} mensagem(ns) não lida(s)` : "Chat do escritório");
    if (mudou) { botao.classList.remove("tc-pulsa"); void botao.offsetWidth; botao.classList.add("tc-pulsa"); }
    const t = document.title.replace(/^\(\d+\+?\)\s*/, "");
    document.title = total ? `(${total > 99 ? "99+" : total}) ${t}` : t;
    window.dispatchEvent(new CustomEvent("thanos-chat", { detail: { naoLidas: total, porConversa: porConv || {} } }));
  }

  /* ---------- laço: só números quando fechado; mensagens novas quando a conversa está aberta ---------- */
  function agenda(ms) { clearTimeout(timer); timer = setTimeout(passo, ms); }
  async function passo() {
    try {
      const r = await api("GET", "/resumo");
      if (!ativo) { ativo = true; montar(); raiz.hidden = false; await pegaCsrf(); }
      const novo = r.ultimo !== ULTIMO;
      contar(r.naoLidas, r.porConversa);
      ULTIMO = r.ultimo;
      if (aberto && novo && !(CONV && CONV.tipo === "historico")) { if (CONV) await novas(); else await carregaLista(); }
    } catch (e) {
      if (e.status === 401 || e.status === 403) { ativo = false; if (raiz) { raiz.hidden = true; fechar(); } }
    }
    agenda(document.hidden ? PAUSA_OCULTO : aberto ? PAUSA_ABERTO : PAUSA_FECHADO);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) agenda(300); });

  /* ---------- janela ---------- */
  async function abrir(conversa) {
    if (!ativo) return;
    aberto = true; janela.hidden = false; raiz.classList.add("tc-aberto"); botao.setAttribute("aria-expanded", "true");
    if (conversa) return entrar(conversa);
    if (!CONV) { desenhaLista(); await carregaLista(); }
    agenda(PAUSA_ABERTO);
  }
  function fechar() {
    if (!janela) return;
    aberto = false; janela.hidden = true; raiz.classList.remove("tc-aberto"); botao.setAttribute("aria-expanded", "false");
  }
  function voltar() { CONV = null; MSGS = []; desenhaLista(); carregaLista(); }

  async function carregaLista() {
    try { LISTA = await api("GET", "/conversas"); EU = LISTA.eu; } catch (e) { LISTA = LISTA || { erro: e.message }; }
    if (aberto && !CONV) desenhaLista(true);
  }

  function desenhaLista(soLista) {
    if (!soLista || !janela.querySelector(".tc-lista")) {
      janela.innerHTML = `
        <header class="tc-topo"><h2>Mensagens<small>Só o pessoal do escritório</small></h2>
          <button type="button" class="tc-ic" data-hist title="Histórico completo de todas as conversas (administrador)" aria-label="Histórico completo" hidden>🕮</button>
          <button type="button" class="tc-ic" data-fechar title="Fechar (Esc)" aria-label="Fechar">✕</button></header>
        <div class="tc-info"></div>
        <div class="tc-busca"><input type="search" placeholder="Procurar pessoa ou grupo" aria-label="Procurar pessoa ou grupo" value="${esc(busca)}"></div>
        <div class="tc-lista" role="list"></div>`;
      janela.querySelector("[data-fechar]").onclick = fechar;
      janela.querySelector("[data-hist]").onclick = historico;
      const inp = janela.querySelector(".tc-busca input");
      inp.oninput = () => { busca = inp.value; desenhaLista(true); };
      setTimeout(() => inp.focus({ preventScroll: true }), 30);
    }
    const L = janela.querySelector(".tc-lista");
    const info = janela.querySelector(".tc-info");
    if (LISTA && !LISTA.erro) {
      janela.querySelector("[data-hist]").hidden = !(LISTA.eu && LISTA.eu.admin);
      info.textContent = LISTA.dias ? `As conversas ficam guardadas. Aqui aparecem as dos últimos ${LISTA.dias} dias; as mais antigas só o administrador consulta.`
        : "Você é administrador: vê todas as mensagens das suas conversas e, no ícone do livro, o histórico de todas as conversas.";
    }
    if (!LISTA) { L.innerHTML = `<div class="tc-vazio">Carregando…</div>`; return; }
    if (LISTA.erro) { L.innerHTML = `<div class="tc-vazio">${esc(LISTA.erro)}</div>`; return; }
    const q = busca.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    const casa = it => !q || it.nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes(q);
    const ord = (a, b) => (b.naoLidas > 0) - (a.naoLidas > 0) || ((b.ultima && b.ultima.id) || 0) - ((a.ultima && a.ultima.id) || 0);
    const grupos = LISTA.grupos.filter(casa);
    const recentes = LISTA.pessoas.filter(p => p.ultima && casa(p)).sort(ord);
    const outros = LISTA.pessoas.filter(p => !p.ultima && casa(p));
    const linha = it => {
      const u = it.ultima, prev = u ? `${u.eu ? "Você: " : it.tipo !== "pessoa" ? esc(u.nome.split(" ")[0]) + ": " : ""}${esc(u.texto)}`
        : it.tipo === "pessoa" ? (it.online ? "Online agora" : "Começar conversa") : `${it.membros} pessoa${it.membros === 1 ? "" : "s"}`;
      return `<button type="button" role="listitem" class="tc-item${it.naoLidas ? " tc-tem" : ""}" data-c="${esc(it.id)}">${avatar(it)}
        <span class="tc-meio"><span class="tc-nome">${esc(it.nome)}</span><span class="tc-prev">${prev}</span></span>
        <span class="tc-dir">${u ? `<span class="tc-hora">${quando(u.em)}</span>` : ""}${it.naoLidas ? `<span class="tc-qt">${it.naoLidas}</span>` : ""}</span></button>`;
    };
    let h = "";
    if (grupos.length) h += `<div class="tc-sec">Grupos</div>` + grupos.map(linha).join("");
    if (recentes.length) h += `<div class="tc-sec">Conversas</div>` + recentes.map(linha).join("");
    if (outros.length) h += `<div class="tc-sec">${recentes.length ? "Outras pessoas" : "Pessoas"}</div>` + outros.map(linha).join("");
    L.innerHTML = h || `<div class="tc-vazio">${q ? "Ninguém com esse nome." : "Ainda não há outras pessoas cadastradas."}</div>`;
    L.querySelectorAll("[data-c]").forEach(b => b.onclick = () => entrar(b.dataset.c));
  }

  /* ---------- histórico completo (administrador): todas as conversas, só leitura ---------- */
  async function historico() {
    CONV = { id: "", nome: "Histórico do chat", tipo: "historico" }; MSGS = [];
    janela.innerHTML = `
      <header class="tc-topo"><button type="button" class="tc-ic" data-voltar title="Voltar às conversas" aria-label="Voltar às conversas">‹</button>
        <h2>Histórico do chat<small>Todas as conversas, desde o início · cada consulta fica na Auditoria</small></h2>
        <button type="button" class="tc-ic" data-fechar title="Fechar (Esc)" aria-label="Fechar">✕</button></header>
      <div class="tc-busca"><input type="search" placeholder="Procurar conversa" aria-label="Procurar conversa"></div>
      <div class="tc-lista" role="list"><div class="tc-vazio">Carregando…</div></div>`;
    janela.querySelector("[data-voltar]").onclick = voltar;
    janela.querySelector("[data-fechar]").onclick = fechar;
    let H;
    try { H = await api("GET", "/admin/conversas"); } catch (e) { janela.querySelector(".tc-lista").innerHTML = `<div class="tc-vazio">${esc(e.message)}</div>`; return; }
    const inp = janela.querySelector(".tc-busca input");
    const des = () => {
      const q = inp.value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
      const xs = H.conversas.filter(c => !q || c.nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes(q));
      const L = janela.querySelector(".tc-lista");
      L.innerHTML = xs.map(c => `<button type="button" role="listitem" class="tc-item" data-h="${esc(c.id)}">${avatar({ tipo: c.tipo === "pessoa" ? "pessoa" : "grupo", nome: c.nome, com: c.id })}
        <span class="tc-meio"><span class="tc-nome">${esc(c.nome)}</span><span class="tc-prev">${c.total} mensage${c.total === 1 ? "m" : "ns"} · desde ${dt(c.desde).toLocaleDateString("pt-BR")}</span></span>
        <span class="tc-dir"><span class="tc-hora">${quando(c.ate)}</span></span></button>`).join("") || `<div class="tc-vazio">Nenhuma conversa ainda.</div>`;
      L.querySelectorAll("[data-h]").forEach(b => b.onclick = () => verHistorico(b.dataset.h));
    };
    inp.oninput = des; des();
  }
  async function verHistorico(c, antes) {
    const r = await api("GET", `/admin/mensagens?c=${encodeURIComponent(c)}${antes ? "&antes=" + antes : ""}`);
    if (antes) { MSGS = r.mensagens.concat(MSGS); MAIS = r.mais; desenhaMsgs(); return; }
    CONV = r.conversa; MSGS = r.mensagens; MAIS = r.mais; VISTO = 0;
    desenhaConversa(); rolarFim();
  }

  async function entrar(c) {
    CONV = { id: c, nome: "…" }; MSGS = []; VISTO = 0; MAIS = false;
    const it = LISTA && [...LISTA.grupos, ...LISTA.pessoas].find(x => x.id === c);
    if (it) CONV.nome = it.nome;
    desenhaConversa();
    try {
      const r = await api("GET", "/mensagens?c=" + encodeURIComponent(c));
      if (!CONV || CONV.id !== c) return;
      CONV = { ...r.conversa, dias: r.dias }; MSGS = r.mensagens; VISTO = r.vistoAte || 0; MAIS = r.mais;
      desenhaConversa(); rolarFim(); marcarLida();
    } catch (e) { aviso(e.message); }
    agenda(PAUSA_ABERTO);
  }

  async function novas() {
    if (!CONV) return;
    const c = CONV.id, ult = MSGS.length ? MSGS[MSGS.length - 1].id : 0;
    try {
      const r = await api("GET", `/mensagens?c=${encodeURIComponent(c)}&depois=${ult}`);
      if (!CONV || CONV.id !== c) return;
      const perto = noFim();
      const ids = new Set(MSGS.map(m => m.id));
      MSGS = MSGS.concat(r.mensagens.filter(m => !ids.has(m.id)));
      VISTO = r.vistoAte || VISTO; Object.assign(CONV, r.conversa);
      desenhaMsgs(); if (perto) rolarFim(); marcarLida();
    } catch (e) { /* tenta na próxima volta */ }
  }

  async function anteriores() {
    if (!CONV || !MSGS.length) return;
    const L = janela.querySelector(".tc-msgs"), alt = L.scrollHeight;
    const r = await api("GET", `/mensagens?c=${encodeURIComponent(CONV.id)}&antes=${MSGS[0].id}`);
    MSGS = r.mensagens.concat(MSGS); MAIS = r.mais; desenhaMsgs();
    L.scrollTop = L.scrollHeight - alt;
  }

  let ultMarcado = {};
  async function marcarLida() {
    if (!CONV || !MSGS.length || document.hidden) return;
    const ate = MSGS[MSGS.length - 1].id;
    if (ultMarcado[CONV.id] >= ate) return;
    ultMarcado[CONV.id] = ate;
    try { await api("POST", "/lida", { c: CONV.id, ate }); const r = await api("GET", "/resumo"); contar(r.naoLidas, r.porConversa); } catch (e) { /* sem problema */ }
  }

  function subtitulo() {
    if (CONV.tipo === "historico") return "Histórico completo";
    if (CONV.tipo === "pessoa") return CONV.ativo === false ? "Não está mais ativa no THANOS" : CONV.online ? "Online agora" : "Pessoa do escritório";
    if (CONV.membros) return CONV.membros.join(", ");
    return "";
  }

  function desenhaConversa() {
    janela.innerHTML = `
      <header class="tc-topo"><button type="button" class="tc-ic" data-voltar title="Voltar às conversas" aria-label="Voltar às conversas">‹</button>
        ${avatar({ ...CONV, tipo: CONV.tipo === "historico" ? (CONV.id.startsWith("dm:") ? "pessoa" : "grupo") : CONV.tipo || "pessoa", com: CONV.com || CONV.id })}<h2>${esc(CONV.nome)}<small>${esc(subtitulo())}</small></h2>
        <button type="button" class="tc-ic" data-fechar title="Fechar (Esc)" aria-label="Fechar">✕</button></header>
      <div class="tc-msgs" aria-live="polite"></div>
      <div class="tc-aviso" hidden></div>
      <form class="tc-escrever"><textarea rows="1" placeholder="Escreva uma mensagem" aria-label="Mensagem" maxlength="4000"></textarea>
        <button type="submit" class="tc-enviar" title="Enviar (Enter)" aria-label="Enviar"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12 2-12 2z"/></svg></button></form>
      <div class="tc-dica">Enter envia · Shift+Enter pula linha</div>`;
    janela.querySelector("[data-voltar]").onclick = CONV.tipo === "historico" ? historico : voltar;
    janela.querySelector("[data-fechar]").onclick = fechar;
    const f = janela.querySelector("form"), ta = f.querySelector("textarea");
    if (CONV.tipo === "historico") { f.remove(); janela.querySelector(".tc-dica").textContent = "Somente leitura · histórico completo, visto pelo administrador"; desenhaMsgs(); return; }
    const ajusta = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 130) + "px"; };
    ta.addEventListener("input", ajusta);
    ta.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit(); } });
    f.onsubmit = async e => {
      e.preventDefault();
      const texto = ta.value.trim();
      if (!texto || enviando) return;
      enviando = true; f.querySelector("button").disabled = true;
      try {
        const m = await api("POST", "/mensagens", { c: CONV.id, texto });
        ta.value = ""; ajusta(); aviso("");
        if (!MSGS.some(x => x.id === m.id)) MSGS.push(m);
        ultMarcado[CONV.id] = m.id; desenhaMsgs(); rolarFim();
      } catch (er) { aviso(er.message); }
      enviando = false; f.querySelector("button").disabled = false; ta.focus();
    };
    if (CONV.tipo === "pessoa" && CONV.ativo === false) { ta.disabled = true; ta.placeholder = "Esta pessoa não está mais ativa"; }
    desenhaMsgs();
    setTimeout(() => ta.focus({ preventScroll: true }), 30);
  }

  function desenhaMsgs() {
    const L = janela.querySelector(".tc-msgs");
    if (!L) return;
    const hist = CONV.tipo === "historico", grupo = hist || (CONV.tipo && CONV.tipo !== "pessoa");
    let h = MAIS ? `<button type="button" class="tc-mais">Ver mensagens anteriores</button>` : "";
    if (!MAIS && CONV.dias && MSGS.length) h += `<div class="tc-dia">Mensagens dos últimos ${CONV.dias} dias</div>`;
    if (!MSGS.length) h += `<div class="tc-vazio">${CONV.dias ? `Nenhuma mensagem nos últimos ${CONV.dias} dias. Escreva a primeira!` : "Nenhuma mensagem ainda. Escreva a primeira!"}</div>`;
    let ant = null;
    MSGS.forEach(m => {
      const d = dt(m.em), eu = !hist && EU && m.autor === EU.id;
      if (!ant || !mesmoDia(dt(ant.em), d)) h += `<div class="tc-dia">${esc(rotuloDia(d))}</div>`;
      const seg = ant && ant.autor === m.autor && mesmoDia(dt(ant.em), d) && (d - dt(ant.em)) < 5 * 60000;
      const visto = eu && !grupo && !m.apagada ? `<span class="tc-visto" title="${m.id <= VISTO ? "Visto" : "Enviado"}" style="${m.id <= VISTO ? "" : "color:inherit"}">${m.id <= VISTO ? "✓✓" : "✓"}</span>` : "";
      h += `<div class="tc-m${eu ? " tc-eu" : ""}${seg ? " tc-seg" : ""}${m.apagada ? " tc-apagada" : ""}" data-id="${m.id}">
        ${grupo && !eu && !seg ? `<div class="tc-de" style="color:${cor(m.autor)}">${esc(m.nome)}</div>` : ""}
        <div class="tc-tx">${m.apagada ? (m.texto ? `<span title="Apagada pela pessoa; o texto continua guardado">(apagada)</span> ${linkar(m.texto)}` : "Mensagem apagada") : linkar(m.texto)}</div>
        <div class="tc-rod">${eu && !m.apagada ? `<button type="button" class="tc-apagar" data-apagar="${m.id}">apagar</button>` : ""}<span>${hora(d)}</span>${visto}</div></div>`;
      ant = m;
    });
    L.innerHTML = h;
    const mais = L.querySelector(".tc-mais");
    if (mais) mais.onclick = hist ? async () => { const alt = L.scrollHeight; await verHistorico(CONV.id, MSGS[0].id); L.scrollTop = L.scrollHeight - alt; } : anteriores;
    L.querySelectorAll("[data-apagar]").forEach(b => b.onclick = async () => {
      if (!window.confirm("Apagar esta mensagem para todos?")) return;
      try { await api("DELETE", "/mensagens/" + b.dataset.apagar); const m = MSGS.find(x => String(x.id) === b.dataset.apagar); if (m) { m.apagada = true; m.texto = ""; } desenhaMsgs(); } catch (e) { aviso(e.message); }
    });
  }
  function noFim() { const L = janela.querySelector(".tc-msgs"); return !L || L.scrollHeight - L.scrollTop - L.clientHeight < 80; }
  function rolarFim() { const L = janela.querySelector(".tc-msgs"); if (L) L.scrollTop = L.scrollHeight; }
  function aviso(t) { const a = janela.querySelector(".tc-aviso"); if (a) { a.textContent = t || ""; a.hidden = !t; } }

  window.ThanosChat = {
    abrir: c => { if (!ativo) return; abrir(c); },
    get naoLidas() { return TOTAL; },
  };

  const inicia = () => { montar(); raiz.hidden = true; passo(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", inicia); else inicia();
})();
