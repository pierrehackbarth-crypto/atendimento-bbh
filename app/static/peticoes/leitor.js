"use strict";
/* Petições Iniciais – leitura dos documentos da pasta do cliente, no próprio navegador (sem IA, sem enviar nada).
   PDF com texto: lido com o pdf.js. Word (.docx) e .txt: lidos direto. Foto ou PDF escaneado: não tem texto,
   aparece na lista para preencher à mão.
   Daqui saem sugestões (NB, DER, cessação, perícia, motivo, CIDs, datas, médico, data do acidente) que a pessoa
   confere e aplica com um clique. */
(function (G) {
  const RX_DATA = /\b([0-3]?\d)[\/.-]([01]?\d)[\/.-]((?:19|20)\d{2})\b/g;
  const toIso = (d, m, a) => { d = +d; m = +m; if (d < 1 || d > 31 || m < 1 || m > 12) return ""; return `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`; };
  const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const limpa = s => String(s || "").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();

  function datas(txt) {
    const out = []; let m; RX_DATA.lastIndex = 0;
    while ((m = RX_DATA.exec(txt))) { const v = toIso(m[1], m[2], m[3]); if (v && !out.includes(v)) out.push(v); }
    return out;
  }
  /* data que vem logo depois de um rótulo (ex.: "DER: 11/04/2025") */
  function dataApos(txt, rotulos) {
    for (const r of rotulos) {
      const rx = new RegExp(r + "[^0-9]{0,40}?([0-3]?\\d)[\\/.-]([01]?\\d)[\\/.-]((?:19|20)\\d{2})", "i");
      const m = txt.match(rx); if (m) { const v = toIso(m[1], m[2], m[3]); if (v) return v; }
    }
    return "";
  }
  function nb(txt) {
    let m = txt.match(/\b(?:NB|N[ºo°.]?\s*(?:do\s+)?benef[ií]cio|benef[ií]cio\s+n[ºo°.]?)\s*[:\-]?\s*(\d{1,3}(?:[.\s]?\d{3}){2}[-.\s]?\d)\b/i);
    if (!m) m = txt.match(/\b(\d{3}\.\d{3}\.\d{3}-\d)\b/);
    if (!m) return "";
    const d = m[1].replace(/\D/g, "");
    return d.length === 10 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d[9]}` : "";
  }
  /* CIDs: códigos tipo M51.3 / M545 / F32 – só os que aparecem perto de "CID" ou no formato com ponto */
  function cids(txt) {
    const out = [];
    const add = c => { c = c.toUpperCase().replace(/\s/g, ""); if (/^[A-Z]\d{3}$/.test(c)) c = c.slice(0, 3) + "." + c[3]; if (!/^[A-TV-Z]\d{2}(\.\d)?$/.test(c)) return; if (!out.includes(c)) out.push(c); };
    let m; const rx1 = /CID[\s\-–:.10]*((?:[A-TV-Z]\s?\d{2}(?:\.?\d)?[\s,;e/\-–]*){1,6})/gi;
    while ((m = rx1.exec(txt))) (m[1].match(/[A-TV-Z]\s?\d{2}(?:\.?\d)?/gi) || []).forEach(add);
    const rx2 = /\b([A-TV-Z]\d{2}\.\d)\b/g; while ((m = rx2.exec(txt))) add(m[1]);
    return out;
  }
  function medico(txt) {
    const dr = txt.match(/\b(Dra?\.?\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ][A-Za-zÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç.' ]{3,60})/);
    const crm = txt.match(/CRM[\s\/:\-]*([A-Z]{2})?[\s\/:\-nº°]*(\d{3,7})/);
    if (dr) return `${dr[1].replace(/\s*CRM.*$/i, "").trim()}${crm ? ` – CRM ${crm[1] ? crm[1] + " " : ""}${crm[2]}` : ""}`;
    const m = txt.match(/([A-ZÁÉÍÓÚÂÊÔÃÕÇ][A-Za-zÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç.' ]{5,60})\s*[\n,\-–]*\s*CRM[\s\/:\-]*([A-Z]{2})?[\s\/:\-nº°]*(\d{3,7})/);
    if (m) return `${m[1].trim().replace(/^(Dr\.?a?|Dra\.?)\s*/i, "Dr(a). ")} – CRM ${m[2] ? m[2] + " " : ""}${m[3]}`;
    const c = txt.match(/CRM[\s\/:\-]*([A-Z]{2})?[\s\/:\-nº°]*(\d{3,7})/);
    return c ? `CRM ${c[1] ? c[1] + " " : ""}${c[2]}` : "";
  }
  const ESPEC = [["ortoped", "ortopedia"], ["psiquiat", "psiquiatria"], ["neurolog", "neurologia"], ["neurocirurg", "neurocirurgia"], ["cardiolog", "cardiologia"], ["reumatolog", "reumatologia"], ["oftalmolog", "oftalmologia"], ["oncolog", "oncologia"], ["fisiatr", "fisiatria"], ["medicina do trabalho", "medicina do trabalho"], ["otorrino", "otorrinolaringologia"], ["pneumolog", "pneumologia"], ["endocrin", "endocrinologia"], ["vascular", "cirurgia vascular"]];
  const especialidade = t => { const n = norm(t); const e = ESPEC.find(([k]) => n.includes(k)); return e ? e[1] : ""; };
  const EXAMES = [["resson", "ressonância magnética"], ["tomograf", "tomografia"], ["eletroneuromiograf", "eletroneuromiografia"], ["ultrassom", "ultrassonografia"], ["ultrassonograf", "ultrassonografia"], ["ecografia", "ultrassonografia"], ["raio-x", "raio-X"], ["raio x", "raio-X"], ["radiograf", "radiografia"], ["densitometr", "densitometria"], ["audiometr", "audiometria"], ["ecocardiogr", "ecocardiograma"], ["eletrocardiogr", "eletrocardiograma"], ["eletroencefalogr", "eletroencefalograma"], ["cintilograf", "cintilografia"]];
  const exame = t => { const n = norm(t); const e = EXAMES.find(([k]) => n.includes(k)); return e ? e[1] : ""; };
  /* trecho de conclusão / impressão diagnóstica */
  function conclusao(txt) {
    const m = txt.match(/(?:impress[aã]o(?: diagn[oó]stica)?|conclus[aã]o|opini[aã]o|diagn[oó]stico|hip[oó]tese diagn[oó]stica)\s*[:\-]?\s*([\s\S]{20,500}?)(?:\n\s*\n|$)/i);
    return m ? limpa(m[1]).replace(/\n/g, " ").slice(0, 400) : "";
  }

  /* classifica o documento pelo nome do arquivo e pelo texto */
  function classificar(nome, txt) {
    const n = norm(nome + " " + txt.slice(0, 4000));
    if (/comunicacao de acidente de trabalho|\bcat\b.*acidente|acidente de trabalho.*\bcat\b/.test(n) && /acidente/.test(n)) return "cat";
    if (/extrato previdenciario|cadastro nacional de informacoes sociais|\bcnis\b/.test(n)) return "cnis";
    if (/comunicac[aã]o de decis[aã]o|comunicado de decis[aã]o|indeferi|cessa[cç][aã]o do benef|carta de concess[aã]o|resultado do requerimento|decis[aã]o administrativa/.test(n)) return "decisao";
    if (/laudo medico pericial|pericia medica federal|sabi|historico de pericia|considerac[oõ]es (do perito|periciais)/.test(n)) return "pericia";
    if (/\b(boletim de ocorrencia|b\.o\.)\b/.test(n)) return "bo";
    if (exame(n) && /laudo|exame|imagem|impress|achados|tecnica/.test(n)) return "exame";
    if (/atestado/.test(n)) return "atestado";
    if (/receitu|prescri[cç][aã]o/.test(n) && !/laudo/.test(n)) return "receita";
    if (/laudo|relatorio medico|declara[cç][aã]o medica|parecer medico|\bcrm\b|\bcid\b/.test(n)) return "laudo";
    if (/procura[cç][aã]o|contrato de honor|declara[cç][aã]o de (hipossufici|pobreza)/.test(n)) return "escritorio";
    if (/\b(rg|cnh|cpf|identidade|comprovante de (residencia|endereco))\b/.test(n)) return "pessoal";
    return "outro";
  }
  const ROTULO = { cat: "CAT", cnis: "CNIS", pericia: "Perícia do INSS", decisao: "Decisão do INSS", bo: "Boletim de ocorrência", exame: "Exame", atestado: "Atestado", receita: "Receita", laudo: "Laudo / relatório médico", escritorio: "Documento do escritório", pessoal: "Documento pessoal", outro: "Outro" };
  const MEDICOS = ["exame", "atestado", "laudo", "receita"];

  function motivo(txt) {
    const n = norm(txt);
    if (/nao (foi )?constatad[ao][^.]{0,140}incapacidade|nao constatacao de incapacidade|parecer contrario da pericia|nao ha incapacidade/.test(n)) return "não constatação de incapacidade laborativa";
    if (/perda da qualidade de segurado|falta de qualidade de segurado|qualidade de segurado nao/.test(n)) return "falta de qualidade de segurado";
    if (/carencia/.test(n) && /(falta|nao cumpri|insuficien)/.test(n)) return "falta de carência";
    if (/nao comparec/.test(n)) return "não comparecimento à perícia";
    if (/(incapacidade|doenca) preexistente|anterior ao ingresso/.test(n)) return "incapacidade preexistente ao ingresso no RGPS";
    if (/alta programada|cessacao do beneficio|data de cessacao|limite medico/.test(n)) return "cessação do benefício (alta)";
    return "";
  }

  /* benefícios por incapacidade listados no CNIS (espécies 31, 91, 32, 92, 36, 94) */
  function beneficiosCnis(txt) {
    const out = []; const linhas = txt.split("\n");
    for (let i = 0; i < linhas.length; i++) {
      const l = linhas[i] + " " + (linhas[i + 1] || "");
      const e = l.match(/\b(31|91|32|92|36|94)\s*[-–]\s*(AUX[IÍ]LIO[^\d]{0,60}|APOSENTADORIA POR (?:INVALIDEZ|INCAPACIDADE)[^\d]{0,40}|BENEF[IÍ]CIO POR INCAPACIDADE[^\d]{0,40})/i);
      if (!e) continue;
      const nbm = l.match(/\b(\d{10})\b/) || l.match(/(\d{3}\.\d{3}\.\d{3}-\d)/);
      const ds = datas(l);
      out.push({ especie: e[1], nome: limpa(e[2]).toLowerCase(), nb: nbm ? nb("NB " + nbm[1]) : "", inicio: ds[0] || "", fim: ds[1] || "" });
    }
    const vistos = new Set(); return out.filter(b => { const k = b.nb + b.inicio; if (vistos.has(k)) return false; vistos.add(k); return true; });
  }

  /* análise completa de um texto */
  function analisar(nome, texto) {
    const txt = limpa(texto || "");
    const tipo = classificar(nome, txt);
    const r = { tipo, rotulo: ROTULO[tipo], medico: MEDICOS.includes(tipo), sugestoes: [], cids: [], datas: datas(txt).slice(0, 12), chars: txt.length };
    const sug = (campo, rot, valor) => { if (valor) r.sugestoes.push({ campo, rot, valor }); };
    if (tipo === "decisao" || tipo === "pericia" || tipo === "cnis") sug("nb", "NB", nb(txt));
    if (tipo === "decisao" || tipo === "pericia") {
      sug("der", "DER", dataApos(txt, ["data de entrada do requerimento", "data do requerimento", "requerimento (?:realizado|protocolado)? ?em", "\\bDER\\b"]));
      sug("dcb", "Cessação (DCB)", dataApos(txt, ["data da cessa[cç][aã]o", "cessado em", "\\bDCB\\b", "data limite", "cessa[cç][aã]o"]));
      sug("dataPericia", "Data da perícia", dataApos(txt, ["data da per[ií]cia", "per[ií]cia (?:m[eé]dica )?realizada em", "exame realizado", "per[ií]cia m[eé]dica federal em", "data do exame", "data da avalia[cç][aã]o"]));
      sug("dib0", "Início do benefício (DIB)", dataApos(txt, ["data de in[ií]cio do benef[ií]cio", "\\bDIB\\b"]));
      sug("motivo", "Motivo", motivo(txt));
    }
    if (tipo === "cat" || tipo === "bo") {
      sug("acid.data", "Data do acidente", dataApos(txt, ["data do acidente", "data da ocorr[eê]ncia", "data do fato", "ocorrido em"]));
      if (tipo === "cat") sug("acid.cat", "CAT emitida", "Sim");
      const f = txt.match(/(?:ocupa[cç][aã]o|fun[cç][aã]o|cargo)\s*[:\-]\s*([^\n]{3,60})/i); if (f) sug("acid.funcao", "Função", limpa(f[1]).toLowerCase());
    }
    if (tipo === "cnis") r.beneficios = beneficiosCnis(txt);
    if (r.medico || tipo === "pericia" || tipo === "cat") r.cids = cids(txt);
    if (r.medico) {
      const ex = exame(nome + " " + txt.slice(0, 1500));
      r.doc = {
        data: dataApos(txt, ["data do exame", "realizado em", "data", "em"]) || r.datas[r.datas.length - 1] || "",
        tipo: tipo === "exame" ? `exame de ${ex || "imagem"}` : tipo === "atestado" ? "atestado médico" : tipo === "receita" ? "receita médica" : "relatório médico",
        medico: medico(txt), espec: especialidade(txt.slice(0, 3000)),
        conclusao: conclusao(txt),
      };
    }
    return r;
  }

  /* ---------------- leitura dos arquivos ---------------- */
  let pdfPronto = null;
  function carregarPdf(base) {
    if (pdfPronto) return pdfPronto;
    pdfPronto = new Promise((ok, erro) => {
      if (G.pdfjsLib) return ok(G.pdfjsLib);
      const s = document.createElement("script"); s.src = base + "pdf.min.js";
      s.onload = () => { G.pdfjsLib.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.js"; ok(G.pdfjsLib); };
      s.onerror = () => erro(new Error("Leitor de PDF não carregou"));
      document.head.appendChild(s);
    });
    return pdfPronto;
  }
  async function textoPdf(file, base) {
    const lib = await carregarPdf(base);
    const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
    const partes = []; const max = Math.min(doc.numPages, 40);
    for (let i = 1; i <= max; i++) {
      const pg = await doc.getPage(i); const tc = await pg.getTextContent();
      let linha = "", y = null; const ls = [];
      for (const it of tc.items) {
        const yy = it.transform ? Math.round(it.transform[5]) : y;
        if (y !== null && Math.abs(yy - y) > 2) { ls.push(linha); linha = ""; }
        linha += (linha && !linha.endsWith(" ") && it.str && !it.str.startsWith(" ") ? " " : "") + it.str; y = yy;
        if (it.hasEOL) { ls.push(linha); linha = ""; y = null; }
      }
      if (linha) ls.push(linha);
      partes.push(ls.join("\n"));
    }
    return { texto: partes.join("\n\n"), paginas: doc.numPages };
  }
  async function textoDocx(file) {
    const z = await JSZip.loadAsync(await file.arrayBuffer());
    const x = await z.file("word/document.xml").async("string");
    return x.replace(/<\/w:p>/g, "\n").replace(/<w:tab\/>/g, " ").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"');
  }

  async function lerArquivo(file, base) {
    const nome = file.webkitRelativePath || file.name, ext = (file.name.split(".").pop() || "").toLowerCase();
    const r = { nome, tamanho: file.size, ext };
    try {
      if (ext === "pdf") { const t = await textoPdf(file, base); r.paginas = t.paginas; r.texto = t.texto; }
      else if (ext === "docx") r.texto = await textoDocx(file);
      else if (ext === "txt") r.texto = await file.text();
      else if (["jpg", "jpeg", "png", "heic", "webp", "bmp", "tif", "tiff"].includes(ext)) r.imagem = true;
      else r.ignorado = true;
    } catch (e) { r.erro = String(e && e.message || e); }
    const t = (r.texto || "").replace(/\s/g, "");
    r.semTexto = !r.ignorado && !r.erro && (r.imagem || t.length < 40);
    r.analise = analisar(file.name, r.texto || "");
    if (r.semTexto) { r.analise.sugestoes = []; r.analise.cids = []; }
    return r;
  }

  G.PetLeitor = { analisar, lerArquivo, classificar, cids, nb, datas, motivo, beneficiosCnis, ROTULO };
})(typeof window !== "undefined" ? window : globalThis);
