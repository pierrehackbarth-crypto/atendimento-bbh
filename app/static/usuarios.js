"use strict";
/* Tela de usuários: só o administrador. Cadastra, bloqueia, troca senha e define o que cada pessoa acessa. */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const PAPEL = { admin: "Administrador", advogado: "Advogado(a)", assistente: "Assistente/estagiário(a)" };
let CSRF = "", ME = null, CAT = null, USERS = [], TRAM = null;

function toast(m) { const t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 3500); }
async function api(path, opt = {}) {
  const o = Object.assign({ credentials: "same-origin", headers: {} }, opt);
  if (o.json !== undefined) { o.body = JSON.stringify(o.json); o.headers["Content-Type"] = "application/json"; delete o.json; }
  if (o.method && o.method !== "GET") o.headers["X-CSRF-Token"] = CSRF;
  const r = await fetch(path, o);
  if (r.status === 401) { location.href = "/?next=/usuarios"; throw new Error("login"); }
  const b = (r.headers.get("content-type") || "").includes("json") ? await r.json() : null;
  if (!r.ok) throw new Error((b && b.detail) || `Erro ${r.status}`);
  return b;
}

function permBoxes(prefix, perms, disabled) {
  const grupos = [...new Set(CAT.perms.map(p => p.group || ""))];
  return grupos.map(g => `${g ? `<h4 class="grp">${esc(g)}</h4>` : ""}<div class="perms">${CAT.perms.filter(p => (p.group || "") === g).map(p => `<label><input type="checkbox" data-p="${p.key}" id="${prefix}_${p.key}" ${perms[p.key] ? "checked" : ""} ${disabled ? "disabled" : ""}>
    <span>${esc(p.label)}<small>${esc(p.help)}</small></span></label>`).join("")}</div>`).join("");
}
const EQUIPES = [["", "Sem equipe"], ["2", "Equipe Alfa"], ["1", "Equipe Beta"]];
const eqSel = (id, v) => `<select id="${id}">${EQUIPES.map(([k, n]) => `<option value="${k}" ${String(v ?? "") === k ? "selected" : ""}>${n}</option>`).join("")}</select>`;
const eqVal = id => +$("#" + id).value || null;
const readPerms = root => Object.fromEntries([...root.querySelectorAll("input[data-p]")].map(i => [i.dataset.p, i.checked]));
const roleSel = (id, v) => `<select id="${id}">${CAT.roles.map(r => `<option value="${r}" ${r === v ? "selected" : ""}>${PAPEL[r]}</option>`).join("")}</select>`;

