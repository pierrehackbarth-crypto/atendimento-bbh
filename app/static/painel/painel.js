"use strict";
/* THANOS – módulo ROXO (Meu Painel): casos de cada pessoa, fluxo entre etapas, pedidos de documento por cidade
   e leitura dos e-mails de status do INSS. Servidor: app/painel_api.py */
(function () {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let CSRF = "", S = null, ABA = "minhas", FILTRO = { pessoa: "", q: "" }, REV = 0;

  /* ---------------- servidor (a demonstração troca por window.PAINEL_API) ---------------- */
  async function api(metodo, url, corpo) {
    if (window.PAINEL_API) return window.PAINEL_API(metodo, url, corpo);
    const o = { method: metodo, credentials: "same-origin", headers: {} };
    if (metodo !== "GET") o.headers["X-CSRF-Token"] = CSRF;
    if (corpo !== undefined) { o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(corpo); }
    const r = await fetch("/painel/api" + url, o);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.detail || ("Erro " + r.status));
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
  const primeiro = id => nome(id).split(" ")[0];
  const etapa = k => S.etapas.find(e => e.k === k) || { nome: k, status: [] };
  const hoje = () => new Date().toISOString().slice(0, 10);
  const dataBR = d => d ? d.slice(0, 10).split("-").reverse().join("/") : "";
  const quando = t => { if (!t) return ""; const d = new Date(t); return d.toLocaleDateString("pt-BR") + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); };
  const meus = () => S.casos.filter(c => c.resp === S.eu.id && c.etapa !== "encerrado");
  const aDistribuir = () => S.casos.filter(c => !c.resp && c.etapa !== "encerrado");
  const filaCidade = () => S.pedidos.filter(p => p.status === "pendente" && S.eu.cidades.includes(p.cidade));
  const meusPedidos = () => S.pedidos.filter(p => p.criadoPor === S.eu.id);
  const pedidosDoCaso = id => S.pedidos.filter(p => p.caso === id);
  const vencido = c => c.prazo && c.prazo < hoje();
  const pertoDoPrazo = c => c.prazo && !vencido(c) && (new Date(c.prazo) - new Date(hoje())) / 864e5 <= 5;
  function proxima(c) {
    const r = S.proxima.find(x => x.etapa === c.etapa && x.status === c.status) || S.proxima.find(x => x.etapa === c.etapa && x.status === null);
    return r ? r.para : "";
  }
  const CORES = {
    "A fazer": ["#334155", "#e2e8f0"], "Faltam documentos": ["#b45309", "#fef3c7"], "Aguardando data": ["#0369a1", "#e0f2fe"],
    "Pronto para protocolo": ["#0f766e", "#ccfbf1"], "Protocolado – em análise": ["#1d4ed8", "#dbeafe"], "Com exigência": ["#c2410c", "#ffedd5"],
    "Concluído – ver resultado": ["#6d28d9", "#ede9fe"], "Concluído – deferido": ["#15803d", "#dcfce7"], "Concluído – indeferido": ["#b91c1c", "#fee2e2"],
    "Acompanhar implantação": ["#15803d", "#dcfce7"], "Pendente": ["#334155", "#e2e8f0"], "Concluída": ["#15803d", "#dcfce7"],
    "Pronto para protocolo ": ["#0f766e", "#ccfbf1"], "Protocolado": ["#15803d", "#dcfce7"], "Encerrado": ["#475569", "#f1f5f9"], "A distribuir": ["#b45309", "#fef3c7"],
  };
  const cor = st => CORES[st] || ["#5b21b6", "#ede9fe"];
  const stVar = st => `--st:${cor(st)[0]};--sb:${cor(st)[1]}`;
  const chip = st => `<span class="st" style="${stVar(st)}">${esc(st)}</span>`;
  const ini = id => { const p = nome(id).split(" ").filter(w => /^[A-Za-zÀ-ú]/.test(w)); return esc(((p[0] || "?")[0] + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase()); };
  const pessoa = id => id ? `<span class="pes"><span class="av">${ini(id)}</span>${esc(primeiro(id))}</span>` : `<span class="tag aviso">a distribuir</span>`;
  function corStatus(st) {
    if (/exig|falta/i.test(st)) return "aviso";
    if (/deferido$|conclu|pronto|protocolado$|encerrado/i.test(st) && !/indeferido/i.test(st)) return "ok";
    if (/indeferido/i.test(st)) return "erro";
    return "";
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
    if (!window.PAINEL_API) setInterval(async () => {   // atualiza sozinho quando alguém mexe
      if (!$("#modal").hidden) return;
      try { const r = await api("GET", "/rev"); if (r.rev !== REV) await carregar(); } catch (_) { /* sem rede: tenta de novo */ }
    }, 20000);
  }

  /* ---------------- tela ---------------- */
  function cartao(c) {
    const pend = pedidosDoCaso(c.id).filter(p => p.status === "pendente").length;
    const e = etapa(c.etapa), novo = c.novidade && c.resp === S.eu.id;
    const rec = c.recado && c.recado.txt ? `<div class="rec ${c.recado.inss ? "inss" : ""}">${c.recado.inss ? "" : `<b>${esc(primeiro(c.recado.u))}:</b> `}${esc(c.recado.txt)}</div>` : "";
    return `<div class="caso ${novo ? "novo" : ""}" style="${stVar(c.status)}" data-caso="${esc(c.id)}" tabindex="0">
      ${novo ? `<span class="bolinha">novo</span>` : ""}
      <div class="nm">${esc(c.cliente)}</div>
      <div class="meta">${esc([c.servico, c.cidade, e.nome].filter(Boolean).join(" · "))}</div>
      <div class="row" style="justify-content:space-between">${chip(c.status)}${pessoa(c.resp)}</div>
      <div>${pend ? `<span class="tag aviso">${pend} pedido${pend > 1 ? "s" : ""} de documento</span>` : ""}
        ${c.prazo ? `<span class="tag ${vencido(c) ? "erro" : pertoDoPrazo(c) ? "aviso" : ""}">prazo ${dataBR(c.prazo)}</span>` : ""}
        ${c.aguardar ? `<span class="tag">aguardar ${dataBR(c.aguardar)}</span>` : ""}
        ${c.protocoloEm ? `<span class="tag">protocolado ${dataBR(c.protocoloEm)}</span>` : ""}</div>
      ${c.faltantes ? `<div class="falta">Falta: ${esc(c.faltantes)}</div>` : ""}
      ${rec}</div>`;
  }
  const lista = (cs, vazio) => cs.length ? `<div class="lst">${cs.map(cartao).join("")}</div>` : `<div class="vazio">${vazio}</div>`;

  function desenhar() {
    const g = S.eu.gestor;
    const m = meus(), fila = filaCidade(), dist = aDistribuir();
    const novos = m.filter(c => c.novidade).length;
    const atencao = S.casos.filter(c => c.etapa !== "encerrado" && (g || c.resp === S.eu.id) && (vencido(c) || pertoDoPrazo(c))).length;
    const respondidos = meusPedidos().filter(p => p.status === "atendido" && !p.visto).length;
    const abas = [["minhas", "Minhas tarefas", m.length], ["pedidos", "Pedidos de documento", fila.length + respondidos]];
    if (g) abas.push(["lista", "Planilha geral", 0], ["quadro", "Quadro por etapa", dist.length]);
    abas.push(["inss", "E-mails do INSS", (S.inssSemCaso || []).length]);
    if (g || S.eu.admin) abas.push(["config", "Configurar", 0]);
    if (!abas.find(a => a[0] === ABA)) ABA = "minhas";
    const em = S.email || {};
    $("#app").innerHTML = `<section class="hero"><div class="in">
      <h1>Olá, ${esc(S.eu.nome.split(" ")[0])}.</h1>
      <div class="sub">${S.eu.cidades.length ? "Sua cidade: " + esc(S.eu.cidades.join(", ")) : "Você ainda não está em nenhuma cidade (a gestão define em Configurar)."}${g ? " · Você é da gestão do fluxo." : ""}</div>
      <div class="acoes">
        ${g ? `<button class="btn primary" id="start">＋ Novo caso</button><button class="btn" id="importar">Importar planilha de controle</button>` : ""}
        <button class="btn" id="irInss">Ler e-mail do INSS</button>
        ${em.vinculada ? `<button class="btn" id="emailBuscar2">Buscar e-mails da caixa ${esc(em.usuario)}</button>` : ""}
      </div>
      <div class="cont">
        <button data-ir="minhas"><b>${m.length}</b><span>casos com você</span></button>
        <button data-ir="minhas" class="${novos ? "alerta" : ""}"><b>${novos}</b><span>novidades para você</span></button>
        <button data-ir="pedidos"><b>${fila.length}</b><span>pedidos de documento da sua cidade</span></button>
        <button data-ir="${g ? "lista" : "minhas"}" class="${atencao ? "alerta" : ""}"><b>${atencao}</b><span>prazos vencidos ou em até 5 dias</span></button>
        ${g ? `<button data-ir="quadro" class="${dist.length ? "alerta" : ""}"><b>${dist.length}</b><span>a distribuir</span></button>` : ""}
      </div></div></section>
      <main class="wrap"><nav class="abas">${abas.map(([k, t, n]) => `<button data-aba="${k}" class="${ABA === k ? "on" : ""}">${t}${n ? `<span class="n">${n}</span>` : ""}</button>`).join("")}</nav>
      <section id="conteudo"></section></main>`;
    const C = $("#conteudo");
    if (ABA === "minhas") C.innerHTML = telaMinhas();
    else if (ABA === "pedidos") C.innerHTML = telaPedidos();
    else if (ABA === "lista") C.innerHTML = telaLista();
    else if (ABA === "quadro") C.innerHTML = telaQuadro();
    else if (ABA === "inss") C.innerHTML = telaInss();
    else if (ABA === "config") C.innerHTML = telaConfig();
    ligar();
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
        <select id="lPes"><option value="">Todas as pessoas</option><option value="-" ${LST.pessoa === "-" ? "selected" : ""}>A distribuir</option>${S.pessoas.map(p => `<option value="${esc(p.id)}" ${LST.pessoa === p.id ? "selected" : ""}>${esc(p.nome)}</option>`).join("")}</select>
        <input type="search" id="lBusca" placeholder="Buscar cliente, espécie, documento…" value="${esc(LST.q)}"></div>
      <div class="chips"><button data-lst="" class="${!LST.st ? "on" : ""}" style="--st:#2e1065;--sb:#ede9fe">Todos<b>${base.length}</b></button>
        ${sts.filter(st => cont(st)).map(st => `<button data-lst="${esc(st)}" class="${LST.st === st ? "on" : ""}" style="${stVar(st)}">${esc(st)}<b>${cont(st)}</b></button>`).join("")}</div>
      ${cs.length ? `<div class="tabela"><table><thead><tr><th>Cliente</th><th>Espécie</th><th>Status</th><th>Com quem</th><th>Protocolo</th><th>Documentos faltantes</th><th>Prazo / aguardar</th></tr></thead><tbody>
        ${cs.slice(0, 600).map(c => `<tr class="lin" data-caso="${esc(c.id)}"><td><span class="cli">${esc(c.cliente)}</span>${c.cidade ? `<br><span class="muted">${esc(c.cidade)}</span>` : ""}</td>
          <td>${esc(c.servico)}</td>
          <td><select class="stSel" data-id="${esc(c.id)}" style="${stVar(c.status)}">${etapa(c.etapa).status.map(x => `<option ${x === c.status ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></td>
          <td>${pessoa(c.resp)}</td><td>${c.protocoloEm ? dataBR(c.protocoloEm) : ""}${(c.inss || {}).protocolo ? `<br><span class="muted">${esc(c.inss.protocolo)}</span>` : ""}</td>
          <td>${esc(c.faltantes || "")}</td><td>${c.prazo ? `<span class="tag ${vencido(c) ? "erro" : pertoDoPrazo(c) ? "aviso" : ""}">${dataBR(c.prazo)}</span>` : ""}${c.aguardar ? `<span class="tag">${dataBR(c.aguardar)}</span>` : ""}</td></tr>`).join("")}
        </tbody></table></div>${cs.length > 600 ? `<p class="muted">Mostrando 600 de ${cs.length}. Use a busca.</p>` : ""}`
        : `<div class="vazio">Nenhum caso com esse filtro.${S.casos.length ? "" : " Comece por <b>Importar planilha de controle</b> ou <b>＋ Novo caso</b>."}</div>`}`;
  }

  function telaMinhas() {
    const m = meus();
    const porEtapa = S.etapas.filter(e => m.some(c => c.etapa === e.k));
    let h = m.length ? porEtapa.map(e => `<div class="grupo"><h2>${esc(e.nome)} <span class="qt">${m.filter(c => c.etapa === e.k).length}</span></h2>${lista(m.filter(c => c.etapa === e.k).sort(ordem), "")}</div>`).join("")
      : `<div class="vazio">Nenhum caso com você agora. Quando alguém encaminhar um caso para você, ele aparece aqui.</div>`;
    if (S.eu.gestor) {
      const d = aDistribuir();
      if (d.length) h = `<div class="grupo"><h2>A distribuir (você escolhe quem faz)</h2>${lista(d.sort(ordem), "")}</div>` + h;
    }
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
      <div class="row">${bts}${caso ? ` <button class="btn sm" data-caso="${esc(caso.id)}">Abrir caso</button>` : ""}</div></div>`;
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

  function telaQuadro() {
    const q = FILTRO.q.toLowerCase();
    const cs = S.casos.filter(c => (!FILTRO.pessoa || (FILTRO.pessoa === "-" ? !c.resp : c.resp === FILTRO.pessoa))
      && (!q || [c.cliente, c.cpf, c.servico, c.cidade, c.processo, (c.inss || {}).protocolo].join(" ").toLowerCase().includes(q)));
    const cols = S.etapas.map(e => {
      const x = cs.filter(c => c.etapa === e.k).sort(ordem);
      return `<div class="coluna"><h3><span>${esc(e.nome)}</span><span>${x.length}</span></h3>${x.slice(0, e.k === "encerrado" ? 30 : 500).map(cartao).join("")}</div>`;
    }).join("");
    return `<div class="filtro"><select id="fPessoa"><option value="">Todas as pessoas</option><option value="-" ${FILTRO.pessoa === "-" ? "selected" : ""}>A distribuir</option>
        ${S.pessoas.map(p => `<option value="${esc(p.id)}" ${FILTRO.pessoa === p.id ? "selected" : ""}>${esc(p.nome)}</option>`).join("")}</select>
        <input type="search" id="fBusca" placeholder="Buscar cliente, CPF, protocolo…" value="${esc(FILTRO.q)}"></div>
      <div class="quadro">${cols}</div>`;
  }

  function telaInss() {
    const sem = S.inssSemCaso || [];
    const e = S.email;
    return `<div class="grupo"><h2>Colar e-mail do INSS</h2>
        <p class="muted">Cole aqui um ou vários e-mails "o status do seu requerimento foi alterado". O sistema acha o caso pelo número do protocolo e atualiza o status. Exigência abre prazo de 30 dias.</p>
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
      <div class="grupo"><h2>Gestão do fluxo</h2><div class="cid"><div class="muted">Quem dá o Start nos casos, distribui as tarefas e vê o quadro geral.</div>
        <div class="pess">${S.pessoas.map(p => `<label><input type="checkbox" class="cGest" value="${esc(p.id)}" ${cfg.gestores.includes(p.id) ? "checked" : ""}> ${esc(p.nome)}</label>`).join("")}</div></div></div>
      <div class="grupo"><h2>Cidades</h2><div class="muted" style="margin-bottom:8px">Os pedidos de documento vão para a fila da cidade; qualquer pessoa marcada nela pode assumir.</div>
        <div id="cidades">${cfg.cidades.map((c, i) => cidadeHTML(c, i)).join("")}</div>
        <div class="row"><input type="text" id="novaCidade" placeholder="Nova cidade" style="max-width:260px"><button class="btn" id="addCidade">Adicionar cidade</button></div></div>
      <div class="acts" style="justify-content:flex-start"><button class="btn primary" id="salvarCfg">Salvar</button></div>
      ${S.eu.admin ? `<div class="grupo sec"><h2>Caixa de e-mail do INSS</h2><button class="btn" id="emailCfg">${S.email && S.email.vinculada ? "Alterar a caixa vinculada (" + esc(S.email.usuario) + ")" : "Vincular caixa de e-mail"}</button></div>` : ""}`;
  }
  const cidadeHTML = (c, i) => `<div class="cid" data-cidade="${i}"><div class="row" style="justify-content:space-between"><b class="cNome">${esc(c.nome)}</b><button class="btn sm perigo" data-tirar-cidade="${i}">Remover</button></div>
    <div class="pess">${S.pessoas.map(p => `<label><input type="checkbox" class="cPess" value="${esc(p.id)}" ${c.usuarios.includes(p.id) ? "checked" : ""}> ${esc(p.nome)}</label>`).join("")}</div></div>`;

  /* ---------------- eventos ---------------- */
  function ligar() {
    document.querySelectorAll("[data-aba]").forEach(b => b.onclick = () => { ABA = b.dataset.aba; desenhar(); });
    document.querySelectorAll("[data-ir]").forEach(b => b.onclick = () => { ABA = b.dataset.ir; desenhar(); });
    document.querySelectorAll(".caso[data-caso],button[data-caso],tr[data-caso]").forEach(el => {
      el.onclick = () => abrirCaso(el.dataset.caso);
      el.onkeydown = e => { if (e.key === "Enter") abrirCaso(el.dataset.caso); };
    });
    const st = $("#start"); if (st) st.onclick = () => formStart();
    const im = $("#importar"); if (im) im.onclick = formImportar;
    $("#irInss").onclick = () => { ABA = "inss"; desenhar(); const t = $("#inssTexto"); if (t) t.focus(); };
    const eb2 = $("#emailBuscar2"); if (eb2) eb2.onclick = buscarCaixa;
    document.querySelectorAll("[data-lst]").forEach(b => b.onclick = () => { LST.st = b.dataset.lst; desenhar(); });
    const le = $("#lEt"); if (le) le.onchange = () => { LST.etapa = le.value; LST.st = ""; desenhar(); };
    const lp = $("#lPes"); if (lp) lp.onchange = () => { LST.pessoa = lp.value; desenhar(); };
    const lb = $("#lBusca"); if (lb) lb.oninput = () => { LST.q = lb.value; clearTimeout(lb.h); lb.h = setTimeout(() => { desenhar(); const n = $("#lBusca"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 300); };
    document.querySelectorAll(".stSel").forEach(sel => { sel.onclick = e => e.stopPropagation(); sel.onchange = () => acao(() => api("PATCH", "/casos/" + sel.dataset.id, { status: sel.value }), "Status atualizado"); });
    document.querySelectorAll("[data-ped]").forEach(b => b.onclick = () => mexerPedido(b.dataset.ped, b.dataset.pa));
    const fp = $("#fPessoa"); if (fp) fp.onchange = () => { FILTRO.pessoa = fp.value; desenhar(); };
    const fb = $("#fBusca"); if (fb) fb.oninput = () => { FILTRO.q = fb.value; clearTimeout(fb.h); fb.h = setTimeout(() => { desenhar(); const n = $("#fBusca"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 300); };
    const il = $("#inssLer"); if (il) il.onclick = lerInss;
    const eb = $("#emailBuscar"); if (eb) eb.onclick = buscarCaixa;
    const ec = $("#emailCfg"); if (ec) ec.onclick = formEmail;
    document.querySelectorAll("[data-ligar]").forEach(b => b.onclick = () => ligarInss(b.dataset.ligar));
    document.querySelectorAll("[data-descartar]").forEach(b => b.onclick = () => confirmar("Descartar este e-mail do INSS?", () => acao(() => api("POST", "/inss/ligar", { id: b.dataset.descartar, descartar: true }), "Descartado")));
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
    const sc = $("#salvarCfg"); if (sc) sc.onclick = () => {
      const cidades = [...document.querySelectorAll(".cid[data-cidade]")].map(d => ({ nome: d.querySelector(".cNome").textContent, usuarios: [...d.querySelectorAll(".cPess:checked")].map(x => x.value) }));
      const gestores = [...document.querySelectorAll(".cGest:checked")].map(x => x.value);
      acao(() => api("PUT", "/config", { cidades, gestores }), "Configuração salva");
    };
  }
  async function buscarCaixa(ev) {
    const b = ev && ev.currentTarget; if (b) { b.disabled = true; b.textContent = "Buscando…"; }
    try { const r = await acao(() => api("POST", "/email/buscar")); toast(`${r.mensagens} e-mail(s) novo(s) · ${r.atualizados.length} caso(s) atualizado(s) · ${r.semCaso.length} sem caso`); } catch (_) { /* já avisou */ }
  }
  function ligarTirarCidade() { document.querySelectorAll("[data-tirar-cidade]").forEach(b => b.onclick = () => b.closest(".cid").remove()); }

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
      <div class="g2"><div><label class="f">Cliente *</label><input type="text" id="sCli"></div><div><label class="f">CPF</label><input type="text" id="sCpf"></div></div>
      <div class="g3"><div><label class="f">Cidade do cliente</label><select id="sCid">${optCidades("")}</select></div>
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
          etapa: $("#sEt").value, resp: $("#sResp").value || null, recado: $("#sRec").value, obs: $("#sObs").value, faltantes: $("#sFalt").value, aguardar: $("#sAg").value };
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
    else if (h.a === "encaminhar") t = `encaminhou: ${esc(etapa(h.etapaDe).nome)} → ${esc(etapa(h.etapaPara).nome)}${h.para ? " para " + esc(primeiro(h.para)) : " (a distribuir)"}`;
    else if (h.a === "atribuir") t = h.para ? `passou para ${esc(primeiro(h.para))}` : "deixou a distribuir";
    else if (h.a === "importado") t = `importou da planilha de controle${h.para ? " para " + esc(primeiro(h.para)) : ""}`;
    else if (h.a === "status") t = `status: ${esc(h.de)} → ${esc(h.para_status)}`;
    else if (h.a === "pedido") t = `pediu documento à cidade ${esc(h.cidade)}`;
    else if (h.a === "pedido_atendido") t = `atendeu o pedido de documento (${esc(h.cidade)})`;
    else if (h.a === "inss") t = `e-mail do INSS: ${esc(h.status)}${h.de !== h.para_status ? ` (status ${esc(h.de)} → ${esc(h.para_status)})` : ""}`;
    else t = esc(h.a);
    return `<div><b>${esc(quem)}</b> ${t} <i>${quando(h.t)}</i>${h.recado ? `<br><span class="muted">“${esc(h.recado)}”</span>` : ""}</div>`;
  }

  function abrirCaso(id) {
    const c = S.casos.find(x => x.id === id); if (!c) return;
    const meu = c.resp === S.eu.id, g = S.eu.gestor, pode = meu || g;
    if (meu && c.novidade) api("PATCH", "/casos/" + id, { visto: true }).then(() => { c.novidade = false; }).catch(() => {});
    const e = etapa(c.etapa), inss = c.inss || {};
    const peds = pedidosDoCaso(id);
    modal(`<div class="row" style="justify-content:space-between"><h2>${esc(c.cliente)}</h2><button class="btn sm" data-fechar>Fechar</button></div>
      <div><span class="tag">${esc(e.nome)}</span>${chip(c.status)}
        ${c.resp ? `<span class="tag">com ${esc(nome(c.resp))}</span>` : `<span class="tag aviso">a distribuir</span>`}</div>
      ${c.recado && c.recado.txt ? `<div class="recado ${c.recado.inss ? "inss" : ""}"><b>${c.recado.inss ? "E-mail do INSS" : "Recado de " + esc(nome(c.recado.u))}</b> <span class="muted">${quando(c.recado.em)}</span><br>${esc(c.recado.txt)}</div>` : ""}
      <div class="g3"><div><label class="f">Cliente</label><input type="text" id="cCli" value="${esc(c.cliente)}" ${pode ? "" : "disabled"}></div>
        <div><label class="f">CPF</label><input type="text" id="cCpf" value="${esc(c.cpf)}" ${pode ? "" : "disabled"}></div>
        <div><label class="f">Cidade</label><select id="cCid" ${pode ? "" : "disabled"}>${optCidades(c.cidade)}</select></div></div>
      <div class="g3"><div><label class="f">Serviço / benefício</label><input type="text" id="cServ" value="${esc(c.servico)}" ${pode ? "" : "disabled"}></div>
        <div><label class="f">Protocolo do INSS</label><input type="text" id="cProt" value="${esc(inss.protocolo || "")}" ${pode ? "" : "disabled"}></div>
        <div><label class="f">Processo judicial</label><input type="text" id="cProc" value="${esc(c.processo)}" ${pode ? "" : "disabled"}></div></div>
      <div class="g3"><div><label class="f">Status nesta etapa</label><select id="cSt" ${pode ? "" : "disabled"}>${e.status.map(s => `<option ${s === c.status ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></div>
        <div><label class="f">Prazo</label><input type="date" id="cPrazo" value="${esc(c.prazo || "")}" ${pode ? "" : "disabled"}></div>
        <div><label class="f">Aguardar até</label><input type="date" id="cAg" value="${esc(c.aguardar || "")}" ${pode ? "" : "disabled"}></div></div>
      <div class="g2"><div><label class="f">Documentos faltantes</label><input type="text" id="cFalt" value="${esc(c.faltantes || "")}" ${pode ? "" : "disabled"}></div>
        <div><label class="f">Data do protocolo no INSS</label><input type="date" id="cProtEm" value="${esc(c.protocoloEm || "")}" ${pode ? "" : "disabled"}></div></div>
      <label class="f">Observações</label><textarea id="cObs" style="min-height:50px" ${pode ? "" : "disabled"}>${esc(c.obs)}</textarea>
      ${inss.status ? `<div class="sec"><h3>INSS</h3><div class="inss"><b>${esc(inss.status)}</b> · ${esc(inss.servico || "")}<br><span class="muted">Protocolo ${esc(inss.protocolo)} · ${esc(inss.data || "")} · ${esc(inss.unidade || "")} · lido em ${quando(inss.em)}</span>${inss.despacho ? `<pre>${esc(inss.despacho)}</pre>` : ""}</div></div>` : ""}
      <div class="sec"><h3>Pedidos de documento</h3>${peds.length ? peds.map(p => `<div style="margin-bottom:6px"><span class="tag ${p.status === "pendente" ? "aviso" : p.status === "atendido" ? "ok" : ""}">${p.status}</span> <b>${esc(p.cidade)}</b>: ${esc(p.docs)}${p.resposta ? `<br><span class="muted">${esc(primeiro(p.assumido))}: ${esc(p.resposta)}</span>` : ""}</div>`).join("") : `<span class="muted">Nenhum.</span>`}</div>
      <div class="sec"><h3>Histórico</h3><div class="hist">${(c.hist || []).slice().reverse().map(linhaHist).join("")}</div></div>
      <div class="acts">${g ? `<button class="btn perigo" id="cExc">Excluir</button>` : ""}
        ${pode ? `<button class="btn" id="cPed">Pedir documento</button><button class="btn" id="cSalvar">Salvar alterações</button><button class="btn primary" id="cEnc">Concluir e encaminhar</button>` : ""}</div>`, () => {
      const dados = () => ({ cliente: $("#cCli").value, cpf: $("#cCpf").value, cidade: $("#cCid").value, servico: $("#cServ").value, protocolo: $("#cProt").value,
        processo: $("#cProc").value, status: $("#cSt").value, prazo: $("#cPrazo").value, obs: $("#cObs").value,
        aguardar: $("#cAg").value, faltantes: $("#cFalt").value, protocoloEm: $("#cProtEm").value });
      const salvar = () => api("PATCH", "/casos/" + id, dados());
      if ($("#cSalvar")) $("#cSalvar").onclick = async () => { try { await salvar(); fechar(); toast("Salvo"); await carregar(); } catch (e) { toast(e.message, true); } };
      if ($("#cEnc")) $("#cEnc").onclick = async () => { try { await salvar(); await carregar(); formEncaminhar(id); } catch (e) { toast(e.message, true); } };
      if ($("#cPed")) $("#cPed").onclick = async () => { try { await salvar(); await carregar(); formPedido(id); } catch (e) { toast(e.message, true); } };
      if ($("#cExc")) $("#cExc").onclick = () => confirmar(`Excluir o caso de ${c.cliente}? Os pedidos de documento dele também somem.`, () => acao(() => api("DELETE", "/casos/" + id), "Caso excluído"));
    });
  }

  /* ---------------- importar a planilha de controle (lida aqui no navegador) ---------------- */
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
  function lerPlanilha(wb) {
    const out = [];
    for (const nomeAba of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[nomeAba], { header: 1, raw: true, cellDates: true, defval: "" });
      const cab = (rows[0] || []).map(x => String(x).toUpperCase().trim());
      const iCli = cab.findIndex(x => x.startsWith("CLIENTE")); if (iCli < 0) continue;
      const iSt = cab.indexOf("STATUS"), iEsp = cab.findIndex(x => x.startsWith("ESP")), iData = cab.findIndex(x => x.includes("DATA")), iFalt = cab.findIndex(x => x.includes("FALTA"));
      for (const r of rows.slice(1)) {
        const bruto = String(r[iCli] || "").trim(); if (!bruto) continue;
        const [n, ...resto] = bruto.split(/\s+-\s+/); const nota = resto.join(" - ").trim();
        const x = { cliente: titulo(n.trim()), servico: "", status: "", obs: nota ? "Planilha: " + nota : "", faltantes: "", aguardar: "", protocoloEm: "" };
        if (iEsp >= 0) {   // aba "Protocolos Realizados"
          const esp = String(r[iEsp] || "").trim(); const st = statusDe(esp);
          if (st) x.status = st; else x.servico = especieDe(esp) || titulo(esp);
          const d = dataDe(r[iData]); if (d) { x.protocoloEm = d; x.status = x.status || "Protocolado – em análise"; } else if (String(r[iData] || "").trim()) x.obs = [x.obs, "Data: " + String(r[iData]).trim()].filter(Boolean).join(" · ");
          x.status = x.status || "Protocolado – em análise";
          const f = String(r[iFalt] || "").trim(); if (f && !/^ok$/i.test(f)) { x.faltantes = f; if (x.status === "Protocolado – em análise" && !x.protocoloEm) x.status = "Faltam documentos"; }
        } else {           // aba "controle ADM": STATUS = faltam docs / fazer / data para requerer
          const v = r[iSt]; const d = dataDe(v);
          if (d) { x.status = "Aguardando data"; x.aguardar = d; }
          else if (/^\d{4}$/.test(String(v).trim())) { x.status = "Aguardando data"; x.obs = [x.obs, "Aguardar: " + String(v).trim()].filter(Boolean).join(" · "); }
          else x.status = statusDe(v) || "A fazer";
          x.servico = especieDe(nota);
          const f = nota.match(/falta[m]?\s+(.+)/i); if (f) x.faltantes = f[1].trim();
        }
        out.push(x);
      }
    }
    return out;
  }
  async function carregarXLSX() {
    if (window.XLSX) return;
    await new Promise((ok, erro) => { const sc = document.createElement("script"); sc.src = "/ficha/vendor/xlsx.full.min.js"; sc.onload = ok; sc.onerror = () => erro(new Error("Não consegui carregar o leitor de planilhas")); document.head.appendChild(sc); });
  }
  function formImportar() {
    let linhas = [];
    modal(`<h2>Importar a planilha de controle</h2>
      <p class="muted">Escolha a planilha da Bruna (abas "controle ADM" e "Protocolos Realizados"). Ela é lida aqui no computador; cada linha vira um caso no Administrativo. Quem já tem caso aberto com o mesmo nome e espécie é pulado.</p>
      <input type="file" id="iArq" accept=".xlsx,.xls,.csv" class="btn" style="width:100%">
      <div id="iPrev"></div>
      <label class="f">Deixar com</label><select id="iResp">${optPessoas("", "— a distribuir (você escolhe depois) —")}</select>
      <div class="acts"><button class="btn" data-fechar>Cancelar</button><button class="btn primary" id="iOk" disabled>Importar</button></div>`, () => {
      $("#iArq").onchange = async () => {
        const f = $("#iArq").files[0]; if (!f) return;
        try {
          await carregarXLSX();
          linhas = lerPlanilha(XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: true }));
          const por = {}; linhas.forEach(x => { por[x.status] = (por[x.status] || 0) + 1; });
          $("#iPrev").innerHTML = linhas.length ? `<div class="prev">${Object.entries(por).map(([st, n]) => `<div style="${stVar(st)}"><b>${n}</b>${esc(st)}</div>`).join("")}</div>
            <p class="muted">${linhas.length} linhas. Exemplo: ${linhas.slice(0, 3).map(x => `<b>${esc(x.cliente)}</b> (${esc(x.servico || "sem espécie")}, ${esc(x.status)})`).join("; ")}.</p>` : `<p class="tag erro">Não achei a coluna CLIENTES na planilha.</p>`;
          $("#iOk").disabled = !linhas.length;
        } catch (e) { toast(e.message, true); }
      };
      $("#iOk").onclick = async () => {
        $("#iOk").disabled = true; $("#iOk").textContent = "Importando…";
        try { const r = await api("POST", "/casos/importar", { linhas, resp: $("#iResp").value || null }); fechar(); toast(`${r.criados} casos importados${r.pulados ? ` · ${r.pulados} já existiam` : ""}`); ABA = "lista"; await carregar(); }
        catch (e) { toast(e.message, true); $("#iOk").disabled = false; $("#iOk").textContent = "Importar"; }
      };
    });
  }

  function formEncaminhar(id) {
    const c = S.casos.find(x => x.id === id); const g = S.eu.gestor;
    const sug = proxima(c) || c.etapa;
    modal(`<h2>Concluir e encaminhar</h2><div class="muted">${esc(c.cliente)} · agora em ${esc(etapa(c.etapa).nome)} (${esc(c.status)})</div>
      <div class="g2"><div><label class="f">Próxima etapa</label><select id="eEt">${optEtapas(sug, ["distribuicao"])}</select></div>
        <div><label class="f">Para quem</label>${g ? `<select id="eResp">${optPessoas(c.etapa === sug ? c.resp : "")}</select>`
          : `<div class="muted" id="eQuem" style="padding-top:6px"></div>`}</div></div>
      <label class="f">Recado para a próxima etapa</label><textarea id="eRec" placeholder="Ex.: Petição pronta, falta só conferir o CID. Cliente pediu retorno por WhatsApp."></textarea>
      <div class="acts"><button class="btn" data-fechar>Cancelar</button><button class="btn primary" id="eOk">Encaminhar</button></div>`, () => {
      const quem = () => {
        if (g || !$("#eQuem")) return;
        const et = $("#eEt").value;
        const ant = [...(c.hist || [])].reverse().find(h => (h.etapaPara === et || (h.a === "atribuir" && h.etapa === et)) && h.para);
        $("#eQuem").textContent = et === "encerrado" ? "O caso será encerrado." : et === c.etapa ? "Escolha outra etapa." : ant ? `Volta para ${nome(ant.para)}, que já cuidou desta etapa.` : "Vai para a fila da gestão, que escolhe quem faz.";
      };
      $("#eEt").onchange = quem; quem();
      $("#eOk").onclick = async () => {
        try {
          await api("POST", `/casos/${id}/encaminhar`, { etapa: $("#eEt").value, resp: g ? ($("#eResp").value || null) : undefined, recado: $("#eRec").value });
          fechar(); toast("Encaminhado"); await carregar();
        } catch (e) { toast(e.message, true); }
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
    if (a === "cancelar") return confirmar("Cancelar este pedido de documento?", () => acao(() => api("PATCH", "/pedidos/" + pid, { acao: "cancelar" }), "Pedido cancelado"));
    acao(() => api("PATCH", "/pedidos/" + pid, { acao: a }), a === "assumir" ? "Pedido assumido" : "");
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
