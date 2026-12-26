"use strict";
/* THANOS – tela de entrada e painel de módulos (cada joia é um módulo) */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ANO = new Date().getFullYear();

/* Módulos na ordem das joias. Prontos: vermelho (Atendimento) e amarelo (Controle de Prazos). */
const MODS = [
  { k: "roxa", cor: "Roxa", c: "#a24dff", c2: "#d1a8ff", nome: "Meu Painel",
    desc: "Os casos que estão com você, o recado de quem passou, os pedidos de documento da sua cidade e o fluxo do escritório: Administrativo (INSS), petição inicial, correção e protocolo." },
  { k: "azul", cor: "Azul", c: "#2e8cff", c2: "#94c8ff", nome: "Petições Iniciais",
    desc: "Petição inicial em Word a partir da ficha de atendimento e dos documentos da pasta do cliente. Começa pelos benefícios por incapacidade (auxílio-doença, aposentadoria por incapacidade permanente e auxílio-acidente)." },
  { k: "vermelha", cor: "Vermelha", c: "#ff2442", c2: "#ff96a4", nome: "Atendimento",
    desc: "Ficha de atendimento do cliente, contrato, procuração e demais documentos do atendimento." },
  { k: "laranja", cor: "Laranja", c: "#ff8a1c", c2: "#ffc48d", nome: "Processo Administrativo",
    desc: "Requerimentos iniciais do INSS (Lana), exigências e prazos administrativos (Helena), ligados ao Tramitação Inteligente." },
  { k: "verde", cor: "Verde", c: "#22d36a", c2: "#93efb7", nome: "Financeiro",
    desc: "RPV Bancos: pedidos de levantamento das RPVs no Banco do Brasil e na Caixa e a prévia mensal da Contabilidade. Complemento Positivo: prestação de contas e honorários por cliente e processo." },
  { k: "amarela", cor: "Amarela", c: "#ffd21a", c2: "#ffe98c", nome: "Controle de Prazos",
    desc: "Prazos do eproc (JFSC, TRF4, TJSC) importados da planilha de intimações, divididos entre as equipes Alfa e Beta, com providência, embargos de declaração e produtividade." },
];

let gid = 0;
/* joia lapidada em SVG (desenho próprio) */
function gem(c, size = 72, delay = 0) {
  const id = "g" + (++gid);
  return `<svg class="gem" viewBox="-50 -50 100 100" width="${size}" height="${size}" aria-hidden="true">
  <defs>
    <radialGradient id="${id}b" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".22" stop-color="${c}"/><stop offset=".8" stop-color="${c}" stop-opacity=".95"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient>
    <radialGradient id="${id}g"><stop offset="0" stop-color="${c}" stop-opacity=".75"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>
    <linearGradient id="${id}r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2c9"/><stop offset=".45" stop-color="#e2b763"/><stop offset="1" stop-color="#8a6322"/></linearGradient>
  </defs>
  <circle r="48" fill="url(#${id}g)" class="pulse"${delay ? ` style="animation-delay:${delay}s"` : ""}/>
  <ellipse rx="27" ry="33" fill="none" stroke="url(#${id}r)" stroke-width="5"/>
  <ellipse rx="24" ry="30" fill="url(#${id}b)"/>
  <g fill="#fff" stroke="#fff" stroke-opacity=".25" stroke-width=".6">
    <polygon points="0,-30 -12,-14 0,-8 12,-14" fill-opacity=".28"/>
    <polygon points="-24,0 -12,-14 0,-8 -10,6" fill-opacity=".12"/>
    <polygon points="24,0 12,-14 0,-8 10,6" fill-opacity=".05"/>
    <polygon points="0,30 -10,6 0,-8 10,6" fill-opacity=".08"/>
    <polygon points="-24,0 -10,6 0,30 -16,22" fill-opacity=".02"/>
  </g>
  <ellipse cx="-8" cy="-16" rx="5" ry="3" fill="#fff" opacity=".8" transform="rotate(-30 -8 -16)"/>
</svg>`;
}

