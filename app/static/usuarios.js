"use strict";
/* Tela de usuários (só o administrador), em abas: Pessoas (lista e edição de cada um, com cidade e funções do Meu Painel),
   Cadastrar (um ou vários), Acessos por joia (quadro de permissões), Integrações (Tramitação, e-mails do INSS) e Auditoria. */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const PAPEL = { admin: "Administrador", advogado: "Advogado(a)", assistente: "Assistente/estagiário(a)" };
let CSRF = "", ME = null, CAT = null, USERS = [], TRAM = null, PAINEL = null;
const F = { q: "", status: "ativos", papel: "", cidade: "" };
// as seis joias: cor, nome e a permissão que abre o módulo
const JOIAS = [["vermelha", "Atendimento", u => u.perms.fichas_ver], ["amarela", "Controle de Prazos", u => u.perms.prazos],
  ["verde", "Financeiro", u => u.perms.financeiro || u.perms.financeiro_complemento], ["azul", "Petições Iniciais", u => u.perms.peticoes],
  ["roxa", "Meu Painel", u => u.perms.painel], ["laranja", "Processo Administrativo", u => u.perms.administrativo]];
const joiaDoGrupo = g => (JOIAS.find(([c]) => (g || "").includes("joia " + c)) || ["vermelha"])[0];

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

const grupos = () => [...new Set(CAT.perms.map(p => p.group || ""))];
function permBoxes(prefix, perms, disabled) {
  return grupos().map(g => { const ps = CAT.perms.filter(p => (p.group || "") === g), on = ps.filter(p => perms[p.key]).length;
    return `<details class="grp" data-g="${esc(g)}"><summary><span class="joias"><i class="on j-${joiaDoGrupo(g)}"></i></span>${esc(g)}<span class="cont">${on} de ${ps.length}</span></summary>
    ${disabled ? "" : `<div class="acts"><button type="button" class="btn mini" data-todos="1">Liberar tudo</button><button type="button" class="btn mini" data-todos="0">Tirar tudo</button></div>`}
    <div class="perms">${ps.map(p => `<label><input type="checkbox" data-p="${p.key}" id="${prefix}_${p.key}" ${perms[p.key] ? "checked" : ""} ${disabled ? "disabled" : ""}>
    <span>${esc(p.label)}<small>${esc(p.help)}</small></span></label>`).join("")}</div></details>`; }).join("");
}
function ligaGrupos(root) {
  root.querySelectorAll("details.grp").forEach(d => {
    const conta = () => { d.querySelector(".cont").textContent = `${d.querySelectorAll("input[data-p]:checked").length} de ${d.querySelectorAll("input[data-p]").length}`; };
    d.querySelectorAll("input[data-p]").forEach(i => i.onchange = conta);
    d.querySelectorAll("[data-todos]").forEach(b => b.onclick = () => { d.querySelectorAll("input[data-p]").forEach(i => i.checked = b.dataset.todos === "1"); conta(); });
  });
}
const EQUIPES = [["", "Sem equipe"], ["2", "Equipe Alfa"], ["1", "Equipe Beta"]];
const eqSel = (id, v) => `<select id="${id}">${EQUIPES.map(([k, n]) => `<option value="${k}" ${String(v ?? "") === k ? "selected" : ""}>${n}</option>`).join("")}</select>`;
const eqVal = id => +$("#" + id).value || null;
const readPerms = root => Object.fromEntries([...root.querySelectorAll("input[data-p]")].map(i => [i.dataset.p, i.checked]));
const roleSel = (id, v) => `<select id="${id}">${CAT.roles.map(r => `<option value="${r}" ${r === v ? "selected" : ""}>${PAPEL[r]}</option>`).join("")}</select>`;
const doPainel = uid => (PAINEL && PAINEL.por[uid]) || { cidades: [], funcoes: [] };
const nomeFuncao = f => ((PAINEL && PAINEL.funcoes.find(x => x[0] === f)) || [f, f])[1];
const joiasDe = u => `<span class="joias" title="${esc(JOIAS.filter(j => j[2](u)).map(j => j[1]).join(", ") || "Nenhum módulo")}">${JOIAS.map(([c, n, f]) => `<i class="j-${c} ${f(u) ? "on" : ""}"></i>`).join("")}</span>`;