function render() {
  $("#view").innerHTML = `
  <section class="card"><h2>Novo usuário</h2>
    <form id="nf"><div class="nf">
      <label>Nome<input id="n_name" type="text" required></label>
      <label>E-mail (é o login)<input id="n_email" type="email" required autocomplete="off"></label>
      <label>Papel${roleSel("n_role", "advogado")}</label>
      <label>Senha inicial (mín. 10)<input id="n_pw" type="password" minlength="10" required autocomplete="new-password"></label>
      <label>Equipe nos prazos${eqSel("n_eq", "")}</label>
    </div>
    <p class="muted">Permissões (já vêm com o padrão do papel; ajuste se quiser):</p>
    <div id="n_perms">${permBoxes("n", CAT.defaults.advogado, false)}</div>
    <button class="btn pri">Cadastrar</button></form>
  </section>
  <section class="card"><h2>Cadastrar vários de uma vez</h2>
    <p class="muted">Cole a lista, uma pessoa por linha: <b>Nome - e-mail</b> ou <b>Nome - e-mail - senha</b>. Sem senha na linha, o sistema cria uma fácil de decorar, que aparece só agora: entregue a cada pessoa e peça que troque em "Minha senha", no painel do THANOS. Quem já tem cadastro é pulado. Depois ajuste equipe e permissões no cartão de cada um.</p>
    <textarea id="lote_txt" rows="6" style="width:100%;font:inherit" placeholder="Maria da Silva - maria@exemplo.com"></textarea>
    <div class="nf"><label>Papel de todos${roleSel("lote_role", "assistente")}</label></div>
    <button class="btn pri" type="button" id="lote_ok">Cadastrar a lista</button>
    <div id="lote_res"></div>
  </section>
  <section class="card" id="tramCard"><h2>Tramitação Inteligente</h2>
    <p class="muted">A ficha consulta o Tramitação pelo servidor (só leitura: cliente por CPF, processos e análises). Conecte uma vez com o seu usuário do Tramitação; o servidor renova a conexão sozinho.</p>
    ${TRAM && TRAM.conectado
      ? `<p>✅ Conectado${TRAM.por ? " por " + esc(TRAM.por) : ""}${TRAM.desde ? " em " + esc(TRAM.desde) : ""}.</p><a class="btn" href="/api/admin/tramitacao/conectar">Conectar de novo</a> <button class="btn" type="button" id="tramSair">Desconectar</button>`
      : `<p>Ainda não conectado.</p><a class="btn pri" href="/api/admin/tramitacao/conectar">Conectar Tramitação</a>`}
  </section>
  <h2>Usuários (${USERS.length})</h2>
  <div class="ulist">${USERS.map(card).join("")}</div>`;
  $("#n_role").onchange = () => { $("#n_perms").innerHTML = permBoxes("n", CAT.defaults[$("#n_role").value], $("#n_role").value === "admin"); };
  $("#nf").onsubmit = async e => { e.preventDefault();
    try {
      await api("/api/admin/users", { method: "POST", json: { name: $("#n_name").value, email: $("#n_email").value, role: $("#n_role").value,
        password: $("#n_pw").value, prazos_equipe: eqVal("n_eq"), perms: $("#n_role").value === "admin" ? null : readPerms($("#n_perms")) } });
      toast("Usuário cadastrado"); await load();
    } catch (err) { toast(err.message); } };
  [...$("#lote_role").options].forEach(o => { if (o.value === "admin") o.remove(); });
  $("#lote_ok").onclick = async () => {
    try {
      const r = await api("/api/admin/users/lote", { method: "POST", json: { texto: $("#lote_txt").value, role: $("#lote_role").value } });
      const linhas = r.criados.map(x => `${x.nome}\t${x.email}\t${x.senha}`).join("\n");
      await load();
      $("#lote_res").innerHTML = `<p><b>${r.criados.length} cadastrado(s).</b> Anote ou copie as senhas provisórias agora: elas não aparecem de novo.</p>
        ${r.criados.length ? `<table class="lote"><tr><th>Nome</th><th>E-mail (login)</th><th>Senha provisória</th></tr>${r.criados.map(x => `<tr><td>${esc(x.nome)}</td><td>${esc(x.email)}</td><td><code>${esc(x.senha)}</code></td></tr>`).join("")}</table>
        <button class="btn" type="button" id="lote_copiar">Copiar a tabela</button>` : ""}
        ${r.ignorados.length ? `<p class="muted">Pulados: ${r.ignorados.map(x => esc(x.linha) + " (" + esc(x.motivo) + ")").join("; ")}</p>` : ""}`;
      $("#lote_res").scrollIntoView({ block: "nearest" });
      const c = $("#lote_copiar"); if (c) c.onclick = () => navigator.clipboard.writeText("Nome\tE-mail\tSenha provisória\n" + linhas).then(() => toast("Copiado"), () => toast("Não consegui copiar; selecione a tabela"));
    } catch (err) { toast(err.message); }
  };
  const ts = $("#tramSair"); if (ts) ts.onclick = async () => { try { await api("/api/admin/tramitacao/desconectar", { method: "POST" }); toast("Tramitação desconectado"); await load(); } catch (err) { toast(err.message); } };
  document.querySelectorAll("[data-act]").forEach(b => b.onclick = () => act(b.dataset.act, b.dataset.id));
  document.querySelectorAll("select[data-role]").forEach(s => s.onchange = () => {
    const box = document.querySelector(`#c_${s.dataset.role} .permbox`);
    box.innerHTML = permBoxes("u" + s.dataset.role, CAT.defaults[s.value], s.value === "admin"); });
}

