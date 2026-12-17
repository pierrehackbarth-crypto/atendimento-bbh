/*
 * THANOS – Financeiro (joia verde) · Complemento Positivo
 *
 * Veio da página "Prestação de contas" do claude.ai. A lógica da tela é a mesma; o que mudou:
 *   - os registros ficam no servidor do THANOS (/financeiro/api/complemento), com o login e as permissões de cada pessoa;
 *   - os comprovantes também ficam no servidor;
 *   - "Importar dados (JSON)" traz o que foi exportado da página antiga (os comprovantes não vêm junto);
 *   - cores no verde do módulo Financeiro.
 */
(() => {
  const $ = s => document.querySelector(s);
  const API = "/financeiro/api/complemento";
  const SIT = { pendente: "Não pagou", pago: "Pago", parcelado: "Parcelado", acordo: "Acordo" };
  const FORMA = { pix: "Pix", transferencia: "Transferência", dinheiro: "Dinheiro" };
  const TIPO = { judicial: "Judicial", administrativo: "Administrativo" };
  const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  const fmt = v => brl.format(v || 0);
  const parseBRL = s => {
    if (s == null) return 0;
    s = String(s).trim().replace(/[R$\s]/g, "");
    if (!s) return 0;
    if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
    const n = parseFloat(s);
    return isFinite(n) ? Math.round(n * 100) / 100 : 0;
  };
  const toInput = v => v ? v.toFixed(2).replace(".", ",") : "";
  const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const fmtDate = s => s ? s.split("-").reverse().join("/") : "";
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const devido = r => (r.situacao === "acordo" && r.valorAcordo > 0) ? r.valorAcordo : (r.honorarios || 0);
  const somaLegado = r => Math.round((r.pagamentos || []).reduce((a, p) => a + (p.valor || 0), 0) * 100) / 100;
  const recebido = r => r.situacao === "pago" ? devido(r) : (r.valorPago != null ? r.valorPago : somaLegado(r));
  const ultimoLegado = r => (r.pagamentos || []).slice().sort((a, b) => (a.data || "").localeCompare(b.data || "")).pop();
  const dataPag = r => r.dataPagamento || (ultimoLegado(r) || {}).data || "";
  const formaPag = r => FORMA[r.forma] || [...new Set((r.pagamentos || []).map(p => FORMA[p.forma]).filter(Boolean))].join(", ");
  const mesAtual = () => today().slice(0, 7);
  const fmtMes = m => { if (!m) return ""; const [y, mm] = m.split("-"); return ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][+mm - 1] + "/" + y; };
  const tutAtiva = r => !!(r.tutela && r.tutela.ativo && r.tutela.inicio);
  const valorMensal = t => Math.round((t.beneficio || 0) * (t.pct == null ? 30 : t.pct)) / 100;
  const valorMes = (t, m) => { const e = (t.meses || {})[m]; return e && e.valor != null ? e.valor : valorMensal(t); };
  function mesesTut(t) {
    if (!t || !t.inicio) return [];
    let fim = mesAtual(); if (t.fim && t.fim < fim) fim = t.fim;
    const out = []; let [y, m] = t.inicio.split("-").map(Number);
    while (out.length < 600) { const k = `${y}-${String(m).padStart(2, "0")}`; if (k > fim) break; out.push(k); if (++m > 12) { m = 1; y++; } }
    return out;
  }
  function tutResumo(t, de, ate) {
    const ms = mesesTut(t).filter(m => (!de || m >= de) && (!ate || m <= ate));
    const pg = ms.filter(m => (t.meses || {})[m] && t.meses[m].pago), ab = ms.filter(m => !((t.meses || {})[m] && t.meses[m].pago));
    const soma = l => Math.round(l.reduce((a, m) => a + valorMes(t, m), 0) * 100) / 100;
    return { meses: ms, pagos: pg, abertos: ab, recebido: soma(pg), aberto: soma(ab) };
  }
  const parcelasPagas = r => r.parcelas && devido(r) ? Math.min(Math.floor(recebido(r) / (devido(r) / r.parcelas) + 0.001), r.parcelas) : 0;
  const saldo = r => Math.max(Math.round((devido(r) - recebido(r)) * 100) / 100, 0);

  let records = [];
  let filt = { sit: "todos", tipo: "", q: "", ord: "recentes" };
  let editing = null;
  let readOnly = true;
  let podeRecibo = false;
  let carregado = false;

  /* ---------- Servidor do THANOS ---------- */
  let csrf = "";
  async function chamar(metodo, caminho, corpo, extra) {
    const headers = Object.assign({}, extra && extra.headers);
    if (metodo !== "GET") headers["X-CSRF-Token"] = csrf;
    let body;
    if (corpo instanceof Blob) body = corpo;
    else if (corpo !== undefined) { headers["Content-Type"] = "application/json"; body = JSON.stringify(corpo); }
    const r = await fetch(API + caminho, { method: metodo, credentials: "same-origin", cache: "no-store", headers, body });
    if (r.status === 401) { location.href = "/?next=/financeiro/complemento/"; throw { code: "login" }; }
    if (!r.ok) {
      let d = ""; try { d = (await r.json()).detail || ""; } catch (e) {}
      throw { code: r.status === 413 ? "too_large" : r.status === 415 ? "unsupported_type" : r.status === 403 ? "sem_permissao" : "erro", message: typeof d === "string" ? d : "" };
    }
    return r.json();
  }
  const msgErro = (e, padrao) => (e && e.message) || padrao;

  const store = {
    async init() {
      try {
        const s = await (await fetch(API + "/sessao", { credentials: "same-origin", cache: "no-store" })).json();
        if (!s.usuario) { location.href = s.semAcesso ? "/financeiro/complemento/" : "/?next=/financeiro/complemento/"; return; }
        csrf = s.csrf || "";
        readOnly = !s.usuario.perms.editar;
        $("#quem").textContent = s.usuario.nome || "";
        if (s.usuario.perms.rpv) $("#lnkRpv").classList.remove("hide");
        podeRecibo = !!s.usuario.perms.recibo;
        if (readOnly) applyReadOnly();
        await this.reload();
      } catch (e) {
        if (!(e && e.code === "login")) setStatus("Não foi possível carregar os dados do servidor. Recarregue a página.");
      }
    },
    async reload() {
      const { registros } = await chamar("GET", "/registros");
      records = registros; carregado = true; render(); setStatus();
      if (!this.linkFeito) {   // vindo do Meu Painel: ?id=registro abre a prestação; ?q=nome filtra a lista
        this.linkFeito = true;
        const u = new URLSearchParams(location.search), id = u.get("id"), q = u.get("q");
        if (q) { filt.q = q; $("#q").value = q; render(); }
        const r = id && records.find(x => x.id === id); if (r) openDlg(r);
      }
    },
    async save(rec) {
      const { registro } = await chamar("PUT", "/registros/" + encodeURIComponent(rec.id), rec);
      const i = records.findIndex(r => r.id === registro.id);
      if (i >= 0) records[i] = registro; else records.push(registro);
      render(); setStatus();
    },
    async saveMany(list, onProgress) {
      let done = 0;
      for (let i = 0; i < list.length; i += 500) {
        const parte = list.slice(i, i + 500);
        await chamar("POST", "/registros/lote", { registros: parte });
        done += parte.length; onProgress && onProgress(done);
      }
      await this.reload();
    },
    async remove(id) {
      await chamar("DELETE", "/registros/" + encodeURIComponent(id));
      records = records.filter(r => r.id !== id); render(); setStatus();
    }
  };

  function setStatus(msg) {
    const el = $("#statusLine");
    if (msg) { el.textContent = msg; return; }
    if (!carregado) return;
    const n = records.length;
    el.textContent = n + (n === 1 ? " prestação de contas cadastrada. " : " prestações de contas cadastradas. ")
      + "Dados guardados no servidor do THANOS." + (readOnly ? " Você tem acesso somente para leitura." : "");
  }
  function applyReadOnly() {
    ["#btnNew", "#btnImport", "#btnJsonImp", "#btnSave", "#btnDel", "#drop"].forEach(s => $(s).classList.add("hide"));
    $("#btnAnexar").disabled = true; $("#tAtivo").disabled = true;
    setStatus();
  }

  /* ---------- Renderização ---------- */
  function filtered() {
    const q = filt.q.trim().toLowerCase();
    let out = records.filter(r =>
      (filt.sit === "todos" || (filt.sit === "tutela" ? tutAtiva(r) : r.situacao === filt.sit)) &&
      (!filt.tipo || r.tipo === filt.tipo) &&
      (!q || [r.cliente, r.processo, r.obs].some(v => (v || "").toLowerCase().includes(q)))
    );
    const by = {
      recentes: (a, b) => (b.dataPrestacao || "").localeCompare(a.dataPrestacao || "") || (b.criadoEm || 0) - (a.criadoEm || 0),
      cliente: (a, b) => (a.cliente || "").localeCompare(b.cliente || "", "pt-BR"),
      saldo: (a, b) => saldo(b) - saldo(a)
    };
    return out.sort(by[filt.ord]);
  }

  function render() {
    const tot = records.reduce((a, r) => a + devido(r), 0);
    const rec = records.reduce((a, r) => a + Math.min(recebido(r), devido(r)), 0);
    const sal = records.reduce((a, r) => a + saldo(r), 0);
    $("#sTotal").textContent = fmt(tot);
    $("#sRec").textContent = fmt(rec);
    $("#sSal").textContent = fmt(sal);
    $("#bRec").style.width = tot ? (rec / tot * 100) + "%" : "0";
    $("#bSal").style.width = tot ? (sal / tot * 100) + "%" : "0";
    const c = { pendente: 0, parcelado: 0, acordo: 0, pago: 0 };
    records.forEach(r => { if (c[r.situacao] != null) c[r.situacao]++; });
    $("#counts").innerHTML =
      `<span>Não pagaram: <b>${c.pendente}</b></span><span>Parcelados: <b>${c.parcelado}</b></span><span>Acordos: <b>${c.acordo}</b></span><span>Pagos: <b>${c.pago}</b></span>` + (() => {
        const tr = records.filter(tutAtiva).map(r => tutResumo(r.tutela));
        if (!tr.length) return "";
        const ab = tr.reduce((a, x) => a + x.aberto, 0), nm = tr.reduce((a, x) => a + x.abertos.length, 0);
        return `<span>Tutela mensal: <b>${tr.length}</b> ${tr.length === 1 ? "cliente" : "clientes"}, <b>${nm}</b> ${nm === 1 ? "mês" : "meses"} em aberto (<b>${fmt(ab)}</b>)</span>`;
      })();

    const list = $("#list");
    if (!carregado) { list.innerHTML = `<div class="empty"><p>Carregando…</p></div>`; return; }
    if (!records.length) {
      list.innerHTML = `<div class="empty"><h2>Nenhuma prestação de contas ainda</h2><p>Cadastre a primeira para começar a acompanhar os honorários.</p>${readOnly ? "" : '<button class="btn primary" type="button" id="btnEmptyNew">＋ Nova prestação de contas</button>'}</div>`;
      const b = $("#btnEmptyNew"); if (b) b.onclick = () => openDlg(null);
      return;
    }
    const rows = filtered();
    let html = `<div class="row head"><div>Cliente</div><div>Processo</div><div class="r-right">Honorários</div><div class="r-right">Recebido</div><div class="r-right">Saldo</div><div>Situação</div><div></div></div>`;
    if (!rows.length) html += `<div class="empty"><p>Nenhum resultado para esse filtro.</p></div>`;
    rows.forEach(r => {
      const d = devido(r), rc = recebido(r), s = saldo(r);
      const pct = d ? Math.min(rc / d * 100, 100) : 0;
      const formas = formaPag(r);
      const dp = dataPag(r);
      const parc = r.situacao === "parcelado" && r.parcelas ? ` · ${parcelasPagas(r)}/${r.parcelas} parcelas` : "";
      html += `<div class="row item" data-id="${esc(r.id)}" tabindex="0" role="button" aria-label="Abrir ${esc(r.cliente)}">
        <div class="c-cli"><div class="cli">${esc(r.cliente)}</div><div class="sub">${dp ? "Pagamento em " + fmtDate(dp) : (r.dataPrestacao ? "Prestação em " + fmtDate(r.dataPrestacao) : "Sem data")}${formas ? " · " + esc(formas) : ""}${(r.anexos || []).length ? " · " + r.anexos.length + (r.anexos.length === 1 ? " comprovante" : " comprovantes") : ""}</div></div>
        <div class="c-proc"><div class="sub" style="color:var(--ink)">${esc(r.processo) || "—"}</div><div class="tipo">${TIPO[r.tipo] || ""}${parc}${tutAtiva(r) ? (() => { const t = tutResumo(r.tutela); return t.abertos.length ? `<span class="tut-tag ab">Tutela: ${t.abertos.length} em aberto</span>` : `<span class="tut-tag ok">Tutela em dia</span>`; })() : ""}</div></div>
        <div class="c-hon r-right num">${fmt(d)}${r.situacao === "acordo" && r.valorAcordo > 0 && r.valorAcordo !== r.honorarios ? `<div class="sub">de ${fmt(r.honorarios)}</div>` : ""}</div>
        <div class="c-rec r-right num">${fmt(rc)}<div class="prog"><span style="width:${pct}%"></span></div></div>
        <div class="c-sal r-right num" style="font-weight:700;color:${s > 0 ? "var(--pend)" : "var(--pago)"}">${fmt(s)}</div>
        <div class="c-vals num"><span>Devido <b>${fmt(d)}</b></span><span>Recebido <b>${fmt(rc)}</b></span><span>Saldo <b style="color:${s > 0 ? "var(--pend)" : "var(--pago)"}">${fmt(s)}</b></span></div>
        <div class="c-sit"><span class="pill ${esc(r.situacao)}">${SIT[r.situacao] || ""}</span></div>
        <div class="c-act row-act"></div>
      </div>`;
    });
    list.innerHTML = html;
  }

  $("#list").addEventListener("click", e => {
    const row = e.target.closest(".row.item");
    if (row) openDlg(records.find(r => r.id === row.dataset.id));
  });
  $("#list").addEventListener("keydown", e => {
    if ((e.key === "Enter" || e.key === " ") && e.target.matches(".row.item")) { e.preventDefault(); openDlg(records.find(r => r.id === e.target.dataset.id)); }
  });

  /* ---------- Filtros ---------- */
  $("#segSit").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    filt.sit = b.dataset.v;
    $("#segSit").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
    render();
  });
  $("#q").addEventListener("input", e => { filt.q = e.target.value; render(); });
  $("#fTipo").addEventListener("change", e => { filt.tipo = e.target.value; render(); });
  $("#fOrd").addEventListener("change", e => { filt.ord = e.target.value; render(); });

  const dlg = $("#dlg");
  /* ---------- Confirmação ---------- */
  function confirmar(texto, botao) {
    return new Promise(res => {
      const d = $("#dlgConf");
      $("#confText").textContent = texto; $("#confYes").textContent = botao || "Confirmar";
      const fim = v => { d.onclose = null; $("#confYes").onclick = $("#confNo").onclick = null; d.close(); res(v); };
      $("#confYes").onclick = () => fim(true); $("#confNo").onclick = () => fim(false);
      d.onclose = () => res(false);
      d.showModal(); $("#confNo").focus();
    });
  }

  /* ---------- Tutela mensal ---------- */
  function tutSync() {
    const t = editing.tutela || (editing.tutela = { ativo: false, pct: 30, meses: {} });
    t.ativo = $("#tAtivo").checked;
    t.beneficio = parseBRL($("#tBen").value);
    const pc = $("#tPct").value.trim(); t.pct = pc === "" ? 30 : parseBRL(pc);
    t.inicio = $("#tIni").value; t.fim = $("#tFim").value;
    t.meses = t.meses || {};
    $("#tBox").classList.toggle("hide", !t.ativo);
    renderTut();
  }
  function renderTut() {
    const t = editing.tutela; if (!t || !t.ativo) return;
    const res = tutResumo(t);
    $("#tRes").innerHTML = `<span>Honorário mensal <b class="num">${fmt(valorMensal(t))}</b></span>` + (res.meses.length
      ? `<span>Meses pagos <b>${res.pagos.length} de ${res.meses.length}</b></span><span>Recebido <b class="num">${fmt(res.recebido)}</b></span><span>Em aberto <b class="num" style="color:${res.aberto > 0 ? "var(--pend)" : "var(--pago)"}">${fmt(res.aberto)}</b></span>` : "");
    const ms = res.meses.slice().reverse(), dis = readOnly ? " disabled" : "";
    $("#tMeses").innerHTML = ms.length ? `<div class="tm head"><div>Competência</div><div>Valor (R$)</div><div>Pago</div><div>Data do pagamento</div><div>Forma</div></div>` + ms.map(m => {
      const e = t.meses[m] || {}, pago = !!e.pago;
      return `<div class="tm${pago ? "" : " aberto"}" data-m="${m}"><div class="comp">${fmtMes(m)}</div>
        <div><input data-f="valor" inputmode="decimal" class="num" value="${toInput(valorMes(t, m))}" aria-label="Valor de ${fmtMes(m)}"${dis}></div>
        <div><label><input type="checkbox" data-f="pago"${pago ? " checked" : ""}${dis}> ${pago ? "Pago" : "Não"}</label></div>
        <div><input type="date" data-f="data" value="${esc(e.data || "")}"${pago && !readOnly ? "" : " disabled"} aria-label="Data do pagamento de ${fmtMes(m)}"></div>
        <div><select data-f="forma"${pago && !readOnly ? "" : " disabled"} aria-label="Forma de pagamento de ${fmtMes(m)}"><option value="">—</option>${Object.entries(FORMA).map(([k, v]) => `<option value="${k}"${e.forma === k ? " selected" : ""}>${v}</option>`).join("")}</select></div></div>`;
    }).join("") : `<div class="pay-empty">Informe o mês de início para listar as competências.</div>`;
  }
  ["#tBen", "#tPct", "#tIni", "#tFim"].forEach(s => $(s).addEventListener("input", tutSync));
  $("#tAtivo").addEventListener("change", () => { if ($("#tAtivo").checked && !$("#tPct").value) $("#tPct").value = "30"; tutSync(); });
  $("#tMeses").addEventListener("change", e => {
    const row = e.target.closest("[data-m]"); if (!row) return;
    const t = editing.tutela, m = row.dataset.m, f = e.target.dataset.f;
    const ent = t.meses[m] = t.meses[m] || {};
    if (f === "pago") {
      if (e.target.checked) {
        const ult = Object.values(t.meses).filter(x => x.pago && x.forma).map(x => x.forma).pop();
        Object.assign(ent, { pago: true, valor: valorMes(t, m), data: ent.data || today(), forma: ent.forma || ult || "pix" });
      } else { ent.pago = false; delete ent.data; delete ent.forma; }
    } else if (f === "valor") { const v = parseBRL(e.target.value); if (v > 0) ent.valor = v; else delete ent.valor; }
    else ent[f] = e.target.value;
    if (!ent.pago && ent.valor == null) delete t.meses[m];
    renderTut();
  });
  function tutLoad() {
    if (editing.tutela) editing.tutela = JSON.parse(JSON.stringify(editing.tutela));
    const t = editing.tutela || {};
    $("#tAtivo").checked = !!t.ativo;
    $("#tBen").value = toInput(t.beneficio);
    $("#tPct").value = t.pct != null ? String(t.pct).replace(".", ",") : "";
    $("#tIni").value = t.inicio || ""; $("#tFim").value = t.fim || "";
    $("#tBox").classList.toggle("hide", !t.ativo);
    renderTut();
  }

  /* ---------- Comprovantes (guardados no servidor) ---------- */
  const MAX_ANEXO = 20 * 1024 * 1024;
  let anexSessao = { add: [], rem: [], salvo: true };
  const fmtTam = n => n < 1048576 ? Math.max(1, Math.round(n / 1024)) + " KB" : (n / 1048576).toFixed(1).replace(".", ",") + " MB";
  const urlAnexo = a => API + "/anexos/" + encodeURIComponent(a.id);
  function renderAnexos() {
    const l = editing.anexos || [];
    $("#anexos").innerHTML = l.length ? l.map(a => {
      const img = (a.tipo || "").startsWith("image/");
      return `<div class="anx">${img ? `<img class="anx-th" src="${urlAnexo(a)}" alt="">` : `<span class="anx-th">${(a.tipo || "") === "application/pdf" ? "PDF" : "ARQ"}</span>`}
      <div><div class="anx-nome" title="${esc(a.nome)}">${esc(a.nome)}</div><div class="sub">${fmtTam(a.tamanho || 0)} · anexado em ${fmtDate(a.data)}</div></div>
      <a class="btn sm" href="${urlAnexo(a)}" target="_blank" rel="noopener">Abrir</a><button type="button" class="btn sm" data-sal="${esc(a.id)}">Baixar</button>
      ${readOnly ? "<span></span>" : `<button type="button" class="x" data-rmx="${esc(a.id)}" aria-label="Remover comprovante ${esc(a.nome)}">×</button>`}</div>`;
    }).join("") : `<div class="pay-empty">Nenhum comprovante anexado.</div>`;
  }
  async function anexarArquivos(files) {
    if (readOnly) return;
    for (const f of files) {
      if (f.size > MAX_ANEXO) { toast(`${f.name} passa de 20 MB e não foi anexado.`); continue; }
      const btn = $("#btnAnexar"); btn.disabled = true; btn.textContent = "Enviando…";
      try {
        const up = await chamar("POST", "/anexos", f, { headers: { "Content-Type": f.type || "application/octet-stream", "X-Nome-Arquivo": encodeURIComponent(f.name) } });
        anexSessao.add.push(up.id);
        editing.anexos = [...(editing.anexos || []), { id: up.id, nome: f.name, tipo: up.contentType || f.type || "", tamanho: up.sizeBytes || f.size, data: today() }];
        renderAnexos();
      } catch (e) {
        toast(e && e.code === "unsupported_type" ? `${f.name}: envie PDF ou imagem.` : msgErro(e, `Não foi possível anexar ${f.name}.`));
      } finally { btn.disabled = false; btn.textContent = "Escolher arquivos"; }
    }
  }
  const apagarAsset = id => { chamar("DELETE", "/anexos/" + encodeURIComponent(id)).catch(() => {}); };
  $("#anexos").addEventListener("click", async e => {
    const b = e.target.closest("[data-sal],[data-rmx]"); if (!b) return;
    const id = b.dataset.sal || b.dataset.rmx;
    const a = (editing.anexos || []).find(x => x.id === id); if (!a) return;
    if (b.dataset.sal) {
      try { const r = await fetch(urlAnexo(a), { credentials: "same-origin" }); if (!r.ok) throw 0; salvarArquivo(a.nome, await r.blob(), "Comprovante baixado."); }
      catch (err) { toast("Não foi possível baixar o comprovante."); }
      return;
    }
    if (!(await confirmar(`Remover o comprovante ${a.nome}? Ele será apagado quando você salvar.`, "Remover"))) return;
    editing.anexos = editing.anexos.filter(x => x.id !== id);
    if (anexSessao.add.includes(id)) { anexSessao.add = anexSessao.add.filter(x => x !== id); apagarAsset(id); }
    else anexSessao.rem.push(id);
    renderAnexos();
  });
  $("#btnAnexar").addEventListener("click", () => $("#fileAnexo").click());
  $("#fileAnexo").addEventListener("change", async e => { const fs = [...e.target.files]; e.target.value = ""; await anexarArquivos(fs); });
  const drop = $("#drop");
  ["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("on"); }));
  ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, () => drop.classList.remove("on")));
  drop.addEventListener("drop", e => { e.preventDefault(); anexarArquivos([...e.dataTransfer.files]); });
  ["dragover", "drop"].forEach(ev => document.addEventListener(ev, e => e.preventDefault()));
  dlg.addEventListener("close", () => {
    if (!anexSessao.salvo) anexSessao.add.forEach(apagarAsset);
    anexSessao = { add: [], rem: [], salvo: true };
  });

  /* ---------- Formulário ---------- */
  function draftFromForm() {
    return {
      ...editing,
      cliente: $("#iCli").value.trim(),
      processo: $("#iProc").value.trim(),
      dataPrestacao: $("#iData").value,
      tipo: document.querySelector('input[name="tipo"]:checked').value,
      honorarios: parseBRL($("#iHon").value),
      situacao: $("#iSit").value,
      parcelas: parseInt($("#iParc").value, 10) || null,
      valorAcordo: parseBRL($("#iAcordo").value) || null,
      dataPagamento: $("#iDataPag").value,
      forma: $("#iForma").value,
      valorPago: ["parcelado", "acordo"].includes($("#iSit").value) ? parseBRL($("#iPago").value) : ($("#iSit").value === "pendente" ? 0 : null),
      obs: $("#iObs").value
    };
  }
  function renderPays() {
    const r = draftFromForm();
    $("#totals").innerHTML = `<span>Devido <b class="num">${fmt(devido(r))}</b></span><span>Recebido <b class="num">${fmt(recebido(r))}</b></span><span>Saldo <b class="num" style="color:${saldo(r) > 0 ? "var(--pend)" : "var(--pago)"}">${fmt(saldo(r))}</b></span>`;
    $("#parcInfo").textContent = r.situacao === "parcelado" && r.parcelas
      ? `${parcelasPagas(r)} de ${r.parcelas} parcelas pagas · parcela de ${fmt(devido(r) / r.parcelas)}` : "";
  }
  function syncSit() {
    const s = $("#iSit").value;
    $("#wParc").classList.toggle("hide", s !== "parcelado");
    $("#wAcordo").classList.toggle("hide", s !== "acordo");
    $("#wPago").classList.toggle("hide", !["parcelado", "acordo"].includes(s));
    renderPays();
  }
  $("#iSit").addEventListener("change", syncSit);
  ["#iHon", "#iParc", "#iAcordo", "#iPago"].forEach(s => $(s).addEventListener("input", renderPays));

  function openDlg(r, focusPay) {
    editing = r ? JSON.parse(JSON.stringify(r)) : { id: uid(), criadoEm: Date.now(), situacao: "pendente", tipo: "judicial" };
    $("#dlgTitle").textContent = r ? (readOnly ? "Prestação de contas" : "Editar prestação de contas") : "Nova prestação de contas";
    $("#iCli").value = editing.cliente || "";
    $("#iProc").value = editing.processo || "";
    $("#iData").value = editing.dataPrestacao || (r ? "" : today());
    document.querySelector(`input[name="tipo"][value="${editing.tipo === "administrativo" ? "administrativo" : "judicial"}"]`).checked = true;
    $("#iHon").value = toInput(editing.honorarios);
    $("#iSit").value = editing.situacao || "pendente";
    $("#iParc").value = editing.parcelas || "";
    $("#iAcordo").value = toInput(editing.valorAcordo);
    $("#iObs").value = editing.obs || "";
    anexSessao = { add: [], rem: [], salvo: false };
    editing.anexos = (editing.anexos || []).slice();
    renderAnexos();
    renderHist(r);
    tutLoad();
    $("#iDataPag").value = dataPag(editing);
    $("#iForma").value = editing.forma || ((ultimoLegado(editing) || {}).forma) || "";
    $("#iPago").value = toInput(recebido(editing));
    $("#frmErr").textContent = "";
    $("#btnDel").classList.toggle("hide", !r || readOnly);
    syncSit();
    dlg.showModal();
    setTimeout(() => (focusPay ? $("#iDataPag") : $("#iCli")).focus(), 30);
  }

  $("#btnNew").onclick = () => openDlg(null);
  $("#btnClose").onclick = $("#btnCancel").onclick = () => dlg.close();

  $("#frm").addEventListener("submit", async e => {
    e.preventDefault();
    if (readOnly) { dlg.close(); return; }
    const r = draftFromForm();
    if (!r.cliente) { $("#frmErr").textContent = "Informe o nome do cliente."; $("#iCli").focus(); return; }
    if (!r.honorarios) { $("#frmErr").textContent = "Informe o valor dos honorários."; $("#iHon").focus(); return; }
    if (r.situacao === "parcelado" && !r.parcelas) { $("#frmErr").textContent = "Informe o número de parcelas."; $("#iParc").focus(); return; }
    if (r.tutela && r.tutela.ativo && (!r.tutela.beneficio || !r.tutela.inicio)) { $("#frmErr").textContent = "Informe o valor do benefício e o mês de início da tutela."; (r.tutela.beneficio ? $("#tIni") : $("#tBen")).focus(); return; }
    if (r.tutela && !r.tutela.ativo && !Object.keys(r.tutela.meses || {}).length) delete r.tutela;
    let autoPago = false;
    if (r.situacao !== "pago" && saldo(r) === 0 && recebido(r) > 0) { r.situacao = "pago"; autoPago = true; }
    delete r.pagamentos;
    if (r.situacao !== "parcelado") r.parcelas = null;
    if (r.situacao !== "acordo") r.valorAcordo = null;
    r.atualizadoEm = Date.now();
    $("#btnSave").disabled = true;
    try {
      await store.save(r);
      anexSessao.salvo = true;
      anexSessao.rem.forEach(apagarAsset);
      dlg.close();
      toast(autoPago ? "Salvo. Saldo quitado, situação alterada para Pago." : "Prestação de contas salva.");
    } catch (err) {
      if (err && err.code === "sem_permissao") { readOnly = true; applyReadOnly(); $("#frmErr").textContent = "Você não tem permissão para alterar estes dados."; }
      else $("#frmErr").textContent = msgErro(err, "Não foi possível salvar agora. Tente novamente em alguns segundos.");
    } finally { $("#btnSave").disabled = false; }
  });

  $("#btnDel").addEventListener("click", async () => {
    if (!editing) return;
    if (!(await confirmar(`Excluir a prestação de contas de ${editing.cliente || "este cliente"}, com os comprovantes anexados? Essa ação não pode ser desfeita.`, "Excluir"))) return;
    try {
      const antigos = ((records.find(x => x.id === editing.id) || {}).anexos || []).concat(editing.anexos || []);
      await store.remove(editing.id); anexSessao.salvo = true;
      [...new Set(antigos.map(a => a.id))].forEach(apagarAsset);
      dlg.close(); toast("Prestação de contas excluída.");
    } catch (e) { $("#frmErr").textContent = msgErro(e, "Não foi possível excluir agora."); }
  });

  /* ---------- Exportação ---------- */
  function salvarArquivo(filename, data, okMsg) {
    const blob = data instanceof Blob ? data : new Blob([data]);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    if (okMsg) toast(okMsg);
  }
  $("#btnJson").addEventListener("click", () => {
    if (!records.length) { toast("Não há registros para exportar."); return; }
    const dados = { sistema: "prestacao-de-contas", modulo: "complemento-positivo", versao: 1, exportadoEm: new Date().toISOString(),
      prestacoes: records.map(r => ({ ...r, recebido: recebido(r), saldo: saldo(r) })) };
    salvarArquivo(`complemento-positivo-dados-${today()}.json`, JSON.stringify(dados, null, 2), "Dados exportados.");
  });
  $("#btnExport").addEventListener("click", () => {
    if (!records.length) { toast("Não há registros para exportar."); return; }
    if (typeof XLSX === "undefined") { toast("O gerador de planilhas não carregou. Recarregue a página."); return; }
    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(filtered().map(linhaExport));
    ws1["!cols"] = [28, 26, 14, 12, 14, 14, 16, 9, 14, 14, 16, 18, 40].map(w => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws1, "Prestações de contas");
    const mens = linhasTutela(filtered());
    if (mens.length) { const wsT = XLSX.utils.json_to_sheet(mens); wsT["!cols"] = [28, 26, 12, 14, 12, 16, 16].map(w => ({ wch: w })); XLSX.utils.book_append_sheet(wb, wsT, "Tutela mensal"); }
    salvarArquivo(`complemento-positivo-${today()}.xlsx`, new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" })]), "Planilha exportada.");
  });

  /* ---------- Importar dados (JSON) da página antiga ---------- */
  const norm = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  $("#btnJsonImp").addEventListener("click", () => $("#fileJson").click());
  $("#fileJson").addEventListener("change", async e => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    let lista;
    try {
      const d = JSON.parse(await f.text());
      lista = Array.isArray(d) ? d : d && Array.isArray(d.prestacoes) ? d.prestacoes : null;
    } catch (err) { lista = null; }
    if (!lista) { toast("Esse arquivo não é uma exportação da Prestação de contas."); return; }
    const exist = new Set(records.map(r => r.id));
    const chaves = new Set(records.map(r => norm(r.cliente) + "|" + norm(r.processo)));
    const novos = lista.filter(r => r && r.cliente && !exist.has(r.id) && !chaves.has(norm(r.cliente) + "|" + norm(r.processo)));
    const ign = lista.length - novos.length;
    const comAnexo = novos.filter(r => (r.anexos || []).length).length;
    if (!novos.length) { toast("Nada novo para importar: todos já estão no sistema."); return; }
    const txt = `Importar ${novos.length} ${novos.length === 1 ? "prestação de contas" : "prestações de contas"}${ign ? ` (${ign} já ${ign === 1 ? "existe" : "existem"} e ${ign === 1 ? "será ignorada" : "serão ignoradas"})` : ""}?`
      + (comAnexo ? ` Os comprovantes de ${comAnexo} ${comAnexo === 1 ? "registro" : "registros"} não vêm junto: anexe de novo depois.` : "");
    if (!(await confirmar(txt, "Importar"))) return;
    const out = novos.map(r => { const { recebido: _a, saldo: _b, anexos: _c, ...resto } = r; return { ...resto, importado: true }; });
    try { await store.saveMany(out); toast(`${out.length} ${out.length === 1 ? "registro importado" : "registros importados"}.`); }
    catch (err) { toast(msgErro(err, "A importação foi interrompida. Tente de novo: os já importados serão ignorados.")); }
  });

  /* ---------- Importação de planilha ---------- */
  const SIT_ORD = ["pendente", "parcelado", "acordo", "pago"];
  const pad = n => String(n).padStart(2, "0");
  const moneyImp = v => {
    if (typeof v === "number") return Math.round(v * 100) / 100;
    let s = String(v ?? "").replace(/[R$\s]/g, "");
    if (!s) return 0;
    if (!s.includes(",") && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
    return parseBRL(s);
  };
  const dateImp = v => {
    if (v == null || v === "") return "";
    if (v instanceof Date && !isNaN(v)) { const d = new Date(v.getTime() + 12 * 3600e3); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
    if (typeof v === "number" && v > 20000 && v < 80000) { const c = XLSX.SSF.parse_date_code(v); if (c) return `${c.y}-${pad(c.m)}-${pad(c.d)}`; }
    const s = String(v).trim();
    let m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);
    if (m) { let y = +m[3]; if (y < 100) y += 2000; return `${y}-${pad(m[2])}-${pad(m[1])}`; }
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
  };
  const tipoImp = (v, proc) => {
    const s = norm(v);
    if (s.includes("adm")) return "administrativo";
    if (s.includes("jud")) return "judicial";
    if (/\d{7}-?\d{2}\.?\d{4}/.test(String(proc))) return "judicial";
    if (/(requerimento|protocolo|inss|\bnb\b)/.test(norm(proc))) return "administrativo";
    return "judicial";
  };
  const sitImp = v => {
    const s = norm(v);
    if (!s) return null;
    if (s.includes("parcel")) return "parcelado";
    if (s.includes("acordo")) return "acordo";
    if (/(nao|pendente|aberto|devendo|atras|falta)/.test(s)) return "pendente";
    if (/(pago|paga|quitad|sim|ok|recebid|pg)/.test(s)) return "pago";
    return null;
  };
  const formaImp = v => {
    const s = norm(v);
    if (s.includes("pix")) return "pix";
    if (/(transf|ted|doc|deposit|banc)/.test(s)) return "transferencia";
    if (/(dinheiro|especie|cash)/.test(s)) return "dinheiro";
    return "";
  };
  const CAMPOS = [
    { k: "cliente", l: "Nome do cliente", req: true, kw: ["cliente", "nome", "autor", "segurado", "reclamante", "requerente"] },
    { k: "processo", l: "Processo", kw: ["processo", "autos", "n°", "nº", "numero", "protocolo", "requerimento"] },
    { k: "tipo", l: "Tipo (judicial ou administrativo)", kw: ["tipo", "natureza", "esfera", "via"] },
    { k: "honorarios", l: "Valor dos honorários", req: true, kw: ["honor", "valor total", "valor"] },
    { k: "situacao", l: "Situação", kw: ["situa", "status", "pagou"] },
    { k: "parcelas", l: "Número de parcelas", kw: ["parcela", "qtd"] },
    { k: "valorAcordo", l: "Valor acordado", kw: ["acord"] },
    { k: "valorPago", l: "Valor já pago", kw: ["recebido", "valor pago", "ja pago", "pago", "quitado", "entrada"] },
    { k: "dataPrestacao", l: "Data da prestação de contas", kw: ["prestacao", "presta", "data"] },
    { k: "dataPagamento", l: "Data do pagamento", kw: ["data do pag", "data de pag", "data pag", "data pg", "dt pag", "dt pg", "pago em", "pagamento em"] },
    { k: "forma", l: "Forma de pagamento", kw: ["forma", "meio", "modo"] },
    { k: "obs", l: "Observações", kw: ["obs", "anota", "coment"] }
  ];
  const ORDEM_GUESS = ["dataPagamento", "valorPago", "valorAcordo", "parcelas", "forma", "situacao", "obs", "cliente", "processo", "tipo", "honorarios", "dataPrestacao"];
  let imp = null;
  const cellTxt = v => v instanceof Date ? fmtDate(dateImp(v)) : String(v ?? "").trim();

  function loadSheet(name) {
    const ws = imp.wb.Sheets[name];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" });
    let hi = aoa.findIndex((r, i) => i < 20 && r.filter(c => typeof c === "string" && c.trim()).length >= 2);
    if (hi < 0) hi = 0;
    const head = aoa[hi] || [];
    imp.rows = aoa.slice(hi + 1).filter(r => r.some(c => String(c).trim() !== ""));
    const width = Math.max(head.length, ...imp.rows.slice(0, 50).map(r => r.length), 0);
    imp.cols = Array.from({ length: width }, (_, i) => {
      const ex = (imp.rows.find(r => cellTxt(r[i])) || [])[i];
      return { i, label: String(head[i] ?? "").trim() || `Coluna ${XLSX.utils.encode_col(i)}`, ex: ex == null ? "" : cellTxt(ex).slice(0, 24) };
    });
    imp.map = {};
    const used = new Set();
    ORDEM_GUESS.forEach(k => {
      const f = CAMPOS.find(c => c.k === k);
      const col = imp.cols.find(c => !used.has(c.i) && f.kw.some(w => norm(c.label).includes(norm(w))));
      if (col) { imp.map[k] = col.i; used.add(col.i); }
    });
    renderMap(); renderImpPrev();
  }
  function renderMap() {
    $("#impMap").innerHTML = CAMPOS.map(f => `<label class="f">${f.l}${f.req ? " *" : ""}
      <select data-k="${f.k}"><option value="">Não importar</option>${imp.cols.map(c => `<option value="${c.i}"${imp.map[f.k] === c.i ? " selected" : ""}>${esc(c.label)}${c.ex ? " (ex.: " + esc(c.ex) + ")" : ""}</option>`).join("")}</select></label>`).join("");
  }
  function buildImport() {
    const g = (row, k) => imp.map[k] != null ? row[imp.map[k]] : "";
    const exist = new Set(records.map(r => norm(r.cliente) + "|" + norm(r.processo)));
    const out = []; let semNome = 0, dup = 0;
    const now = Date.now();
    imp.rows.forEach((row, i) => {
      const cliente = cellTxt(g(row, "cliente"));
      if (!cliente) { semNome++; return; }
      const processo = cellTxt(g(row, "processo"));
      if ($("#impSkip").checked && exist.has(norm(cliente) + "|" + norm(processo))) { dup++; return; }
      const honorarios = moneyImp(g(row, "honorarios"));
      const valorAcordo = moneyImp(g(row, "valorAcordo")) || null;
      const parcelas = parseInt(String(g(row, "parcelas")).replace(/\D/g, ""), 10) || null;
      const pago = moneyImp(g(row, "valorPago"));
      let situacao = sitImp(g(row, "situacao"));
      const dv = (situacao === "acordo" || !situacao) && valorAcordo ? valorAcordo : honorarios;
      if (!situacao) situacao = pago > 0 && pago >= dv ? "pago" : valorAcordo ? "acordo" : pago > 0 ? "parcelado" : "pendente";
      if (situacao === "pendente" && pago > 0) situacao = pago >= dv ? "pago" : "parcelado";
      if ((situacao === "parcelado" || situacao === "acordo") && dv > 0 && pago >= dv) situacao = "pago";
      out.push({
        id: uid() + i.toString(36), cliente, processo, tipo: tipoImp(g(row, "tipo"), processo), honorarios,
        situacao, parcelas: situacao === "parcelado" ? parcelas : null, valorAcordo: situacao === "acordo" ? valorAcordo : null,
        valorPago: situacao === "pago" ? null : situacao === "pendente" ? 0 : pago,
        dataPrestacao: dateImp(g(row, "dataPrestacao")), dataPagamento: dateImp(g(row, "dataPagamento")),
        forma: formaImp(g(row, "forma")), obs: cellTxt(g(row, "obs")),
        criadoEm: now + i, atualizadoEm: now, importado: true
      });
    });
    return { out, semNome, dup };
  }
  function renderImpPrev() {
    const { out, semNome, dup } = buildImport();
    const faltam = CAMPOS.filter(f => f.req && imp.map[f.k] == null).map(f => f.l.toLowerCase());
    $("#impErr").textContent = faltam.length ? "Escolha a coluna de " + faltam.join(" e de ") + " para continuar." : "";
    const ign = [];
    if (dup) ign.push(dup + (dup > 1 ? " já existentes" : " já existente"));
    if (semNome) ign.push(semNome + " sem nome do cliente");
    $("#impCount").textContent = `${out.length} ${out.length === 1 ? "linha será importada" : "linhas serão importadas"}${ign.length ? "; ignoradas: " + ign.join(", ") : ""}`;
    $("#impPrev").innerHTML = `<thead><tr><th>Cliente</th><th>Processo</th><th>Tipo</th><th class="n">Honorários</th><th>Situação</th><th class="n">Recebido</th><th>Pagamento</th><th>Forma</th></tr></thead><tbody>${out.slice(0, 8).map(r => `<tr><td>${esc(r.cliente)}</td><td>${esc(r.processo)}</td><td>${TIPO[r.tipo]}</td><td class="n">${fmt(devido(r))}</td><td><span class="pill ${r.situacao}">${SIT[r.situacao]}</span></td><td class="n">${fmt(recebido(r))}</td><td>${fmtDate(r.dataPagamento)}</td><td>${FORMA[r.forma] || ""}</td></tr>`).join("") || `<tr><td colspan="8" style="color:var(--ink-3)">Nenhuma linha para importar.</td></tr>`}</tbody>${out.length > 8 ? `<tfoot><tr><td colspan="8" style="font-weight:500;color:var(--ink-3)">e mais ${out.length - 8} linhas…</td></tr></tfoot>` : ""}`;
    $("#impGo").disabled = !out.length || faltam.length > 0;
    $("#impGo").textContent = out.length ? `Importar ${out.length}` : "Importar";
  }
  $("#impMap").addEventListener("change", e => {
    const s = e.target.closest("select"); if (!s) return;
    if (s.value === "") delete imp.map[s.dataset.k]; else imp.map[s.dataset.k] = +s.value;
    renderImpPrev();
  });
  $("#btnImport").addEventListener("click", () => {
    if (typeof XLSX === "undefined") { toast("O leitor de planilhas não carregou. Recarregue a página."); return; }
    $("#fileImp").click();
  });
  $("#fileImp").addEventListener("change", async e => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: true });
      imp = { wb };
      $("#impFile").textContent = "Arquivo: " + f.name;
      $("#impSheet").innerHTML = wb.SheetNames.map(n => `<option>${esc(n)}</option>`).join("");
      $("#wSheet").classList.toggle("hide", wb.SheetNames.length < 2);
      loadSheet(wb.SheetNames[0]);
      $("#dlgImp").showModal();
    } catch (err) { toast("Não foi possível ler esse arquivo. Use uma planilha .xlsx, .xls ou .csv."); }
  });
  $("#impSheet").addEventListener("change", e => loadSheet(e.target.value));
  $("#impSkip").addEventListener("change", renderImpPrev);
  $("#impGo").addEventListener("click", async () => {
    const { out } = buildImport(); if (!out.length) return;
    const btn = $("#impGo"); btn.disabled = true;
    try {
      await store.saveMany(out, n => { btn.textContent = `Importando ${n} de ${out.length}…`; });
      $("#dlgImp").close();
      toast(`${out.length} ${out.length === 1 ? "prestação de contas importada" : "prestações de contas importadas"}.`);
    } catch (err) {
      $("#impErr").textContent = err && err.code === "sem_permissao" ? "Você não tem permissão para importar dados aqui."
        : "A importação foi interrompida. Clique em Importar de novo para lançar o restante (as linhas já importadas serão ignoradas).";
      store.reload().catch(() => {}).finally(() => setTimeout(renderImpPrev, 300));
    }
  });
  document.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => b.closest("dialog").close()));

  /* ---------- Relatório ---------- */
  const repSits = () => [...document.querySelectorAll("#rSit input:checked")].map(i => i.value);
  const repDate = r => $("#rBase").value === "dataPagamento" ? dataPag(r) : (r.dataPrestacao || "");
  function repRows() {
    const de = $("#rDe").value, ate = $("#rAte").value, tipo = $("#rTipo").value, sits = repSits();
    return records.filter(r => sits.includes(r.situacao) && (!tipo || r.tipo === tipo)
        && (!de || (repDate(r) && repDate(r) >= de)) && (!ate || (repDate(r) && repDate(r) <= ate)))
      .sort((a, b) => (repDate(a) || "9999").localeCompare(repDate(b) || "9999") || (a.cliente || "").localeCompare(b.cliente || "", "pt-BR"));
  }
  function repStats(rows) {
    const s = { n: rows.length, dev: 0, rec: 0, sal: 0, sit: {}, forma: {} };
    SIT_ORD.forEach(k => s.sit[k] = { n: 0, dev: 0, rec: 0, sal: 0 });
    rows.forEach(r => {
      const d = devido(r), rc = Math.min(recebido(r), d), sl = saldo(r);
      s.dev += d; s.rec += rc; s.sal += sl;
      const t = s.sit[r.situacao]; if (t) { t.n++; t.dev += d; t.rec += rc; t.sal += sl; }
      if (rc > 0) { const f = formaPag(r) || "Não informada"; s.forma[f] = (s.forma[f] || 0) + rc; }
    });
    return s;
  }
  function repPeriodo() {
    const de = $("#rDe").value, ate = $("#rAte").value;
    const base = $("#rBase").value === "dataPagamento" ? "pela data do pagamento" : "pela data da prestação de contas";
    if (!de && !ate) return "Todo o período";
    if (de && ate) return `De ${fmtDate(de)} a ${fmtDate(ate)}, ${base}`;
    return de ? `A partir de ${fmtDate(de)}, ${base}` : `Até ${fmtDate(ate)}, ${base}`;
  }
  function repFiltros() {
    const sits = repSits(), tipo = $("#rTipo").value;
    const st = sits.length === 4 ? "todas as situações" : sits.map(k => SIT[k]).join(", ");
    return `Situações: ${st}. Tipo: ${tipo ? TIPO[tipo] : "judicial e administrativo"}.`;
  }
  const mesDe = () => $("#rDe").value ? $("#rDe").value.slice(0, 7) : "";
  const mesAte = () => $("#rAte").value ? $("#rAte").value.slice(0, 7) : "";
  function repTut() {
    const tipo = $("#rTipo").value;
    return records.filter(r => tutAtiva(r) && (!tipo || r.tipo === tipo))
      .map(r => ({ r, t: tutResumo(r.tutela, mesDe(), mesAte()) }))
      .filter(x => x.t.meses.length)
      .sort((a, b) => (a.r.cliente || "").localeCompare(b.r.cliente || "", "pt-BR"));
  }
  function linhasTutela(lista) {
    const out = [];
    lista.filter(tutAtiva).forEach(r => mesesTut(r.tutela).forEach(m => {
      const e = (r.tutela.meses || {})[m] || {};
      out.push({ "Cliente": r.cliente, "Processo": r.processo || "", "Competência": fmtMes(m), "Valor (R$)": valorMes(r.tutela, m),
        "Situação": e.pago ? "Pago" : "Em aberto", "Data do pagamento": fmtDate(e.data), "Forma de pagamento": e.pago ? (FORMA[e.forma] || "") : "" });
    }));
    return out;
  }
  function renderRep() {
    const rows = repRows(), s = repStats(rows), obs = $("#rObs").checked;
    const formas = Object.entries(s.forma).sort((a, b) => b[1] - a[1]);
    $("#rPrev").innerHTML = `
      <div class="rep-figs">
        <div class="rep-fig"><div class="lbl">Prestações de contas</div><div class="val num">${s.n}</div></div>
        <div class="rep-fig"><div class="lbl">Honorários devidos</div><div class="val num">${fmt(s.dev)}</div></div>
        <div class="rep-fig"><div class="lbl">Recebido</div><div class="val num">${fmt(s.rec)}</div></div>
        <div class="rep-fig"><div class="lbl">A receber</div><div class="val num" style="color:var(--pend)">${fmt(s.sal)}</div></div>
      </div>
      <div class="rep-two">
        <div class="prev-wrap"><table class="prev"><thead><tr><th>Situação</th><th class="n">Qtd.</th><th class="n">Devido</th><th class="n">Recebido</th><th class="n">Saldo</th></tr></thead>
          <tbody>${SIT_ORD.map(k => `<tr><td><span class="pill ${k}">${SIT[k]}</span></td><td class="n">${s.sit[k].n}</td><td class="n">${fmt(s.sit[k].dev)}</td><td class="n">${fmt(s.sit[k].rec)}</td><td class="n">${fmt(s.sit[k].sal)}</td></tr>`).join("")}</tbody></table></div>
        <div class="prev-wrap"><table class="prev"><thead><tr><th>Forma de pagamento</th><th class="n">Recebido</th></tr></thead>
          <tbody>${formas.length ? formas.map(([f, v]) => `<tr><td>${esc(f)}</td><td class="n">${fmt(v)}</td></tr>`).join("") : `<tr><td colspan="2" style="color:var(--ink-3)">Nenhum valor recebido neste filtro.</td></tr>`}</tbody></table></div>
      </div>
      <div class="prev-wrap"><table class="prev"><thead><tr><th>Cliente</th><th>Processo</th><th>Tipo</th><th>Situação</th><th>Prestação</th><th>Pagamento</th><th>Forma</th><th class="n">Devido</th><th class="n">Recebido</th><th class="n">Saldo</th>${obs ? "<th>Observações</th>" : ""}</tr></thead>
        <tbody>${rows.length ? rows.map(r => `<tr><td>${esc(r.cliente)}</td><td>${esc(r.processo)}</td><td>${TIPO[r.tipo] || ""}</td><td><span class="pill ${r.situacao}">${SIT[r.situacao]}</span></td><td>${fmtDate(r.dataPrestacao)}</td><td>${fmtDate(dataPag(r))}</td><td>${esc(formaPag(r))}</td><td class="n">${fmt(devido(r))}</td><td class="n">${fmt(Math.min(recebido(r), devido(r)))}</td><td class="n">${fmt(saldo(r))}</td>${obs ? `<td style="white-space:normal;min-width:220px">${esc(r.obs)}</td>` : ""}</tr>`).join("") : `<tr><td colspan="${obs ? 11 : 10}" style="color:var(--ink-3)">Nenhuma prestação de contas neste filtro.</td></tr>`}</tbody>
        ${rows.length ? `<tfoot><tr><td colspan="7">Total</td><td class="n">${fmt(s.dev)}</td><td class="n">${fmt(s.rec)}</td><td class="n">${fmt(s.sal)}</td>${obs ? "<td></td>" : ""}</tr></tfoot>` : ""}</table></div>`;
    const tl = repTut();
    if (tl.length) {
      const tot = tl.reduce((a, x) => ({ rec: a.rec + x.t.recebido, ab: a.ab + x.t.aberto, n: a.n + x.t.abertos.length }), { rec: 0, ab: 0, n: 0 });
      $("#rPrev").insertAdjacentHTML("beforeend", `<div class="section-t" style="margin-top:20px">Honorários mensais da tutela <small>${mesDe() || mesAte() ? "competências do período" : "todas as competências"}</small></div>
      <div class="prev-wrap"><table class="prev"><thead><tr><th>Cliente</th><th>Processo</th><th class="n">Honorário mensal</th><th class="n">Meses pagos</th><th class="n">Meses em aberto</th><th>Competências em aberto</th><th class="n">Recebido</th><th class="n">Em aberto</th></tr></thead>
      <tbody>${tl.map(({ r, t }) => `<tr><td>${esc(r.cliente)}</td><td>${esc(r.processo)}</td><td class="n">${fmt(valorMensal(r.tutela))}</td><td class="n">${t.pagos.length}</td><td class="n">${t.abertos.length}</td><td style="white-space:normal;min-width:160px">${t.abertos.map(fmtMes).join(", ")}</td><td class="n">${fmt(t.recebido)}</td><td class="n">${fmt(t.aberto)}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td colspan="4">Total</td><td class="n">${tot.n}</td><td></td><td class="n">${fmt(tot.rec)}</td><td class="n">${fmt(tot.ab)}</td></tr></tfoot></table></div>`);
    }
    $("#rPdf").disabled = $("#rXls").disabled = !rows.length && !tl.length;
  }
  $("#btnReport").addEventListener("click", () => { renderRep(); $("#dlgRep").showModal(); });
  $("#dlgRep").addEventListener("change", e => { if (e.target.closest(".rep-filters")) renderRep(); });
  $("#rQuick").addEventListener("click", e => {
    const b = e.target.closest("[data-per]"); if (!b) return;
    const d = new Date(), y = d.getFullYear(), m = d.getMonth();
    const iso = x => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
    let de = "", ate = "";
    if (b.dataset.per === "mes") { de = iso(new Date(y, m, 1)); ate = iso(new Date(y, m + 1, 0)); }
    if (b.dataset.per === "ant") { de = iso(new Date(y, m - 1, 1)); ate = iso(new Date(y, m, 0)); }
    if (b.dataset.per === "ano") { de = `${y}-01-01`; ate = `${y}-12-31`; }
    $("#rDe").value = de; $("#rAte").value = ate; renderRep();
  });

  // cores do PDF no verde do módulo Financeiro
  const VERDE = [31, 107, 69], LARANJA = [176, 96, 46], ZEBRA = [243, 248, 245], RODAPE = [230, 241, 234], LINHA = [214, 226, 217];
  function gerarPdf() {
    const { jsPDF } = window.jspdf;
    const rows = repRows(), s = repStats(rows), obs = $("#rObs").checked;
    const fp = v => fmt(v).replace(/\s/g, " ");
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
    const stops = [[0, [11, 46, 28]], [0.38, [20, 73, 46]], [0.72, [31, 107, 69]], [1, [79, 167, 122]]];
    const colAt = t => { for (let k = 1; k < stops.length; k++) if (t <= stops[k][0]) { const [a, ca] = stops[k - 1], [b, cb] = stops[k], u = (t - a) / (b - a); return ca.map((v, j) => Math.round(v + (cb[j] - v) * u)); } return stops[3][1]; };
    for (let i = 0; i < 100; i++) { doc.setFillColor(...colAt(i / 99)); doc.rect(W * i / 100, 0, W / 100 + 0.3, 30, "F"); }
    // joia verde do THANOS
    doc.setFillColor(34, 211, 106);
    doc.lines([[7, 5], [-2.5, 9.5], [-9, 0], [-2.5, -9.5]], 17, 6, [1, 1], "F", true);
    const tx = 32, agora = new Date();
    doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(17);
    doc.text("Complemento Positivo · Relatório de prestações de contas", tx, 13);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5);
    doc.text(`${repPeriodo()}  |  Gerado em ${agora.toLocaleDateString("pt-BR")} às ${agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`, tx, 19.5);
    doc.setFontSize(8.5); doc.text(repFiltros(), tx, 24.5);
    const figs = [["Prestações de contas", String(s.n)], ["Honorários devidos", fp(s.dev)], ["Recebido", fp(s.rec)], ["A receber", fp(s.sal)]];
    const gap = 4, cw = (W - 20 - gap * 3) / 4; let y = 36;
    figs.forEach(([l, v], i) => {
      const x = 10 + i * (cw + gap);
      doc.setFillColor(245, 249, 246); doc.setDrawColor(...LINHA); doc.roundedRect(x, y, cw, 18, 2, 2, "FD");
      doc.setFillColor(...colAt(i / 3)); doc.rect(x, y + 2, 1.4, 14, "F");
      doc.setTextColor(79, 98, 85); doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.text(l, x + 5, y + 6.5);
      doc.setFont("helvetica", "bold"); doc.setFontSize(14); doc.setTextColor(...(i === 3 ? LARANJA : VERDE)); doc.text(v, x + 5, y + 14);
    });
    doc.setFont("helvetica", "normal");
    y += 24;
    const headStyles = { fillColor: VERDE, textColor: 255, fontStyle: "bold" };
    const right = { halign: "right" };
    const lw1 = (W - 20) * 0.58;
    doc.autoTable({ startY: y, margin: { left: 10, right: W - 10 - lw1 }, head: [["Situação", "Qtd.", "Devido", "Recebido", "Saldo"]],
      body: SIT_ORD.map(k => [SIT[k], s.sit[k].n, fp(s.sit[k].dev), fp(s.sit[k].rec), fp(s.sit[k].sal)]),
      styles: { fontSize: 8.5, cellPadding: 1.8 }, headStyles, alternateRowStyles: { fillColor: ZEBRA },
      columnStyles: { 1: right, 2: right, 3: right, 4: right },
      didParseCell: d => { if (d.section === "head" && d.column.index > 0) d.cell.styles.halign = "right"; } });
    const y1 = doc.lastAutoTable.finalY;
    const formas = Object.entries(s.forma).sort((a, b) => b[1] - a[1]);
    doc.autoTable({ startY: y, margin: { left: 10 + lw1 + 6, right: 10 }, head: [["Forma de pagamento", "Recebido"]],
      body: formas.length ? formas.map(([f, v]) => [f, fp(v)]) : [["Nenhum valor recebido", "-"]],
      styles: { fontSize: 8.5, cellPadding: 1.8 }, headStyles, alternateRowStyles: { fillColor: ZEBRA },
      columnStyles: { 1: right }, didParseCell: d => { if (d.section === "head" && d.column.index === 1) d.cell.styles.halign = "right"; } });
    y = Math.max(y1, doc.lastAutoTable.finalY) + 7;
    const cols = ["Cliente", "Processo", "Tipo", "Situação", "Prestação", "Pagamento", "Forma", "Devido", "Recebido", "Saldo"];
    if (obs) cols.push("Observações");
    const body = rows.map(r => { const a = [r.cliente || "", r.processo || "", TIPO[r.tipo] || "", SIT[r.situacao], fmtDate(r.dataPrestacao), fmtDate(dataPag(r)), formaPag(r), fp(devido(r)), fp(Math.min(recebido(r), devido(r))), fp(saldo(r))]; if (obs) a.push(r.obs || ""); return a; });
    const foot = ["Total", "", "", "", "", "", "", fp(s.dev), fp(s.rec), fp(s.sal)]; if (obs) foot.push("");
    const sitCor = { pago: [46, 125, 79], pendente: LARANJA, parcelado: [138, 58, 92], acordo: [94, 74, 134] };
    const cs = { 0: { cellWidth: obs ? 38 : 50 }, 1: { cellWidth: obs ? 36 : 44 }, 7: right, 8: right, 9: right };
    if (obs) cs[10] = { cellWidth: 52 };
    doc.autoTable({ startY: y, margin: { left: 10, right: 10, top: 14, bottom: 14 }, head: [cols], body, foot: [foot], showFoot: "lastPage",
      styles: { fontSize: 8, cellPadding: 1.8, lineColor: LINHA, lineWidth: 0.1, overflow: "linebreak" },
      headStyles, footStyles: { fillColor: RODAPE, textColor: VERDE, fontStyle: "bold" },
      alternateRowStyles: { fillColor: ZEBRA }, columnStyles: cs,
      didParseCell: d => {
        if (d.column.index >= 7 && d.column.index <= 9) d.cell.styles.halign = "right";
        if (d.section === "body" && d.column.index === 3) { d.cell.styles.textColor = sitCor[rows[d.row.index].situacao]; d.cell.styles.fontStyle = "bold"; }
      } });
    const tl = repTut();
    if (tl.length) {
      let ty = doc.lastAutoTable.finalY + 10;
      if (ty > H - 40) { doc.addPage(); ty = 16; }
      doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(...VERDE);
      doc.text("Honorários mensais da tutela" + (mesDe() || mesAte() ? " (competências do período)" : ""), 10, ty);
      doc.setFont("helvetica", "normal");
      const tt2 = tl.reduce((a, x) => ({ rec: a.rec + x.t.recebido, ab: a.ab + x.t.aberto, n: a.n + x.t.abertos.length }), { rec: 0, ab: 0, n: 0 });
      doc.autoTable({ startY: ty + 3, margin: { left: 10, right: 10, top: 14, bottom: 14 },
        head: [["Cliente", "Processo", "Honorário mensal", "Meses pagos", "Meses em aberto", "Competências em aberto", "Recebido", "Em aberto"]],
        body: tl.map(({ r, t }) => [r.cliente || "", r.processo || "", fp(valorMensal(r.tutela)), t.pagos.length, t.abertos.length, t.abertos.map(fmtMes).join(", "), fp(t.recebido), fp(t.aberto)]),
        foot: [["Total", "", "", "", tt2.n, "", fp(tt2.rec), fp(tt2.ab)]], showFoot: "lastPage",
        styles: { fontSize: 8, cellPadding: 1.8, lineColor: LINHA, lineWidth: 0.1, overflow: "linebreak" },
        headStyles, footStyles: { fillColor: RODAPE, textColor: VERDE, fontStyle: "bold" },
        alternateRowStyles: { fillColor: ZEBRA }, columnStyles: { 0: { cellWidth: 48 }, 1: { cellWidth: 42 }, 5: { cellWidth: 62 } },
        didParseCell: d => { if ([2, 3, 4, 6, 7].includes(d.column.index)) d.cell.styles.halign = "right"; if (d.section === "body" && d.column.index === 7 && tl[d.row.index].t.aberto > 0) d.cell.styles.textColor = LARANJA; } });
    }
    const n = doc.internal.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i); doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(126, 144, 132);
      doc.text("THANOS · Financeiro · Complemento Positivo · Buss & Hackbarth Advogados", 10, H - 6);
      doc.text(`Página ${i} de ${n}`, W - 10, H - 6, { align: "right" });
    }
    return doc.output("blob");
  }
  const linhaExport = r => ({
    "Cliente": r.cliente, "Processo": r.processo || "", "Tipo": TIPO[r.tipo] || "", "Situação": SIT[r.situacao],
    "Data da prestação": fmtDate(r.dataPrestacao), "Honorários (R$)": r.honorarios || 0, "Valor acordado (R$)": r.valorAcordo || "",
    "Parcelas": r.parcelas || "", "Recebido (R$)": Math.min(recebido(r), devido(r)), "Saldo (R$)": saldo(r),
    "Data do pagamento": fmtDate(dataPag(r)), "Forma de pagamento": formaPag(r), "Observações": r.obs || ""
  });
  $("#rPdf").addEventListener("click", () => {
    if (!window.jspdf) { toast("O gerador de PDF não carregou. Recarregue a página."); return; }
    const b = $("#rPdf"); b.disabled = true; b.textContent = "Gerando…";
    try { salvarArquivo(`complemento-positivo-relatorio-${today()}.pdf`, gerarPdf(), "Relatório em PDF baixado."); }
    catch (e) { toast("Não foi possível gerar o PDF."); }
    finally { b.disabled = false; b.textContent = "Baixar PDF"; }
  });
  $("#rXls").addEventListener("click", () => {
    if (typeof XLSX === "undefined") return;
    const rows = repRows(), s = repStats(rows);
    const resumo = [["Complemento Positivo · Relatório de prestações de contas"], [repPeriodo()], [repFiltros()], ["Gerado em " + new Date().toLocaleString("pt-BR")], [],
      ["Prestações de contas", s.n], ["Honorários devidos (R$)", s.dev], ["Recebido (R$)", s.rec], ["A receber (R$)", s.sal], [],
      ["Situação", "Qtd.", "Devido (R$)", "Recebido (R$)", "Saldo (R$)"], ...SIT_ORD.map(k => [SIT[k], s.sit[k].n, s.sit[k].dev, s.sit[k].rec, s.sit[k].sal]), [],
      ["Forma de pagamento", "Recebido (R$)"], ...Object.entries(s.forma).sort((a, b) => b[1] - a[1])];
    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.aoa_to_sheet(resumo); ws1["!cols"] = [34, 14, 16, 16, 16].map(w => ({ wch: w }));
    const ws2 = XLSX.utils.json_to_sheet(rows.map(linhaExport)); ws2["!cols"] = [28, 26, 14, 12, 14, 14, 16, 9, 14, 14, 16, 18, 40].map(w => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws1, "Resumo");
    XLSX.utils.book_append_sheet(wb, ws2, "Prestações de contas");
    const tl = repTut();
    if (tl.length) {
      const wsT = XLSX.utils.json_to_sheet(tl.map(({ r, t }) => ({ "Cliente": r.cliente, "Processo": r.processo || "", "Honorário mensal (R$)": valorMensal(r.tutela),
        "Meses pagos": t.pagos.length, "Meses em aberto": t.abertos.length, "Competências em aberto": t.abertos.map(fmtMes).join(", "), "Recebido (R$)": t.recebido, "Em aberto (R$)": t.aberto })));
      wsT["!cols"] = [28, 26, 18, 12, 14, 34, 14, 14].map(w => ({ wch: w }));
      XLSX.utils.book_append_sheet(wb, wsT, "Tutela mensal");
    }
    salvarArquivo(`complemento-positivo-relatorio-${today()}.xlsx`, new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" })]), "Relatório em Excel baixado.");
  });

  /* ---------- Recibo de pagamento e histórico do cliente ---------- */
  const ESCRITORIO = {
    nome: "BUSS & HACKBARTH ADVOGADOS ASSOCIADOS",
    linha2: "OAB/SC nº 2081/2013 · CNPJ nº 18.271.295/0001-04",
    linha3: "Rua Sete de Setembro, n. 1600, salas 1205 e 1206, Centro, Blumenau/SC"
  };
  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const dataExtenso = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ""); return m ? `${+m[3]} de ${MESES[+m[2] - 1]} de ${m[1]}` : ""; };
  function porExtenso(v) {
    const U = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
    const D = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
    const C = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];
    const ate999 = n => {
      if (n === 100) return "cem";
      const c = Math.floor(n / 100), r = n % 100, p = [];
      if (c) p.push(C[c]);
      if (r) p.push(r < 20 ? U[r] : D[Math.floor(r / 10)] + (r % 10 ? " e " + U[r % 10] : ""));
      return p.join(" e ");
    };
    const inteiro = n => {
      const nomes = [["", ""], ["mil", "mil"], ["milhão", "milhões"], ["bilhão", "bilhões"]], grupos = [];
      for (let i = 0; n > 0; i++, n = Math.floor(n / 1000)) { const g = n % 1000; if (g) grupos.unshift({ g, i }); }
      return grupos.map(({ g, i }, k) => {
        const t = i === 1 && g === 1 ? "mil" : ate999(g) + (i ? " " + nomes[i][g === 1 ? 0 : 1] : "");
        if (!k) return t;
        return (k === grupos.length - 1 && (g < 100 || g % 100 === 0) ? " e " : " ") + t;
      }).join("");
    };
    const cent = Math.round((v || 0) * 100), r = Math.floor(cent / 100), c = cent % 100;
    let t = "";
    if (r) { t = inteiro(r); t += (r >= 1e6 && r % 1e6 === 0 ? " de" : "") + (r === 1 ? " real" : " reais"); }
    if (c) t += (r ? " e " : "") + ate999(c) + (c === 1 ? " centavo" : " centavos");
    return t || "zero real";
  }
  const FORMA_TXT = { pix: "via Pix", transferencia: "por transferência bancária", dinheiro: "em dinheiro" };
  let recAtual = null;   // dados do recibo na tela (e o número, depois de lançado)
  function renderHist(r) {
    const h = ((r && r.historico) || []).slice().reverse();
    $("#hist").innerHTML = h.length ? h.map((x, i) => `<div class="hi"><div><b>Recibo nº ${esc(x.numero)}</b> · ${fmtDate(x.data)} · <span class="num">${fmt(x.valor)}</span>${x.forma ? " · " + FORMA[x.forma] : ""}${x.somado ? "" : " · não somado ao pago"}
      <div class="sub">Lançado por ${esc(x.porNome || "")} em ${x.em ? new Date(x.em).toLocaleString("pt-BR") : ""}${x.referente ? " · " + esc(x.referente) : ""}</div></div>
      ${podeRecibo ? `<button type="button" class="btn sm" data-hword="${h.length - 1 - i}">Word</button><button type="button" class="btn sm" data-hprint="${h.length - 1 - i}">Imprimir</button>` : "<span></span><span></span>"}</div>`).join("")
      : `<div class="pay-empty">Nenhum recibo lançado.</div>`;
    $("#btnRecibo").classList.toggle("hide", !podeRecibo || !r);
    $("#reciboHint").textContent = podeRecibo && !r ? "Salve a prestação de contas para gerar recibos." : "";
  }
  $("#hist").addEventListener("click", e => {
    const b = e.target.closest("[data-hword],[data-hprint]"); if (!b) return;
    const x = (editing.historico || [])[+(b.dataset.hword || b.dataset.hprint)]; if (!x) return;
    if (b.dataset.hword) baixarWord(x); else imprimir(x);
  });
  function sugestaoRecibo(r) {
    const d = devido(r), sal = saldo(r);
    let valor = sal;
    if (r.situacao === "parcelado" && r.parcelas) valor = Math.min(Math.round(d / r.parcelas * 100) / 100, sal || d);
    if (tutAtiva(r)) { const t = tutResumo(r.tutela); if (t.abertos.length && !sal) valor = valorMes(r.tutela, t.abertos[0]); }
    const proc = r.processo ? ` nº ${r.processo}` : "";
    const parc = r.situacao === "parcelado" && r.parcelas ? ` (parcela ${Math.min(parcelasPagas(r) + 1, r.parcelas)} de ${r.parcelas})` : "";
    return { pagador: r.cliente || "", cpf: "", valor: valor || d, data: today(), forma: r.forma || "pix", cidade: "Blumenau",
      referente: `honorários advocatícios${r.tipo === "administrativo" ? " do processo administrativo" : " do processo"}${proc}${parc}` };
  }
  function lerRecForm() {
    return { ...recAtual, pagador: $("#rcPag").value.trim(), cpf: $("#rcCpf").value.trim(), valor: parseBRL($("#rcVal").value),
      data: $("#rcData").value, forma: $("#rcForma").value, cidade: $("#rcCid").value.trim(), referente: $("#rcRef").value.trim() };
  }
  function textoRecibo(x) {
    const quem = x.pagador ? x.pagador.toUpperCase() : "__________";
    const cpf = x.cpf ? `, inscrito(a) no CPF sob nº ${x.cpf}` : "";
    const forma = FORMA_TXT[x.forma] ? `, paga ${FORMA_TXT[x.forma]}` : "";
    return {
      titulo: "RECIBO DE PAGAMENTO",
      numero: x.numero ? `Nº ${x.numero}` : "Nº ______",
      valor: fmt(x.valor),
      corpo: `Recebemos de ${quem}${cpf}, a importância de ${fmt(x.valor)} (${porExtenso(x.valor)})${forma}, referente a ${x.referente || "honorários advocatícios"}.`,
      quitacao: "Para clareza e documento, firmamos o presente recibo, dando plena e geral quitação do valor acima.",
      local: `${x.cidade || "Blumenau"}, ${dataExtenso(x.data) || dataExtenso(today())}.`
    };
  }
  function htmlRecibo(x) {
    const t = textoRecibo(x);
    return `<h3>${t.titulo}</h3><div class="rn"><span>${esc(t.numero)}</span><span>${esc(t.valor)}</span></div>
      <p>${esc(t.corpo)}</p><p>${esc(t.quitacao)}</p><p style="text-align:right">${esc(t.local)}</p>
      <div class="ass"><div></div><b>${esc(ESCRITORIO.nome)}</b><br>${esc(ESCRITORIO.linha2)}<br>${esc(ESCRITORIO.linha3)}</div>`;
  }
  function renderRecPrev() { recAtual = lerRecForm(); $("#rcPrev").innerHTML = htmlRecibo(recAtual); }
  ["#rcPag", "#rcCpf", "#rcVal", "#rcData", "#rcForma", "#rcCid", "#rcRef"].forEach(s => $(s).addEventListener("input", renderRecPrev));
  $("#rcCpf").addEventListener("blur", () => { const d = $("#rcCpf").value.replace(/\D/g, ""); if (d.length === 11) { $("#rcCpf").value = d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4"); renderRecPrev(); } });
  $("#btnRecibo").addEventListener("click", () => {
    const r = records.find(x => x.id === editing.id); if (!r) { toast("Salve a prestação de contas primeiro."); return; }
    recAtual = sugestaoRecibo(draftFromForm());
    $("#rcPag").value = recAtual.pagador; $("#rcCpf").value = ""; $("#rcVal").value = toInput(recAtual.valor);
    $("#rcData").value = recAtual.data; $("#rcForma").value = recAtual.forma; $("#rcCid").value = recAtual.cidade; $("#rcRef").value = recAtual.referente;
    $("#rcSomar").checked = r.situacao !== "pago"; $("#wSomar").classList.toggle("hide", r.situacao === "pago");
    $("#rcErr").textContent = ""; $("#rcNum").textContent = "Ainda não lançado: o número sai ao lançar no histórico.";
    $("#rcLancar").disabled = false; $("#recForm").querySelectorAll("input,select,textarea").forEach(i => i.disabled = false);
    renderRecPrev(); $("#dlgRec").showModal();
  });
  $("#rcLancar").addEventListener("click", async () => {
    const x = lerRecForm();
    if (!x.pagador) { $("#rcErr").textContent = "Informe quem pagou."; return; }
    if (!(x.valor > 0)) { $("#rcErr").textContent = "Informe o valor recebido."; return; }
    const somar = $("#rcSomar").checked && !$("#wSomar").classList.contains("hide");
    if (!(await confirmar(`Lançar no histórico de ${editing.cliente} o recibo de ${fmt(x.valor)}${somar ? ", somando ao valor já pago" : ""}?`, "Lançar"))) return;
    const b = $("#rcLancar"); b.disabled = true;
    try {
      const { recibo, registro } = await chamar("POST", `/registros/${encodeURIComponent(editing.id)}/recibos`, { ...x, somar });
      const i = records.findIndex(r => r.id === registro.id); if (i >= 0) records[i] = registro;
      recAtual = { ...x, numero: recibo.numero };
      $("#rcPrev").innerHTML = htmlRecibo(recAtual);
      $("#rcNum").textContent = `Lançado como recibo nº ${recibo.numero}.`;
      $("#recForm").querySelectorAll("input,select,textarea").forEach(i => i.disabled = true);
      render(); setStatus();
      // a prestação aberta passa a mostrar o histórico e os valores atualizados
      const aberto = JSON.parse(JSON.stringify(registro));
      editing.historico = aberto.historico;
      $("#iSit").value = aberto.situacao; $("#iPago").value = toInput(recebido(aberto)); $("#iDataPag").value = dataPag(aberto); $("#iForma").value = aberto.forma || "";
      Object.assign(editing, { situacao: aberto.situacao, valorPago: aberto.valorPago, dataPagamento: aberto.dataPagamento, forma: aberto.forma, parcelas: aberto.parcelas });
      syncSit(); renderHist(registro);
      toast(`Recibo nº ${recibo.numero} lançado no histórico.`);
    } catch (e) { b.disabled = false; $("#rcErr").textContent = msgErro(e, "Não foi possível lançar agora."); }
  });
  $("#rcWord").addEventListener("click", () => baixarWord(lerRecForm()));
  $("#rcPrint").addEventListener("click", () => imprimir(lerRecForm()));
  function imprimir(x) {
    $("#printArea").innerHTML = `<div class="paper">${htmlRecibo(x)}</div>`;
    window.print();
  }
  const xmlEsc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  async function baixarWord(x) {
    if (typeof JSZip === "undefined") { toast("O gerador do Word não carregou. Recarregue a página."); return; }
    const t = textoRecibo(x);
    const run = (txt, b) => `<w:r>${b ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${xmlEsc(txt)}</w:t></w:r>`;
    const par = (conteudo, o = {}) => `<w:p><w:pPr>${o.jc ? `<w:jc w:val="${o.jc}"/>` : ""}<w:spacing w:before="${o.antes || 0}" w:after="${o.depois == null ? 240 : o.depois}" w:line="360" w:lineRule="auto"/>${o.tab ? '<w:tabs><w:tab w:val="right" w:pos="9071"/></w:tabs>' : ""}</w:pPr>${conteudo}</w:p>`;
    const corpo = [
      par(run(t.titulo, true), { jc: "center", depois: 120 }),
      par(run(t.numero, true) + '<w:r><w:tab/></w:r>' + run(t.valor, true), { tab: true, depois: 360 }),
      par(run(t.corpo), { jc: "both" }),
      par(run(t.quitacao), { jc: "both" }),
      par(run(t.local), { jc: "right", depois: 960 }),
      par(run("_______________________________________________"), { jc: "center", depois: 0 }),
      par(run(ESCRITORIO.nome, true), { jc: "center", depois: 0 }),
      par(run(ESCRITORIO.linha2), { jc: "center", depois: 0 }),
      par(run(ESCRITORIO.linha3), { jc: "center", depois: 0 })
    ].join("");
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const z = new JSZip();
    z.file("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
    z.file("_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    z.file("word/_rels/document.xml.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    z.file("word/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Bookman Old Style" w:hAnsi="Bookman Old Style" w:cs="Bookman Old Style" w:eastAsia="Bookman Old Style"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`);
    z.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${corpo}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1134" w:bottom="1134" w:left="1701" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`);
    const blob = await z.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    const nome = `Recibo ${x.numero ? x.numero.replace("/", "-") + " " : ""}${(x.pagador || "cliente").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w .-]/g, "")}.docx`;
    salvarArquivo(nome, blob, "Recibo baixado.");
  }

  let tt;
  function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("on"); clearTimeout(tt); tt = setTimeout(() => t.classList.remove("on"), 2600); }

  render();
  store.init();
})();
