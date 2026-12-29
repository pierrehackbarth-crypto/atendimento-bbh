"use strict";
/* Petições Iniciais (joia azul do THANOS) – tela.
   1) escolhe a ficha do cliente  2) o tipo de ação  3) lê a pasta do cliente  4) confere os dados
   5) fatos  6) opções e pedidos  7) valor da causa e assinatura  →  prévia ao vivo e Word no padrão do escritório.
   Sem IA: os textos vêm dos modelos (modelos.js) e os dados, da ficha e dos documentos lidos (leitor.js).
   No servidor usa /api/me, /api/ficha/db/fichas e /api/peticoes/rascunhos. Com window.PET_DEMO, roda com dados de exemplo. */
(function () {
  const M = window.PetModelos, L = window.PetLeitor, X = window.PetDocx;
  const DEMO = window.PET_DEMO || null;
  const BASE = DEMO ? (DEMO.base || "") : "/peticoes/web/";
  const VENDOR = DEMO ? (DEMO.vendor || "") : "/ficha/vendor/";
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const hoje = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const toast = (m, ms = 2800) => { const t = $("#toast"); t.textContent = m; t.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), ms); };
  // a demonstração no claude.ai não permite confirm(): lá a ação segue direto
  const pergunta = m => { if (DEMO) return true; try { return confirm(m); } catch (_) { return true; } };
  const novoId = () => "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  /* ---------------- estado ---------------- */
  const OPC = { gratuidade: true, req129: true, tutela: false, dano: true, danoValor: "", maj25: true, ec103: false, subsAcid: true, retroDII: true, condPessoais: true, prescricao: true, jurosMora: true, subsArt32: false, pensoes: true, reducao: true, honContratuais: true };
  function novo() {
    return {
      id: novoId(), fichaId: "", tipo: "incapacidade", situacao: "indeferido",
      c: {}, juizo: "estadual", comarca: "", nb: "", der: "", dcb: "", dib0: "", dataPericia: "", motivo: "",
      ativ: "", ativDetalhe: "", limitacaoAtividade: "", pat: [], docs: [], incons: "", fatos: "", fatosEditado: false,
      acid: { data: "", natureza: "trabalho", cat: "", funcao: "", sequelas: "", descricao: "" },
      rev: { especie: "42", dib: "", ativ1: "", ativ2: "", dif: "", comps: [] },
      mat: { categoria: "Empregada", evento: "nascimento", inicio: "", fim: "", fonte: "", valor: "" },
      avi: { empregador: "", rescisao: "", valorAviso: "", valor: "" },
      fam: [], loas: { rendaAutor: "", gastos: "", moradia: "", avalMedicaOk: false },
      irr: { origem: "", de: "", ate: "", pagamento: "", bruto: "", juros: "", retido: "", renda: "" },
      perito: "Clínico geral", op: { ...OPC }, rmi: "", valorCausa: "", local: "Blumenau", data: "",
      advs: ["Jorge Buss"], intimAdv: "Jorge Buss", relato: "", arquivos: [],
      juris: [], jq: "", jo: null, js: "relevancy",  // jo null = tribunal sugerido pelo tipo/juízo; "" = todos
    };
  }
  const SM = "1.621,00";  // salário mínimo de 2026 (valor do BPC)
  let D = novo(), ME = null, CSRF = "", FICHAS = [], CID = null, lidos = [];
  let JR = null;  // última busca de jurisprudência {q, o, s, pagina, paginas, total, resultados, carregando, erro}

  const get = (o, p) => p.split(".").reduce((a, k) => a == null ? a : a[k], o);
  const set = (o, p, v) => { const ks = p.split("."); let a = o; ks.slice(0, -1).forEach(k => { if (a[k] == null || typeof a[k] !== "object") a[k] = {}; a = a[k]; }); a[ks[ks.length - 1]] = v; };

  /* ---------------- servidor ---------------- */
  async function api(path, opt = {}) {
    const o = { credentials: "same-origin", headers: {}, ...opt };
    if (o.json !== undefined) { o.body = JSON.stringify(o.json); o.headers["Content-Type"] = "application/json"; delete o.json; }
    if (o.method && o.method !== "GET") o.headers["X-CSRF-Token"] = CSRF;
    const r = await fetch(path, o);
    if (r.status === 401) { location.href = "/?next=/peticoes/"; throw new Error("login"); }
    if (!r.ok) { let d = "Erro " + r.status; try { d = (await r.json()).detail || d; } catch (_) {} throw new Error(d); }
    return r.json();
  }
  const store = DEMO ? {
    me: async () => ({ user: { name: "Demonstração", perms: { fichas_ver: true, peticoes: true } }, csrf: "" }),
    fichas: async () => DEMO.fichas || [],
    lista: async () => JSON.parse(localStorage.getItem("pet_rasc") || "[]"),
    abrir: async id => JSON.parse(localStorage.getItem("pet_r_" + id) || "null"),
    salvar: async (id, d) => { localStorage.setItem("pet_r_" + id, JSON.stringify(d)); const l = JSON.parse(localStorage.getItem("pet_rasc") || "[]").filter(x => x.id !== id); l.unshift({ id, nome: d.c.nome || "", tipo: d.tipo, atualizado: new Date().toISOString() }); localStorage.setItem("pet_rasc", JSON.stringify(l.slice(0, 30))); },
    excluir: async id => { localStorage.removeItem("pet_r_" + id); localStorage.setItem("pet_rasc", JSON.stringify(JSON.parse(localStorage.getItem("pet_rasc") || "[]").filter(x => x.id !== id))); },
  } : {
    me: () => api("/api/me"),
    fichas: async () => (await api("/api/ficha/db/fichas")).docs.map(d => ({ id: d.id, ...d.data })),
    lista: async () => (await api("/api/peticoes/rascunhos")).rascunhos,
    abrir: async id => (await api("/api/peticoes/rascunhos/" + encodeURIComponent(id))).data,
    salvar: (id, d) => api("/api/peticoes/rascunhos/" + encodeURIComponent(id), { method: "PUT", json: d }),
    excluir: id => api("/api/peticoes/rascunhos/" + encodeURIComponent(id), { method: "DELETE" }),
  };
  /* jurisprudência pelo Tramitação Inteligente (no servidor); a demonstração usa exemplos fixos */
  const juris = DEMO ? {
    buscar: async b => { if (!DEMO.juris) throw new Error("busca indisponível na demonstração"); return DEMO.juris(b); },
    teor: async id => { const r = DEMO.jurisTeor && DEMO.jurisTeor(id); if (!r) throw new Error("inteiro teor indisponível na demonstração"); return r; },
  } : {
    buscar: b => api("/api/peticoes/jurisprudencia/buscar", { method: "POST", json: b }),
    teor: id => api("/api/peticoes/jurisprudencia/inteiro-teor", { method: "POST", json: { id } }),
  };

  async function cid10() {
    if (CID) return CID;
    try { CID = await (await fetch(BASE + "cid10.json")).json(); } catch (_) { CID = {}; }
    return CID;
  }

  /* ---------------- ficha → petição ---------------- */
  const CAMPOS_CLIENTE = ["nome", "cpf", "nacionalidade", "estadoCivil", "sexo", "profissao", "escolaridade", "nascimento", "endereco", "numero", "bairro", "cidade", "uf", "cep", "incapaz", "rep_parentesco", "rep_nome", "rep_cpf", "rep_nacionalidade", "rep_estadoCivil", "rep_profissao"];
  function daFicha(f) {
    const d = f.d || {}, n = novo();
    CAMPOS_CLIENTE.forEach(k => { if (d[k]) n.c[k] = d[k]; });
    if (!n.c.nome && f.nome) n.c.nome = f.nome;
    if (!n.c.cpf && f.cpf) n.c.cpf = f.cpf;
    n.fichaId = f.id; n.nb = d.nb || ""; n.der = d.der || ""; n.motivo = d.motivoIndef || "";
    const res = d.resultadoReq || "";
    n.situacao = res === "Cessado" ? "cessado" : (d.jaRequereu === "Sim" ? "indeferido" : "nao");
    if (n.situacao === "cessado") { n.dcb = ""; }
    n.ativ = (d.profissao || "").toLowerCase();
    const esp = (d.especieReq || "").toLowerCase();
    const idd = M.idade(d.nascimento);
    n.tipo = /assistencial|loas|bpc/.test(esp) ? (idd != null && idd >= 65 ? "loas_idoso" : idd != null && idd < 18 ? "loas_menor" : "loas_deficiente") : /imposto de renda|irrf/.test(esp) ? "irrf" : /aviso/.test(esp) ? "aviso_previo" : /matern/.test(esp) ? "sal_maternidade" : /concomit/.test(esp) ? "concomitantes" : /acidente/.test(esp) ? "aux_acidente" : /aux[ií]lio[- ]doen[cç]a|tempor[aá]ria/.test(esp) && !/aposentadoria|invalidez|permanente/.test(esp) ? "aux_doenca" : "incapacidade";
    if (d.acidente === "Sim") n.acid.descricao = d.acidenteDet || "";
    n.comarca = d.cidade || "";
    n.local = d.kit_cidade || "Blumenau";
    if (d.kit_adv && M.ADVS[d.kit_adv]) { n.advs = [d.kit_adv]; n.intimAdv = d.kit_adv; }
    n.relato = [d.relato, d.pedidoTexto].filter(Boolean).join("\n\n");
    n.perito = M.tipos[n.tipo].perito || n.perito;
    if (M.isLoas(n)) { n.rmi = SM; n.juizo = "jef"; }
    if (M.tipos[n.tipo].grupo) n.juizo = "jef";
    return n;
  }

  /* ---------------- formulário ---------------- */
  const inp = (k, rot, o = {}) => {
    const v = get(D, k) ?? "";
    if (o.sel) return `<label class="f">${rot}</label><select data-k="${k}">${o.sel.map(x => { const [val, txt] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(val)}"${String(v) === String(val) ? " selected" : ""}>${esc(txt)}</option>`; }).join("")}</select>`;
    if (o.area) return `<label class="f">${rot}</label><textarea data-k="${k}" ${o.cls ? `class="${o.cls}"` : ""} placeholder="${esc(o.ph || "")}">${esc(v)}</textarea>`;
    return `<label class="f">${rot}</label><input type="${o.date ? "date" : "text"}" data-k="${k}" value="${esc(v)}" placeholder="${esc(o.ph || "")}"${o.list ? ` list="${o.list}"` : ""}>`;
  };
  const ck = (k, rot, sub) => `<label class="ck"><input type="checkbox" data-k="${k}"${get(D, k) ? " checked" : ""}><span>${rot}${sub ? `<br><span class="muted">${sub}</span>` : ""}</span></label>`;

  function render() {
    const T = M.tipos[D.tipo];
    const ac = D.tipo === "aux_acidente", g = M.grupo(D), lo = M.isLoas(D);
    $("#form").innerHTML = `
    <div class="card"><h2><span class="n">1</span>Cliente</h2>
      ${D.c.nome || D.manual ? `<div class="cli"><b>${esc(D.c.nome || "Novo cliente")}</b>${D.c.cpf ? ` · CPF ${esc(D.c.cpf)}` : ""}${D.c.cidade ? ` · ${esc(D.c.cidade)}/${esc(D.c.uf || "")}` : ""}<br><span class="muted">${D.fichaId ? "Dados da ficha de atendimento" : "Preenchido à mão"}</span>
        <div class="row" style="margin-top:6px"><button class="btn sm" data-a="trocar">Trocar cliente</button><button class="btn sm" data-a="novo">Nova petição</button></div></div>`
        : `<input type="search" id="busca" placeholder="Buscar ficha por nome ou CPF" autocomplete="off"><div class="res" id="res"></div>
           <div class="row" style="margin-top:8px"><button class="btn sm" data-a="manual">Preencher sem ficha</button><span class="muted" id="nfichas"></span></div>
           <div id="rascs"></div>`}
      <details${D.manual ? " open" : ""}><summary>Dados do cliente (qualificação)</summary>
        <div class="g2">${inp("c.nome", "Nome")}${inp("c.cpf", "CPF")}</div>
        <div class="g3">${inp("c.nacionalidade", "Nacionalidade", { ph: "Brasileiro(a)" })}${inp("c.estadoCivil", "Estado civil", { sel: ["", "Solteiro(a)", "Casado(a)", "União estável", "Divorciado(a)", "Separado(a)", "Viúvo(a)"] })}${inp("c.sexo", "Sexo", { sel: ["", "Feminino", "Masculino"] })}</div>
        <div class="g3">${inp("c.profissao", "Profissão")}${inp("c.nascimento", "Nascimento", { date: 1 })}${inp("c.escolaridade", "Escolaridade")}</div>
        <div class="g2">${inp("c.endereco", "Rua")}${inp("c.numero", "Nº")}</div>
        <div class="g2">${inp("c.bairro", "Bairro")}${inp("c.cep", "CEP")}</div>
        <div class="g2">${inp("c.cidade", "Cidade")}${inp("c.uf", "UF")}</div>
        ${inp("c.incapaz", "Representação", { sel: ["", "Não", "Menor impúbere (representado)", "Menor púbere (assistido)", "Curatelado (representado)"] })}
        ${D.c.incapaz && D.c.incapaz !== "Não" ? `<div class="g3">${inp("c.rep_parentesco", "Parentesco", { sel: ["", "Mãe", "Pai", "Avó", "Avô", "Tutora", "Tutor", "Curadora", "Curador", "Guardiã", "Guardião"] })}${inp("c.rep_nome", "Nome do representante")}${inp("c.rep_cpf", "CPF do representante")}</div><div class="g3">${inp("c.rep_nacionalidade", "Nacionalidade")}${inp("c.rep_estadoCivil", "Estado civil")}${inp("c.rep_profissao", "Profissão")}</div>` : ""}
      </details>
      ${D.relato ? `<details><summary>Relato do atendimento (da ficha)</summary><div class="relato">${esc(D.relato)}</div></details>` : ""}
    </div>

    <div class="card"><h2><span class="n">2</span>Tipo de ação</h2><div class="tipos">
      ${Object.entries(M.tipos).map(([k, t]) => `<label class="tipo"><input type="radio" name="tipo" value="${k}"${D.tipo === k ? " checked" : ""}><span><b>${esc(t.nome)}</b><span class="muted">${esc(t.descricao)}</span></span></label>`).join("")}
    </div></div>

    <div class="card"><h2><span class="n">3</span>Pasta do cliente</h2>
      <div class="drop" id="drop">Arraste a pasta ou os arquivos do cliente para cá<br>
        <div class="row" style="justify-content:center;margin-top:8px">
          <label class="btn primary">Escolher a pasta<input type="file" id="pasta" webkitdirectory directory multiple hidden></label>
          <label class="btn">Escolher arquivos<input type="file" id="arqs" multiple accept=".pdf,.docx,.txt,.jpg,.jpeg,.png" hidden></label>
        </div>
        <div class="muted" style="margin-top:6px">Os arquivos são lidos aqui no navegador; nada é enviado ao servidor.</div>
      </div>
      <div class="docs" id="docs">${docsHtml()}</div>
    </div>

    ${g !== "incapacidade" ? card4outro() : `    <div class="card"><h2><span class="n">4</span>Dados do caso</h2>
      <h3>Juízo</h3>
      <div class="g2">${inp("juizo", "Justiça", { sel: [["estadual", "Estadual (Vara Cível da Comarca)"], ["jef", "Federal – Juizado Especial (JEF)"], ["federal", "Federal – Vara Federal"]] })}${inp("comarca", D.juizo === "estadual" ? "Comarca" : "Subseção (cidade)")}</div>
      ${ac && D.acid.natureza === "qualquer" && D.juizo === "estadual" ? `<div class="aviso">Acidente de qualquer natureza (não do trabalho) costuma ser da Justiça Federal. Confira a competência.</div>` : ""}
      ${ac && D.acid.natureza === "trabalho" && D.juizo !== "estadual" ? `<div class="aviso">Acidente do trabalho é da Justiça Estadual (art. 109, I, da CF; Súmula 15 do STJ).</div>` : ""}
      <h3>INSS</h3>
      ${lo ? "" : ac ? "" : inp("situacao", "Situação no INSS", { sel: [["indeferido", "Requerimento indeferido"], ["cessado", "Benefício cessado"], ["nao", "Sem requerimento"]] })}
      <div class="g2">${inp("nb", "NB")}${ac || D.situacao === "cessado" ? inp("dcb", "Cessação do benefício (DCB)", { date: 1 }) : inp("der", "DER", { date: 1 })}</div>
      <div class="g2">${ac || D.situacao === "cessado" ? inp("dib0", "Início do benefício cessado", { date: 1 }) : ""}${ac || D.situacao === "cessado" ? inp("der", "DER (se houver)", { date: 1 }) : ""}</div>
      ${ac ? "" : `<div class="g2">${inp("dataPericia", lo ? "Data da avaliação do INSS" : "Data da perícia do INSS", { date: 1 })}${inp("motivo", "Motivo do indeferimento / cessação")}</div>`}
      ${lo ? `<div id="avisos">${M.avisos(D, hoje()).map(a => `<div class="aviso">${esc(a)}</div>`).join("")}</div>
        <h3>Grupo familiar (mesmo teto) <button class="btn sm" data-a="addfam">+ Pessoa</button></h3>
        ${inp("loas.rendaAutor", "Renda da própria parte Autora (se houver)")}
        <div class="lst">${D.fam.map((m, i) => `<div class="it"><button class="btn x" data-a="delfam" data-i="${i}" title="Remover">✕</button>
          <div class="g3">${inp(`fam.${i}.nome`, "Nome")}${inp(`fam.${i}.parentesco`, "Parentesco", { ph: "ex.: esposo, mãe" })}${inp(`fam.${i}.renda`, "Renda mensal")}</div>
          <label class="ck"><input type="checkbox" data-k="fam.${i}.excluir"${m.excluir ? " checked" : ""}><span>Benefício de 1 salário mínimo de idoso ou pessoa com deficiência (não entra na conta, art. 20, § 14)</span></label></div>`).join("") || `<span class="muted">Inclua quem mora com a parte Autora, com a renda de cada um (CadÚnico).</span>`}</div>
        <div class="muted">Renda per capita: <b>R$ ${esc(M.moeda(M.perCapita(D)))}</b></div>
        ${inp("loas.moradia", "Moradia (opcional)", { ph: "ex.: a família mora de aluguel, pagando R$ 1.200,00 por mês" })}
        ${inp("loas.gastos", "Gastos com saúde e cuidados (opcional)", { area: 1, ph: "ex.: a família gasta cerca de R$ 400,00 por mês com terapias e alimentação especial não fornecidas pelo SUS" })}
        ${D.tipo !== "loas_idoso" ? ck("loas.avalMedicaOk", "A avaliação médica do INSS reconheceu impedimento de longo prazo") : ""}` : ""}
      <div class="muted">DIB pedida: <b id="dib">${esc(M.dt(M.dib(D), "falta a data"))}</b></div>
      ${ac ? `<h3>Acidente</h3>
        <div class="g2">${inp("acid.data", "Data do acidente", { date: 1 })}${inp("acid.natureza", "Natureza", { sel: [["trabalho", "Acidente do trabalho / doença profissional"], ["qualquer", "Acidente de qualquer natureza"]] })}</div>
        <div class="g2">${inp("acid.cat", "CAT emitida?", { sel: ["", "Sim", "Não"] })}${inp("acid.funcao", "Função na época")}</div>
        ${inp("acid.descricao", "Como foi o acidente (objetivo)", { area: 1 })}
        ${inp("acid.sequelas", "Sequelas", { area: 1, ph: "Ex.: perda parcial da mobilidade do punho direito (CID S62.3)" })}` : ""}
      ${lo ? "" : `<h3>Atividade habitual</h3>
      ${inp("ativ", "Atividade para a qual está incapacitado(a)", { ph: "ex.: operador de máquinas" })}`}
      ${ac || lo ? "" : inp("ativDetalhe", "O que a atividade exige (opcional)", { ph: "ex.: que exige esforço físico intenso, levantamento de peso e movimentos repetitivos" })}
      ${ac || lo ? "" : inp("limitacaoAtividade", "Por que não consegue exercê-la", { area: 1, ph: "ex.: sobretudo diante da natureza braçal do trabalho, que exige levantar peso e flexionar o tronco" })}
      ${D.tipo === "loas_idoso" ? "" : `<h3>${ac ? "Lesões / CIDs" : "Patologias"} <button class="btn sm" data-a="addpat">+ Patologia</button></h3>
      <div class="lst">${D.pat.map((p, i) => `<div class="it"><button class="btn x" data-a="delpat" data-i="${i}" title="Remover">✕</button>
        <div class="g2" style="grid-template-columns:110px 1fr">${inp(`pat.${i}.cid`, "CID", { list: "cidl" })}${inp(`pat.${i}.nome`, "Patologia")}</div>
        ${inp(`pat.${i}.sint`, "Sintomas e limitações", { area: 1 })}</div>`).join("") || `<span class="muted">Os CIDs encontrados nos laudos entram aqui sozinhos.</span>`}</div>`}
      <h3>Documentos médicos citados <button class="btn sm" data-a="adddoc">+ Documento</button></h3>
      <div class="lst">${D.docs.map((d, i) => `<div class="it"><button class="btn x" data-a="deldoc" data-i="${i}" title="Remover">✕</button>
        <div class="g2" style="grid-template-columns:150px 1fr">${inp(`docs.${i}.data`, "Data", { date: 1 })}${inp(`docs.${i}.tipo`, "Documento")}</div>
        ${inp(`docs.${i}.desc`, "Médico / especialidade / o que diz")}
        <label class="ck"><input type="checkbox" data-k="docs.${i}.usar"${d.usar !== false ? " checked" : ""}><span>Citar nos fatos</span></label></div>`).join("") || `<span class="muted">Laudos, atestados e exames lidos da pasta entram aqui.</span>`}</div>
      ${lo ? "" : `<h3>Inconsistências da perícia do INSS (art. 129-A)</h3>`}
      ${lo ? "" : inp("incons", "", { area: 1, ph: "Em branco = texto padrão. Ex.: a perícia durou 5 minutos e não examinou a coluna; ignorou a ressonância de 20/01/2026..." })}
    </div>`}

    <div class="card"><h2><span class="n">5</span>Fatos</h2>
      <div class="row"><button class="btn sm" data-a="fatos">${D.fatos ? "Refazer rascunho a partir dos dados" : "Gerar rascunho a partir dos dados"}</button><span class="muted">${D.fatosEditado ? "Texto editado à mão." : "Enquanto não editar, o texto acompanha os dados."}</span></div>
      <textarea class="fatos" data-k="fatos" placeholder="Um parágrafo por bloco, separados por linha em branco">${esc(D.fatos || M.rascunhoFatos(D))}</textarea>
      <div class="muted">Partes entre colchetes, como [MOTIVO], são dados que faltam. Saem marcadas em amarelo no Word.</div>
    </div>

    ${g !== "incapacidade" ? card6outro() : `    <div class="card"><h2><span class="n">6</span>Opções e pedidos</h2>
      ${D.tipo === "loas_idoso" ? "" : inp("perito", "Perícia com", { sel: M.ESPECIALIDADES })}
      ${ck("op.gratuidade", "Justiça gratuita")}
      ${lo ? "" : ck("op.req129", "Tópico do art. 129-A da Lei 8.213/91", "Exigido pela Lei 14.331/2022 nas ações de benefício por incapacidade")}
      ${ck("op.tutela", "Tutela de urgência")}
      ${D.tipo === "incapacidade" ? ck("op.subsAcid", "Pedido subsidiário de auxílio-acidente") + ck("op.condPessoais", "Condições pessoais (Súmula 47 da TNU)") + ck("op.retroDII", "Retroagir a DIB da aposentadoria à data de início da incapacidade") + ck("op.maj25", "Acréscimo de 25% (art. 45)") + ck("op.ec103", "Inconstitucionalidade do art. 26, § 2º, III, da EC 103/2019", "Atenção: o STF julgou a regra constitucional (Tema 1.300, dez/2025). Desmarcado por padrão.") : ""}
      ${ac ? ck("op.prescricao", "Tópico da prescrição (interrupção)") : ""}
      ${ck("op.dano", "Dano moral")}
      ${D.op.dano ? inp("op.danoValor", "Valor do dano moral (em branco = a arbitrar)", { ph: "ex.: 45.540,00" }) : ""}
    </div>`}

    ${cardJuris()}

    <div class="card"><h2><span class="n">8</span>Valor da causa e assinatura</h2>
      <div class="g2">${(g === "revisao" ? inp("rev.dif", "Diferença mensal estimada", { ph: "ex.: 320,00" }) : g === "tributario" ? inp(D.tipo === "irrf" ? "irr.retido" : D.tipo === "aviso_previo" ? "avi.valor" : "mat.valor", D.tipo === "irrf" ? "IR retido (valor da causa)" : "Valor descontado (a restituir)", { ph: "ex.: 1.250,00" }) : inp("rmi", lo ? "Valor do benefício (salário mínimo)" : ac ? "Valor mensal do auxílio-acidente (estimado)" : "Renda mensal estimada (RMI)", { ph: "ex.: 2.150,00" }))}${inp("valorCausa", "Valor da causa")}</div>
      <div class="row" style="margin-top:6px"><button class="btn sm" data-a="calc">Calcular estimativa</button><span class="muted" id="calc"></span></div>
      <div class="g2">${inp("local", "Cidade da assinatura")}${inp("data", "Data", { date: 1 })}</div>
      <label class="f">Advogados que assinam</label>
      ${Object.keys(M.ADVS).map(a => `<label class="ck"><input type="checkbox" data-adv="${esc(a)}"${D.advs.includes(a) ? " checked" : ""}><span>${esc(M.ADVS[a])}</span></label>`).join("")}
      ${inp("intimAdv", "Intimações em nome de", { sel: Object.keys(M.ADVS) })}
    </div>`;
    if (!document.getElementById("cidl")) { const dl = document.createElement("datalist"); dl.id = "cidl"; document.body.appendChild(dl); }
    if (!D.c.nome && !D.manual) { listaFichas(); listaRascunhos(); }
    previa();
  }

  /* card 4 e 6 dos tipos que não são de incapacidade (revisão e tributário) */
  const juizoHtml = () => `<h3>Juízo</h3><div class="g2">${inp("juizo", "Justiça", { sel: [["jef", "Federal – Juizado Especial (JEF)"], ["federal", "Federal – Vara Federal"], ["estadual", "Estadual (Vara Cível da Comarca)"]] })}${inp("comarca", D.juizo === "estadual" ? "Comarca" : "Subseção")}</div>`;
  const avisosHtml = () => M.avisos(D, hoje()).map(a => `<div class="aviso">${esc(a)}</div>`).join("");
  function card4outro() {
    if (M.grupo(D) === "revisao") return `<div class="card"><h2><span class="n">4</span>Dados do caso</h2>
      ${juizoHtml()}
      <h3>Benefício</h3>
      <div class="g3">${inp("rev.especie", "Espécie", { sel: [["42", "42 – Tempo de contribuição"], ["41", "41 – Idade"], ["46", "46 – Especial"], ["32", "32 – Incapacidade permanente"], ["21", "21 – Pensão por morte"]] })}${inp("nb", "NB")}${inp("rev.dib", "DIB", { date: 1 })}</div>
      <div id="avisos">${avisosHtml()}</div>
      <h3>Atividades concomitantes</h3>
      <div class="g2">${inp("rev.ativ1", "Atividade 1", { ph: "ex.: empregado da empresa X" })}${inp("rev.ativ2", "Atividade 2", { ph: "ex.: contribuinte individual" })}</div>
      <h3>Competências com as duas atividades <button class="btn sm" data-a="addcomp">+ Competência</button></h3>
      <div class="lst">${D.rev.comps.map((c, i) => `<div class="it"><button class="btn x" data-a="delcomp" data-i="${i}" title="Remover">✕</button>
        <div class="g3">${inp(`rev.comps.${i}.comp`, "Competência", { ph: "MM/AAAA" })}${inp(`rev.comps.${i}.v1`, "Atividade 1 (R$)")}${inp(`rev.comps.${i}.v2`, "Atividade 2 (R$)")}</div></div>`).join("") || `<span class="muted">Lance as competências do CNIS em que houve as duas contribuições.</span>`}</div>
    </div>`;
    if (D.tipo === "irrf") return `<div class="card"><h2><span class="n">4</span>Dados do caso</h2>
      ${juizoHtml()}
      <h3>Atrasados recebidos</h3>
      <div class="g2">${inp("nb", "NB")}${inp("irr.origem", "Origem", { ph: "ex.: processo judicial nº 5001234-56.2023.4.04.7205" })}</div>
      <div class="g3">${inp("irr.de", "Parcelas de", { date: 1 })}${inp("irr.ate", "até", { date: 1 })}${inp("irr.pagamento", "Data do pagamento", { date: 1 })}</div>
      <div class="g3">${inp("irr.bruto", "Valor bruto pago")}${inp("irr.juros", "Juros de mora incluídos")}${inp("irr.retido", "IR retido")}</div>
      ${inp("irr.renda", "Renda mensal do benefício", { ph: "ex.: 1.850,00" })}
      <div id="avisos">${avisosHtml()}</div>
    </div>`;
    if (D.tipo === "aviso_previo") return `<div class="card"><h2><span class="n">4</span>Dados do caso</h2>
      ${juizoHtml()}
      <h3>Rescisão</h3>
      <div class="g2">${inp("avi.empregador", "Empregador")}${inp("avi.rescisao", "Data da rescisão", { date: 1 })}</div>
      <div class="g2">${inp("avi.valorAviso", "Valor do aviso prévio indenizado", { ph: "ex.: 2.300,00" })}${inp("avi.valor", "Contribuição descontada sobre o aviso", { ph: "ex.: 207,00" })}</div>
      <div id="avisos">${avisosHtml()}</div>
    </div>`;
    return `<div class="card"><h2><span class="n">4</span>Dados do caso</h2>
      ${juizoHtml()}
      <h3>Salário-maternidade</h3>
      <div class="g2">${inp("mat.categoria", "Categoria", { sel: ["Empregada", "Empregada doméstica", "Trabalhadora avulsa", "Contribuinte individual", "Facultativa"] })}${inp("mat.evento", "Fato gerador", { sel: [["nascimento", "Nascimento"], ["adoção", "Adoção"], ["guarda judicial para fins de adoção", "Guarda para adoção"]] })}</div>
      <div class="g2">${inp("mat.inicio", "Início do benefício", { date: 1 })}${inp("mat.fim", "Fim do benefício", { date: 1 })}</div>
      <div class="g2">${inp("mat.fonte", "Quem descontou a contribuição", { ph: "ex.: empregadora Têxtil X Ltda." })}${inp("nb", "NB (se pago pelo INSS)")}</div>
      <div id="avisos">${avisosHtml()}</div>
    </div>`;
  }
  function card6outro() {
    const rev = M.grupo(D) === "revisao";
    return `<div class="card"><h2><span class="n">6</span>Opções e pedidos</h2>
      ${ck("op.gratuidade", "Justiça gratuita")}
      ${rev ? ck("op.subsArt32", "Pedido subsidiário: atividade principal de maior proveito e fator previdenciário único") + ck("op.tutela", "Tutela de urgência") + ck("op.pensoes", "Estender a revisão a pensão derivada") + ck("op.reducao", "Se a revisão reduzir a renda, não implantar") : ""}
      ${D.tipo === "irrf" ? ck("op.jurosMora", "Excluir os juros de mora (Tema 808 do STF)") : ""}
      ${ck("op.honContratuais", "Destaque dos honorários contratuais (art. 22, § 4º, do EOAB)")}
    </div>`;
  }

  /* ---------------- jurisprudência (card 7) ---------------- */
  const ORIGENS = [["", "Todos os tribunais judiciais"], ["TRF4", "TRF4"], ["TR4,TRU4", "Turmas Recursais da 4ª Região (e TRU)"], ["TNU", "TNU"], ["TRF4,TR4,TRU4,TNU", "TRF4 + Turmas Recursais + TNU"], ["STJ", "STJ"], ["TEMAS_STJ", "Temas repetitivos do STJ (tese)"], ["TEMAS_TNU", "Temas representativos da TNU (tese)"], ["STF,TEMAS_STF", "STF e temas de repercussão geral"], ["TJSC", "TJSC (acidente do trabalho)"], ["CRPS", "CRPS (recursos administrativos)"]];
  const BUSCA_TIPO = { incapacidade: "aposentadoria por invalidez condições pessoais", aux_doenca: "auxílio-doença incapacidade laudo", aux_acidente: "auxílio-acidente redução capacidade sequela", concomitantes: "atividades concomitantes soma salários de contribuição", sal_maternidade: "contribuição previdenciária salário-maternidade", aviso_previo: "contribuição previdenciária aviso prévio indenizado", irrf: "imposto de renda atrasados regime de competência", loas_idoso: "benefício assistencial idoso renda per capita", loas_deficiente: "benefício assistencial deficiência impedimento longo prazo", loas_menor: "benefício assistencial menor deficiência" };
  const jqPadrao = () => BUSCA_TIPO[D.tipo] || "";
  const joPadrao = () => D.tipo === "aux_acidente" && D.acid.natureza === "trabalho" ? "TJSC" : D.juizo === "jef" ? "TRF4,TR4,TRU4,TNU" : "TRF4";
  const joAtual = () => D.jo == null ? joPadrao() : D.jo;
  const nomeOrigem = o => (ORIGENS.find(x => x[0] === o) || [o, o])[1];
  const jaCitado = id => D.juris.some(j => j.id === id);
  function cardJuris() {
    const q = D.jq || jqPadrao(), o = joAtual();
    return `<div class="card"><h2><span class="n">7</span>Jurisprudência</h2>
      <div class="muted">Busca nas ementas pelo Tramitação Inteligente. Os julgados escolhidos entram nos fundamentos, como citação.</div>
      <div class="g2" style="grid-template-columns:1fr 210px">
        <div><label class="f">Procurar (3 a 6 palavras)</label><input type="search" id="jq" data-k="jq" value="${esc(q)}" placeholder="ex.: auxílio-doença incapacidade laudo"></div>
        <div><label class="f">Tribunal</label><select data-k="jo">${ORIGENS.map(([v, t]) => `<option value="${esc(v)}"${o === v ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></div>
      </div>
      <div class="row" style="margin-top:6px"><select data-k="js" class="jsort">${[["relevancy", "Mais relevantes"], ["recency", "Mais recentes"]].map(([v, t]) => `<option value="${v}"${(D.js || "relevancy") === v ? " selected" : ""}>${t}</option>`).join("")}</select>
        <button class="btn sm primary" data-a="jbuscar">Buscar no Tramitação</button><span class="muted" id="jstatus">${JR && JR.carregando ? "Buscando…" : JR && JR.erro ? esc(JR.erro) : JR ? `${JR.total.toLocaleString("pt-BR")} julgado(s) · página ${JR.pagina} de ${JR.paginas || 1}` : ""}</span></div>
      <div class="lst" id="jres" style="margin-top:8px">${jresHtml()}</div>
      ${JR && JR.pagina < JR.paginas && JR.pagina < 30 ? `<div class="row" style="margin-top:6px"><button class="btn sm" data-a="jmais">Mais 5 resultados</button></div>` : ""}
      <h3>Citados na petição (${D.juris.length})</h3>
      <div class="lst">${D.juris.map((j, i) => `<div class="it"><button class="btn x" data-a="jtirar" data-i="${i}" title="Tirar da petição">✕</button>
        <div class="muted"><b>${esc(nomeOrigem(j.origem) || j.origem)}</b>${j.data ? " · " + esc(j.data) : ""}${j.url ? ` · <a href="${esc(j.url)}" target="_blank" rel="noopener">abrir no Tramitação</a>` : ""}</div>
        ${inp(`juris.${i}.texto`, "Texto citado (pode encurtar; a citação do julgado fica no fim)", { area: 1, cls: "juris" })}
        <div class="row">${i ? `<button class="btn sm" data-a="jsobe" data-i="${i}">Subir</button>` : ""}${i < D.juris.length - 1 ? `<button class="btn sm" data-a="jdesce" data-i="${i}">Descer</button>` : ""}</div></div>`).join("") || `<span class="muted">Nenhum julgado escolhido. Busque acima e clique em “Citar”.</span>`}</div>
    </div>`;
  }
  function jresHtml() {
    if (!JR || !JR.resultados) return "";
    if (!JR.resultados.length) return `<span class="muted">Nenhum julgado com todas essas palavras. Tire uma ou duas palavras e busque de novo.</span>`;
    return JR.resultados.map((r, i) => `<div class="it juris-r">
      <div class="muted"><b>${esc(r.origem)}</b>${r.orgao ? " · " + esc(r.orgao) : ""}${r.data ? " · " + esc(r.data) : ""}${r.processo ? " · " + esc(r.processo) : ""}</div>
      <div class="ementa">${esc(r.ementa)}</div>
      ${r.teor ? `<details open><summary>Inteiro teor</summary><div class="teor">${r.teor.texto ? esc(r.teor.texto) : r.teor.pdf ? `Inteiro teor em PDF: <a href="${esc(r.teor.pdf)}" target="_blank" rel="noopener">abrir</a>` : "Sem inteiro teor disponível."}</div></details>` : ""}
      <div class="row" style="margin-top:4px">${jaCitado(r.id) ? `<span class="chip ok">Citado ✓</span>` : `<button class="btn sm primary" data-a="jcitar" data-i="${i}">Citar na petição</button>`}
        ${r.teor ? "" : `<button class="btn sm" data-a="jteor" data-i="${i}">Ler inteiro teor</button>`}
        ${r.url ? `<a class="btn sm" href="${esc(r.url)}" target="_blank" rel="noopener">Abrir no Tramitação</a>` : ""}</div>
    </div>`).join("");
  }
  async function buscarJuris(pagina) {
    const q = (D.jq || jqPadrao()).trim(), o = joAtual(), sr = D.js || "relevancy";
    if (q.length < 3) { toast("Escreva o que procurar."); return; }
    const resultados = pagina > 1 && JR ? JR.resultados : [];
    JR = { ...(JR || {}), q, o, s: sr, carregando: true, erro: "", resultados, pagina: JR ? JR.pagina : 1, paginas: JR ? JR.paginas : 1, total: JR ? JR.total : 0 };
    const st = $("#jstatus"); if (st) st.textContent = "Buscando…";
    try {
      const r = await juris.buscar({ query: q, origem: o, page: pagina, sort: sr });
      JR = { q, o, s: sr, total: r.total || 0, pagina: r.pagina || pagina, paginas: r.paginas || 0, resultados: [...resultados, ...(r.resultados || [])] };
    } catch (e) { JR = { ...JR, carregando: false, erro: "Não buscou: " + e.message }; }
    render();
  }
  /* texto da citação: a ementa e, se ela não trouxer, a referência do julgado no fim */
  function textoCitacao(r) {
    let t = String(r.ementa || r.titulo || "").trim();
    const num = String(r.processo || "").split("/")[0];
    if (r.citacao && !(num && t.includes(num))) t += ` (${r.citacao})`;
    return t;
  }

  function docsHtml() {
    if (!lidos.length) return D.arquivos && D.arquivos.length ? `<div class="muted">Pasta lida antes: ${D.arquivos.length} arquivo(s). Escolha de novo para reler.</div>` : "";
    const tag = r => r.ignorado ? `<span class="tag">ignorado</span>` : r.erro ? `<span class="tag sem">não abriu</span>` : r.semTexto ? `<span class="tag sem">${r.imagem ? "imagem" : "escaneado"} – sem texto</span>` : `<span class="tag ${r.analise.medico ? "med" : ["decisao", "pericia", "cnis", "cat"].includes(r.analise.tipo) ? "inss" : ""}">${esc(r.analise.rotulo)}</span>`;
    return lidos.map((r, i) => {
      const a = r.analise;
      const chips = [
        ...a.sugestoes.map((s, j) => { const atual = get(D, s.campo); const igual = String(atual || "") === String(s.valor); return `<span class="chip${igual ? " ok" : ""}">${esc(s.rot)}: ${esc(/^\d{4}-\d{2}-\d{2}$/.test(s.valor) ? M.dt(s.valor) : s.valor)}${igual ? " ✓" : ` <button data-a="usar" data-i="${i}" data-j="${j}">usar</button>`}</span>`; }),
        ...a.cids.map(c => `<span class="chip${D.pat.some(p => p.cid === c) ? " ok" : ""}">CID ${esc(c)}${D.pat.some(p => p.cid === c) ? " ✓" : ` <button data-a="usarcid" data-c="${esc(c)}">usar</button>`}</span>`),
        ...(a.beneficios || []).map((b, j) => `<span class="chip">${esc(b.especie)} ${esc(b.nb)} ${esc(M.dt(b.inicio, "?"))}${b.fim ? " a " + esc(M.dt(b.fim)) : ""} <button data-a="usarben" data-i="${i}" data-j="${j}">usar</button></span>`),
      ].join("");
      return `<div class="doc"><div class="nm">${esc(r.nome)}</div>${tag(r)}${r.paginas ? `<span class="muted">${r.paginas} pág.</span>` : ""}
        ${a.doc ? `<div class="muted">${esc(a.doc.tipo)}${a.doc.data ? " de " + esc(M.dt(a.doc.data)) : ""}${a.doc.medico ? " · " + esc(a.doc.medico) : ""}</div>` : ""}
        ${chips ? `<div>${chips}</div>` : ""}</div>`;
    }).join("") + `<div class="muted">${lidos.filter(r => r.semTexto).length ? "Documentos sem texto (foto/escaneado) precisam ser conferidos e lançados à mão." : ""}</div>`;
  }

  /* ---------------- lista de fichas e rascunhos ---------------- */
  async function listaFichas() {
    const res = $("#res"), busca = $("#busca"); if (!res) return;
    if (!FICHAS.length) {
      try { FICHAS = await store.fichas(); } catch (e) { res.innerHTML = `<div class="muted" style="padding:8px">Não foi possível abrir as fichas: ${esc(e.message)}</div>`; return; }
    }
    $("#nfichas").textContent = `${FICHAS.length} ficha(s)`;
    const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const show = () => {
      const q = norm(busca.value).trim(), qd = q.replace(/\D/g, "");
      const l = FICHAS.filter(f => (f.area || (f.d || {}).area || "Previdenciário") === "Previdenciário" || true)
        .filter(f => !q || norm(f.nome || (f.d || {}).nome).includes(q) || (qd && String(f.cpf || (f.d || {}).cpf || "").replace(/\D/g, "").includes(qd)))
        .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))).slice(0, 40);
      res.innerHTML = l.map(f => { const d = f.d || {}; return `<button data-ficha="${esc(f.id)}"><b>${esc(f.nome || d.nome || "(sem nome)")}</b> <span class="muted">${esc(f.cpf || d.cpf || "")} · ${esc(d.area || "")}${d.especieReq ? " · " + esc(d.especieReq) : ""}${d.dataAtend ? " · " + esc(M.dt(d.dataAtend)) : ""}</span></button>`; }).join("") || `<div class="muted" style="padding:8px">Nenhuma ficha encontrada.</div>`;
    };
    busca.oninput = show; show();
  }
  async function listaRascunhos() {
    const el = $("#rascs"); if (!el) return;
    try {
      const l = await store.lista(); if (!l.length) return;
      el.innerHTML = `<h3>Rascunhos salvos</h3><div class="res">${l.slice(0, 20).map(r => `<button data-rasc="${esc(r.id)}"><b>${esc(r.nome || "(sem nome)")}</b> <span class="muted">${esc((M.tipos[r.tipo] || {}).nome || r.tipo)} · ${esc(r.atualizado ? new Date(r.atualizado).toLocaleString("pt-BR") : "")}${r.por ? " · " + esc(r.por) : ""}</span></button>`).join("")}</div>`;
    } catch (_) {}
  }

  /* ---------------- leitura da pasta ---------------- */
  async function lerArquivos(files) {
    files = [...files].filter(f => !/^\.|\/\./.test(f.webkitRelativePath || f.name) && !/^~\$/.test(f.name));
    if (!files.length) return;
    files.sort((a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name));
    lidos = [];
    const box = $("#docs");
    for (let i = 0; i < files.length; i++) {
      box.innerHTML = `<div class="muted">Lendo ${i + 1} de ${files.length}: ${esc(files[i].name)}…</div>`;
      lidos.push(await L.lerArquivo(files[i], VENDOR));
    }
    D.arquivos = lidos.map(r => ({ nome: r.nome, tipo: r.analise.tipo, semTexto: r.semTexto }));
    await aplicarAuto();
    render();
    const sem = lidos.filter(r => r.semTexto).length;
    toast(`${lidos.length} arquivo(s) lido(s)${sem ? `, ${sem} sem texto` : ""}. Confira as sugestões.`, 4000);
  }

  /* aplica sozinho o que não conflita: campos vazios, CIDs novos e documentos médicos */
  async function aplicarAuto() {
    const cid = await cid10();
    for (const r of lidos) {
      const a = r.analise;
      for (const s of a.sugestoes) if (!get(D, s.campo)) set(D, s.campo, s.valor);
      if (a.tipo === "decisao" && D.tipo !== "aux_acidente" && a.sugestoes.some(s => s.campo === "dcb") && !a.sugestoes.some(s => s.campo === "der")) D.situacao = "cessado";
      for (const c of a.cids) if (!D.pat.some(p => p.cid === c)) D.pat.push({ cid: c, nome: cid[c] || cid[c.slice(0, 3)] || "", sint: "" });
      if (a.doc) {
        const desc = [a.doc.medico, a.doc.espec, a.doc.conclusao].filter(Boolean).join(" – ");
        if (!D.docs.some(d => d.arq === r.nome)) D.docs.push({ data: a.doc.data, tipo: a.doc.tipo, desc: r.semTexto ? "documento escaneado: conferir data e conteúdo" : desc, arq: r.nome, usar: !r.semTexto });
      }
    }
    D.docs.sort((x, y) => String(x.data || "9").localeCompare(String(y.data || "9")));
    if (D.tipo === "aux_acidente" && !D.acid.sequelas && D.pat.length) D.acid.sequelas = D.pat.map(p => `${(p.nome || "").toLowerCase()}${p.cid ? ` (CID ${p.cid})` : ""}`).join("; ");
  }

  /* ---------------- prévia ---------------- */
  let tPrev = 0;
  function previa() {
    clearTimeout(tPrev);
    tPrev = setTimeout(() => {
      const B = M.montar(D, hoje());
      $("#previa").innerHTML = X.previewHtml(B);
      const faltam = new Set(); B.forEach(b => { const s = [b.x, ...(b.rows || []).flat()].join(" "); (s.match(/\[[A-ZÁÉÍÓÚÂÊÔÃÕÇ][A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9 \/º.,()-]{1,60}\]/g) || []).forEach(x => faltam.add(x)); });
      $("#faltam").textContent = faltam.size ? `${faltam.size} dado(s) a completar: ${[...faltam].slice(0, 6).join(" ")}${faltam.size > 6 ? "…" : ""}` : "Sem dados faltando";
    }, 150);
  }

  /* ---------------- eventos ---------------- */
  function onInput(e) {
    const el = e.target, k = el.dataset.k;
    if (el.dataset.adv !== undefined) {
      const a = el.dataset.adv; D.advs = el.checked ? [...D.advs.filter(x => x !== a), a] : D.advs.filter(x => x !== a);
      D.advs.sort((x, y) => Object.keys(M.ADVS).indexOf(x) - Object.keys(M.ADVS).indexOf(y)); previa(); return;
    }
    if (el.name === "tipo") { D.tipo = el.value; D.perito = M.tipos[D.tipo].perito || D.perito; if ((M.tipos[D.tipo].grupo || M.isLoas(D)) && D.juizo === "estadual") D.juizo = "jef"; if (M.isLoas(D)) { if (!D.rmi) D.rmi = SM; D.situacao = "indeferido"; } if (D.tipo === "loas_menor" && (!D.c.incapaz || D.c.incapaz === "Não")) D.c.incapaz = "Menor impúbere (representado)"; if (!D.fatosEditado) D.fatos = ""; if (D.tipo === "aux_acidente" && D.juizo !== "estadual" && D.acid.natureza === "trabalho") D.juizo = "estadual"; render(); return; }
    if (!k) return;
    const v = el.type === "checkbox" ? el.checked : el.value;
    set(D, k, v);
    if (k === "fatos") D.fatosEditado = true;
    else if (!D.fatosEditado) { D.fatos = ""; const ta = document.querySelector('textarea[data-k="fatos"]'); if (ta && e.type === "change") ta.value = M.rascunhoFatos(D); }
    if (/^pat\.\d+\.cid$/.test(k)) {
      const i = +k.split(".")[1]; const c = String(v).toUpperCase().trim().replace(/^([A-Z]\d{2})(\d)$/, "$1.$2"); D.pat[i].cid = c;
      cid10().then(t => { if (t[c] && !D.pat[i].nome) { D.pat[i].nome = t[c]; const n = document.querySelector(`[data-k="pat.${i}.nome"]`); if (n) n.value = t[c]; previa(); } });
      if (e.type === "input" && v.length >= 1) cid10().then(t => { const q = String(v).toUpperCase(); const dl = $("#cidl"); dl.innerHTML = Object.keys(t).filter(x => x.startsWith(q)).slice(0, 30).map(x => `<option value="${x}">${esc(t[x])}</option>`).join(""); });
    }
    if (e.type === "change" && (["situacao", "juizo", "acid.natureza", "c.incapaz", "op.dano", "tipo", "rev.dib", "mat.fim", "avi.rescisao", "irr.pagamento", "op.jurosMora", "der", "rmi", "loas.rendaAutor", "c.nascimento"].includes(k) || /^fam\.\d+\.(renda|excluir)$/.test(k))) { render(); return; }
    const dibEl = $("#dib"); if (dibEl) dibEl.textContent = M.dt(M.dib(D), "falta a data");
    previa();
  }

  async function onClick(e) {
    const b = e.target.closest("button"); if (!b) return;
    const a = b.dataset.a;
    if (b.dataset.ficha) { const f = FICHAS.find(x => x.id === b.dataset.ficha); if (f) { D = daFicha(f); lidos = []; render(); toast("Ficha carregada. Agora escolha a pasta do cliente."); } return; }
    if (b.dataset.rasc) { try { const d = await store.abrir(b.dataset.rasc); if (d) { D = { ...novo(), ...d, op: { ...OPC, ...(d.op || {}) }, acid: { ...novo().acid, ...(d.acid || {}) }, rev: { ...novo().rev, ...(d.rev || {}) }, mat: { ...novo().mat, ...(d.mat || {}) }, avi: { ...novo().avi, ...(d.avi || {}) }, irr: { ...novo().irr, ...(d.irr || {}) }, loas: { ...novo().loas, ...(d.loas || {}) }, fam: d.fam || [], juris: d.juris || [] }; lidos = []; render(); toast("Rascunho aberto."); } } catch (err) { toast(err.message); } return; }
    if (!a) return;
    if (a === "trocar" || a === "novo") { if (a === "novo" || pergunta("Trocar o cliente? Os dados desta petição que não foram salvos se perdem.")) { D = novo(); lidos = []; render(); } }
    else if (a === "manual") { D.manual = true; render(); const n = document.querySelector('[data-k="c.nome"]'); n && n.focus(); }
    else if (a === "addfam") { D.fam.push({ nome: "", parentesco: "", renda: "", excluir: false }); render(); }
    else if (a === "delfam") { D.fam.splice(+b.dataset.i, 1); render(); }
    else if (a === "addcomp") { D.rev.comps.push({ comp: "", v1: "", v2: "" }); render(); }
    else if (a === "delcomp") { D.rev.comps.splice(+b.dataset.i, 1); render(); }
    else if (a === "addpat") { D.pat.push({ cid: "", nome: "", sint: "" }); render(); }
    else if (a === "delpat") { D.pat.splice(+b.dataset.i, 1); render(); }
    else if (a === "adddoc") { D.docs.push({ data: "", tipo: "relatório médico", desc: "", usar: true }); render(); }
    else if (a === "deldoc") { D.docs.splice(+b.dataset.i, 1); render(); }
    else if (a === "fatos") { if (!D.fatosEditado || pergunta("Substituir o texto dos fatos pelo rascunho gerado dos dados?")) { D.fatos = ""; D.fatosEditado = false; render(); } }
    else if (a === "usar") { const s = lidos[+b.dataset.i].analise.sugestoes[+b.dataset.j]; set(D, s.campo, s.valor); if (s.campo === "dcb" && D.tipo !== "aux_acidente") D.situacao = "cessado"; render(); }
    else if (a === "usarcid") { const t = await cid10(); const c = b.dataset.c; D.pat.push({ cid: c, nome: t[c] || t[c.slice(0, 3)] || "", sint: "" }); render(); }
    else if (a === "usarben") { const x = lidos[+b.dataset.i].analise.beneficios[+b.dataset.j]; if (x.nb) D.nb = x.nb; if (x.inicio) D.dib0 = x.inicio; if (x.fim) { D.dcb = x.fim; if (D.tipo !== "aux_acidente") D.situacao = "cessado"; } render(); }
    else if (a === "jbuscar") { const el = $("#jq"); if (el) D.jq = el.value; buscarJuris(1); }
    else if (a === "jmais") { if (JR) buscarJuris((JR.pagina || 1) + 1); }
    else if (a === "jcitar") { const r = JR && JR.resultados[+b.dataset.i]; if (r && !jaCitado(r.id)) { D.juris.push({ id: r.id, origem: r.origem, data: r.data, citacao: r.citacao, processo: r.processo, url: r.url, texto: textoCitacao(r) }); render(); toast("Julgado citado nos fundamentos."); } }
    else if (a === "jtirar") { D.juris.splice(+b.dataset.i, 1); render(); }
    else if (a === "jsobe" || a === "jdesce") { const i = +b.dataset.i, k = a === "jsobe" ? i - 1 : i + 1; [D.juris[i], D.juris[k]] = [D.juris[k], D.juris[i]]; render(); }
    else if (a === "jteor") {
      const r = JR && JR.resultados[+b.dataset.i]; if (!r) return;
      b.disabled = true; b.textContent = "Abrindo…";
      try { r.teor = await juris.teor(r.id); } catch (e) { toast("Não abriu: " + e.message, 4500); b.disabled = false; b.textContent = "Ler inteiro teor"; return; }
      render();
    }
    else if (a === "calc") {
      const r = M.estimarValor(D, hoje());
      if (!r) { $("#calc").textContent = { revisao: "Informe a diferença mensal e a DIB.", tributario: "Informe o valor descontado." }[M.grupo(D)] || "Informe a renda mensal e a data de início (DER ou cessação)."; return; }
      D.valorCausa = M.moeda(r.total);
      document.querySelector('[data-k="valorCausa"]').value = D.valorCausa;
      if (r.tipo === "restituicao") { $("#calc").textContent = "Valor da causa = valor a restituir."; previa(); return; }
      $("#calc").textContent = `${r.meses} vencidas (R$ ${M.moeda(r.vencidas)}) + 12 vincendas (R$ ${M.moeda(r.vincendas)})${r.dano ? ` + dano moral (R$ ${M.moeda(r.dano)})` : ""}. Estimativa sem correção.`;
      previa();
    }
  }

  async function salvar(silencioso) {
    try { D.c.nome = (D.c.nome || "").trim(); await store.salvar(D.id, JSON.parse(JSON.stringify(D))); if (!silencioso) toast("Rascunho salvo."); return true; }
    catch (e) { toast("Não salvou: " + e.message, 5000); return false; }
  }
  async function baixar() {
    const btn = $("#baixar"); btn.disabled = true; btn.textContent = "Gerando…";
    try {
      const blob = await X.buildDocx(M.montar(D, hoje()), BASE + (DEMO ? "timbrado.json" : "timbrado.docx"));
      // sem acentos no nome do arquivo: alguns navegadores trocam o nome por "download" quando há acento
      const semAc = t => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w .-]/g, "").replace(/\s+/g, " ").trim();
      const nome = `Inicial - ${semAc((D.c.nome || "cliente").toUpperCase())} - ${{ aux_doenca: "auxilio-doenca", incapacidade: "incapacidade", aux_acidente: "auxilio-acidente", concomitantes: "revisao concomitantes", sal_maternidade: "salario-maternidade", aviso_previo: "aviso previo indenizado", irrf: "IR atrasados INSS", loas_idoso: "BPC idoso", loas_deficiente: "BPC deficiente", loas_menor: "BPC menor" }[D.tipo] || D.tipo}.docx`;
      if (DEMO && window.claude) {
        const dl = await window.claude.use("downloads");
        if (!dl) throw new Error("download indisponível nesta visualização");
        await dl.save({ filename: nome, data: blob }).catch(e => { if (e && e.code !== "declined") throw new Error(e.message || e.code); });
        salvar(true); toast("Confira os trechos marcados em amarelo antes de protocolar.", 4500); return;
      }
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      salvar(true);
      toast("Word gerado. Confira os trechos marcados em amarelo antes de protocolar.", 4500);
    } catch (e) { toast("Não gerou o Word: " + e.message, 5000); }
    finally { btn.disabled = false; btn.textContent = "Baixar Word"; }
  }

  /* ---------------- início ---------------- */
  async function iniciar() {
    try { const m = await store.me(); ME = m.user; CSRF = m.csrf || ""; $("#quem").textContent = ME.name || ""; } catch (_) { return; }
    const f = $("#form");
    f.addEventListener("input", onInput); f.addEventListener("change", onInput); f.addEventListener("click", onClick);
    f.addEventListener("change", e => { if (e.target.id === "pasta" || e.target.id === "arqs") lerArquivos(e.target.files); });
    f.addEventListener("dragover", e => { const d = e.target.closest("#drop"); if (d) { e.preventDefault(); d.classList.add("on"); } });
    f.addEventListener("dragleave", e => { const d = e.target.closest("#drop"); if (d) d.classList.remove("on"); });
    f.addEventListener("drop", async e => {
      const d = e.target.closest("#drop"); if (!d) return; e.preventDefault(); d.classList.remove("on");
      const files = [];
      const walk = async (entry, path) => {
        if (entry.isFile) await new Promise(ok => entry.file(fl => { try { Object.defineProperty(fl, "webkitRelativePath", { value: path + fl.name }); } catch (_) {} files.push(fl); ok(); }, ok));
        else if (entry.isDirectory) { const rd = entry.createReader(); let lote; do { lote = await new Promise(ok => rd.readEntries(ok, () => ok([]))); for (const en of lote) await walk(en, path + entry.name + "/"); } while (lote.length); }
      };
      const its = [...(e.dataTransfer.items || [])].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
      if (its.length) { for (const en of its) await walk(en, ""); } else files.push(...e.dataTransfer.files);
      lerArquivos(files);
    });
    f.addEventListener("keydown", e => { if (e.target.id === "jq" && e.key === "Enter") { e.preventDefault(); D.jq = e.target.value; buscarJuris(1); } });
    $("#salvar").onclick = () => salvar(false);
    $("#baixar").onclick = baixar;
    render();
    /* vindo do Meu Painel: ?ficha=ID abre direto a ficha do cliente; ?busca=nome ou CPF já procura */
    const u = new URLSearchParams(location.search), fid = u.get("ficha"), q = u.get("busca");
    if (fid) {
      try { if (!FICHAS.length) FICHAS = await store.fichas(); } catch (_) { /* sem acesso às fichas */ }
      const fx = FICHAS.find(x => x.id === fid);
      if (fx) { D = daFicha(fx); lidos = []; render(); toast("Ficha carregada do Meu Painel. Agora escolha a pasta do cliente."); return; }
    }
    if (q && $("#busca")) { $("#busca").value = q; $("#busca").dispatchEvent(new Event("input")); }
  }
  iniciar();
})();