function card(u) {
  const self = ME && u.id === ME.id;
  return `<section class="card" id="c_${u.id}">
    <div class="uhead"><h3>${esc(u.name)}${self ? '<span class="tag">você</span>' : ""}${u.active ? "" : '<span class="tag off">bloqueado</span>'}</h3>
      <span class="muted">${esc(u.email)}</span></div>
    <div class="nf"><label>Nome<input type="text" id="nm_${u.id}" value="${esc(u.name)}"></label>
      <label>Papel<select data-role="${u.id}" id="r_${u.id}">${CAT.roles.map(r => `<option value="${r}" ${r === u.role ? "selected" : ""}>${PAPEL[r]}</option>`).join("")}</select></label>
      <label>Equipe nos prazos${eqSel("eq_" + u.id, u.prazos_equipe)}</label></div>
    <p class="muted">${u.role === "admin" ? "O administrador sempre pode tudo." : u.custom ? "Permissões ajustadas para esta pessoa." : "Usando o padrão do papel."}</p>
    <div class="permbox">${permBoxes("u" + u.id, u.perms, u.role === "admin")}</div>
    <div class="acts">
      <button class="btn pri" data-act="salvar" data-id="${u.id}">Salvar</button>
      ${u.role !== "admin" && u.custom ? `<button class="btn" data-act="padrao" data-id="${u.id}">Voltar ao padrão do papel</button>` : ""}
      <button class="btn" data-act="senha" data-id="${u.id}">Definir nova senha</button>
      ${self ? "" : `<button class="btn ${u.active ? "danger" : ""}" data-act="${u.active ? "bloquear" : "desbloquear"}" data-id="${u.id}">${u.active ? "Bloquear acesso" : "Desbloquear"}</button>`}
    </div></section>`;
}

async function act(a, id) {
  const c = $("#c_" + id);
  try {
    if (a === "salvar") {
      const role = $("#r_" + id).value;
      await api(`/api/admin/users/${id}`, { method: "PATCH", json: { name: $("#nm_" + id).value, role, prazos_equipe: eqVal("eq_" + id), perms: role === "admin" ? null : readPerms(c), reset_perms: role === "admin" } });
      toast("Salvo. Vale a partir do próximo clique da pessoa.");
    } else if (a === "padrao") {
      await api(`/api/admin/users/${id}`, { method: "PATCH", json: { reset_perms: true } }); toast("Voltou ao padrão do papel");
    } else if (a === "senha") {
      const pw = prompt("Nova senha (mínimo 10 caracteres). A pessoa será desconectada e entra com a nova senha:");
      if (!pw) return;
      await api(`/api/admin/users/${id}/password`, { method: "POST", json: { password: pw } }); toast("Senha alterada");
    } else if (a === "bloquear" || a === "desbloquear") {
      if (a === "bloquear" && !confirm("Bloquear este usuário? Ele sai na hora de todos os aparelhos.")) return;
      await api(`/api/admin/users/${id}`, { method: "PATCH", json: { active: a === "desbloquear" } }); toast(a === "bloquear" ? "Usuário bloqueado" : "Usuário desbloqueado");
    }
    await load();
  } catch (err) { toast(err.message); }
}

async function load() {
  if (location.hash === "#auditoria") return auditoria();
  USERS = await api("/api/admin/users"); TRAM = await api("/api/admin/tramitacao").catch(() => null); render();
}

/* ---------- Auditoria: quem fez o quê (só o administrador) ---------- */
const AUD = { modulo: "", usuario: "", acao: "", de: "", ate: "", q: "", pagina: 1 };
const ATALHOS = [["Exclusões de prazos", { modulo: "prazos", acao: "exclusao" }], ["Trocas de equipe", { modulo: "prazos", acao: "equipe" }],
  ["Trocas de responsável", { modulo: "prazos", acao: "responsavel" }], ["Prazos cumpridos/reabertos", { modulo: "prazos", acao: "cumprido" }],
  ["Recibos", { modulo: "complemento", acao: "recibo" }], ["Entradas no sistema", { modulo: "acesso", acao: "login_ok" }],
  ["Senhas erradas", { modulo: "acesso", acao: "login_failed" }], ["Tudo", {}]];