/* emblema da tela de entrada: anel dourado com as seis joias e a balança da justiça */
function emblem() {
  const R = 175, cx = 260, cy = 260;
  const pts = MODS.map((m, i) => { const a = (-90 + i * 60) * Math.PI / 180; return [cx + R * Math.cos(a), cy + R * Math.sin(a), m, a]; });
  const gems = pts.map(([x, y, m], i) => {
    return `<g><title>Joia ${m.cor} – ${m.nome}</title><g transform="translate(${x - 38} ${y - 38})">${gem(m.c, 76, i * 0.6)}</g></g>`;
  }).join("");
  const hex = pts.map(([x, y]) => `${x},${y}`).join(" ");
  const star = pts.map(([x, y], i) => { const [x2, y2] = pts[(i + 2) % 6]; return `M${x} ${y}L${x2} ${y2}`; }).join("");
  const ticks = Array.from({ length: 72 }, (_, i) => { const a = i * 5 * Math.PI / 180, r1 = 198, r2 = i % 6 ? 203 : 210;
    return `M${cx + r1 * Math.cos(a)} ${cy + r1 * Math.sin(a)}L${cx + r2 * Math.cos(a)} ${cy + r2 * Math.sin(a)}`; }).join("");
  return `<svg viewBox="0 0 520 520" role="img" aria-label="Emblema THANOS: seis joias em volta da balança da justiça">
  <defs>
    <linearGradient id="au" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2c9"/><stop offset=".4" stop-color="#e2b763"/><stop offset="1" stop-color="#8a6322"/></linearGradient>
    <radialGradient id="halo"><stop offset="0" stop-color="#e2b763" stop-opacity=".32"/><stop offset=".55" stop-color="#e2b763" stop-opacity=".07"/><stop offset="1" stop-color="#e2b763" stop-opacity="0"/></radialGradient>
    <radialGradient id="core" cx="50%" cy="40%"><stop offset="0" stop-color="#1d3470"/><stop offset="1" stop-color="#0a1532"/></radialGradient>
    <radialGradient id="sky" ><stop offset="0" stop-color="#4f86ff" stop-opacity=".22"/><stop offset="1" stop-color="#4f86ff" stop-opacity="0"/></radialGradient>
  </defs>
  <g class="float">
  <circle cx="260" cy="260" r="258" fill="url(#halo)" class="breath"/>
  <g class="spin" fill="none" stroke="#e2b763" stroke-opacity=".42">
    <circle cx="260" cy="260" r="240" stroke-width="1"/>
    <circle cx="260" cy="260" r="228" stroke-width=".6" stroke-dasharray="2 6"/>
    <polygon points="260,12 508,260 260,508 12,260" stroke-width=".8"/>
    <polygon points="85,85 435,85 435,435 85,435" stroke-width=".5" stroke-opacity=".35"/>
  </g>
  <g class="spin2" fill="none" stroke="#e2b763" stroke-opacity=".5" stroke-width="1"><path d="${ticks}"/></g>
  <circle cx="260" cy="260" r="${R}" fill="url(#sky)"/>
  <path d="${star}" fill="none" stroke="#e2b763" stroke-opacity=".22" stroke-width="1"/>
  <polygon points="${hex}" fill="none" stroke="url(#au)" stroke-width="1.6" stroke-opacity=".6"/>
  <circle cx="260" cy="260" r="${R}" fill="none" stroke="url(#au)" stroke-width="6"/>
  <circle cx="260" cy="260" r="${R - 10}" fill="none" stroke="#e2b763" stroke-opacity=".38" stroke-width="1"/>
  <circle cx="260" cy="260" r="96" fill="#e2b763" opacity=".12" class="breath"/>
  <circle cx="260" cy="260" r="92" fill="url(#core)" stroke="url(#au)" stroke-width="5"/>
  <circle cx="260" cy="260" r="82" fill="none" stroke="#e2b763" stroke-opacity=".35"/>
  <g fill="none" stroke="url(#au)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M260 205v105M232 318h56M244 310h32"/>
    <path d="M214 228h92"/>
    <circle cx="260" cy="203" r="6" fill="url(#au)"/>
    <path d="M222 230l-20 40M222 230l20 40M298 230l-20 40M298 230l20 40" stroke-width="3"/>
    <path d="M196 270q26 22 52 0z M272 270q26 22 52 0z" fill="url(#au)" stroke-width="2"/>
  </g>
  ${gems}
  </g>
</svg>`;
}

