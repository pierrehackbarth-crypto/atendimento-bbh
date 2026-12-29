/* Assinatura eletrônica do kit da ficha pelo Tramitação Inteligente (só no servidor do escritório; 29/12/2026).
   Usa o que a ficha já tem, pela ponte window.FICHA_PONTE (ficha aberta, kit, páginas, PDF, salvar, aviso) e as rotas /api/assinaturas.
   Fluxo: achar (ou cadastrar) o cliente no Tramitação pelo CPF → criar o envelope em RASCUNHO com os documentos
   marcados no kit → conferir → "Enviar ao cliente" (com confirmação) → acompanhar quem assinou (também no Meu Painel). */
(function () {
  "use strict";
  let ME = null, CSRF = "";
  const meP = fetch("/api/ficha/me", { credentials: "same-origin" }).then(r => r.ok ? r.json() : null).then(m => { ME = m; CSRF = (m && m.csrf) || ""; return m; }).catch(() => null);
  const pode = () => !!(ME && ME.perms && ME.perms.assinatura);
  const E = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const dig = v => String(v || "").replace(/\D/g, "");
  const dataBR = iso => iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";

  async function api(path, json) {
    await meP;
    const o = { credentials: "same-origin", headers: {} };
    if (json !== undefined) { o.method = "POST"; o.body = JSON.stringify(json); o.headers["Content-Type"] = "application/json"; o.headers["X-CSRF-Token"] = CSRF; }
    let r;
    try { r = await fetch(path, o); } catch (_) { throw new Error("Servidor fora do ar"); }
    let b = {};
    try { b = await r.json(); } catch (_) {}
    if (!r.ok) throw new Error(b.detail || ("Erro " + r.status));
    return b;
  }

  /* botões que entram no bloco "Documentos para assinatura" da ficha */
  window.ASSINATURA_KIT = () => pode() ? `<button type="button" class="btn" data-act="assAbrir" title="Mandar os documentos marcados para o cliente assinar pelo Tramitação">✍ Assinatura eletrônica</button>` : "";
  const F = () => window.FICHA_PONTE || {};
  const toast = m => F().toast ? F().toast(m) : alert(m);
  meP.then(() => { if (pode() && F().redesenhar) try { F().redesenhar(); } catch (_) {} });

  /* ---------------- janela ---------------- */
  const S = { cliente: null, buscado: false, envs: [], ocupado: false, msg: "" };
  let box = null;
  function janela() {
    if (box) return box;
    const st = document.createElement("style");
    st.textContent = `.ass-ov{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9000;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:40px 12px}
.ass-bx{background:#fff;color:#1e293b;border-radius:12px;max-width:720px;width:100%;padding:20px 22px;box-shadow:0 20px 50px rgba(0,0,0,.25);font-size:14px}
.ass-bx h2{margin:0 0 4px;font-size:18px}.ass-bx h3{font-size:14px;margin:16px 0 6px}.ass-bx .mut{color:#64748b;font-size:12.5px}
.ass-bx .lin{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:6px 0}.ass-bx ul{margin:4px 0 0 18px;padding:0}
.ass-bx .env{border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;margin:8px 0}.ass-bx .tag{display:inline-block;border-radius:999px;padding:1px 8px;font-size:12px;background:#f1f5f9}
.ass-bx .tag.ok{background:#dcfce7;color:#166534}.ass-bx .tag.av{background:#fef9c3;color:#854d0e}.ass-bx .tag.er{background:#fee2e2;color:#991b1b}
.ass-bx .erro{background:#fee2e2;color:#991b1b;border-radius:8px;padding:8px 10px;margin:8px 0}.ass-bx .aviso{background:#fef9c3;border-radius:8px;padding:8px 10px;margin:8px 0}
.ass-bx label{display:inline-flex;gap:5px;align-items:center;margin-right:12px}.ass-x{float:right;border:0;background:none;font-size:20px;cursor:pointer;color:#64748b}`;
    document.head.appendChild(st);
    box = document.createElement("div"); box.className = "ass-ov"; box.hidden = true;
    box.addEventListener("click", e => { if (e.target === box) fechar(); const b = e.target.closest("[data-a]"); if (b && !S.ocupado) acao(b.dataset.a, b.dataset.id, b); });
    document.body.appendChild(box);
    return box;
  }
  function fechar() { if (box) box.hidden = true; }
  const ficha = () => (F().ficha && F().ficha()) || null;
  const fichaId = () => (F().id && F().id()) || "";
  const dados = () => (ficha() || {}).d || {};

  function documentos() {
    const sel = F().kit();
    return sel.map((x, i) => ({ k: x.k, titulo: `${i + 1} ${x.l.toUpperCase()}`, l: x.l }));
  }
  /* o documento do kit em HTML simples (o editor do Tramitação não aceita imagem: sai sem o logo) */
  function htmlDoc(k) {
    const bl = F().blocos(F().pagina(k));
    const run = r => { if (r.br) return "<br>"; let t = E(r.t); if (r.u) t = `<u>${t}</u>`; if (r.i) t = `<em>${t}</em>`; if (r.b) t = `<strong>${t}</strong>`; return t; };
    const pend = [...new Set(bl.flatMap(b => (b.runs || []).concat(...(b.cols || []))).filter(r => r.hl && r.t && r.t.trim()).map(r => r.t.trim()))];
    const html = bl.map(b => {
      if (b.k === "h1") return `<p style="text-align:center"><strong><u>${b.runs.map(run).join("")}</u></strong></p><p></p>`;
      if (b.k === "h3") return `<p style="text-align:center"><strong><u>${b.runs.map(run).join("")}</u></strong></p>`;
      if (b.k === "sig") return `<p></p><table><tbody><tr>${b.cols.map(c => `<td style="text-align:center">${c.map(run).join("")}</td>`).join("")}</tr></tbody></table>`;
      return (b.gap ? "<p></p>" : "") + `<p style="text-align:${b.center ? "center" : "justify"}">${(b.runs || []).map(run).join("")}</p>`;
    }).join("");
    return { html, pend: pend.length ? pend : null };
  }

  function tagSt(s) { return s === "finalizado" ? "ok" : s === "aguardando_assinaturas" ? "av" : s === "rascunho" ? "" : "er"; }
  function envHTML(r) {
    const quem = (r.signatarios || []).map(s => `<li>${E(s.nome)} ${s.assinou ? '<span class="tag ok">assinou ✓</span>' : '<span class="tag">ainda não assinou</span>'}${s.link && !s.assinou && r.status === "aguardando_assinaturas" ? ` <button class="btn" data-a="copiar" data-id="${E(s.link)}" style="padding:2px 8px">Copiar link de assinatura</button>` : ""}${!s.email && s.tipo === "customer" ? ' <span class="mut">(sem e-mail: mande o link pelo WhatsApp)</span>' : ""}</li>`).join("");
    return `<div class="env"><div class="lin"><b>${E(r.nome)}</b><span class="tag ${tagSt(r.status)}">${E(r.statusTxt)}</span>${r.origem === "tramitacao" ? '<span class="mut">feito no Tramitação</span>' : ""}</div>
      <div class="mut">Criado por ${E(r.criadoPorNome || "")} em ${E(dataBR(r.criadoEm))}${r.enviadoEm ? " · enviado em " + E(dataBR(r.enviadoEm)) : ""}${r.finalizadoEm ? " · assinado em " + E(dataBR(r.finalizadoEm)) : ""}</div>
      ${(r.docs || []).length ? `<div class="mut">Documentos: ${E(r.docs.join(" · "))}</div>` : ""}
      ${quem ? `<ul>${quem}</ul>` : ""}
      <div class="lin">${r.url ? `<a class="btn" href="${E(r.url)}" target="_blank" rel="noopener">Conferir no Tramitação</a>` : ""}
        ${r.status === "rascunho" ? `<button class="btn pri" data-a="enviar" data-id="${E(r.id)}">Enviar ao cliente</button>` : ""}
        <button class="btn" data-a="atualizar" data-id="${E(r.id)}">Atualizar</button></div></div>`;
  }

  function desenhar() {
    const d = dados(), docs = ficha() ? documentos() : [];
    const pend = docs.map(x => [x.l, htmlDoc(x.k).pend]).filter(x => x[1]).map(([l, c]) => `${l} (${c.slice(0, 6).join("; ")})`);
    const c = S.cliente;
    const cpfOk = [11].includes(dig(d.cpf).length);
    janela().innerHTML = `<div class="ass-bx"><button class="ass-x" data-a="fechar" aria-label="Fechar">×</button>
      <h2>✍ Assinatura eletrônica (Tramitação)</h2>
      <div class="mut">O THANOS monta o envelope no Tramitação com os documentos marcados no kit. Ele fica em rascunho até você clicar em "Enviar ao cliente".</div>
      ${S.msg ? `<div class="erro">${E(S.msg)}</div>` : ""}
      <h3>1. Cliente no Tramitação</h3>
      ${!cpfOk ? `<div class="aviso">Preencha o CPF do cliente na ficha.</div>`
        : c ? `<div class="lin"><span class="tag ok">encontrado</span><b>${E(c.nome)}</b>${c.email ? `<span class="mut">e-mail ${E(c.email)}</span>` : `<span class="mut">sem e-mail no Tramitação: o link de assinatura vai pelo WhatsApp</span>`}</div>`
        : S.buscado ? `<div class="lin"><span class="tag er">não está no Tramitação</span><button class="btn" data-a="cadastrar">Cadastrar no Tramitação com os dados da ficha</button></div>`
        : `<div class="lin"><button class="btn" data-a="buscar">Procurar pelo CPF ${E(d.cpf)}</button></div>`}
      <h3>2. Documentos</h3>
      ${docs.length ? `<ul>${docs.map(x => `<li>${E(x.titulo)}</li>`).join("")}</ul>` : `<div class="aviso">Marque os documentos em "Incluir no kit".</div>`}
      ${pend.length ? `<div class="aviso">Complete os campos em amarelo antes: ${E(pend.join(", "))}.</div>` : ""}
      <div class="mut">Os documentos vão como texto para o editor do Tramitação (o Tramitação não aceita imagem por aqui, então saem sem o logo). Para mandar os PDFs com o logo, baixe-os separados e monte o envelope no site do Tramitação; depois clique em "Acompanhar envelopes do cliente".</div>
      <div class="lin"><button class="btn" data-a="pdfs">Baixar PDFs separados</button></div>
      <h3>3. Como o cliente assina</h3>
      <div class="lin"><label><input type="checkbox" id="assMao" checked> assinatura desenhada à mão</label><label><input type="checkbox" id="assSelfie" checked> selfie</label><label><input type="checkbox" id="assFoto" checked> foto do documento</label></div>
      <div class="lin"><label>Prazo para assinar <input type="date" id="assPrazo"></label></div>
      <div class="lin"><button class="btn pri" data-a="criar" ${c && docs.length && !pend.length ? "" : "disabled"}>Criar envelope (rascunho)</button>
        ${c ? `<button class="btn" data-a="acompanhar">Acompanhar envelopes do cliente</button>` : ""}
        ${S.ocupado ? `<span class="mut">Aguarde…</span>` : ""}</div>
      <h3>Envelopes desta ficha</h3>
      ${S.envs.length ? S.envs.map(envHTML).join("") : `<div class="mut">Nenhum ainda.</div>`}
    </div>`;
  }

  async function carregar() {
    const id = fichaId();
    S.envs = id ? (await api("/api/assinaturas?ficha=" + encodeURIComponent(id)).catch(() => ({ envelopes: [] }))).envelopes || [] : [];
  }
  function troca(r) { const i = S.envs.findIndex(x => x.id === r.id); if (i >= 0) S.envs[i] = r; else S.envs.unshift(r); }

  async function acao(a, id) {
    const d = dados();
    if (a === "fechar") return fechar();
    if (a === "copiar") { try { await navigator.clipboard.writeText(id); toast("Link copiado"); } catch (_) { prompt("Copie o link:", id); } return; }
    S.ocupado = true; S.msg = ""; desenhar();
    try {
      if (a === "buscar") { S.cliente = (await api("/api/assinaturas/cliente/buscar", { cpf: d.cpf })).cliente; S.buscado = true; }
      if (a === "cadastrar") {
        if (!confirm(`Cadastrar ${d.nome || "o cliente"} (CPF ${d.cpf}) no Tramitação com os dados da ficha?`)) return;
        S.cliente = (await api("/api/assinaturas/cliente/cadastrar", { cpf: d.cpf, nome: d.nome, email: d.email, celular: d.telefone, nascimento: d.nascimento,
          estadoCivil: d.estadoCivil, profissao: d.profissao, endereco: d.endereco, numero: d.numero, bairro: d.bairro, cidade: d.cidade, uf: d.uf, cep: d.cep })).cliente;
        toast("Cliente cadastrado no Tramitação");
      }
      if (a === "pdfs") {
        const docs = documentos(), sel = F().kit();
        for (let i = 0; i < sel.length; i++) {
          const blob = await F().pdf([sel[i]]);
          await F().baixar(docs[i].titulo + ".pdf", blob);
          await new Promise(r => setTimeout(r, 400));
        }
        toast("PDFs baixados");
      }
      if (a === "criar") {
        if (F().sujo()) await F().salvar();
        if (!fichaId()) throw new Error("Salve a ficha antes de criar o envelope");
        const docs = documentos().map(x => ({ titulo: x.titulo, html: htmlDoc(x.k).html }));
        const r = await api("/api/assinaturas/criar", { ficha: fichaId(), clienteId: S.cliente.id, cliente: d.nome, cpf: d.cpf, docs,
          nome: "FICHA DE ATENDIMENTO – " + (d.nome || ""), prazo: (document.getElementById("assPrazo") || {}).value || "",
          exigencias: { manuscrita: document.getElementById("assMao").checked, selfie: document.getElementById("assSelfie").checked, fotoDocumento: document.getElementById("assFoto").checked } });
        troca(r);
        toast("Envelope criado em rascunho. Confira no Tramitação antes de enviar.");
      }
      if (a === "enviar") {
        const r0 = S.envs.find(x => x.id === id);
        if (!confirm(`Enviar o envelope "${r0 ? r0.nome : ""}" para o cliente assinar?\n\nO cliente recebe o pedido de assinatura do Tramitação. Isto não pode ser desfeito por aqui.`)) return;
        troca(await api(`/api/assinaturas/${encodeURIComponent(id)}/enviar`, { confirmo: true }));
        toast("Enviado ao cliente");
      }
      if (a === "atualizar") troca(await api(`/api/assinaturas/${encodeURIComponent(id)}/atualizar`, {}));
      if (a === "acompanhar") {
        const r = await api("/api/assinaturas/acompanhar", { ficha: fichaId(), clienteId: S.cliente.id, cliente: d.nome, cpf: d.cpf });
        r.novos.forEach(troca);
        toast(r.novos.length ? `${r.novos.length} envelope(s) do Tramitação acompanhado(s)` : "Nenhum envelope novo do cliente nos últimos 60 dias");
      }
    } catch (e) { S.msg = e.message || String(e); }
    finally { S.ocupado = false; desenhar(); }
  }

  window.ASSINATURA_ACT = async el => {
    if (el.dataset.act !== "assAbrir" || !ficha()) return;
    S.cliente = null; S.buscado = false; S.msg = ""; S.envs = [];
    janela().hidden = false; desenhar();
    await carregar(); desenhar();
    if (dig(dados().cpf).length === 11) acao("buscar");
  };
})();