/* ---------- abas ---------- */
const ABAS = ["pessoas", "cadastrar", "acessos", "integracoes", "auditoria"];
const aba = () => { const h = location.hash.slice(1); return ABAS.includes(h) ? h : "pessoas"; };
function marcaAba() { document.querySelectorAll("#tabs a").forEach(a => a.classList.toggle("on", a.dataset.t === aba())); $("#nPessoas").textContent = USERS.filter(u => u.active).length || ""; }

async function load() {
  marcaAba();
  if (aba() === "auditoria") return auditoria();
  [USERS, TRAM, PAINEL] = await Promise.all([api("/api/admin/users"), api("/api/admin/tramitacao").catch(() => null), api("/painel/api/pessoas").catch(() => null)]);
  marcaAba();
  ({ pessoas, cadastrar, acessos, integracoes })[aba()]();
}

/* ---------- Pessoas ---------- */
function pessoas() {
  const cidades = PAINEL ? PAINEL.cidades : [];
  $("#view").innerHTML = `<section class="card">
    <div class="bar">
      <label>Buscar<input type="search" id="f_q" placeholder="Nome ou e-mail" value="${esc(F.q)}"></label>
      <label>Situação<select id="f_st">${[["ativos", "Ativos"], ["bloqueados", "Bloqueados"], ["todos", "Todos"]].map(([k, n]) => `<option value="${k}" ${F.status === k ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <label>Papel<select id="f_pa"><option value="">Todos</option>${CAT.roles.map(r => `<option value="${r}" ${F.papel === r ? "selected" : ""}>${PAPEL[r]}</option>`).join("")}</select></label>
      <label>Cidade<select id="f_ci"><option value="">Todas</option>${cidades.map(c => `<option ${F.cidade === c ? "selected" : ""}>${esc(c)}</option>`).join("")}<option value="-" ${F.cidade === "-" ? "selected" : ""}>Sem cidade</option></select></label>
    </div>
    <div class="resumo" id="resumo"></div>
    <div class="tbl"><table class="ptab"><thead><tr><th>Pessoa</th><th>Papel</th><th>Cidade</th><th>Funções no Meu Painel</th><th>Joias</th><th></th></tr></thead><tbody id="plist"></tbody></table></div>
    <p class="muted">As bolinhas mostram que joias cada pessoa abre (passe o mouse para ver os nomes). Clique em <b>Editar</b> para mudar dados, cidade, funções, permissões, senha ou bloquear.</p>
  </section>`;
  const lista = () => {
    const q = F.q.toLowerCase();
    const us = USERS.filter(u => (F.status === "todos" || (F.status === "ativos") === u.active)
      && (!F.papel || u.role === F.papel) && (!q || (u.name + " " + u.email).toLowerCase().includes(q))
      && (!F.cidade || (F.cidade === "-" ? !doPainel(u.id).cidades.length : doPainel(u.id).cidades.includes(F.cidade))));
    $("#resumo").innerHTML = `<span class="chip acc">${us.length} ${us.length === 1 ? "pessoa" : "pessoas"}</span>` +
      CAT.roles.map(r => { const n = us.filter(u => u.role === r).length; return n ? `<span class="chip">${n} ${esc(PAPEL[r])}</span>` : ""; }).join("") +
      (USERS.some(u => !u.active) ? `<span class="chip bad">${USERS.filter(u => !u.active).length} bloqueado(s)</span>` : "");
    $("#plist").innerHTML = us.map(u => { const pp = doPainel(u.id), self = ME && u.id === ME.id;
      return `<tr class="${u.active ? "" : "off"}"><td class="nm"><b>${esc(u.name)}${self ? '<span class="tag">você</span>' : ""}${u.active ? "" : '<span class="tag off">bloqueado</span>'}</b><span>${esc(u.email)}</span></td>
      <td>${esc(PAPEL[u.role] || u.role)}${u.role !== "admin" && u.custom ? '<br><span class="muted">ajustado</span>' : ""}</td>
      <td>${pp.cidades.map(esc).join(", ") || '<span class="muted">—</span>'}</td>
      <td><div class="fun">${pp.funcoes.map(f => `<span class="chip">${esc(nomeFuncao(f))}</span>`).join("") || '<span class="muted">—</span>'}</div></td>
      <td>${joiasDe(u)}</td><td><button class="btn" data-ed="${u.id}">Editar</button></td></tr>`; }).join("") || `<tr><td colspan="6" class="muted">Ninguém com esses filtros.</td></tr>`;
    document.querySelectorAll("[data-ed]").forEach(b => b.onclick = () => editar(b.dataset.ed));
  };
  $("#f_q").oninput = () => { F.q = $("#f_q").value.trim(); lista(); };
  $("#f_st").onchange = () => { F.status = $("#f_st").value; lista(); };
  $("#f_pa").onchange = () => { F.papel = $("#f_pa").value; lista(); };
  $("#f_ci").onchange = () => { F.cidade = $("#f_ci").value; lista(); };
  lista();
}

function editar(id) {
  const u = USERS.find(x => x.id === id); if (!u) return;
  const d = $("#ed"), self = ME && u.id === ME.id, pp = doPainel(u.id);
  d.innerHTML = `<section class="card" id="c_${u.id}">
    <div class="ed-h"><div><h2>${esc(u.name)}${self ? '<span class="tag">você</span>' : ""}${u.active ? "" : '<span class="tag off">bloqueado</span>'}</h2><span class="muted">${esc(u.email)} (é o login)</span></div>
      <button class="btn" type="button" id="edFechar" aria-label="Fechar">✕</button></div>
    <div class="sec"><h4>Dados</h4><div class="nf"><label>Nome<input type="text" id="nm_${u.id}" value="${esc(u.name)}"></label>
      <label>Papel<select data-role="${u.id}" id="r_${u.id}">${CAT.roles.map(r => `<option value="${r}" ${r === u.role ? "selected" : ""}>${PAPEL[r]}</option>`).join("")}</select></label>
      <label>Equipe nos prazos${eqSel("eq_" + u.id, u.prazos_equipe)}</label></div></div>
    ${PAINEL ? `<div class="sec"><h4><span class="joias"><i class="on j-roxa"></i></span>Meu Painel: cidade e funções no fluxo</h4>
      <p class="muted">A cidade define a fila de pedidos de documento que a pessoa vê e a agenda; as funções dizem para que etapas ela aparece na hora de distribuir (a função Prazos judiciais mostra no Meu Painel os prazos do dia do Controle de Prazos, a joia amarela; os prazos administrativos do INSS seguem nos casos). É o mesmo que a gestão vê em Meu Painel › Configurar.</p>
      <div><b>Cidade</b><div class="ck" id="pCid">${PAINEL.cidades.map(c => `<label><input type="checkbox" value="${esc(c)}" ${pp.cidades.includes(c) ? "checked" : ""}>${esc(c)}</label>`).join("") || '<span class="muted">Nenhuma cidade cadastrada no Meu Painel.</span>'}</div></div>
      <div><b>Funções</b><div class="ck" id="pFun">${PAINEL.funcoes.map(([k, n]) => `<label><input type="checkbox" value="${k}" ${pp.funcoes.includes(k) ? "checked" : ""}>${esc(n)}</label>`).join("")}</div></div></div>` : ""}
    <div class="sec"><h4>O que a pessoa acessa</h4>
      <p class="muted" id="permNota">${u.role === "admin" ? "O administrador sempre pode tudo." : u.custom ? "Permissões ajustadas para esta pessoa." : "Usando o padrão do papel."} Clique numa joia para abrir as permissões dela.</p>
      <div class="permbox" style="display:grid;gap:8px">${permBoxes("u" + u.id, u.perms, u.role === "admin")}</div></div>
    <div class="acts">
      <button class="btn pri" data-act="salvar" data-id="${u.id}">Salvar</button>
      ${u.role !== "admin" && u.custom ? `<button class="btn" data-act="padrao" data-id="${u.id}">Voltar ao padrão do papel</button>` : ""}
      <button class="btn" data-act="senha" data-id="${u.id}">Definir nova senha</button>
      ${self ? "" : `<button class="btn ${u.active ? "danger" : ""}" data-act="${u.active ? "bloquear" : "desbloquear"}" data-id="${u.id}">${u.active ? "Bloquear acesso" : "Desbloquear"}</button>`}
    </div></section>`;
  ligaGrupos(d);
  $("#edFechar").onclick = () => d.close();
  d.querySelectorAll("[data-act]").forEach(b => b.onclick = () => act(b.dataset.act, b.dataset.id));
  $("#r_" + u.id).onchange = e => { const v = e.target.value; d.querySelector(".permbox").innerHTML = permBoxes("u" + u.id, CAT.defaults[v], v === "admin"); ligaGrupos(d); };
  d.showModal();
}

async function act(a, id) {
  const c = $("#c_" + id);
  try {
    if (a === "salvar") {
      const role = $("#r_" + id).value;
      await api(`/api/admin/users/${id}`, { method: "PATCH", json: { name: $("#nm_" + id).value, role, prazos_equipe: eqVal("eq_" + id), perms: role === "admin" ? null : readPerms(c), reset_perms: role === "admin" } });
      if (PAINEL && $("#pCid")) {
        const marc = s => [...document.querySelectorAll(s + " input:checked")].map(i => i.value);
        const pp = doPainel(id), cid = marc("#pCid"), fun = marc("#pFun");
        if (cid.join() !== pp.cidades.join() || fun.join() !== pp.funcoes.join())
          await api(`/painel/api/pessoas/${id}`, { method: "PATCH", json: { cidades: cid, funcoes: fun } });
      }
      toast("Salvo. Vale a partir do próximo clique da pessoa.");
    } else if (a === "padrao") {
      await api(`/api/admin/users/${id}`, { method: "PATCH", json: { reset_perms: true } }); toast("Voltou ao padrão do papel");
    } else if (a === "senha") {
      const pw = prompt("Nova senha (mínimo 10 caracteres). A pessoa será desconectada e entra com a nova senha:");
      if (!pw) return;
      await api(`/api/admin/users/${id}/password`, { method: "POST", json: { password: pw } }); toast("Senha alterada"); return;
    } else if (a === "bloquear" || a === "desbloquear") {
      if (a === "bloquear" && !confirm("Bloquear este usuário? Ele sai na hora de todos os aparelhos.")) return;
      await api(`/api/admin/users/${id}`, { method: "PATCH", json: { active: a === "desbloquear" } }); toast(a === "bloquear" ? "Usuário bloqueado" : "Usuário desbloqueado");
    }
    $("#ed").close(); await load();
  } catch (err) { toast(err.message); }
}

/* ---------- Cadastrar ---------- */
function cadastrar() {
  $("#view").innerHTML = `
  <section class="card"><h2>Uma pessoa</h2>
    <form id="nf"><div class="nf">
      <label>Nome<input id="n_name" type="text" required></label>
      <label>E-mail (é o login)<input id="n_email" type="email" required autocomplete="off"></label>
      <label>Papel${roleSel("n_role", "advogado")}</label>
      <label>Senha inicial (mín. 10)<input id="n_pw" type="password" minlength="10" required autocomplete="new-password"></label>
      <label>Equipe nos prazos${eqSel("n_eq", "")}</label>
      ${PAINEL && PAINEL.cidades.length ? `<label>Cidade (Meu Painel)<select id="n_cid"><option value="">—</option>${PAINEL.cidades.map(c => `<option>${esc(c)}</option>`).join("")}</select></label>` : ""}
    </div>
    <p class="muted">Permissões (já vêm com o padrão do papel; abra uma joia para ajustar):</p>
    <div id="n_perms" style="display:grid;gap:8px">${permBoxes("n", CAT.defaults.advogado, false)}</div>
    <div><button class="btn pri">Cadastrar</button></div></form>
  </section>
  <section class="card"><h2>Várias de uma vez</h2>
    <p class="muted">Cole a lista, uma pessoa por linha: <b>Nome - e-mail</b> ou <b>Nome - e-mail - senha</b>. Sem senha na linha, o sistema cria uma fácil de decorar, que aparece só agora: entregue a cada pessoa e peça que troque em "Minha senha", no painel do THANOS. Quem já tem cadastro é pulado. Depois ajuste cidade, funções e permissões em <a href="#pessoas">Pessoas</a>.</p>
    <textarea id="lote_txt" rows="6" style="width:100%;font:inherit" placeholder="Maria da Silva - maria@exemplo.com"></textarea>
    <div class="nf"><label>Papel de todos${roleSel("lote_role", "assistente")}</label></div>
    <div><button class="btn pri" type="button" id="lote_ok">Cadastrar a lista</button></div>
    <div id="lote_res"></div>
  </section>`;
  ligaGrupos($("#n_perms"));
  $("#n_role").onchange = () => { $("#n_perms").innerHTML = permBoxes("n", CAT.defaults[$("#n_role").value], $("#n_role").value === "admin"); ligaGrupos($("#n_perms")); };
  $("#nf").onsubmit = async e => { e.preventDefault();
    try {
      const u = await api("/api/admin/users", { method: "POST", json: { name: $("#n_name").value, email: $("#n_email").value, role: $("#n_role").value,
        password: $("#n_pw").value, prazos_equipe: eqVal("n_eq"), perms: $("#n_role").value === "admin" ? null : readPerms($("#n_perms")) } });
      const cid = $("#n_cid") && $("#n_cid").value;
      if (cid) await api(`/painel/api/pessoas/${u.id}`, { method: "PATCH", json: { cidades: [cid] } }).catch(() => null);
      toast("Usuário cadastrado"); location.hash = "#pessoas";
    } catch (err) { toast(err.message); } };
  [...$("#lote_role").options].forEach(o => { if (o.value === "admin") o.remove(); });
  $("#lote_ok").onclick = async () => {
    try {
      const r = await api("/api/admin/users/lote", { method: "POST", json: { texto: $("#lote_txt").value, role: $("#lote_role").value } });
      const linhas = r.criados.map(x => `${x.nome}\t${x.email}\t${x.senha}`).join("\n");
      USERS = await api("/api/admin/users"); marcaAba();
      $("#lote_res").innerHTML = `<p><b>${r.criados.length} cadastrado(s).</b> Anote ou copie as senhas provisórias agora: elas não aparecem de novo.</p>
        ${r.criados.length ? `<table class="lote"><tr><th>Nome</th><th>E-mail (login)</th><th>Senha provisória</th></tr>${r.criados.map(x => `<tr><td>${esc(x.nome)}</td><td>${esc(x.email)}</td><td><code>${esc(x.senha)}</code></td></tr>`).join("")}</table>
        <button class="btn" type="button" id="lote_copiar">Copiar a tabela</button>` : ""}
        ${r.ignorados.length ? `<p class="muted">Pulados: ${r.ignorados.map(x => esc(x.linha) + " (" + esc(x.motivo) + ")").join("; ")}</p>` : ""}`;
      $("#lote_res").scrollIntoView({ block: "nearest" });
      const c = $("#lote_copiar"); if (c) c.onclick = () => navigator.clipboard.writeText("Nome\tE-mail\tSenha provisória\n" + linhas).then(() => toast("Copiado"), () => toast("Não consegui copiar; selecione a tabela"));
    } catch (err) { toast(err.message); }
  };
}

/* ---------- Acessos por joia: quadro pessoa × permissão ---------- */
let JOIA_SEL = null;
function acessos() {
  const gs = grupos(); if (!JOIA_SEL || !gs.includes(JOIA_SEL)) JOIA_SEL = gs[0];
  const ps = CAT.perms.filter(p => p.group === JOIA_SEL), us = USERS.filter(u => u.active && u.role !== "admin");
  $("#view").innerHTML = `<section class="card"><h2>Acessos por joia</h2>
    <p class="muted">Escolha a joia e marque, de uma vez, o que cada pessoa pode fazer nela. Linhas alteradas ficam destacadas até você clicar em <b>Salvar mudanças</b>. Administradores sempre podem tudo e não aparecem aqui.</p>
    <div class="jsel">${gs.map(g => `<button class="btn ${g === JOIA_SEL ? "on" : ""}" data-j="${esc(g)}"><span class="joias"><i class="on j-${joiaDoGrupo(g)}"></i></span>${esc(g.replace(/ \(joia .*\)/, ""))}</button>`).join("")}</div>
    <div class="mtab"><table><thead><tr><th>Pessoa</th>${ps.map(p => `<th class="c" title="${esc(p.help)}">${esc(p.label)}<br><input type="checkbox" data-col="${p.key}" aria-label="Marcar a coluna ${esc(p.label)}"></th>`).join("")}</tr></thead>
    <tbody>${us.map(u => `<tr data-u="${u.id}"><td><b>${esc(u.name)}</b><br><span class="muted">${esc(PAPEL[u.role])}${u.custom ? " · ajustado" : ""}</span></td>${ps.map(p => `<td class="c"><input type="checkbox" data-p="${p.key}" ${u.perms[p.key] ? "checked" : ""} aria-label="${esc(u.name)}: ${esc(p.label)}"></td>`).join("")}</tr>`).join("") || `<tr><td class="muted">Nenhuma pessoa ativa além do administrador.</td></tr>`}</tbody></table></div>
    <div class="acts"><button class="btn pri" id="m_salvar" disabled>Salvar mudanças</button><span class="muted" id="m_cont"></span></div></section>`;
  document.querySelectorAll("[data-j]").forEach(b => b.onclick = () => { JOIA_SEL = b.dataset.j; acessos(); });
  const mudou = () => { let n = 0;
    document.querySelectorAll("tr[data-u]").forEach(tr => { const u = USERS.find(x => x.id === tr.dataset.u);
      const m = [...tr.querySelectorAll("input[data-p]")].some(i => i.checked !== !!u.perms[i.dataset.p]); tr.classList.toggle("mud", m); n += m; });
    $("#m_salvar").disabled = !n; $("#m_cont").textContent = n ? `${n} ${n === 1 ? "pessoa alterada" : "pessoas alteradas"}` : ""; };
  document.querySelectorAll("tr[data-u] input").forEach(i => i.onchange = mudou);
  document.querySelectorAll("[data-col]").forEach(c => c.onchange = () => { document.querySelectorAll(`tr[data-u] input[data-p="${c.dataset.col}"]`).forEach(i => i.checked = c.checked); mudou(); });
  $("#m_salvar").onclick = async () => {
    const trs = [...document.querySelectorAll("tr.mud")];
    try {
      for (const tr of trs) { const u = USERS.find(x => x.id === tr.dataset.u);
        await api(`/api/admin/users/${u.id}`, { method: "PATCH", json: { perms: { ...u.perms, ...readPerms(tr) } } }); }
      toast(`Salvo para ${trs.length} ${trs.length === 1 ? "pessoa" : "pessoas"}`); await load();
    } catch (err) { toast(err.message); await load(); }
  };
}

/* ---------- Integrações ---------- */
function integracoes() {
  $("#view").innerHTML = `<div class="int">
  <section class="card" id="tramCard"><h2>Tramitação Inteligente</h2>
    <p class="muted">A ficha, o Processo Administrativo e o Meu Painel consultam o Tramitação pelo servidor (cliente por CPF, processos e análises). Conecte uma vez com o seu usuário do Tramitação; o servidor renova a conexão sozinho.</p>
    ${TRAM && TRAM.conectado
      ? `<p>✅ Conectado${TRAM.por ? " por " + esc(TRAM.por) : ""}${TRAM.desde ? " em " + esc(TRAM.desde) : ""}.</p><div class="acts"><a class="btn" href="/api/admin/tramitacao/conectar">Conectar de novo</a> <button class="btn" type="button" id="tramSair">Desconectar</button></div>`
      : `<p>Ainda não conectado.</p><div><a class="btn pri" href="/api/admin/tramitacao/conectar">Conectar Tramitação</a></div>`}
    <p class="muted">Quem pode buscar e gravar no Tramitação: veja em <a href="#acessos">Acessos por joia</a> (Atendimento e Processo Administrativo).</p>
  </section>
  <section class="card"><h2>E-mails do INSS (bbhinss)</h2>
    <p class="muted">A caixa que recebe os avisos do INSS (exigência, deferido, indeferido) é ligada no Meu Painel, aba <b>E-mails do INSS</b>, com a senha de app do Gmail. O aviso cai no caso certo pelo protocolo, cria a tarefa da exigência na agenda e, quando indeferido, manda o caso para a petição inicial.</p>
    <div><a class="btn pri" href="/painel/#inss">Abrir E-mails do INSS</a></div>
  </section>
  <section class="card"><h2>Como as joias conversam</h2>
    <p class="muted">Ficha nova (vermelha) aparece no Meu Painel para virar caso → Distribuição → Processo Administrativo (laranja) → indeferido vai para Petição inicial (azul) com a ficha já carregada → protocolo → prazos do processo (amarela) aparecem no caso → deferido vai para Prestação de contas no Complemento Positivo (verde).</p>
  </section></div>`;
  const ts = $("#tramSair"); if (ts) ts.onclick = async () => { try { await api("/api/admin/tramitacao/desconectar", { method: "POST" }); toast("Tramitação desconectado"); await load(); } catch (err) { toast(err.message); } };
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
    if (ME.role !== "admin") { $("#tabs").hidden = true; $("#view").innerHTML = `<div class="card"><h2>Somente o administrador</h2><p>Esta tela é restrita ao administrador do sistema.</p></div>`; return; }
    CAT = await api("/api/admin/permissions");
    const tq = new URLSearchParams(location.search).get("tram");
    if (tq) { history.replaceState(null, "", "/usuarios#integracoes"); }
    await load();
    if (tq) toast(tq === "ok" ? "Tramitação conectado" : tq);
  } catch (e) { if (e.message !== "login") $("#view").innerHTML = `<div class="card">${esc(e.message)}</div>`; }
})();