const ICON_USER = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>`;
const ICON_EYE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
const ICON_EYE_OFF = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 4.4-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>`;
const ICON_ARROW = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`;
const ICON_SHIELD = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>`;
const ICON_STAR4 = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 0l2.6 9.4L24 12l-9.4 2.6L12 24l-2.6-9.4L0 12l9.4-2.6z"/></svg>`;
const ICON_LOCK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.3" fill="currentColor"/></svg>`;

/* ---------------- entrada ---------------- */
function nextUrl() { const n = new URLSearchParams(location.search).get("next"); return n && /^\/[a-z]/i.test(n) && !n.startsWith("//") ? n : null; }

function showLogin(msg, info) {
  document.title = "THANOS – Entrar";
  const first = !showLogin.drawn; showLogin.drawn = true;
  const r = n => first ? ` rise d${n}` : "";
  $("#app").innerHTML = `<main class="login">
  <div class="lcol">
    <div class="brand${r(1)}">
      <h1 class="logo gold">THANOS</h1>
      <div class="orn">${ICON_STAR4}</div>
      <p class="motto">Gestão jurídica em suas mãos</p>
    </div>
    <form class="box${r(2)}" id="loginF" autocomplete="on" novalidate>
      <h2>Acesse sua conta<small>Entre com seu usuário do escritório</small></h2>
      ${msg ? `<div class="msg" role="alert">${esc(msg)}</div>` : ""}
      ${info ? `<div class="msg info" role="status">${esc(info)}</div>` : ""}
      <label class="lab"><span>Usuário</span><span class="fld">${ICON_USER}
        <input type="text" id="lEmail" name="username" placeholder="seu e-mail" autocomplete="username" autocapitalize="none" spellcheck="false" required></span></label>
      <label class="lab"><span>Senha</span><span class="fld">${ICON_LOCK}
        <input type="password" id="lPw" name="password" placeholder="sua senha" autocomplete="current-password" required>
        <button type="button" class="eye" id="eye" aria-label="Mostrar a senha" aria-pressed="false">${ICON_EYE}</button></span></label>
      <div class="row"><span class="caps" id="caps" role="status">Caps Lock ligado</span><button type="button" class="forgot" id="forgot">Esqueceu a senha?</button></div>
      <button class="enter" id="enter"><span>ENTRAR</span>${ICON_ARROW}</button>
      <p class="safe">${ICON_SHIELD}Acesso restrito ao escritório</p>
    </form>
    <div class="foot${r(3)}"><small>© ${ANO} THANOS Sistemas Jurídicos · Buss &amp; Hackbarth Advogados</small></div>
  </div>
  <div class="emblem${r(4)}">${emblem()}</div>
</main>`;
  const u = $("#lEmail"); if (showLogin.last) u.value = showLogin.last;
  (u.value ? $("#lPw") : u).focus();
  const pw = $("#lPw"), eye = $("#eye");
  eye.onclick = () => { const show = pw.type === "password"; pw.type = show ? "text" : "password";
    eye.innerHTML = show ? ICON_EYE_OFF : ICON_EYE; eye.setAttribute("aria-pressed", show); eye.setAttribute("aria-label", show ? "Esconder a senha" : "Mostrar a senha"); pw.focus(); };
  const caps = e => { if (e.getModifierState) $("#caps").classList.toggle("on", e.getModifierState("CapsLock")); };
  pw.addEventListener("keydown", caps); pw.addEventListener("keyup", caps);
  $("#forgot").onclick = () => { showLogin.last = u.value; showLogin(null, "Para trocar a senha, fale com o administrador do sistema no escritório."); };
  $("#loginF").onsubmit = async e => {
    e.preventDefault();
    const email = u.value.trim(), password = $("#lPw").value;
    showLogin.last = email;
    if (!email || !password) return showLogin("Informe usuário e senha.");
    $("#enter").disabled = true; $("#enter").innerHTML = "<span>ENTRANDO…</span>";
    try {
      const r = await fetch("/api/login", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
      if (!r.ok) { let d = ""; try { d = (await r.json()).detail || ""; } catch (_) {}
        return showLogin(r.status === 401 ? "Usuário ou senha inválidos." : r.status === 429 ? d : "Não foi possível entrar agora. Tente de novo."); }
      const n = nextUrl(); if (n) { location.href = n; return; }
      await boot();
    } catch (_) { showLogin("Sem conexão com o servidor."); }
  };
}

/* ---------------- painel ---------------- */
let CSRF = "";
async function boot() {
  let m;
  try { const r = await fetch("/api/me", { credentials: "same-origin" }); if (!r.ok) throw 0; m = await r.json(); }
  catch (_) { return showLogin(); }
  const n = nextUrl(); if (n) { location.href = n; return; }
  history.replaceState(null, "", "/");
  CSRF = m.csrf; const U = m.user, P = U.perms || {};
  document.title = "THANOS – Painel";
  const card = x => {
    const ATIVOS = {
      vermelha: [P.fichas_ver && `<a class="btn" href="/ficha/">Fichas de atendimento</a>`],
      amarela: [P.prazos && `<a class="btn" href="/prazos/">Abrir os prazos</a>`],
      verde: [P.financeiro && `<a class="btn" href="/financeiro/">RPV Bancos</a>`, P.financeiro_complemento && `<a class="btn" href="/financeiro/complemento/">Complemento Positivo</a>`],
      azul: [P.peticoes && `<a class="btn" href="/peticoes/">Nova petição inicial</a>`],
      laranja: [P.administrativo && `<a class="btn" href="/administrativo/">Abrir o Processo Administrativo</a>`],
      roxa: [P.painel && `<a class="btn" href="/painel/">Abrir o Meu Painel</a>`],
    };
    if (!ATIVOS[x.k]) return `<article class="mod off" style="--c:${x.c};--c2:${x.c2}">${gem(x.c)}<div>
      <span class="tag">Joia ${x.cor}</span><h2>${x.nome || "Módulo " + x.cor.toLowerCase()}</h2><p>${x.desc || "Reservado para um próximo módulo do THANOS."}</p><span class="soon">Em breve</span></div></article>`;
    const acts = ATIVOS[x.k].filter(Boolean);
    return `<article class="mod on" style="--c:${x.c};--c2:${x.c2}">${gem(x.c)}<div>
      <span class="tag">Joia ${x.cor}</span><h2>${x.nome}</h2><p>${x.desc}</p>
      <div class="acts">${acts.join("") || `<span class="soon">Seu usuário ainda não tem acesso. Peça ao administrador.</span>`}</div></div></article>`;
  };
  $("#app").innerHTML = `<header class="top"><span class="logo gold">THANOS</span>
    <div class="who">${U.role === "admin" ? `<a class="btn" href="/usuarios">Usuários</a>` : ""}<span>${esc(U.name)}</span><button class="btn" id="minhaSenha">Minha senha</button><button class="btn" id="sair">Sair</button></div></header>
  <main class="wrap"><p class="hello">Olá, ${esc(String(U.name || "").split(" ")[0])}.</p><p class="sub">Escolha um módulo. Cada joia é uma parte do sistema.</p>
  <div class="grid">${MODS.map(card).join("")}</div>
  <div class="foot" style="margin-top:40px"><small>© ${ANO} THANOS Sistemas Jurídicos · Buss &amp; Hackbarth Advogados</small></div></main>`;
  $("#minhaSenha").onclick = () => {
    const ov = document.createElement("div");
    ov.style.cssText = "position:fixed;inset:0;background:rgba(3,8,24,.75);display:flex;align-items:center;justify-content:center;z-index:50;padding:16px";
    ov.innerHTML = `<form class="mod on" style="max-width:420px;width:100%;display:block;padding:22px">
      <h2 style="margin-top:0">Trocar minha senha</h2>
      <label style="display:block;margin:8px 0 4px">Senha atual</label><input id="ms_atual" type="password" autocomplete="current-password" required style="width:100%;padding:8px">
      <label style="display:block;margin:10px 0 4px">Nova senha (10 ou mais, com letras e números)</label><input id="ms_nova" type="password" autocomplete="new-password" required minlength="10" style="width:100%;padding:8px">
      <label style="display:block;margin:10px 0 4px">Repita a nova senha</label><input id="ms_nova2" type="password" autocomplete="new-password" required style="width:100%;padding:8px">
      <p id="ms_msg" style="min-height:1.2em;color:#ff96a4"></p>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" id="ms_cancelar">Cancelar</button><button class="btn">Trocar</button></div></form>`;
    document.body.appendChild(ov);
    $("#ms_atual").focus();
    $("#ms_cancelar").onclick = () => ov.remove();
    ov.querySelector("form").onsubmit = async e => {
      e.preventDefault();
      if ($("#ms_nova").value !== $("#ms_nova2").value) { $("#ms_msg").textContent = "As duas senhas novas não são iguais."; return; }
      const r = await fetch("/api/minha-senha", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-CSRF-Token": CSRF },
        body: JSON.stringify({ atual: $("#ms_atual").value, nova: $("#ms_nova").value }) }).catch(() => null);
      if (r && r.ok) { ov.querySelector("form").innerHTML = `<h2 style="margin-top:0">Senha trocada</h2><p>Use a nova senha na próxima entrada.</p><div style="text-align:right"><button type="button" class="btn" id="ms_ok">Ok</button></div>`; $("#ms_ok").onclick = () => ov.remove(); }
      else { const j = r ? await r.json().catch(() => ({})) : {}; $("#ms_msg").textContent = j.detail || "Não consegui trocar a senha."; }
    };
  };
  $("#sair").onclick = async () => {
    await fetch("/api/logout", { method: "POST", credentials: "same-origin", headers: { "X-CSRF-Token": CSRF } }).catch(() => {});
    showLogin.last = ""; showLogin();
  };
}

