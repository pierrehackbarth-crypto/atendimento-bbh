"use strict";
/* Petições Iniciais – transforma a lista de blocos da petição em Word (.docx) e na prévia em HTML.
   O Word parte do papel timbrado do escritório (timbrado.docx: cabeçalho com a logo e rodapé com as unidades),
   tirado da inicial modelo enviada pelo Dr Pierre. Tudo em Bookman Old Style 12, espaço simples, recuo de 2,5 cm.

   Blocos:  {t:"end", x}  endereçamento (negrito, maiúsculas)
            {t:"blank", n}            linhas em branco
            {t:"p", x}                parágrafo com recuo (aceita **negrito**, __sublinhado__ e _itálico_)
            {t:"pl", x}               parágrafo sem recuo
            {t:"title", x}            título da ação em caixa cinza
            {t:"h", x}                título de seção em faixa cinza
            {t:"h2", x}               subtítulo (negrito, sem faixa)
            {t:"cit", x}              citação (lei/jurisprudência): recuo de 4 cm, fonte 10
            {t:"ped", k, x}           pedido (a), b) ...) com recuo
            {t:"sub", k, x}           subpedido (d.1) ...) com recuo maior
            {t:"tbl", head:[..], rows:[[..]], w:[..]}  quadro
            {t:"c", x, b}             centralizado (b = negrito)
*/
(function (G) {
  const FONT = '<w:rFonts w:ascii="Bookman Old Style" w:hAnsi="Bookman Old Style" w:eastAsia="Times New Roman" w:cs="Times New Roman"/>';
  const xe = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const he = xe;
  /* dado faltando: [TEXTO EM MAIÚSCULAS]; "[...]" das citações não conta */
  const PH = /(\[[^\]\n]{0,60}[A-ZÁÉÍÓÚÂÊÔÃÕÇ][^\]\n]{0,60}\])/, PH1 = /^\[[^\]\n]*[A-ZÁÉÍÓÚÂÊÔÃÕÇ][^\]\n]*\]$/;

  /* divide o texto em trechos com formatação: **negrito**, __sublinhado__, _itálico_ */
  function runs(x) {
    const out = []; const rx = /(\*\*[\s\S]+?\*\*|__[\s\S]+?__|(?<![\w])_[^_\n]+?_(?![\w]))/g;
    let i = 0, m;
    const s = String(x ?? "");
    while ((m = rx.exec(s))) {
      if (m.index > i) out.push({ t: s.slice(i, m.index) });
      const v = m[0];
      if (v.startsWith("**")) out.push({ t: v.slice(2, -2), b: 1 });
      else if (v.startsWith("__")) out.push({ t: v.slice(2, -2), u: 1 });
      else out.push({ t: v.slice(1, -1), i: 1 });
      i = m.index + v.length;
    }
    if (i < s.length) out.push({ t: s.slice(i) });
    return out;
  }

  function rXml(r, o = {}) {
    let p = FONT;
    if (r.b || o.b) p += "<w:b/><w:bCs/>";
    if (r.i || o.i) p += "<w:i/><w:iCs/>";
    if (r.u) p += '<w:u w:val="single"/>';
    const sz = o.sz || 24;
    p += `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`;
    // quebras de linha dentro do trecho; [DADO FALTANDO] sai marcado em amarelo para conferir
    const one = t => t.split(PH).filter(Boolean).map(seg =>
      `<w:r><w:rPr>${p}${PH1.test(seg) ? '<w:highlight w:val="yellow"/>' : ""}</w:rPr><w:t xml:space="preserve">${xe(seg)}</w:t></w:r>`).join("");
    return String(r.t).split("\n").map((t, k) => `${k ? `<w:r><w:rPr>${p}</w:rPr><w:br/></w:r>` : ""}${one(t)}`).join("");
  }

  function pXml(x, o = {}) {
    let pp = "";
    if (o.shd) pp += `<w:shd w:val="clear" w:color="auto" w:fill="${o.shd}"/>`;
    if (o.keep) pp += "<w:keepNext/>";
    pp += `<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>`;
    if (o.ind) pp += `<w:ind ${o.ind}/>`;
    pp += `<w:jc w:val="${o.jc || "both"}"/>`;
    const body = x == null || x === "" ? "" : runs(x).map(r => rXml(r, o)).join("");
    return `<w:p><w:pPr>${pp}<w:rPr>${FONT}<w:sz w:val="${o.sz || 24}"/><w:szCs w:val="${o.sz || 24}"/></w:rPr></w:pPr>${body}</w:p>`;
  }
  const blankXml = () => pXml("");

  function cell(x, w, o = {}) {
    const shd = o.shd ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.shd}"/>` : "";
    const paras = String(x ?? "").split("\n").map(l => pXml(l, { jc: o.jc || "left", b: o.b, sz: o.sz || 22 })).join("");
    return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${shd}<w:vAlign w:val="center"/></w:tcPr>${paras || pXml("")}</w:tc>`;
  }
  function tblXml(b) {
    const total = 9360, ws = (b.w || b.head.map(() => 1));
    const sum = ws.reduce((a, c) => a + c, 0), W = ws.map(v => Math.round(total * v / sum));
    const bd = '<w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:left w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:right w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/></w:tblBorders>';
    let x = `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/>${bd}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="85" w:type="dxa"/><w:right w:w="85" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${W.map(w => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>`;
    if (b.head) x += `<w:tr><w:trPr><w:tblHeader/></w:trPr>${b.head.map((h, i) => cell(h, W[i], { shd: "A6A6A6", b: 1, jc: "center" })).join("")}</w:tr>`;
    for (const row of b.rows) x += `<w:tr><w:trPr><w:cantSplit/></w:trPr>${row.map((c, i) => cell(c, W[i], { b: i === 0 && b.boldFirst })).join("")}</w:tr>`;
    return x + "</w:tbl>";
  }

  function blockXml(b) {
    switch (b.t) {
      case "end": return pXml(String(b.x).toUpperCase(), { b: 1 });
      case "blank": return Array.from({ length: b.n || 1 }, blankXml).join("");
      case "p": return pXml(b.x, { ind: 'w:firstLine="1418"' }) + blankXml();
      case "pl": return pXml(b.x) + blankXml();
      case "title": return pXml(b.x, { shd: "A6A6A6", jc: "center", b: 1 }) + blankXml();
      case "h": return pXml(b.x, { shd: "A6A6A6", jc: "center", b: 1, keep: 1 }) + pXml("", { keep: 1 });
      case "h2": return pXml(b.x, { b: 1, keep: 1 }) + pXml("", { keep: 1 });
      case "cit": return String(b.x).split("\n").map(l => pXml(l, { ind: 'w:left="2268"', sz: 20 })).join("") + blankXml();
      case "ped": return pXml(`**${b.k}** ${b.x}`, { ind: 'w:left="1418" w:hanging="0"' }) + blankXml();
      case "sub": return pXml(`**${b.k}** ${b.x}`, { ind: 'w:left="2126"' }) + blankXml();
      case "tbl": return tblXml(b) + blankXml();
      case "c": return pXml(b.x, { jc: "center", b: b.b });
      default: return "";
    }
  }

  async function buildDocx(blocks, timbradoUrl) {
    const r = await fetch(timbradoUrl, { credentials: "same-origin" });
    let z;
    if (/\.json$/.test(timbradoUrl)) {
      // demonstração: o papel timbrado vem em partes ({caminho: texto} ou {caminho: {b64}}), pois lá não se serve .docx
      const partes = await r.json(); z = new JSZip();
      for (const [k, v] of Object.entries(partes)) z.file(k, typeof v === "string" ? v : v.b64, typeof v === "string" ? {} : { base64: true });
    } else z = await JSZip.loadAsync(await r.arrayBuffer());
    const docXml = await z.file("word/document.xml").async("string");
    const a = docXml.indexOf("<w:body>") + "<w:body>".length, e = docXml.indexOf("<w:sectPr");
    const body = blocks.map(blockXml).join("");
    z.file("word/document.xml", docXml.slice(0, a) + body + docXml.slice(e));
    return z.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 }, mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  }

  /* ---------- prévia ---------- */
  function rHtml(x) {
    return runs(x).map(r => {
      let t = he(r.t).replace(/\n/g, "<br>");
      if (r.b) t = `<b>${t}</b>`; if (r.i) t = `<i>${t}</i>`; if (r.u) t = `<u>${t}</u>`;
      return t;
    }).join("");
  }
  function blockHtml(b) {
    const mark = t => t.replace(new RegExp(PH.source, "g"), "<mark>$1</mark>");
    switch (b.t) {
      case "end": return `<p class="end">${mark(rHtml(String(b.x).toUpperCase()))}</p><div class="sp" style="height:${6 * 1.15}em"></div>`;
      case "blank": return "";
      case "p": return `<p class="ind">${mark(rHtml(b.x))}</p>`;
      case "pl": return `<p>${mark(rHtml(b.x))}</p>`;
      case "title": return `<p class="box">${mark(rHtml(b.x))}</p>`;
      case "h": return `<p class="box h">${mark(rHtml(b.x))}</p>`;
      case "h2": return `<p><b>${mark(rHtml(b.x))}</b></p>`;
      case "cit": return `<p class="cit">${mark(rHtml(b.x))}</p>`;
      case "ped": return `<p class="ped"><b>${he(b.k)}</b> ${mark(rHtml(b.x))}</p>`;
      case "sub": return `<p class="sub"><b>${he(b.k)}</b> ${mark(rHtml(b.x))}</p>`;
      case "tbl": { const ws = b.w || (b.head || b.rows[0]).map(() => 1), t = ws.reduce((x, y) => x + y, 0);
        return `<table style="table-layout:fixed"><colgroup>${ws.map(w => `<col style="width:${(100 * w / t).toFixed(1)}%">`).join("")}</colgroup>${b.head ? `<tr>${b.head.map(h => `<th>${he(h)}</th>`).join("")}</tr>` : ""}${b.rows.map(r => `<tr>${r.map((c, i) => `<td${i === 0 && b.boldFirst ? ' class="b"' : ""}>${mark(rHtml(c))}</td>`).join("")}</tr>`).join("")}</table>`; }
      case "c": return `<p class="c">${b.b ? "<b>" : ""}${mark(rHtml(b.x))}${b.b ? "</b>" : ""}</p>`;
      default: return "";
    }
  }
  const previewHtml = blocks => blocks.map(blockHtml).join("");

  G.PetDocx = { buildDocx, previewHtml, runs, blockXml };
})(typeof window !== "undefined" ? window : globalThis);