let AUD_DADOS = null;
async function auditoria() {
  const qs = new URLSearchParams(Object.entries(AUD).filter(([, v]) => v !== "" && v != null)).toString();
  $("#view").innerHTML = `<section class="card"><h2>Auditoria</h2><p class="muted">Carregando…</p></section>`;
  try { AUD_DADOS = await api("/api/admin/auditoria?" + qs); } catch (e) { $("#view").innerHTML = `<div class="card">${esc(e.message)}</div>`; return; }
  const d = AUD_DADOS, paginas = Math.max(1, Math.ceil(d.total / d.porPagina));
  $("#view").innerHTML = `<section class="card"><h2>Auditoria</h2>
    <p class="muted">Quem fez o quê no THANOS: exclusões e trocas de equipe nos prazos, lançamentos do Financeiro, entradas no sistema e mudanças de usuários. Mais recentes primeiro.</p>
    <div class="aud-f">
      <label>Módulo<select id="a_mod"><option value="">Todos</option>${Object.entries(d.modulos).map(([k, v]) => `<option value="${k}" ${AUD.modulo === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>
      <label>Pessoa<select id="a_usu"><option value="">Todas</option>${d.usuarios.map(u => `<option value="${esc(u.id)}" ${AUD.usuario === u.id ? "selected" : ""}>${esc(u.nome)}</option>`).join("")}</select></label>
      <label>De<input type="date" id="a_de" value="${esc(AUD.de)}"></label>
      <label>Até<input type="date" id="a_ate" value="${esc(AUD.ate)}"></label>
      <label>Buscar (processo, cliente…)<input type="search" id="a_q" value="${esc(AUD.q)}"></label>
    </div>
    <div class="aud-q">${ATALHOS.map(([n, f], i) => `<button class="btn" data-at="${i}" type="button">${esc(n)}</button>`).join("")}
      <button class="btn" type="button" id="a_csv">Baixar esta lista (CSV)</button></div>
    <p class="muted">${d.total} ${d.total === 1 ? "registro" : "registros"}${AUD.acao ? " · filtro: " + esc((ATALHOS.find(([, f]) => f.acao === AUD.acao) || [AUD.acao])[0]) : ""}${paginas > 1 ? ` · página ${d.pagina} de ${paginas}` : ""}</p>
    <div class="aud-box"><table class="aud"><thead><tr><th>Quando</th><th>Quem</th><th>Módulo</th><th>O que fez</th><th>Referência</th></tr></thead>
    <tbody>${d.itens.length ? d.itens.map(x => `<tr><td class="w">${esc(x.quando)}</td><td>${esc(x.quem)}</td><td>${esc(x.modulo)}</td><td>${esc(x.txt)}</td><td>${esc(x.ref)}</td></tr>`).join("") : `<tr><td colspan="5" class="muted">Nada encontrado com esses filtros.</td></tr>`}</tbody></table></div>
    ${paginas > 1 ? `<div class="aud-q">${d.pagina > 1 ? '<button class="btn" id="a_ant" type="button">← Mais recentes</button>' : ""}${d.pagina < paginas ? '<button class="btn" id="a_prox" type="button">Mais antigos →</button>' : ""}</div>` : ""}
  </section>`;
  const muda = () => { Object.assign(AUD, { modulo: $("#a_mod").value, usuario: $("#a_usu").value, de: $("#a_de").value, ate: $("#a_ate").value, q: $("#a_q").value.trim(), pagina: 1 }); auditoria(); };
  ["#a_mod", "#a_usu", "#a_de", "#a_ate"].forEach(s => $(s).onchange = () => { if (s === "#a_mod") AUD.acao = ""; muda(); });
  $("#a_q").onkeydown = e => { if (e.key === "Enter") muda(); };
  document.querySelectorAll("[data-at]").forEach(b => b.onclick = () => { const f = ATALHOS[+b.dataset.at][1]; Object.assign(AUD, { modulo: f.modulo || "", acao: f.acao || "", pagina: 1 }); auditoria(); });
  const ant = $("#a_ant"), prox = $("#a_prox");
  if (ant) ant.onclick = () => { AUD.pagina--; auditoria(); };
  if (prox) prox.onclick = () => { AUD.pagina++; auditoria(); };
  $("#a_csv").onclick = () => {
    const linhas = [["Quando", "Quem", "Módulo", "O que fez", "Referência"], ...d.itens.map(x => [x.quando, x.quem, x.modulo, x.txt, x.ref])];
    const csv = "\ufeff" + linhas.map(l => l.map(c => '"' + String(c ?? "").replace(/"/g, '""') + '"').join(";")).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "auditoria-thanos.csv"; document.body.appendChild(a); a.click(); a.remove();
  };
}
window.addEventListener("hashchange", () => { if (CAT) load().catch(e => toast(e.message)); });
(async () => {
  try {
    const m = await api("/api/me"); ME = m.user; CSRF = m.csrf;
    if (ME.role !== "admin") { $("#view").innerHTML = `<div class="card"><h2>Somente o administrador</h2><p>Esta tela é restrita ao administrador do sistema.</p></div>`; return; }
    CAT = await api("/api/admin/permissions"); await load();
    const tq = new URLSearchParams(location.search).get("tram");
    if (tq) { toast(tq === "ok" ? "Tramitação conectado" : tq); history.replaceState(null, "", "/usuarios"); if (tq === "ok") $("#tramCard").scrollIntoView(); }
  } catch (e) { if (e.message !== "login") $("#view").innerHTML = `<div class="card">${esc(e.message)}</div>`; }
})();