/* ---------------- céu estrelado ---------------- */
(function stars() {
  const cv = $("#stars"), cx = cv.getContext("2d"); let S = [], M = null;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function size() {
    const d = devicePixelRatio || 1; cv.width = innerWidth * d; cv.height = innerHeight * d; cx.setTransform(d, 0, 0, d, 0, 0);
    const n = Math.round(innerWidth * innerHeight / 2600);
    S = Array.from({ length: n }, () => ({ x: Math.random() * innerWidth, y: Math.random() * innerHeight, r: Math.random() ** 3 * 1.6 + .25,
      a: Math.random() * .7 + .2, t: Math.random() * 6.28, w: Math.random() * .02 + .004, g: Math.random() < .12 }));
    if (still || !size.on) { size.on = true; draw(); }
  }
  function draw() {
    cx.clearRect(0, 0, innerWidth, innerHeight);
    for (const s of S) {
      const a = still ? s.a : s.a * (.6 + .4 * Math.sin(s.t += s.w));
      cx.globalAlpha = a; cx.fillStyle = s.g ? "#f3d798" : "#dfe8ff";
      cx.beginPath(); cx.arc(s.x, s.y, s.r, 0, 6.283); cx.fill();
    }
    if (!still) {
      /* estrela cadente de vez em quando */
      if (!M && Math.random() < .0035) M = { x: Math.random() * innerWidth * .8, y: Math.random() * innerHeight * .4, v: 9 + Math.random() * 5, l: 0 };
      if (M) {
        M.l++; M.x += M.v; M.y += M.v * .42; const k = 1 - M.l / 70;
        const g = cx.createLinearGradient(M.x, M.y, M.x - 120, M.y - 50);
        g.addColorStop(0, `rgba(255,240,210,${.85 * k})`); g.addColorStop(1, "rgba(255,240,210,0)");
        cx.globalAlpha = 1; cx.strokeStyle = g; cx.lineWidth = 1.4; cx.beginPath(); cx.moveTo(M.x, M.y); cx.lineTo(M.x - 120, M.y - 50); cx.stroke();
        if (k <= 0) M = null;
      }
      requestAnimationFrame(draw);
    }
  }
  addEventListener("resize", () => { clearTimeout(size.t); size.t = setTimeout(size, 150); });
  size();
})();

boot();
