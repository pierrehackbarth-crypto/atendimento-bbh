"use strict";
/* THANOS – módulo LARANJA (Processo Administrativo): requerimentos iniciais do INSS (Lana), exigências e prazos
   administrativos (Helena) e o vínculo com o Tramitação Inteligente. Os casos são os mesmos do Meu Painel.
   Servidor: app/administrativo_api.py */
(function () {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let CSRF = "", S = null, ABA = "requerimentos", FILTRO = { st: "", meus: false, q: "" };

  /* ---------------- servidor (a demonstração troca por window.ADM_API) ---------------- */
  async function api(metodo, url, corpo) {
    if (window.ADM_API) return window.ADM_API(metodo, url, corpo);
    const o = { method: metodo, credentials: "same-origin", headers: {} };
    if (metodo !== "GET") o.headers["X-CSRF-Token"] = CSRF;
    if (corpo !== undefined) { o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(corpo); }
    const r = await fetch("/administrativo/api" + url, o);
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

  /* ---------------- auxiliares ---------------- */
  const nome = id => (S.pessoas.find(p => p.id === id) || {}).nome || (id ? "(usuário removido)" : "");
  const primeiro = id => nome(id).split(" ")[0];
  const hoje = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  const dataBR = d => d ? String(d).slice(0, 10).split("-").reverse().join("/") : "";
  const quando = t => { if (!t) return ""; const d = new Date(t); return isNaN(d) ? esc(t) : d.toLocaleDateString("pt-BR") + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); };
  const dias = d => Math.round((new Date(d + "T12:00") - new Date(hoje() + "T12:00")) / 864e5);
  const CORES = {
    "A fazer": ["#334155", "#e2e8f0"], "Faltam documentos": ["#b45309", "#fef3c7"], "Aguardando data": ["#0369a1", "#e0f2fe"],
    "Pronto para protocolo": ["#0f766e", "#ccfbf1"], "Protocolado – em análise": ["#1d4ed8", "#dbeafe"], "Com exigência": ["#c2410c", "#ffedd5"],
    "Concluído – ver resultado": ["#6d28d9", "#ede9fe"], "Concluído – deferido": ["#15803d", "#dcfce7"], "Concluído – indeferido": ["#b91c1c", "#fee2e2"],
    "Acompanhar implantação": ["#15803d", "#dcfce7"],
  };
  const cor = st => CORES[st] || ["#9a3412", "#ffedd5"];
  const stVar = st => `--st:${cor(st)[0]};--sb:${cor(st)[1]}`;
  const chip = st => `<span class="st" style="${stVar(st)}">${esc(st)}</span>`;
  const ini = id => { const p = nome(id).split(" ").filter(w => /^[A-Za-zÀ-ú]/.test(w)); return esc(((p[0] || "?")[0] + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase()); };
  const pessoa = id => id ? `<span class="pes"><span class="av">${ini(id)}</span>${esc(primeiro(id))}</span>` : `<span class="tag aviso">a distribuir</span>`;
  const prot = c => (c.inss || {}).protocolo || "";
  const doStatus = lista => S.casos.filter(c => lista.includes(c.status));
  function prazoTag(c) {
    if (!c.prazo) return "";
    const n = dias(c.prazo);
    const k = n < 0 ? "v" : n <= 5 ? "p" : "ok";
    const t = n < 0 ? `vencido há ${-n} dia(s)` : n === 0 ? "vence hoje" : `faltam ${n} dia(s)`;
    return `<span class="prazo ${k}">${dataBR(c.prazo)} · ${t}</span>`;
  }
  function tramTag(c) {
    const t = c.tram || {};
    if (t.processo) return `<span class="tag ok">Tramitação: processo ligado</span>`;
    if (t.cliente) return `<span class="tag aviso">Tramitação: cliente achado, sem processo</span>`;
    return `<span class="tag">Tramitação: não ligado</span>`;
  }
  const filtrar = cs => cs.filter(c => (!FILTRO.meus || c.resp === S.eu.id) &&
    (!FILTRO.q || (c.cliente + " " + (c.cpf || "") + " " + prot(c)).toLowerCase().includes(FILTRO.q.toLowerCase())));

  /* ---------------- telas ---------------- */
  async function carregar() { S = await api("GET", "/estado"); desenhar(); }

  async function iniciar() {
    let s;
    try { s = await api("GET", "/sessao"); } catch (e) { $("#app").innerHTML = `<main class="wrap"><p class="vazio">${esc(e.message)}</p></main>`; return; }
    if (!s.usuario) {
      if (s.semAcesso) { $("#app").innerHTML = `<main class="wrap"><p class="vazio">Seu usuário ainda não tem acesso ao Processo Administrativo. Peça ao administrador.</p></main>`; return; }
      location.href = s.login || "/?next=/administrativo/"; return;
    }
    CSRF = s.csrf; $("#quem").textContent = s.usuario.nome;
    await carregar();
    setInterval(() => { if ($("#modal").hidden && document.visibilityState === "visible") carregar().catch(() => {}); }, 60000);
  }

  function cartao(c) {
    return `<div class="caso${c.novidade && c.resp === S.eu.id ? " novo" : ""}" tabindex="0" data-caso="${esc(c.id)}" style="${stVar(c.status)}">
      ${c.novidade && c.resp === S.eu.id ? `<span class="bolinha">novo</span>` : ""}
      <div class="nm">${esc(c.cliente)}</div>
      <div class="meta">${esc(c.servico || "espécie não informada")}${c.cidade ? " · " + esc(c.cidade) : ""}${prot(c) ? " · protocolo " + esc(prot(c)) : ""}</div>
      ${chip(c.status)} ${pessoa(c.resp)}
      ${c.status === "Com exigência" ? `<div style="margin-top:6px">${prazoTag(c)}</div>` : ""}
      ${c.faltantes ? `<div class="falta">Faltam: ${esc(c.faltantes)}</div>` : ""}
      ${c.aguardar ? `<div class="falta">Aguardar até ${dataBR(c.aguardar)}</div>` : ""}
      <div style="margin-top:6px">${tramTag(c)}</div></div>`;
  }
  const lista = (cs, vazio) => cs.length ? `<div class="lst">${cs.map(cartao).join("")}</div>` : `<div class="vazio">${vazio}</div>`;

  function desenhar() {
    const req = doStatus(S.status.requerimento), exi = doStatus(S.status.exigencia), ana = doStatus(S.status.acompanhamento), res = doStatus(S.status.resultado);
    const vencendo = exi.filter(c => c.prazo && dias(c.prazo) <= 5).length;
    const semTram = [...req, ...ana, ...exi].filter(c => prot(c) && !(c.tram || {}).processo).length;
    const abas = [["requerimentos", "Requerimentos iniciais", req.length], ["exigencias", "Exigências e prazos", exi.length], ["analise", "Em análise no INSS", ana.length],
      ["resultados", "Resultados", res.length], ["inss", "E-mails do INSS sem caso", S.inssSemCaso.length]];
    if (S.eu.gestor) abas.push(["config", "Quem faz o quê", 0]);
    const qtd = st => req.filter(c => c.status === st).length;
    $("#app").innerHTML = `${window.ADM_API ? `<div class="demo">Demonstração com dados fictícios: nada aqui é real e nada é gravado no Tramitação.</div>` : ""}
    <section class="hero"><div class="in">
      <h1>Processo Administrativo</h1>
      <div class="sub">Requerimentos iniciais do INSS (${esc(nomesCfg("requerimentos") || "Lana")}) · exigências e prazos administrativos (${esc(nomesCfg("exigencias") || "Helena")}) · Tramitação Inteligente ${S.tramitacaoConectado ? "conectado" : "<b>não conectado</b>"}</div>
      <div class="acoes"><button class="btn primary" id="novo">+ Novo requerimento</button><a class="btn" href="/painel/">Abrir o Meu Painel</a></div>
      <div class="cont">
        <button data-ir="requerimentos" data-st="A fazer"><b>${qtd("A fazer")}</b><span>A fazer</span></button>
        <button data-ir="requerimentos" data-st="Faltam documentos"><b>${qtd("Faltam documentos")}</b><span>Faltam documentos</span></button>
        <button data-ir="requerimentos" data-st="Pronto para protocolo"><b>${qtd("Pronto para protocolo")}</b><span>Prontos para protocolar</span></button>
        <button data-ir="exigencias" class="${vencendo ? "alerta" : ""}"><b>${exi.length}</b><span>Exigências abertas (${vencendo} vencendo ou vencidas)</span></button>
        <button data-ir="analise"><b>${ana.length}</b><span>Em análise no INSS</span></button>
        <button data-ir="analise" class="${semTram ? "alerta" : ""}"><b>${semTram}</b><span>Protocolados sem processo no Tramitação</span></button>
      </div></div></section>
    <main class="wrap">
      <nav class="abas">${abas.map(([k, t, n]) => `<button data-aba="${k}" class="${ABA === k ? "on" : ""}">${t}${n ? `<span class="n">${n}</span>` : ""}</button>`).join("")}</nav>
      ${["requerimentos", "exigencias", "analise", "resultados"].includes(ABA) ? `<div class="filtro"><input type="search" id="busca" placeholder="Buscar cliente, CPF ou protocolo" value="${esc(FILTRO.q)}">
        <label class="pes"><input type="checkbox" id="meus" ${FILTRO.meus ? "checked" : ""}> Só os que estão comigo</label></div>` : ""}
      ${({ requerimentos: () => telaReq(req), exigencias: () => telaExi(exi), analise: () => telaAnalise(ana), resultados: () => telaRes(res), inss: telaInss, config: telaConfig })[ABA]()}
    </main>`;
    ligar();
  }
  const nomesCfg = k => (S.config[k] || []).map(primeiro).join(", ");

  function telaReq(req) {
    const sts = S.status.requerimento;
    const cs = filtrar(req.filter(c => !FILTRO.st || c.status === FILTRO.st))
      .sort((a, b) => sts.indexOf(b.status) - sts.indexOf(a.status) || String(a.atualizado).localeCompare(String(b.atualizado)));
    return `<div class="chips"><button data-st="" class="${FILTRO.st ? "" : "on"}" style="--st:#431407;--sb:#ffedd5">Todos<b>${req.length}</b></button>${sts.map(st =>
      `<button data-st="${esc(st)}" class="${FILTRO.st === st ? "on" : ""}" style="${stVar(st)}">${esc(st)}<b>${req.filter(c => c.status === st).length}</b></button>`).join("")}</div>
      ${lista(cs, "Nenhum requerimento aqui. A Bruna distribui pelo Meu Painel, ou use “Novo requerimento”.")}`;
  }
  function telaExi(exi) {
    const cs = filtrar(exi).sort((a, b) => String(a.prazo || "9").localeCompare(String(b.prazo || "9")));
    if (!cs.length) return `<div class="vazio">Nenhuma exigência aberta. Quando o INSS mandar exigência (e-mail lido no Meu Painel) ou alguém registrar uma, ela aparece aqui com o prazo de ${S.exigenciaDias} dias.</div>`;
    return `<div class="tabela"><table><thead><tr><th>Prazo</th><th>Cliente</th><th>Protocolo</th><th>O que o INSS pediu</th><th>Com</th><th>Tramitação</th></tr></thead><tbody>${cs.map(c => {
      const ex = (c.exigencias || []).slice(-1)[0] || {};
      return `<tr class="lin" data-caso="${esc(c.id)}"><td>${prazoTag(c)}</td><td class="cli">${esc(c.cliente)}<div class="muted">${esc(c.servico || "")}</div></td>
        <td>${esc(prot(c))}</td><td style="max-width:420px">${esc((ex.texto || "").slice(0, 220))}${ex.ciencia ? `<div class="muted">ciência ${dataBR(ex.ciencia)}</div>` : ""}</td>
        <td>${pessoa(c.resp)}</td><td>${ex.tramAtividade ? `<span class="tag ok">prazo lançado</span>` : tramTag(c)}</td></tr>`;
    }).join("")}</tbody></table></div>`;
  }
  function telaAnalise(ana) {
    const cs = filtrar(ana).sort((a, b) => String(a.protocoloEm || "").localeCompare(String(b.protocoloEm || "")));
    if (!cs.length) return `<div class="vazio">Nenhum requerimento protocolado aguardando o INSS.</div>`;
    return `<div class="tabela"><table><thead><tr><th>Protocolado em</th><th>Dias</th><th>Cliente</th><th>Espécie</th><th>Protocolo</th><th>Último aviso do INSS</th><th>Tramitação</th></tr></thead><tbody>${cs.map(c =>
      `<tr class="lin" data-caso="${esc(c.id)}"><td>${dataBR(c.protocoloEm)}</td><td>${c.protocoloEm ? -dias(c.protocoloEm) : ""}</td><td class="cli">${esc(c.cliente)}</td>
       <td>${esc(c.servico || (c.inss || {}).servico || "")}</td><td>${esc(prot(c))}</td><td>${esc((c.inss || {}).status || "—")}${(c.inss || {}).em ? `<div class="muted">${quando(c.inss.em)}</div>` : ""}</td><td>${tramTag(c)}</td></tr>`).join("")}</tbody></table></div>`;
  }
  function telaRes(res) {
    const cs = filtrar(res);
    const saidos = filtrar(S.saidos || []);
    return `<div class="grupo"><h2>Com resultado, ainda no Administrativo <span class="qt">${cs.length}</span></h2>
      <p class="muted">Deferido segue para a Prestação de contas; indeferido, para a Petição inicial. O encaminhamento é feito no Meu Painel (a Bruna escolhe quem faz).</p>
      ${lista(cs, "Nenhum resultado esperando encaminhamento.")}</div>
      <div class="grupo"><h2>Já saíram do Administrativo <span class="qt">${saidos.length}</span></h2>${saidos.length ? `<div class="tabela"><table><thead><tr><th>Cliente</th><th>Protocolo</th><th>Etapa atual</th><th>Tramitação</th></tr></thead><tbody>${saidos.slice(0, 100).map(c =>
        `<tr class="lin" data-caso="${esc(c.id)}"><td class="cli">${esc(c.cliente)}</td><td>${esc(prot(c))}</td><td>${esc(c.status)} (${esc(c.etapa)})</td><td>${tramTag(c)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="vazio">Nenhum.</div>`}</div>`;
  }
  function telaInss() {
    if (!S.inssSemCaso.length) return `<div class="vazio">Todos os e-mails do INSS lidos já estão ligados a um caso.</div>`;
    return `<p class="muted">E-mails de status do INSS cujo protocolo ainda não está em nenhum caso. Ligue cada um ao caso no Meu Painel (aba E-mails do INSS) ou abra um requerimento com o protocolo.</p>
      <div class="lst">${S.inssSemCaso.slice().reverse().map(x => `<div class="inss"><b>Protocolo ${esc(x.protocolo)}</b> · ${chip(x.status || "")}
        <div class="muted">${esc(x.servico || "")} · ${quando(x.em)}</div><pre>${esc(x.despacho || "")}</pre>
        <div class="row" style="margin-top:8px"><button class="btn sm" data-novo-prot="${esc(x.protocolo)}" data-novo-serv="${esc(x.servico || "")}">Abrir requerimento com este protocolo</button></div></div>`).join("")}</div>`;
  }
  function telaConfig() {
    const bloco = (k, t, d) => `<div class="quem" data-k="${k}"><b>${t}</b><div class="muted">${d}</div><div class="pess">${S.pessoas.map(p =>
      `<label><input type="checkbox" value="${esc(p.id)}" ${(S.config[k] || []).includes(p.id) ? "checked" : ""}>${esc(p.nome)}</label>`).join("")}</div></div>`;
    return `${S.config.padrao ? `<p class="vazio" style="text-align:left">Ligado pelo primeiro nome (Lana e Helena). Confira e salve.</p>` : ""}
      ${bloco("requerimentos", "Requerimentos iniciais", "Quem faz os pedidos e protocolos iniciais de benefício (abre requerimentos aqui).")}
      ${bloco("exigencias", "Exigências e prazos administrativos", "Quem cuida das exigências do INSS. A primeira marcada recebe sozinha o caso quando chega uma exigência.")}
      <div class="acts" style="justify-content:flex-start"><button class="btn primary" id="salvarCfg">Salvar</button></div>`;
  }

  function ligar() {
    document.querySelectorAll("[data-aba]").forEach(b => b.onclick = () => { ABA = b.dataset.aba; desenhar(); });
    document.querySelectorAll(".cont [data-ir]").forEach(b => b.onclick = () => { ABA = b.dataset.ir; FILTRO.st = b.dataset.st || ""; desenhar(); });
    document.querySelectorAll(".chips [data-st]").forEach(b => b.onclick = () => { FILTRO.st = b.dataset.st; desenhar(); });
    document.querySelectorAll("[data-caso]").forEach(el => { el.onclick = () => abrirCaso(el.dataset.caso); el.onkeydown = e => { if (e.key === "Enter") abrirCaso(el.dataset.caso); }; });
    document.querySelectorAll("[data-novo-prot]").forEach(b => b.onclick = () => formNovo({ protocolo: b.dataset.novoProt, servico: b.dataset.novoServ }));
    const n = $("#novo"); if (n) n.onclick = () => formNovo();
    const m = $("#meus"); if (m) m.onchange = () => { FILTRO.meus = m.checked; desenhar(); };
    const q = $("#busca"); if (q) q.oninput = () => { FILTRO.q = q.value; clearTimeout(q.h); q.h = setTimeout(() => { desenhar(); const x = $("#busca"); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 300); };
    const sc = $("#salvarCfg"); if (sc) sc.onclick = () => {
      const d = {}; document.querySelectorAll(".quem").forEach(b => { d[b.dataset.k] = [...b.querySelectorAll("input:checked")].map(i => i.value); });
      acao(() => api("PUT", "/config", d), "Salvo");
    };
  }

  /* ---------------- janelas ---------------- */
  function modal(html, aoAbrir) {
    $("#modalCorpo").innerHTML = html + `<datalist id="especies">${(S.especies || []).map(e => `<option value="${esc(e)}">`).join("")}</datalist>`; $("#modal").hidden = false;
    $("#modal").onclick = e => { if (e.target.id === "modal") fechar(); };
    document.querySelectorAll("#modalCorpo [data-fechar]").forEach(b => b.onclick = fechar);
    if (aoAbrir) aoAbrir();
  }
  function fechar() { $("#modal").hidden = true; $("#modalCorpo").innerHTML = ""; }
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#modal").hidden) fechar(); });

  function formNovo(pre = {}) {
    modal(`<h2>Novo requerimento</h2><p class="muted">Fica com você, no Administrativo. Casos que a Bruna distribui pelo Meu Painel já aparecem aqui sozinhos.</p>
      <div class="g2"><div><label class="f">Cliente *</label><input type="text" id="nCli"></div><div><label class="f">CPF</label><input type="text" id="nCpf" inputmode="numeric"></div></div>
      <div class="g2"><div><label class="f">Espécie / benefício</label><input type="text" id="nServ" list="especies" value="${esc(pre.servico || "")}"></div><div><label class="f">Cidade</label><input type="text" id="nCid"></div></div>
      <label class="f">Observações</label><textarea id="nObs" style="min-height:60px"></textarea>
      <div class="acts"><button class="btn" data-fechar>Cancelar</button><button class="btn primary" id="nOk">Abrir requerimento</button></div>`, () => {
      $("#nCli").focus();
      $("#nOk").onclick = async () => {
        const c = await acao(() => api("POST", "/casos", { cliente: $("#nCli").value, cpf: $("#nCpf").value, servico: $("#nServ").value, cidade: $("#nCid").value, obs: $("#nObs").value }), "Requerimento aberto");
        if (pre.protocolo) await acao(() => api("PATCH", "/casos/" + c.id, { protocolo: pre.protocolo }));
        fechar(); ABA = "requerimentos"; abrirCaso(c.id);
      };
    });
  }

  function blocoTram(c) {
    const t = c.tram || {}, p = t.processo, cl = t.cliente;
    if (!S.eu.tramitacao) return `<div class="tram"><h3>Tramitação Inteligente</h3><p class="muted">Seu usuário não tem a permissão “Tramitação Inteligente”.</p></div>`;
    if (!S.tramitacaoConectado) return `<div class="tram"><h3>Tramitação Inteligente</h3><p class="muted">O Tramitação ainda não está conectado neste servidor. O administrador conecta uma vez em Usuários › Conectar Tramitação.</p></div>`;
    const podeCriar = S.eu.gravarTramitacao && cl && !p && prot(c);
    const ex = (c.exigencias || []).slice(-1)[0] || {};
    return `<div class="tram"><h3>Tramitação Inteligente</h3>
      <div class="lin">Cliente: ${cl ? `<b>${esc(cl.nome)}</b> <span class="muted">(nº ${esc(cl.id)})</span>` : `<span class="muted">ainda não achado</span>`}</div>
      <div class="lin">Processo administrativo: ${p ? `<b>${esc(p.number || p.title || p.id)}</b> ${p.status ? chip(p.status) : ""} ${p.resultado ? `<span class="tag">${esc(p.resultado)}</span>` : ""}
        ${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">abrir no Tramitação</a>` : ""}` : `<span class="muted">nenhum ligado</span>`}</div>
      ${p && (p.latest_update_at || p.der) ? `<div class="lin muted">${p.der ? "DER " + dataBR(p.der) + " · " : ""}${p.latest_update_at ? "última atualização " + quando(p.latest_update_at) : "sem atualização do INSS ainda"}</div>` : ""}
      <div id="tProcs"></div>
      ${(t.emails || []).length ? `<div class="sec" style="margin-top:8px;padding-top:8px"><b style="font-size:14px">Últimos e-mails do cliente no Tramitação</b><ul>${t.emails.map(e => `<li>${quando(e.em)} · ${esc(e.assunto)}${e.origem === "gerid" ? " <span class='tag'>GerID</span>" : ""}</li>`).join("")}</ul></div>` : ""}
      <div class="row" style="margin-top:10px">
        <button class="btn sm" id="tBuscar">${cl ? "Procurar de novo pelo CPF" : "Achar no Tramitação pelo CPF"}</button>
        ${podeCriar ? `<button class="btn sm primary" id="tCriar">Criar o processo administrativo no Tramitação</button>` : ""}
        ${cl || p ? `<button class="btn sm" id="tAtualizar">Atualizar do Tramitação</button>` : ""}
        ${S.eu.gravarTramitacao && c.status === "Com exigência" && (p || cl) && !ex.tramAtividade ? `<button class="btn sm" id="tPrazo">Lançar o prazo da exigência no Tramitação</button>` : ""}
        ${p ? `<button class="btn sm perigo" id="tDesligar">Desligar</button>` : ""}
      </div>
      ${cl && !p && !prot(c) ? `<p class="muted" style="margin:8px 0 0">Depois do protocolo no INSS, informe o número acima e crie o processo no Tramitação.</p>` : ""}
      ${cl && !p && prot(c) && !S.eu.gravarTramitacao ? `<p class="muted" style="margin:8px 0 0">Para criar o processo no Tramitação, o administrador libera “Gravar no Tramitação” para você em Usuários.</p>` : ""}
      ${t.atualizadoEm ? `<p class="muted" style="margin:6px 0 0">Consultado em ${quando(t.atualizadoEm)}</p>` : ""}</div>`;
  }

  function linhaHist(h) {
    const quem = h.u ? esc(primeiro(h.u)) : "Sistema";
    const t = { start: "abriu o caso", status: `mudou o status: ${esc(h.de || "")} → <b>${esc(h.para_status || "")}</b>`, inss: `e-mail do INSS: <b>${esc(h.status || "")}</b>`,
      atribuir: `passou para ${esc(primeiro(h.para))}${h.recado ? ` (${esc(h.recado)})` : ""}`, encaminhar: `encaminhou (${esc(h.etapaDe || "")} → ${esc(h.etapaPara || "")})`,
      tramitacao: { criar: "criou o processo no Tramitação", vincular: "ligou ao processo do Tramitação", prazo: "lançou o prazo da exigência no Tramitação" }[h.tipo] || "Tramitação" }[h.a] || esc(h.a);
    return `<div>${quem} ${t}<br><i>${quando(h.t)}</i></div>`;
  }

  function abrirCaso(id) {
    const c = S.casos.find(x => x.id === id) || (S.saidos || []).find(x => x.id === id);
    if (!c) return;
    const noAdm = c.etapa === "administrativo";
    if (c.novidade && c.resp === S.eu.id && !window.ADM_API) fetch("/painel/api/casos/" + id, { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-CSRF-Token": CSRF }, body: JSON.stringify({ visto: true }) }).catch(() => {});
    const sts = [...S.status.requerimento, ...S.status.acompanhamento, ...S.status.exigencia, ...S.status.resultado];
    modal(`<h2>${esc(c.cliente)}</h2><div>${chip(c.status)} ${pessoa(c.resp)} ${c.status === "Com exigência" ? prazoTag(c) : ""}</div>
      ${c.recado && c.recado.txt ? `<div class="recado${c.recado.inss ? " inss" : ""}">${esc(c.recado.txt)}</div>` : ""}
      ${noAdm ? `<div class="g3"><div><label class="f">Cliente</label><input type="text" id="cCli" value="${esc(c.cliente)}"></div><div><label class="f">CPF</label><input type="text" id="cCpf" value="${esc(c.cpf || "")}"></div>
        <div><label class="f">Cidade</label><input type="text" id="cCid" value="${esc(c.cidade || "")}"></div></div>
      <div class="g3"><div><label class="f">Espécie / benefício</label><input type="text" id="cServ" list="especies" value="${esc(c.servico || "")}"></div>
        <div><label class="f">Protocolo do INSS</label><input type="text" id="cProt" inputmode="numeric" value="${esc(prot(c))}"></div>
        <div><label class="f">Data do protocolo (DER)</label><input type="date" id="cDer" value="${esc(c.protocoloEm || "")}"></div></div>
      <div class="g3"><div><label class="f">Status</label><select id="cSt">${sts.map(s => `<option ${s === c.status ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></div>
        <div><label class="f">Documentos faltantes</label><input type="text" id="cFalt" value="${esc(c.faltantes || "")}"></div>
        <div><label class="f">Aguardar até</label><input type="date" id="cAg" value="${esc(c.aguardar || "")}"></div></div>
      <label class="f">Observações</label><textarea id="cObs" style="min-height:60px">${esc(c.obs || "")}</textarea>
      <div class="acts" style="justify-content:flex-start;margin-top:12px"><button class="btn primary" id="cSalvar">Salvar</button>
        ${c.status !== "Com exigência" ? `<button class="btn" id="cExig">Registrar exigência do INSS</button>` : `<button class="btn primary" id="cCumprida">Exigência cumprida</button>`}
        <a class="btn" href="/painel/">Encaminhar no Meu Painel</a></div>`
      : `<p class="muted">Este caso já saiu do Administrativo (${esc(c.etapa)}). Protocolo ${esc(prot(c))}.</p>`}
      ${blocoTram(c)}
      ${(c.exigencias || []).length ? `<div class="sec"><h3>Exigências</h3>${c.exigencias.slice().reverse().map(e => `<div class="recado inss">${esc(e.texto)}
        <div class="muted">${e.ciencia ? "ciência " + dataBR(e.ciencia) + " · " : ""}prazo ${dataBR(e.prazo)}${e.cumpridaEm ? ` · <b>cumprida em ${dataBR(e.cumpridaEm)}</b>${e.cumpridaPor ? " por " + esc(primeiro(e.cumpridaPor)) : ""}${e.obs ? " – " + esc(e.obs) : ""}` : ""}</div></div>`).join("")}</div>` : ""}
      <div class="sec"><h3>Histórico</h3><div class="hist">${(c.hist || []).slice().reverse().map(linhaHist).join("") || "<i>sem registros</i>"}</div></div>
      <div class="acts"><button class="btn" data-fechar>Fechar</button></div>`, () => {
      const reabrir = async () => { await carregar(); abrirCaso(id); };
      const tr = async (url, ok, corpo) => { try { const r = await api("POST", "/casos/" + id + url, corpo); toast(ok); await reabrir(); return r; } catch (e) { toast(e.message, true); } };
      const sv = $("#cSalvar"); if (sv) sv.onclick = async () => {
        try {
          await api("PATCH", "/casos/" + id, { cliente: $("#cCli").value, cpf: $("#cCpf").value, cidade: $("#cCid").value, servico: $("#cServ").value, protocolo: $("#cProt").value,
            protocoloEm: $("#cDer").value, faltantes: $("#cFalt").value, aguardar: $("#cAg").value, obs: $("#cObs").value, status: $("#cSt").value });
          toast("Salvo"); await reabrir();
        } catch (e) { toast(e.message, true); }
      };
      const ce = $("#cExig"); if (ce) ce.onclick = () => formExigencia(id);
      const cc = $("#cCumprida"); if (cc) cc.onclick = () => formCumprida(id);
      const b = $("#tBuscar"); if (b) b.onclick = async () => {
        b.disabled = true; b.textContent = "Procurando…";
        try {
          const r = await api("POST", "/casos/" + id + "/tramitacao/buscar");
          await carregar(); abrirCaso(id);
          const alvo = $("#tProcs");
          if (!r.clientes.length) { alvo.innerHTML = `<p class="tag erro">Nenhum cliente com este CPF no Tramitação.</p>`; return; }
          const lig = ((S.casos.find(x => x.id === id) || {}).tram || {}).processo;
          alvo.innerHTML = r.processos.length ? `<div class="muted" style="margin-top:6px">Processos administrativos deste cliente no Tramitação:</div><ul>${r.processos.map(p =>
            `<li>${esc(p.number || "")} – ${esc(p.title || "")} ${lig && lig.id === p.id ? "<b>(ligado)</b>" : `<button class="btn sm" data-ligar="${esc(p.id)}">Ligar a este requerimento</button>`}</li>`).join("")}</ul>`
            : `<p class="muted">O cliente existe no Tramitação, mas ainda não tem processo administrativo.</p>`;
          alvo.querySelectorAll("[data-ligar]").forEach(x => x.onclick = () => tr("/tramitacao/vincular", "Ligado ao processo do Tramitação", { processo: Number(x.dataset.ligar) }));
        } catch (e) { toast(e.message, true); b.disabled = false; b.textContent = "Achar no Tramitação pelo CPF"; }
      };
      const cr = $("#tCriar"); if (cr) cr.onclick = () => {  // dois cliques: o primeiro só pede a confirmação
        if (!cr.dataset.ok) { cr.dataset.ok = "1"; cr.textContent = `Confirmar: criar no Tramitação o processo do protocolo ${prot(c)}`; return; }
        cr.disabled = true; cr.textContent = "Criando…"; tr("/tramitacao/criar", "Processo criado no Tramitação");
      };
      const at = $("#tAtualizar"); if (at) at.onclick = () => { at.disabled = true; at.textContent = "Consultando…"; tr("/tramitacao/atualizar", "Atualizado do Tramitação"); };
      const pz = $("#tPrazo"); if (pz) pz.onclick = () => { pz.disabled = true; tr("/tramitacao/prazo", "Prazo lançado no Tramitação"); };
      const dl = $("#tDesligar"); if (dl) dl.onclick = () => tr("/tramitacao/vincular", "Desligado", { processo: null });
    });
  }

  function formExigencia(id) {
    modal(`<h2>Registrar exigência do INSS</h2><p class="muted">Prazo de ${S.exigenciaDias} dias corridos a partir da ciência. O caso passa para ${esc(nomesCfg("exigencias").split(",")[0] || "quem cuida das exigências")}.</p>
      <label class="f">O que o INSS pediu *</label><textarea id="eTxt"></textarea>
      <div class="g2"><div><label class="f">Data da ciência</label><input type="date" id="eCi" value="${hoje()}"></div><div><label class="f">Dias de prazo</label><input type="number" id="eDias" value="${S.exigenciaDias}" min="1" max="365"></div></div>
      <div class="acts"><button class="btn" id="eVolta">Voltar</button><button class="btn primary" id="eOk">Registrar</button></div>`, () => {
      $("#eTxt").focus();
      $("#eVolta").onclick = () => abrirCaso(id);
      $("#eOk").onclick = async () => { await acao(() => api("POST", "/casos/" + id + "/exigencia", { texto: $("#eTxt").value, ciencia: $("#eCi").value, dias: Number($("#eDias").value) }), "Exigência registrada"); abrirCaso(id); };
    });
  }
  function formCumprida(id) {
    modal(`<h2>Exigência cumprida</h2><p class="muted">O caso volta para “Protocolado – em análise”.</p>
      <div class="g2"><div><label class="f">Cumprida em</label><input type="date" id="kEm" value="${hoje()}"></div><div></div></div>
      <label class="f">Observação (o que foi juntado)</label><textarea id="kObs"></textarea>
      <div class="acts"><button class="btn" id="kVolta">Voltar</button><button class="btn primary" id="kOk">Confirmar</button></div>`, () => {
      $("#kVolta").onclick = () => abrirCaso(id);
      $("#kOk").onclick = async () => { await acao(() => api("POST", "/casos/" + id + "/exigencia/cumprida", { em: $("#kEm").value, obs: $("#kObs").value }), "Exigência cumprida"); abrirCaso(id); };
    });
  }

  window.ADM_INICIAR = iniciar;
  if (!window.ADM_DEMO) iniciar();
})();
