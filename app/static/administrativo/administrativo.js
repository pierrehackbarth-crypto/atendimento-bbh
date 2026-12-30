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
  const abertas = c => (c.exigencias || []).filter(e => !e.cumpridaEm);
  const itensAbertos = cs => cs.flatMap(c => { const a = abertas(c); return (a.length ? a : [{ id: "", texto: "", tipo: "Exigência", prazo: c.prazo }]).map(e => ({ c, e })); });
  const TIPO_COR = { "Exigência": ["#c2410c", "#ffedd5"], "Perícia médica": ["#7c3aed", "#ede9fe"], "Avaliação social": ["#0f766e", "#ccfbf1"], "Outro": ["#334155", "#e2e8f0"] };
  const tipoChip = t => { const k = TIPO_COR[t] || TIPO_COR.Outro; return `<span class="st" style="--st:${k[0]};--sb:${k[1]}">${esc(t || "Exigência")}</span>`; };
  function prazoDe(d) {
    if (!d) return `<span class="muted">sem prazo</span>`;
    const n = dias(d), k = n < 0 ? "v" : n <= 5 ? "p" : "ok";
    return `<span class="prazo ${k}">${dataBR(d)} · ${n < 0 ? `vencido há ${-n} dia(s)` : n === 0 ? "hoje" : `faltam ${n} dia(s)`}</span>`;
  }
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
    const doAviso = new URLSearchParams(location.search).get("caso");  // vindo do sininho: abre o caso
    if (doAviso) { history.replaceState(null, "", location.pathname + location.hash); abrirCaso(doAviso); }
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
    const itensExi = itensAbertos(exi), vencendo = itensExi.filter(x => x.e.prazo && dias(x.e.prazo) <= 5).length;
    const semTram = [...req, ...ana, ...exi].filter(c => prot(c) && !(c.tram || {}).processo).length;
    const abas = [["requerimentos", "Requerimentos iniciais", req.length], ["exigencias", "Exigências e prazos", itensExi.length], ["analise", "Em análise no INSS", ana.length],
      ["resultados", "Resultados", res.length], ["cumpridas", "Exigências cumpridas", 0], ["inss", "E-mails do INSS sem caso", S.inssSemCaso.length]];
    if (S.eu.gestor) abas.push(["config", "Quem faz o quê", 0]);
    const qtd = st => req.filter(c => c.status === st).length;
    $("#app").innerHTML = `${window.ADM_API ? `<div class="demo">Demonstração com dados fictícios: nada aqui é real e nada é gravado no Tramitação.</div>` : ""}
    <section class="hero"><div class="in">
      <h1>Processo Administrativo</h1>
      <div class="sub">Requerimentos iniciais do INSS (${esc(nomesCfg("requerimentos") || "Lana")}) · exigências e prazos administrativos (${esc(nomesCfg("exigencias") || "Helena")}) · Tramitação Inteligente ${S.tramitacaoConectado ? "conectado" : "<b>não conectado</b>"}</div>
      <div class="acoes"><button class="btn primary" id="novo">+ Novo requerimento</button><button class="btn" id="importar">Importar planilhas de controle</button>${podeCompletar() ? `<button class="btn" id="completarCpf">Completar CPFs a partir de outros registros</button>` : ""}${S.eu.tramitacao && S.tramitacaoConectado ? `<button class="btn" id="gerid">Buscar exigências no GerID</button>` : ""}<a class="btn" href="/painel/">Abrir o Meu Painel</a></div>
      ${linhaGerid()}
      <div class="cont">
        <button data-ir="requerimentos" data-st="A fazer"><b>${qtd("A fazer")}</b><span>A fazer</span></button>
        <button data-ir="requerimentos" data-st="Faltam documentos"><b>${qtd("Faltam documentos")}</b><span>Faltam documentos</span></button>
        <button data-ir="requerimentos" data-st="Pronto para protocolo"><b>${qtd("Pronto para protocolo")}</b><span>Prontos para protocolar</span></button>
        <button data-ir="exigencias" class="${vencendo ? "alerta" : ""}"><b>${itensExi.length}</b><span>Exigências, perícias e avaliações em aberto (${vencendo} vencendo ou vencidas)</span></button>
        <button data-ir="analise"><b>${ana.length}</b><span>Em análise no INSS</span></button>
        <button data-ir="analise" class="${semTram ? "alerta" : ""}"><b>${semTram}</b><span>Protocolados sem processo no Tramitação</span></button>
      </div></div></section>
    <main class="wrap">
      <nav class="abas">${abas.map(([k, t, n]) => `<button data-aba="${k}" class="${ABA === k ? "on" : ""}">${t}${n ? `<span class="n">${n}</span>` : ""}</button>`).join("")}</nav>
      ${["requerimentos", "exigencias", "analise", "resultados", "cumpridas"].includes(ABA) ? `<div class="filtro"><input type="search" id="busca" placeholder="Buscar cliente, CPF ou protocolo" value="${esc(FILTRO.q)}">
        <label class="pes"><input type="checkbox" id="meus" ${FILTRO.meus ? "checked" : ""}> Só os que estão comigo</label></div>` : ""}
      ${({ requerimentos: () => telaReq(req), exigencias: () => telaExi(exi), analise: () => telaAnalise(ana), resultados: () => telaRes(res), cumpridas: telaCumpridas, inss: telaInss, config: telaConfig })[ABA]()}
    </main>`;
    ligar();
  }
  /* ---------------- GerID (INSS) pelo Tramitação: exigências e situação dos requerimentos, só leitura ---------------- */
  function linhaGerid() {
    if (!S.tramitacaoConectado || !S.gerid) return "";
    const g = S.gerid, r = g.ultimoResultado || {};
    const auto = g.auto === false ? "busca automática desligada" : "busca automática a cada 2 horas (traz o que foi sincronizado pela extensão no GerID)";
    if (g.ultimoErro) return `<div class="sub gerid">GerID: <b>erro na última busca</b> (${esc(g.ultimoErro)}) · ${auto}</div>`;
    if (!g.ultima) return `<div class="sub gerid">GerID: ainda não buscado <button class="btn sm" id="geridAjuda">como sincronizar</button> · ${auto}</div>`;
    return `<div class="sub gerid">GerID: última busca ${quando(g.ultima)} · ${r.exigencias || 0} exigência(s) e ${r.movimentos || 0} situação(ões) novas, ${r.casos || 0} caso(s) atualizados
      ${g.jaVeio ? "" : ` · <b>nada veio do GerID até agora</b>`} <button class="btn sm" id="geridAjuda">${g.jaVeio ? "como sincronizar" : "o que fazer"}</button> · ${auto}</div>`;
  }
  function ajudaGerid(extra) {
    const g = S.gerid || {}, podeAuto = S.eu.gestor || S.eu.admin;
    modal(`<h2>Exigências do INSS pelo GerID</h2>
      ${extra || ""}
      <p>O THANOS lê do Tramitação Inteligente as <b>exigências do INSS</b> e a <b>situação dos requerimentos</b> que o Tramitação traz do GerID. Nada é gravado lá. Cada exigência entra no caso pelo protocolo, com o prazo de ${S.exigenciaDias} dias da ciência, e vai para ${esc(nomesCfg("exigencias") || "a pessoa das exigências")}. O que não tiver caso aparece em “E-mails do INSS sem caso”.</p>
      <p>Quem leva os dados do GerID para o Tramitação é a <b>extensão do Tramitação Inteligente no Chrome</b>: ela só envia quando alguém sincroniza. A busca do THANOS (pelo botão ou a cada 2 horas) traz o que já foi sincronizado por lá.</p>
      ${g.jaVeio ? "" : `<p><b>Até agora o Tramitação não mandou nada do GerID.</b> Para começar:</p>`}
      <ol><li>No Chrome, instale a extensão “Tramitação Inteligente” (Chrome Web Store) e entre com o usuário do escritório no Tramitação.</li>
      <li>Abra o GerID (sistema do INSS) e entre com o acesso de advogado.</li>
      <li>Com o GerID aberto, clique no ícone da extensão e escolha <b>“Sincronizar com o Tramitação”</b>. A extensão envia a situação dos requerimentos e mostra quais entraram em exigência.</li>
      <li>Volte aqui e clique em “Buscar exigências no GerID”.</li>
      <li>Repita a sincronização com frequência (por exemplo, todo dia de manhã): exigência que não foi sincronizada não chega ao THANOS.</li></ol>
      <p class="muted">A sincronização só funciona se a integração com o GerID estiver liberada para o escritório no Tramitação. Se a opção não aparecer na extensão, o suporte do Tramitação libera.</p>
      ${podeAuto ? `<label style="display:block;margin-top:10px"><input type="checkbox" id="geridAuto" ${g.auto === false ? "" : "checked"}> Buscar sozinho a cada 2 horas</label>` : ""}
      <div class="acts"><button class="btn" data-fechar>Fechar</button></div>`, () => {
      const a = $("#geridAuto"); if (a) a.onchange = () => acao(() => api("PUT", "/gerid/config", { auto: a.checked }), a.checked ? "Busca automática ligada" : "Busca automática desligada");
    });
  }
  async function buscarGerid() {
    const b = $("#gerid"); if (b) { b.disabled = true; b.textContent = "Buscando no GerID…"; }
    try {
      const r = await api("POST", "/gerid/buscar");
      await carregar();
      const msg = `${r.exigencias} exigência(s) e ${r.movimentos} situação(ões) novas · ${r.casos} caso(s) atualizados` + (r.semCaso ? ` · ${r.semCaso} sem caso` : "") + (r.semProtocolo ? ` · ${r.semProtocolo} sem protocolo` : "");
      if (!r.jaVeio) ajudaGerid(`<p class="tag aviso">Busca feita: ${esc(msg)}.</p>`); else toast(msg);
    } catch (e) { toast(e.message, true); if (b) { b.disabled = false; b.textContent = "Buscar exigências no GerID"; } }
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
    const todos = itensAbertos(filtrar(exi)).sort((a, b) => String(a.e.prazo || "9").localeCompare(String(b.e.prazo || "9")));
    if (!todos.length) return `<div class="vazio">Nenhuma exigência aberta. Quando o INSS mandar exigência (e-mail lido no Meu Painel), quando alguém registrar uma ou quando a planilha de controle for importada, ela aparece aqui.</div>`;
    const tipos = ["Exigência", "Perícia médica", "Avaliação social"];
    const cnt = f => todos.filter(f).length;
    const FT = FILTRO.tipo || "";
    const filtros = { "": () => true, vencidas: x => x.e.prazo && dias(x.e.prazo) < 0, semana: x => x.e.prazo && dias(x.e.prazo) >= 0 && dias(x.e.prazo) <= 7 };
    tipos.forEach(t => { filtros[t] = x => (x.e.tipo || "Exigência") === t; });
    const its = todos.filter(filtros[FT] || filtros[""]);
    const chipT = (k, rot, st) => `<button data-tipo="${esc(k)}" class="${FT === k ? "on" : ""}" style="${st}">${rot}<b>${cnt(filtros[k])}</b></button>`;
    return `<div class="chips">${chipT("", "Todos", "--st:#431407;--sb:#ffedd5")}${chipT("vencidas", "Vencidos", "--st:#b91c1c;--sb:#fee2e2")}${chipT("semana", "Próximos 7 dias", "--st:#b45309;--sb:#fef3c7")}
      ${tipos.map(t => chipT(t, t === "Exigência" ? "Exigências" : t === "Perícia médica" ? "Perícias médicas" : "Avaliações sociais", `--st:${TIPO_COR[t][0]};--sb:${TIPO_COR[t][1]}`)).join("")}</div>
      <div class="row" style="justify-content:space-between;margin-bottom:10px"><span class="muted">${its.length} item(ns) em aberto, do prazo mais próximo para o mais distante. Clique na linha para abrir o caso.</span>
      <button class="btn sm" id="baixarExi">Baixar planilha (Excel)</button></div>
      <div class="tabela"><table><thead><tr><th>Prazo final</th><th>Tipo</th><th>Cliente</th><th>CPF</th><th>Protocolo</th><th>O que o INSS pediu</th><th>Com</th><th>Tramitação</th></tr></thead><tbody>${its.map(({ c, e }) =>
      `<tr class="lin" data-caso="${esc(c.id)}"><td>${prazoDe(e.prazo)}</td><td>${tipoChip(e.tipo)}</td><td class="cli">${esc(c.cliente)}<div class="muted">${esc(c.servico || "")}</div></td>
        <td style="white-space:nowrap">${esc(c.cpf || "")}</td><td>${esc(prot(c))}</td><td style="max-width:380px">${esc((e.texto || "").slice(0, 220))}${e.ciencia ? `<div class="muted">ciência ${dataBR(e.ciencia)}</div>` : ""}</td>
        <td>${pessoa(c.resp)}</td><td>${e.tramAtividade ? `<span class="tag ok">no Tramitação</span>` : tramTag(c)}</td></tr>`).join("")}</tbody></table></div>`;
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
  function telaCumpridas() {
    const q = FILTRO.q.toLowerCase();
    const hs = (S.cumpridas || []).filter(h => !q || (h.cliente + " " + h.cpf + " " + h.protocolo + " " + h.objeto).toLowerCase().includes(q))
      .sort((a, b) => String(b.em).localeCompare(String(a.em)));
    const doThanos = S.casos.flatMap(c => (c.exigencias || []).filter(e => e.cumpridaEm && !e.planilha).map(e => ({ cliente: c.cliente, cpf: c.cpf, protocolo: prot(c), objeto: e.texto, em: e.cumpridaEm, caso: c.id })))
      .filter(h => !q || (h.cliente + " " + h.protocolo + " " + h.objeto).toLowerCase().includes(q));
    const todas = [...doThanos, ...hs];
    if (!todas.length) return `<div class="vazio">Nenhuma exigência cumprida ainda. Importe a aba CUMPRIDOS da planilha da Helena em “Importar planilhas de controle”.</div>`;
    return `<p class="muted">${todas.length} exigência(s) cumprida(s)${todas.length > 400 ? ", mostrando as 400 mais recentes (use a busca)" : ""}.</p>
      <div class="tabela"><table><thead><tr><th>Cumprida em</th><th>Cliente</th><th>CPF</th><th>Protocolo</th><th>Objeto</th></tr></thead><tbody>${todas.slice(0, 400).map(h =>
      `<tr${h.caso ? ` class="lin" data-caso="${esc(h.caso)}"` : ""}><td>${dataBR(h.em)}</td><td class="cli">${esc(h.cliente)}</td><td style="white-space:nowrap">${esc(h.cpf || "")}</td><td>${esc(h.protocolo)}</td><td>${esc(h.objeto)}</td></tr>`).join("")}</tbody></table></div>`;
  }

  /* ---------------- planilhas de controle (lidas aqui no navegador) ---------------- */
  const titulo = n => /[a-zà-ú]/.test(n) && /[A-ZÀ-Ú]/.test(n) ? n : n.toLowerCase().replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toUpperCase()).replace(/ (Da|De|Do|Das|Dos|E) /g, x => x.toLowerCase());
  const dataDe = v => {
    if (typeof v === "number" && v > 3000 && v < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5); return d.toISOString().slice(0, 10); }
    if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;
    const m = String(v || "").match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
  };
  const semAc = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
  const TIPOS = { exigencias: "Exigências abertas", cumpridas: "Exigências cumpridas (histórico)", iniciais: "Requerimentos iniciais a fazer", reaberturas: "Reaberturas a fazer" };
  function lerPlanilha(wb, arquivo) {
    const grupos = [];
    for (const aba of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[aba], { header: 1, raw: true, defval: "" });
      let h = -1, cab = [];
      for (let i = 0; i < Math.min(rows.length, 8); i++) { const c = rows[i].map(semAc); if (c.some(x => x === "CLIENTE" || x === "NOME")) { h = i; cab = c; break; } }
      if (h < 0) continue;
      const col = (...ts) => cab.findIndex(x => ts.some(t => x.startsWith(t)));
      const iCli = col("CLIENTE", "NOME"), iProt = col("PROTOCOLO"), iCpf = col("CPF"), iPrazo = col("PRAZO"), iObj = col("OBJETO"),
        iTexto = col("TIPO", "OBS"), iData = col("FATOS", "DATA"), iEsp = col("ESPECIE"), iPrev = col("PREVISAO"), iBen = col("BENEFICIO"),
        iPend = col("PENDENCIA"), iObs = col("OBSERVA");
      const tipo = iProt >= 0 && iObj >= 0 ? "cumpridas" : iProt >= 0 && iPrazo >= 0 ? "exigencias" : iEsp >= 0 ? "iniciais" : iBen >= 0 ? "reaberturas" : "";
      if (!tipo) continue;
      const linhas = [];
      for (const r of rows.slice(h + 1)) {
        const cli = String(r[iCli] || "").trim(), prot = String(r[iProt] ?? "").trim();
        if (!cli && !prot) continue;
        if (semAc(cli) === "CLIENTE" || semAc(cli) === "NOME") continue;
        const x = { cliente: titulo(cli.replace(/\s+/g, " ")) };
        if (tipo === "exigencias" || tipo === "cumpridas") { x.protocolo = prot; x.cpf = String(r[iCpf] || "").trim(); }
        if (tipo === "exigencias") { x.texto = String(r[iTexto] || "").trim(); x.prazo = dataDe(r[iPrazo]); }
        if (tipo === "cumpridas") { x.texto = String(r[iObj] || "").trim(); x.em = dataDe(r[iData]); }
        if (tipo === "iniciais") { x.servico = String(r[iEsp] || "").trim(); x.aguardar = dataDe(r[iPrev]); x.faltantes = String(r[iPend] ?? "").trim(); x.obs = String(r[iObs] || "").trim(); }
        if (tipo === "reaberturas") { x.servico = String(r[iBen] || "").trim(); x.faltantes = String(r[iPend] ?? "").trim(); x.obs = String(r[iObs] || "").trim(); }
        linhas.push(x);
      }
      if (linhas.length) grupos.push({ arquivo, aba, tipo, linhas });
    }
    return grupos;
  }
  async function carregarXLSX() {
    if (window.XLSX) return;
    await new Promise((ok, erro) => { const sc = document.createElement("script"); sc.src = "/ficha/vendor/xlsx.full.min.js"; sc.onload = ok; sc.onerror = () => erro(new Error("Não consegui carregar o leitor de planilhas")); document.head.appendChild(sc); });
  }
  function formImportar() {
    const optP = sel => `<option value="">— a distribuir (a Bruna escolhe) —</option>` + S.pessoas.map(p => `<option value="${esc(p.id)}" ${sel === p.id ? "selected" : ""}>${esc(p.nome)}</option>`).join("");
    const padrao = { exigencias: S.config.exigencias[0] || "", iniciais: S.config.requerimentos[0] || "", reaberturas: "", cumpridas: "" };
    modal(`<h2>Importar planilhas de controle</h2>
      <p class="muted">Escolha uma ou mais planilhas (.xlsx). O sistema reconhece pelas colunas: <b>exigências abertas</b> (Protocolo, Nome, CPF, Tipo/Obs, Prazo), <b>exigências cumpridas</b> (Protocolo, Objeto, data), <b>requerimentos iniciais</b> (Cliente, Espécie, Previsão de protocolo, Pendências) e <b>reaberturas</b> (Cliente, Benefício, Pendências). A planilha é lida aqui no computador; só os casos vão para o THANOS. Nada é duplicado: a mesma exigência é achada pelo protocolo e o mesmo requerimento pelo nome e espécie.</p>
      <input type="file" id="iArq" accept=".xlsx,.xls" multiple>
      <div id="iPrev"></div>
      <div class="acts"><button class="btn" data-fechar>Cancelar</button><button class="btn primary" id="iOk" disabled>Importar</button></div>`, () => {
      let grupos = [];
      $("#iArq").onchange = async e => {
        $("#iPrev").innerHTML = `<p class="muted">Lendo…</p>`;
        try {
          await carregarXLSX(); grupos = [];
          for (const f of e.target.files) grupos.push(...lerPlanilha(XLSX.read(await f.arrayBuffer(), { type: "array" }), f.name));
        } catch (err) { $("#iPrev").innerHTML = `<p class="tag erro">${esc(err.message)}</p>`; return; }
        if (!grupos.length) { $("#iPrev").innerHTML = `<p class="tag erro">Não achei nenhuma aba conhecida nessas planilhas.</p>`; return; }
        $("#iPrev").innerHTML = grupos.map((g, i) => `<div class="quem"><label class="pes"><input type="checkbox" data-g="${i}" checked> <b>${esc(TIPOS[g.tipo])}</b></label>
          <div class="muted">${esc(g.arquivo)} › aba “${esc(g.aba)}” · ${g.linhas.length} linha(s)</div>
          ${g.tipo !== "cumpridas" ? `<label class="f">Quem recebe</label><select data-resp="${i}">${optP(padrao[g.tipo])}</select>` : `<div class="muted">Vai para a aba “Exigências cumpridas” e para o histórico do caso com o mesmo protocolo.</div>`}</div>`).join("")
          + (grupos.filter(g => g.tipo === "exigencias").length > 1 ? `<p class="muted">Há mais de uma aba de exigências (as duas planilhas têm a lista). Pode deixar as duas marcadas: as repetidas são puladas.</p>` : "");
        $("#iOk").disabled = false;
      };
      $("#iOk").onclick = async () => {
        $("#iOk").disabled = true; $("#iOk").textContent = "Importando…";
        let tot = { criados: 0, atualizados: 0, pulados: 0 };
        try {
          for (const [i, g] of grupos.entries()) {
            if (!document.querySelector(`[data-g="${i}"]`).checked) continue;
            const sel = document.querySelector(`[data-resp="${i}"]`);
            const r = await api("POST", "/importar", { tipo: g.tipo, linhas: g.linhas, ...(sel ? { resp: sel.value || null } : {}) });
            for (const k in tot) tot[k] += r[k] || 0;
          }
          fechar(); toast(`${tot.criados} novo(s), ${tot.atualizados} atualizado(s), ${tot.pulados} já existiam`); await carregar();
        } catch (err) { toast(err.message, true); $("#iOk").disabled = false; $("#iOk").textContent = "Importar"; }
      };
    });
  }
  async function baixarExigencias() {
    try { await carregarXLSX(); } catch (e) { toast(e.message, true); return; }
    const linhas = itensAbertos(doStatus(S.status.exigencia)).sort((a, b) => String(a.e.prazo || "9").localeCompare(String(b.e.prazo || "9")))
      .map(({ c, e }) => ({ Protocolo: prot(c), Nome: c.cliente, CPF: c.cpf || "", "Situação": "EXIGÊNCIA", TIPO: e.texto || e.tipo || "",
        "PRAZO FINAL": e.prazo ? dataBR(e.prazo) : "", Categoria: e.tipo || "Exigência", Com: primeiro(c.resp) }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(linhas), "EXIGÊNCIAS");
    XLSX.writeFile(wb, `exigencias-${hoje()}.xlsx`);
  }

  function telaInss() {
    if (!S.inssSemCaso.length) return `<div class="vazio">Todos os e-mails do INSS lidos já estão ligados a um caso.</div>`;
    return `<p class="muted">E-mails de status do INSS cujo protocolo ainda não está em nenhum caso. Ligue cada um ao caso no Meu Painel (aba E-mails do INSS) ou abra um requerimento com o protocolo.</p>
      <div class="lst">${S.inssSemCaso.slice().reverse().map(x => `<div class="inss"><b>Protocolo ${esc(x.protocolo)}</b> · ${chip(x.status || "")}
        <div class="muted">${esc(x.servico || "")} · ${quando(x.em)}</div><pre>${esc(x.despacho || "")}</pre>
        <div class="row" style="margin-top:8px"><button class="btn sm" data-novo-prot="${esc(x.protocolo)}" data-novo-serv="${esc(x.servico || "")}">Abrir requerimento com este protocolo</button></div></div>`).join("")}</div>`;
  }
  /* completar CPFs: requerimentos sem CPF recebem o CPF de outro registro com o mesmo nome (o servidor nunca devolve o CPF) */
  const podeCompletar = () => S.eu.gestor || (S.config.requerimentos || []).includes(S.eu.id) || (S.config.exigencias || []).includes(S.eu.id);
  const FONTE_CPF = { casos: "outro requerimento", saidos: "caso que já saiu do Administrativo", cumpridas: "exigências cumpridas" };
  async function formCompletarCpf() {
    let sim;
    try { sim = await api("POST", "/casos/completar-cpf", { simular: true }); } catch (e) { toast(e.message, true); return; }
    const podeTram = S.eu.tramitacao && S.tramitacaoConectado, n = sim.preenchidos.length;
    modal(`<h2>Completar CPFs a partir de outros registros</h2>
      <p class="muted">Simulação: nada foi gravado ainda. Só recebe o CPF o requerimento cujo nome tem exatamente um CPF válido em outro registro do THANOS. Nenhum CPF já preenchido é trocado.</p>
      <p><b>${n}</b> requerimento(s) podem receber o CPF · <b>${sim.ambiguos.length}</b> nome(s) com mais de um CPF (conferir à mão) · <b>${sim.semFonte.length}</b> sem CPF em nenhum registro.</p>
      ${n ? `<details><summary>Ver os ${n} que vão receber o CPF</summary><div class="hist">${sim.preenchidos.map(p => `<div>${esc(p.cliente)} <i>(de ${esc(FONTE_CPF[p.fonte] || p.fonte)})</i></div>`).join("")}</div></details>` : ""}
      ${sim.ambiguos.length ? `<details open><summary>Conferir os ambíguos</summary><div class="hist">${sim.ambiguos.map(a => `<div>${esc(a.cliente)}: ${a.qtdCpfs} CPFs diferentes (${a.fontes.map(f => esc(FONTE_CPF[f] || f)).join(", ")}) ${a.casos.map(id => `<button class="btn sm" data-abrir="${esc(id)}">abrir</button>`).join(" ")}</div>`).join("")}</div></details>` : ""}
      ${n && podeTram ? `<label style="display:block;margin-top:10px"><input type="checkbox" id="ccTram" checked> Já procurar cada um no Tramitação pelo CPF depois de gravar</label>` : ""}
      ${n && !podeTram ? `<p class="muted">Depois de gravar, use “Achar no Tramitação pelo CPF” em cada caso${S.tramitacaoConectado ? "" : " (o Tramitação não está conectado)"}.</p>` : ""}
      <div id="ccProg" class="muted"></div>
      <div class="acts"><button class="btn" data-fechar>Fechar</button>${n ? `<button class="btn primary" id="ccOk">Gravar ${n} CPF(s)</button>` : ""}</div>`, () => {
      document.querySelectorAll("#modalCorpo [data-abrir]").forEach(b => b.onclick = () => { fechar(); abrirCaso(b.dataset.abrir); });
      const ok = $("#ccOk"); if (!ok) return;
      ok.onclick = async () => {
        ok.disabled = true; ok.textContent = "Gravando…";
        const tram = $("#ccTram") && $("#ccTram").checked;
        try {
          const r = await api("POST", "/casos/completar-cpf", { simular: false });
          let achou = 0, nao = 0, erro = "";
          if (tram) for (let i = 0; i < r.preenchidos.length; i++) {
            $("#ccProg").textContent = `Procurando no Tramitação: ${i + 1} de ${r.preenchidos.length}…`;
            try { const t = await api("POST", "/casos/" + r.preenchidos[i].id + "/tramitacao/buscar"); (t.clientes || []).length ? achou++ : nao++; }
            catch (e) { nao++; erro = e.message; if (/429|limite|muitas/i.test(e.message)) await new Promise(f => setTimeout(f, 3000)); }
          }
          fechar();
          toast(`${r.preenchidos.length} CPF(s) gravados` + (tram ? ` · ${achou} achados no Tramitação, ${nao} não achados` + (erro ? ` (último erro: ${erro})` : "") : ""), !!erro);
          await carregar();
        } catch (e) { toast(e.message, true); ok.disabled = false; ok.textContent = `Gravar ${n} CPF(s)`; }
      };
    });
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
    document.querySelectorAll(".chips [data-tipo]").forEach(b => b.onclick = () => { FILTRO.tipo = b.dataset.tipo; desenhar(); });
    document.querySelectorAll(".chips [data-st]").forEach(b => b.onclick = () => { FILTRO.st = b.dataset.st; desenhar(); });
    document.querySelectorAll("[data-caso]").forEach(el => { el.onclick = () => abrirCaso(el.dataset.caso); el.onkeydown = e => { if (e.key === "Enter") abrirCaso(el.dataset.caso); }; });
    document.querySelectorAll("[data-novo-prot]").forEach(b => b.onclick = () => formNovo({ protocolo: b.dataset.novoProt, servico: b.dataset.novoServ }));
    const n = $("#novo"); if (n) n.onclick = () => formNovo();
    const im = $("#importar"); if (im) im.onclick = formImportar;
    const cc = $("#completarCpf"); if (cc) cc.onclick = formCompletarCpf;
    const gb = $("#gerid"); if (gb) gb.onclick = buscarGerid;
    const ga = $("#geridAjuda"); if (ga) ga.onclick = () => ajudaGerid();
    const be = $("#baixarExi"); if (be) be.onclick = baixarExigencias;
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
        
        ${p ? `<button class="btn sm perigo" id="tDesligar">Desligar</button>` : ""}
      </div>
      ${cl && !p && !prot(c) ? `<p class="muted" style="margin:8px 0 0">Depois do protocolo no INSS, informe o número acima e crie o processo no Tramitação.</p>` : ""}
      ${cl && !p && prot(c) && !S.eu.gravarTramitacao ? `<p class="muted" style="margin:8px 0 0">Para criar o processo no Tramitação, o administrador libera “Gravar no Tramitação” para você em Usuários.</p>` : ""}
      ${t.atualizadoEm ? `<p class="muted" style="margin:6px 0 0">Consultado em ${quando(t.atualizadoEm)}</p>` : ""}</div>`;
  }

  function linhaHist(h) {
    const quem = h.u ? esc(primeiro(h.u)) : "Sistema";
    const t = { start: "abriu o caso", status: `mudou o status: ${esc(h.de || "")} → <b>${esc(h.para_status || "")}</b>`, inss: `e-mail do INSS: <b>${esc(h.status || "")}</b>`,
      cumprida: `marcou como feito: ${esc(h.item || "")} ${esc((h.texto || "").slice(0, 80))}`, importado: `importou da planilha${h.para ? " para " + esc(primeiro(h.para)) : ""}`, cpf: `completou o CPF a partir de outro registro (${esc(FONTE_CPF[h.fonte] || h.fonte || "")})`, atribuir: `passou para ${esc(primeiro(h.para))}${h.recado ? ` (${esc(h.recado)})` : ""}`, encaminhar: `encaminhou (${esc(h.etapaDe || "")} → ${esc(h.etapaPara || "")})`,
      tramitacao: { criar: "criou o processo no Tramitação", vincular: "ligou ao processo do Tramitação", prazo: "lançou o prazo da exigência no Tramitação" }[h.tipo] || "Tramitação" }[h.a] || esc(h.a);
    return `<div>${quem} ${t}<br><i>${quando(h.t)}</i></div>`;
  }

  /* aviso ao cliente pelo WhatsApp (app/static/painel/avisos.js, rotas do Meu Painel) */
  async function apiPainel(metodo, url, corpo) {
    if (window.ADM_API) return window.ADM_API(metodo, "/painel" + url, corpo);
    const o = { method: metodo, credentials: "same-origin", headers: {} };
    if (metodo !== "GET") o.headers["X-CSRF-Token"] = CSRF;
    if (corpo !== undefined) { o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(corpo); }
    const r = await fetch("/painel/api" + url, o);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof j.detail === "string" ? j.detail : ("Erro " + r.status));
    return j;
  }
  function avisar(c, item, depois) {
    window.AVISOS.abrir({ caso: c, item, eu: { id: S.eu.id, nome: S.eu.nome || "" }, modelos: S.avisosModelos || {},
      modal, fechar, toast, api: apiPainel, nomePessoa: id => primeiro(id), depois });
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
        <button class="btn" id="cExig">${c.status === "Com exigência" ? "Registrar outro item (exigência, perícia, avaliação)" : "Registrar exigência do INSS"}</button>
        <a class="btn" href="/painel/">Encaminhar no Meu Painel</a></div>`
      : `<p class="muted">Este caso já saiu do Administrativo (${esc(c.etapa)}). Protocolo ${esc(prot(c))}.</p>`}
      ${blocoTram(c)}
      ${(c.exigencias || []).length ? `<div class="sec"><h3>Exigências, perícias e avaliações</h3>${abertas(c).sort((a, b) => String(a.prazo || "9").localeCompare(String(b.prazo || "9"))).map(e => `<div class="recado inss">
        <div class="row" style="justify-content:space-between">${tipoChip(e.tipo)} ${prazoDe(e.prazo)}</div><div style="margin:6px 0">${esc(e.texto)}</div>
        <div class="row">${noAdm ? `<label class="muted">Prazo final <input type="date" data-iprazo="${esc(e.id)}" value="${esc(e.prazo || "")}" style="width:auto;min-height:38px"></label>
          <button class="btn sm primary" data-cumprir="${esc(e.id)}">${e.tipo === "Exigência" || !e.tipo ? "Cumprida" : "Realizada"}</button>` : ""}
          ${S.eu.gravarTramitacao && noAdm && e.prazo && ((c.tram || {}).processo || (c.tram || {}).cliente) && !e.tramAtividade ? `<button class="btn sm" data-tprazo="${esc(e.id)}">Lançar no Tramitação</button>` : ""}
          ${e.tramAtividade ? `<span class="tag ok">no Tramitação</span>` : ""}${e.ciencia ? `<span class="muted">ciência ${dataBR(e.ciencia)}</span>` : ""}
          ${window.AVISOS && noAdm ? (() => { const av = window.AVISOS.avisoDoItem(c, e.id); return `<button class="btn sm" data-avisar="${esc(e.id)}">${av ? "Avisar de novo" : "Avisar cliente no WhatsApp"}</button>${av ? `<span class="tag ok">avisado ✓ ${esc(primeiro(av.u))} ${dataBR(av.em.slice(0, 10))}</span>` : ""}`; })() : ""}</div>
          ${e.hora || e.local ? `<div class="muted" style="margin-top:4px">${e.hora ? "às " + esc(e.hora) : ""}${e.hora && e.local ? " · " : ""}${esc(e.local || "")}</div>` : ""}</div>`).join("")}
        ${(c.exigencias || []).filter(e => e.cumpridaEm).reverse().map(e => `<div class="recado" style="opacity:.85">${tipoChip(e.tipo)} ${esc(e.texto)}
          <div class="muted"><b>${e.tipo && e.tipo !== "Exigência" ? "realizada" : "cumprida"} em ${dataBR(e.cumpridaEm)}</b>${e.cumpridaPor ? " por " + esc(primeiro(e.cumpridaPor)) : ""}${e.obs ? " – " + esc(e.obs) : ""}</div></div>`).join("")}
        ${noAdm && abertas(c).length ? `<p class="muted">Para mudar um prazo (prorrogação pedida ao INSS), altere a data e clique em Salvar lá em cima.</p>` : ""}</div>` : ""}
      <div class="sec"><h3>Histórico</h3><div class="hist">${(c.hist || []).slice().reverse().map(linhaHist).join("") || "<i>sem registros</i>"}</div></div>
      <div class="acts"><button class="btn" data-fechar>Fechar</button></div>`, () => {
      const reabrir = async () => { await carregar(); abrirCaso(id); };
      const tr = async (url, ok, corpo) => { try { const r = await api("POST", "/casos/" + id + url, corpo); toast(ok); await reabrir(); return r; } catch (e) { toast(e.message, true); } };
      const sv = $("#cSalvar"); if (sv) sv.onclick = async () => {
        try {
          await api("PATCH", "/casos/" + id, { cliente: $("#cCli").value, cpf: $("#cCpf").value, cidade: $("#cCid").value, servico: $("#cServ").value, protocolo: $("#cProt").value,
            protocoloEm: $("#cDer").value, itens: [...document.querySelectorAll("[data-iprazo]")].map(i => ({ id: i.dataset.iprazo, prazo: i.value })), faltantes: $("#cFalt").value, aguardar: $("#cAg").value, obs: $("#cObs").value, status: $("#cSt").value });
          toast("Salvo"); await reabrir();
        } catch (e) { toast(e.message, true); }
      };
      const ce = $("#cExig"); if (ce) ce.onclick = () => formExigencia(id);
      document.querySelectorAll("[data-avisar]").forEach(x => x.onclick = () => avisar(c, x.dataset.avisar, reabrir));
      document.querySelectorAll("[data-cumprir]").forEach(x => x.onclick = () => formCumprida(id, x.dataset.cumprir));
      document.querySelectorAll("[data-tprazo]").forEach(x => x.onclick = () => { x.disabled = true; tr("/tramitacao/prazo", "Lançado no Tramitação", { item: x.dataset.tprazo }); });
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
      const dl = $("#tDesligar"); if (dl) dl.onclick = () => tr("/tramitacao/vincular", "Desligado", { processo: null });
    });
  }

  function formExigencia(id) {
    modal(`<h2>Registrar exigência do INSS</h2><p class="muted">O caso passa para ${esc(nomesCfg("exigencias").split(",")[0] || "quem cuida das exigências")}. Sem prazo final, conta ${S.exigenciaDias} dias corridos da ciência.</p>
      <label class="f">Tipo</label><select id="eTipo">${(S.tiposExigencia || ["Exigência", "Perícia médica", "Avaliação social", "Outro"]).map(t => `<option>${esc(t)}</option>`).join("")}</select>
      <label class="f">O que o INSS pediu *</label><textarea id="eTxt" placeholder="Ex.: CTPS, juntar médicos, corrigir assinatura"></textarea>
      <div class="g3"><div><label class="f">Data da ciência</label><input type="date" id="eCi" value="${hoje()}"></div><div><label class="f">Dias de prazo</label><input type="number" id="eDias" value="${S.exigenciaDias}" min="1" max="365"></div>
        <div><label class="f">ou prazo final / data marcada</label><input type="date" id="ePrazo"></div></div>
      <div class="acts"><button class="btn" id="eVolta">Voltar</button><button class="btn primary" id="eOk">Registrar</button></div>`, () => {
      $("#eTxt").focus();
      $("#eVolta").onclick = () => abrirCaso(id);
      $("#eOk").onclick = async () => { await acao(() => api("POST", "/casos/" + id + "/exigencia", { tipo: $("#eTipo").value, texto: $("#eTxt").value, ciencia: $("#eCi").value, dias: Number($("#eDias").value), prazo: $("#ePrazo").value }), "Registrado"); abrirCaso(id); };
    });
  }
  function formCumprida(id, item) {
    const c = S.casos.find(x => x.id === id) || {}; const e = (c.exigencias || []).find(x => x.id === item) || {};
    const resta = abertas(c).length - 1;
    modal(`<h2>${e.tipo && e.tipo !== "Exigência" ? esc(e.tipo) + " realizada" : "Exigência cumprida"}</h2><p class="muted">${esc(e.texto || "")}</p>
      <p class="muted">${resta > 0 ? `O caso continua com ${resta} item(ns) em aberto.` : "Era o último item em aberto: o caso volta para “Protocolado – em análise”."}</p>
      <div class="g2"><div><label class="f">Data</label><input type="date" id="kEm" value="${hoje()}"></div><div></div></div>
      <label class="f">Observação (o que foi juntado)</label><textarea id="kObs"></textarea>
      <div class="acts"><button class="btn" id="kVolta">Voltar</button><button class="btn primary" id="kOk">Confirmar</button></div>`, () => {
      $("#kVolta").onclick = () => abrirCaso(id);
      $("#kOk").onclick = async () => { await acao(() => api("POST", "/casos/" + id + "/exigencia/cumprida", { item, em: $("#kEm").value, obs: $("#kObs").value }), "Registrado"); abrirCaso(id); };
    });
  }

  window.ADM_INICIAR = iniciar;
  if (!window.ADM_DEMO) iniciar();
})();
