"use strict";
/* Petições Iniciais – modelos do escritório (Buss & Hackbarth).

   Cada tipo de ação é um item de PetModelos.tipos com: nome, descricao, titulo, objeto, quadro, fundamentos,
   pedidos. As seções comuns (justiça gratuita, art. 129-A, tutela, dano moral, prequestionamento, valor da causa,
   fecho) ficam em SEC e são reaproveitadas. Para um tipo novo (ex.: concessão de aposentadoria), basta acrescentar
   outro item em "tipos" – a tela, a leitura dos documentos e o Word já funcionam para ele.

   Textos: tirados das iniciais modelo enviadas pelo Dr Pierre em 09/12/2026 (INICIAL.docx e NOVO MODELO AUX ACIDENTE JE.docx),
   com correções (CPC/2015, EC 113/2021, Lei 14.331/2022). Dado que falta aparece como [DADO] e sai marcado em amarelo no Word. */
(function (G) {
  /* ---------------- utilidades ---------------- */
  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const iso = v => (v && /^\d{4}-\d{2}-\d{2}$/.test(v)) ? v : "";
  const dt = (v, ph) => { v = iso(v); return v ? v.split("-").reverse().join("/") : `[${ph || "DATA"}]`; };
  const dtExt = v => { v = iso(v); if (!v) return "[DATA]"; const [a, m, d] = v.split("-"); return `${d} de ${MESES[+m - 1]} de ${a}`; };
  const V = (v, ph) => (v != null && String(v).trim() !== "") ? String(v).trim() : `[${ph}]`;
  const addDias = (v, n) => { v = iso(v); if (!v) return ""; const d = new Date(v + "T12:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const addAnos = (v, n) => { v = iso(v); if (!v) return ""; const [a, m, d] = v.split("-"); return `${+a + n}-${m}-${d}`; };
  function idade(nasc, ref) {
    nasc = iso(nasc); if (!nasc) return null;
    const r = ref ? new Date(ref + "T12:00:00") : new Date(), n = new Date(nasc + "T12:00:00");
    let a = r.getFullYear() - n.getFullYear();
    if (r.getMonth() < n.getMonth() || (r.getMonth() === n.getMonth() && r.getDate() < n.getDate())) a--;
    return a;
  }
  const lista = (arr, sep = ", ", ult = " e ") => { arr = arr.filter(Boolean); return arr.length <= 1 ? (arr[0] || "") : arr.slice(0, -1).join(sep) + ult + arr[arr.length - 1]; };
  const moeda = n => (Math.round((+n || 0) * 100) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const num = s => { if (typeof s === "number") return s; s = String(s || "").replace(/[^\d,.-]/g, ""); if (s.includes(",")) s = s.replace(/\./g, "").replace(",", "."); return parseFloat(s) || 0; };

  /* valor por extenso (reais) */
  function extenso(valor) {
    const U = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
    const D = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
    const C = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];
    const ate999 = n => {
      if (n === 0) return ""; if (n === 100) return "cem";
      const c = Math.floor(n / 100), r = n % 100, p = [];
      if (c) p.push(C[c]);
      if (r) { if (r < 20) p.push(U[r]); else { const d = Math.floor(r / 10), u = r % 10; p.push(u ? `${D[d]} e ${U[u]}` : D[d]); } }
      return p.join(" e ");
    };
    const inteiro = n => {
      if (n === 0) return "zero";
      const grupos = []; let x = n; while (x > 0) { grupos.push(x % 1000); x = Math.floor(x / 1000); }
      const nomes = [["", ""], ["mil", "mil"], ["milhão", "milhões"], ["bilhão", "bilhões"]];
      const partes = [];
      for (let i = grupos.length - 1; i >= 0; i--) {
        const g = grupos[i]; if (!g) continue;
        partes.push({ g, t: (i === 1 && g === 1) ? "mil" : ate999(g) + (i ? " " + nomes[i][g > 1 ? 1 : 0] : "") });
      }
      // "e" antes do último grupo quando ele é menor que 100 ou centena redonda (ex.: mil e duzentos; dois mil e cinco)
      return partes.map((p, k) => (k > 0 ? (k === partes.length - 1 && (p.g < 100 || p.g % 100 === 0) ? " e " : " ") : "") + p.t).join("");
    };
    const v = Math.round((+valor || 0) * 100), r = Math.floor(v / 100), c = v % 100;
    let s = "";
    if (r) { const inte = inteiro(r).replace(/\s+/g, " "); s = inte + ((r % 1000000 === 0) ? " de reais" : r === 1 ? " real" : " reais"); }
    if (c) s += (s ? " e " : "") + ate999(c) + (c === 1 ? " centavo" : " centavos");
    return s || "zero reais";
  }

  /* ---------------- advogados ---------------- */
  const ADVS = {
    "Jorge Buss": "JORGE BUSS - OAB/SC 25.183",
    "Salésio Buss": "SALÉSIO BUSS - OAB/SC 15.033",
    "Pierre Hackbarth": "PIERRE HACKBARTH - OAB/SC 24.717",
    "Bruna Cristina Pegoretti": "BRUNA CRISTINA PEGORETTI - OAB/SC 56.701",
    "Otávio José Buss": "OTÁVIO JOSÉ BUSS - OAB/SC 52.884",
    "Jhuly Evelyn Lima Mezzomo": "JHULY EVELYN LIMA MEZZOMO - OAB/SC 73.078",
    "Priscila Oechsler": "PRISCILA OECHSLER - OAB/SC 77.461",
  };

  /* ---------------- partes da petição ---------------- */
  const genero = (txt, sexo) => {
    if (!txt) return ""; if (txt === "União estável") return "em união estável";
    const b = txt.replace("(a)", "").toLowerCase();
    if (sexo === "Feminino") return b.replace(/o$/, "a"); if (sexo === "Masculino") return b; return txt.toLowerCase();
  };
  function qualificacao(c) {
    c = c || {};
    const nac = c.nacionalidade ? genero(c.nacionalidade, c.sexo) : (c.sexo === "Feminino" ? "brasileira" : "brasileiro");
    const m = c.incapaz || "";
    let s;
    if (m && m !== "Não") {
      const fem = ["Mãe", "Avó", "Tutora", "Curadora", "Guardiã"].includes(c.rep_parentesco);
      const ox = c.sexo === "Feminino" ? "a" : c.sexo === "Masculino" ? "o" : "o(a)";
      const assist = m.includes("assistido");
      const cond = m.startsWith("Menor impúbere") ? "menor impúbere" : m.startsWith("Menor púbere") ? "menor púbere" : "curatelad" + ox;
      const sxR = c.rep_parentesco ? (fem ? "Feminino" : "Masculino") : "";
      const nacR = c.rep_nacionalidade ? genero(c.rep_nacionalidade, sxR) : (fem ? "brasileira" : "brasileiro");
      s = `**${V(c.nome, "NOME").toUpperCase()}**, ${nac}, ${c.estadoCivil ? genero(c.estadoCivil, c.sexo) : "[ESTADO CIVIL]"}, ${cond}, inscrit${ox} no CPF ${V(c.cpf, "CPF")}, neste ato ${assist ? "assistid" : "representad"}${ox} por ${c.rep_parentesco ? (fem ? "sua " : "seu ") + c.rep_parentesco.toLowerCase() : "[MÃE/PAI/CURADOR]"}, **${V(c.rep_nome, "NOME DO REPRESENTANTE").toUpperCase()}**, ${nacR}, ${c.rep_estadoCivil ? genero(c.rep_estadoCivil, sxR) : "[ESTADO CIVIL]"}, ${c.rep_profissao ? c.rep_profissao.toLowerCase() : "[PROFISSÃO]"}, CPF ${V(c.rep_cpf, "CPF DO REPRESENTANTE")}`;
    } else {
      s = `**${V(c.nome, "NOME").toUpperCase()}**, ${nac}, ${c.estadoCivil ? genero(c.estadoCivil, c.sexo) : "[ESTADO CIVIL]"}, ${c.profissao ? c.profissao.toLowerCase() : "[PROFISSÃO]"}, CPF ${V(c.cpf, "CPF")}`;
    }
    s += `, residente na ${V(c.endereco, "ENDEREÇO")}, nº ${V(c.numero, "Nº")}, bairro ${V(c.bairro, "BAIRRO")}, ${V(c.cidade, "CIDADE")}/${V(c.uf, "UF")}, CEP ${V(c.cep, "CEP")}`;
    return s;
  }

  function enderecamento(D) {
    const loc = V(D.comarca, "COMARCA").toUpperCase();
    if (D.juizo === "jef") return `AO JUÍZO DA __ª VARA FEDERAL (JUIZADO ESPECIAL FEDERAL) DE ${loc} – SEÇÃO JUDICIÁRIA DE SANTA CATARINA`;
    if (D.juizo === "federal") return `AO JUÍZO DA __ª VARA FEDERAL DE ${loc} – SEÇÃO JUDICIÁRIA DE SANTA CATARINA`;
    return `AO JUÍZO DA __ª VARA CÍVEL DA COMARCA DE ${loc} – SANTA CATARINA`;
  }

  /* data de início pedida (DIB) conforme a situação administrativa */
  function dib(D) {
    if (D.tipo === "concomitantes") return (D.rev && D.rev.dib) || "";
    if (D.tipo === "sal_maternidade") return (D.mat && D.mat.inicio) || "";
    if (D.tipo === "aviso_previo") return (D.avi && D.avi.rescisao) || "";
    if (D.tipo === "irrf") return (D.irr && D.irr.pagamento) || "";
    if (D.tipo === "aux_acidente") return D.dcb ? addDias(D.dcb, 1) : "";
    if (D.situacao === "cessado") return D.dcb ? addDias(D.dcb, 1) : "";
    return D.der || "";
  }
  function dibTexto(D) {
    if (D.tipo === "aux_acidente" || D.situacao === "cessado")
      return `desde ${dt(dib(D), "DIA SEGUINTE À CESSAÇÃO")}, dia seguinte à cessação do benefício em ${dt(D.dcb, "DCB")}`;
    return `desde a DER em ${dt(D.der, "DER")}`;
  }
  const nbTxt = D => D.nb ? ` (NB ${D.nb})` : " (NB [NB])";

  const patTexto = D => lista((D.pat || []).filter(p => p.nome || p.cid).map(p => `${(p.nome || "").toLowerCase() || "[PATOLOGIA]"}${p.cid ? ` (CID ${p.cid})` : ""}`));

  /* ---------------- seções comuns ---------------- */
  const SEC = {
    gratuidade: () => [
      { t: "p", x: "Antes de adentrar na discussão dos fatos, a parte Autora requer que lhe sejam deferidos os benefícios da Justiça Gratuita, com fundamento no art. 5º, inciso LXXIV, da CRFB/88 e nos arts. 98 e 99 do CPC, declarando, desde já, que não tem condições de suportar as custas processuais, os honorários advocatícios e demais despesas do processo sem prejuízo de seu sustento próprio e de sua família." },
    ],

    art129A: D => {
      const ac = D.tipo === "aux_acidente";
      const incons = (D.incons || "").trim() || (ac
        ? `por ocasião da cessação do benefício por incapacidade temporária${D.nb ? ` (NB ${D.nb})` : ""}, a perícia do INSS não avaliou a existência de sequelas consolidadas e a redução da capacidade para o trabalho habitual, deixando de conceder de ofício o auxílio-acidente, como determina o art. 86, § 2º, da Lei 8.213/91`
        : `a perícia administrativa${D.dataPericia ? `, realizada em ${dt(D.dataPericia)},` : ""} concluiu ${D.situacao === "cessado" ? "pela recuperação da capacidade laborativa" : "pela ausência de incapacidade laborativa"} sem considerar adequadamente a documentação médica que acompanha esta inicial, a qual demonstra as patologias, as limitações funcionais e a incompatibilidade com a atividade habitual da parte Autora`);
      return [
        { t: "p", x: "Em atenção ao art. 129-A, inciso I, da Lei 8.213/91, incluído pela Lei 14.331/2022, a parte Autora apresenta:" },
        { t: "ped", k: "a)", x: `**Descrição da doença e das limitações:** ${ac ? "as sequelas do acidente e a redução da capacidade que delas decorre" : "as patologias e as limitações que delas decorrem"} estão descritas no quadro do item 1 e detalhadas no tópico dos fatos;` },
        { t: "ped", k: "b)", x: `**Atividade para a qual alega estar ${ac ? "com a capacidade reduzida" : "incapacitada"}:** ${V(D.ativ, "ATIVIDADE HABITUAL")};` },
        { t: "ped", k: "c)", x: `**Inconsistências da avaliação médico-pericial:** ${incons};` },
        { t: "ped", k: "d)", x: "**Ações anteriores:** declara inexistir ação judicial anterior com objeto idêntico ou similar ao presente pedido, razão pela qual não se configura litispendência ou coisa julgada." },
        { t: "p", x: `Em cumprimento ao inciso II do mesmo artigo, junta ${D.situacao === "nao" && !ac ? "a documentação médica de que dispõe" : `o comprovante ${ac || D.situacao === "cessado" ? "da cessação do benefício" : "do indeferimento do benefício"}${ac ? ", os documentos relativos ao acidente" : ""} e a documentação médica de que dispõe`}.` },
      ];
    },

    tutela: D => [
      { t: "p", x: "O art. 300 do CPC autoriza a concessão da tutela de urgência quando houver elementos que evidenciem a probabilidade do direito e o perigo de dano ou o risco ao resultado útil do processo." },
      { t: "p", x: "A probabilidade do direito está demonstrada pela documentação médica que acompanha esta inicial, a qual comprova as patologias e as limitações descritas, bem como pelo histórico contributivo que evidencia a qualidade de segurado e a carência." },
      { t: "p", x: `O perigo de dano decorre do caráter alimentar do benefício: ${D.tipo === "aux_acidente" ? "a parte Autora trabalha com redução da capacidade e não recebe a indenização que a lei lhe assegura" : "impossibilitada de trabalhar e sem a renda que garantiria a sua subsistência, a parte Autora não pode aguardar o desfecho do processo"}.` },
      { t: "p", x: "Assim, requer a concessão da tutela de urgência, para que o INSS implante imediatamente o benefício, sob pena de multa diária." },
    ],

    prescricao: D => [
      { t: "p", x: "No que se refere à prescrição das parcelas vencidas, entende a parte Autora, salvo melhor juízo, que deve ser respeitado o instituto da interrupção, conforme pacificado na jurisprudência e previsto no Código Civil:" },
      { t: "cit", x: "**Art. 202.** A interrupção da prescrição, que somente poderá ocorrer uma vez, dar-se-á:\nI – por despacho do juiz, mesmo incompetente, que ordenar a citação, se o interessado a promover no prazo e na forma da lei processual;\n[...]\nV – por qualquer ato judicial que constitua em mora o devedor;\nVI – por qualquer ato inequívoco, ainda que extrajudicial, que importe reconhecimento do direito pelo devedor.\nParágrafo único. A prescrição interrompida recomeça a correr da data do ato que a interrompeu, ou do último ato do processo para a interromper." },
      { t: "p", x: "No mesmo sentido, o Código de Processo Civil:" },
      { t: "cit", x: "**Art. 240.** A citação válida, ainda quando ordenada por juízo incompetente, induz litispendência, torna litigiosa a coisa e constitui em mora o devedor, ressalvado o disposto nos arts. 397 e 398 da Lei nº 10.406, de 10 de janeiro de 2002 (Código Civil).\n§ 1º A interrupção da prescrição, operada pelo despacho que ordena a citação, ainda que proferido por juízo incompetente, retroagirá à data de propositura da ação." },
      { t: "p", x: "Nas relações de trato sucessivo em que a Fazenda Pública figure como devedora, a prescrição atinge apenas as prestações vencidas antes do quinquênio anterior à propositura da ação (Súmula 85 do STJ). Afinal, não pode o jurisdicionado ser penalizado pela demora na tramitação administrativa e/ou judicial, a que não deu causa." },
    ],

    dano: D => [
      { t: "p", x: `A atuação administrativa do INSS, ao deixar de conceder à parte Autora o benefício ${isLoas(D) ? "assistencial" : "previdenciário"} a que tem direito, submeteu-a a situação de insegurança e vulnerabilidade, privando-a de verba de natureza alimentar${D.tipo === "aux_acidente" ? "" : isLoas(D) ? " destinada justamente a garantir o mínimo existencial" : " justamente no período em que está impossibilitada de trabalhar"} e obrigando-a a recorrer ao Poder Judiciário para ver assegurado direito amparado pela legislação ${isLoas(D) ? "assistencial" : "previdenciária"}.` },
      { t: "p", x: "A responsabilidade civil encontra amparo no art. 186 do Código Civil, segundo o qual aquele que, por ação ou omissão voluntária, negligência ou imprudência, violar direito e causar dano a outrem, ainda que exclusivamente moral, comete ato ilícito." },
      { t: "p", x: "Da mesma forma, o art. 37, § 6º, da CRFB/88 estabelece que as pessoas jurídicas de direito público respondem objetivamente pelos danos que seus agentes, nessa qualidade, causarem a terceiros, assegurado o direito de regresso contra o responsável nos casos de dolo ou culpa." },
      { t: "p", x: `Diante disso, restando comprovados os pressupostos da responsabilidade civil, requer a condenação do INSS ao pagamento de indenização por danos morais${num(D.op.danoValor) ? `, no valor de R$ ${moeda(num(D.op.danoValor))} (${extenso(num(D.op.danoValor))})` : ", em valor a ser arbitrado por Vossa Excelência, observados os princípios da razoabilidade e da proporcionalidade"}.` },
    ],

    prequestionamento: () => [
      { t: "p", x: "Requer o explícito pronunciamento deste D. Juízo acerca dos dispositivos legais e constitucionais mencionados, no intuito de resguardar a interposição de Recurso Especial e/ou Recurso Extraordinário aos Tribunais Superiores." },
    ],

    /* ---- fundamentos reaproveitados ---- */
    fundTemporaria: D => [
      { t: "p", x: "O benefício por incapacidade temporária (auxílio-doença) está previsto no art. 59 da Lei 8.213/91, sendo devido ao segurado que, cumprida, quando for o caso, a carência exigida, ficar incapacitado para o seu trabalho ou para a sua atividade habitual por mais de 15 (quinze) dias consecutivos." },
      { t: "p", x: "Para a concessão do benefício, portanto, devem ser comprovados três requisitos: a incapacidade para o trabalho ou para a atividade habitual por prazo superior a 15 dias; a qualidade de segurado na data de início da incapacidade; e o cumprimento da carência de 12 contribuições mensais (art. 25, inciso I, da Lei 8.213/91), ressalvadas as hipóteses de dispensa do art. 26, inciso II, da mesma lei." },
      ...(D.situacao === "cessado" ? [{ t: "p", x: `No caso, a parte Autora esteve em gozo do benefício${nbTxt(D)} até ${dt(D.dcb, "DCB")}, o que demonstra que a própria Autarquia reconheceu a qualidade de segurado, a carência e a incapacidade. A cessação, contudo, ocorreu sem que houvesse recuperação da capacidade laborativa, como demonstra a documentação médica posterior, razão pela qual o benefício deve ser restabelecido desde o dia seguinte à cessação.` }]
        : [{ t: "p", x: "A qualidade de segurado e a carência estão demonstradas pelo histórico contributivo da parte Autora, e a incapacidade será confirmada pela perícia médica judicial, à luz da documentação médica que acompanha esta inicial." }]),
      { t: "p", x: "Sendo assim, não restam óbices para a concessão do benefício por incapacidade temporária." },
    ],

    fundPermanente: D => [
      { t: "p", x: "Caso seja verificado em perícia médica que a parte Autora está acometida de patologia incurável, sendo inviável a sua recuperação e o retorno para sua atividade habitual ou outra que lhe garanta a subsistência, é de ser reconhecido o direito à aposentadoria por incapacidade permanente." },
      { t: "p", x: "O benefício encontra previsão legal no art. 42 da Lei 8.213/91, que dispõe:" },
      { t: "cit", x: "**Art. 42.** A aposentadoria por invalidez, uma vez cumprida, quando for o caso, a carência exigida, será devida ao segurado que, estando ou não em gozo de auxílio-doença, for considerado incapaz e insusceptível de reabilitação para o exercício de atividade que lhe garanta a subsistência, e ser-lhe-á paga enquanto permanecer nesta condição." },
      { t: "p", x: "Logo, para ter direito ao benefício, é necessário cumprir requisitos similares aos do benefício por incapacidade temporária, com a diferença de que a incapacidade, neste caso, deve ser permanente. Ou seja, a parte Autora deve ser considerada insusceptível de reabilitação para o exercício da sua atividade habitual ou de outra que lhe garanta a subsistência." },
      { t: "cit", x: "PREVIDENCIÁRIO. BENEFÍCIO POR INCAPACIDADE. APOSENTADORIA POR INVALIDEZ. DATA INICIAL DO RECEBIMENTO DO BENEFÍCIO. ANÁLISE CONJUNTA DA PERÍCIA E DOCUMENTOS. [...] Os elementos carreados nos autos não deixam dúvidas de que a patologia que acomete a autora, além de crônica e degenerativa, compromete a demandante de modo permanente para sua atividade habitual. Em casos que tais, onde o segurado conta com poucas luzes, o quadro revela uma impossibilidade de concorrer no mercado de trabalho, o que se mostra evidente com a evolução da moléstia com o advir da idade. Dessa forma, é de deferir-se o benefício de aposentadoria por invalidez. 5. Quanto ao termo inicial do benefício, adequado deferir o restabelecimento do auxílio doença até a data da perícia e a partir dai converter em aposentadoria por invalidez, uma vez que o expert declarou ser impossível precisar a data do início da incapacidade. 6. Apelação parcialmente provida. (TRF4, AC 5009021-38.2020.4.04.9999, 11ª Turma, Relator MARCOS ROBERTO ARAUJO DOS SANTOS, julgado em 21/06/2023)" },
      ...(D.op.condPessoais ? [
        { t: "p", x: `Ressalte-se que a análise da incapacidade não se limita ao aspecto estritamente médico. Uma vez reconhecida a incapacidade, ainda que parcial, devem ser consideradas as condições pessoais e sociais do segurado (Súmula 47 da TNU)${idade(D.c.nascimento) != null ? `, como, no caso, a idade de ${idade(D.c.nascimento)} anos` : ""}${D.c.escolaridade ? `, a escolaridade (${String(D.c.escolaridade).toLowerCase()})` : ""} e a natureza ${D.ativ ? `da atividade de ${D.ativ}` : "da atividade habitual"}, que tornam improvável a reinserção no mercado de trabalho.` },
      ] : []),
      ...(D.op.retroDII ? [
        { t: "p", x: "Não apenas isso, mas o Tribunal Regional Federal da 4ª Região entende que é possível retroagir a data de início da aposentadoria por incapacidade permanente quando comprovado que a incapacidade já existia em momento anterior:" },
        { t: "cit", x: "EMENTA: PREVIDENCIÁRIO. AGRICULTOR. CÂNCER DE PELE. BENEFÍCIO POR INCAPACIDADE TEMPORÁRIA. TERMO INICIAL DO BENEFÍCIO. CONVERSÃO EM APOSENTADORIA POR INVALIDEZ. REQUISITOS PREENCHIDOS. [...] Comprovado pelo conjunto probatório que a parte autora estava incapacitada para o trabalho na data de início da doença fixada pela perícia judicial, é devida a concessão do auxílio-doença com posterior conversão em aposentadoria por invalidez, uma vez que as condições pessoais da demandante evidenciam que não tem condições de integrar qualquer processo de reabilitação profissional, tampouco se reinserir adequadamente no mercado de trabalho. 5. Sentença parcialmente reformada para determinar que o auxílio-doença seja concedido a contar de 01/01/2017 e convertido em aposentadoria por incapacidade permanente a partir de 21/06/2019 (data da perícia judicial). (TRF4, AC 5014316-51.2023.4.04.9999, 5ª Turma, Relator HERMES SIEDLER DA CONCEIÇÃO JÚNIOR, julgado em 19/03/2024)" },
        { t: "p", x: "Assim, comprovado o direito da parte Autora, requer que, em caso de concessão da aposentadoria por incapacidade permanente, a data de início seja fixada na data de início da incapacidade constatada pela perícia judicial, se anterior, observada a data do requerimento administrativo." },
      ] : []),
      ...(D.op.maj25 ? [{ t: "p", x: "Caso constatado que a parte Autora necessita da assistência permanente de outra pessoa, faz jus, ainda, ao acréscimo de 25% (vinte e cinco por cento) previsto no art. 45 da Lei 8.213/91." }] : []),
      ...(D.op.ec103 ? [{ t: "p", x: "Por fim, requer seja declarada incidentalmente a inconstitucionalidade do art. 26, § 2º, inciso III, da EC 103/2019, aplicando-se em substituição o art. 44 da Lei 8.213/91, de forma a utilizar o coeficiente de 100% do salário de benefício na apuração da renda mensal inicial da aposentadoria por incapacidade permanente." }] : []),
    ],

    fundAcidente: (D, subsidiario) => [
      { t: "p", x: "O benefício de auxílio-acidente encontra previsão no art. 86 da Lei 8.213/91, sendo devido ao segurado que, após a consolidação das lesões decorrentes de acidente de qualquer natureza, permanece com sequelas que impliquem redução da capacidade para o trabalho que habitualmente exercia:" },
      { t: "cit", x: "**Art. 86.** O auxílio-acidente será concedido, como indenização, ao segurado quando, após consolidação das lesões decorrentes de acidente de qualquer natureza, resultarem seqüelas que impliquem redução da capacidade para o trabalho que habitualmente exercia." },
      { t: "p", x: "Trata-se de benefício de natureza indenizatória, destinado a compensar o segurado que, embora não esteja necessariamente incapacitado para o exercício de atividade remunerada, passa a desempenhar seu trabalho habitual com maior esforço ou em condições menos favoráveis em razão das sequelas." },
      { t: "p", x: "O auxílio-acidente não exige incapacidade total para o trabalho, tampouco impede que o segurado continue exercendo atividade remunerada. O requisito legal consiste na redução, ainda que mínima, da capacidade para o exercício da atividade habitualmente desempenhada, conforme firmado pelo Superior Tribunal de Justiça no Tema Repetitivo nº 416. No mesmo sentido, o Tribunal Regional Federal da 4ª Região:" },
      { t: "cit", x: "DIREITO PREVIDENCIÁRIO. APELAÇÃO CÍVEL. CERCEAMENTO DE DEFESA. INOCORRÊNCIA. AUXÍLIO-ACIDENTE. REDUÇÃO DA CAPACIDADE LABORAL. CONCESSÃO DO BENEFÍCIO. PROVIMENTO DO RECURSO. [...] 6. O direito ao benefício não está condicionado ao grau de incapacidade para o trabalho habitual, bastando que exista a diminuição, ainda que mínima, da aptidão laborativa, oriunda de sequela de acidente de qualquer natureza. 7. Comprovado pelo conjunto probatório a existência de sequela resultante de acidente que implicou redução permanente da capacidade laboral do autor, conclui-se que faz jus ao benefício de auxílio-acidente. [...] (TRF4, AC 5033967-65.2025.4.04.7100, 5ª Turma, Relator HERMES SIEDLER DA CONCEIÇÃO JÚNIOR, julgado em 18/06/2026)" },
      { t: "cit", x: "PREVIDENCIÁRIO. AUXÍLIO-ACIDENTE. ACIDENTE DE QUALQUER NATUREZA. OCORRÊNCIA. REDUÇÃO DA CAPACIDADE LABORAL. EXISTÊNCIA. CONCESSÃO. [...] 2. A concessão do auxílio-acidente não está condicionada ao grau de incapacidade para o trabalho habitual, bastando apenas que exista a diminuição da aptidão laborativa oriunda de sequelas de acidente de qualquer natureza. 3. Não há a obrigatoriedade de que a lesão encontrada esteja enquadrada em algumas das situações elencadas no Anexo III do Decreto n. 3.048/99, para a concessão do benefício de auxílio-acidente, visto que o rol não é exaustivo. [...] (TRF4, AC 5009610-97.2025.4.04.7204, 9ª Turma, Relator SEBASTIÃO OGÊ MUNIZ, julgado em 20/05/2026)" },
      ...(subsidiario ? [
        { t: "p", x: "No caso da parte Autora, a documentação demonstra a existência do quadro lesivo e de repercussões funcionais, cabendo à perícia judicial verificar se, após a consolidação das lesões, permaneceram sequelas capazes de reduzir sua capacidade para o exercício da atividade habitual. Assim, caso não reconhecida a incapacidade, mas constatada a redução permanente da capacidade laborativa, requer, subsidiariamente, a concessão do auxílio-acidente." },
      ] : [
        { t: "p", x: "É importante registrar que a reabilitação profissional ou o remanejamento do empregado dentro da mesma empresa não retira do segurado o direito ao auxílio-acidente. Nesse sentido, já decidiu o Superior Tribunal de Justiça:" },
        { t: "cit", x: "PREVIDENCIÁRIO. INDENIZAÇÃO ACIDENTÁRIA. REDUÇÃO DA CAPACIDADE LABORATIVA PARA A FUNÇÃO EXERCIDA NA ÉPOCA DO ACIDENTE. PROCESSO DE REABILITAÇÃO PARA OUTRA FUNÇÃO. BENEFÍCIO DEVIDO. [...] 2. O objetivo da lei consiste em indenizar a incapacidade parcial permanente para a atividade habitualmente exercida em razão de acidente de qualquer natureza. Não importa, por outro lado, que o processo de reabilitação tenha capacitado o segurado para o exercício de profissão diversa, conforme art. 104, III, do Decreto 3.048/99. 3. Recurso Especial provido. (STJ, REsp 1.492.430/DF, Rel. Ministro HERMAN BENJAMIN, julgado em 21/05/2015, DJe 30/06/2015)" },
        { t: "p", x: "Quanto à data de início, deve ser o dia seguinte ao da cessação do auxílio-doença, nos termos do art. 86, § 2º, da Lei 8.213/91 e do Tema 862 do STJ, visto que o segurado permaneceu com sequelas que o INSS tinha a obrigação de identificar quando da alta médica, concedendo o benefício de ofício:" },
        { t: "cit", x: "EMENTA: PREVIDENCIÁRIO. AUXÍLIO-ACIDENTE. REQUERIMENTO ADMINISTRATIVO. REDUÇÃO DA CAPACIDADE LABORAL. TERMO INICIAL. 1. Nos termos da redação da Lei nº 8.213/1991, no art. 86, §2º, não se pode exigir a demonstração de que o segurado tenha requerido, sem sucesso, na via administrativa, o auxílio-acidente, pois cumpria à perícia oficial do INSS, quando da avaliação que culminou com o cancelamento do auxílio-doença, apontar o direito ao benefício de auxílio-acidente. 2. É devido o benefício de auxílio-acidente quando restar comprovado que a parte autora padece, após acidente de qualquer natureza, de sequela irreversível que acarrete redução da capacidade laboral, ainda que mínima, para o exercício da atividade exercida ao tempo do sinistro. 3. O termo inicial do auxílio-acidente deve recair no dia seguinte ao da cessação do auxílio-doença que lhe deu origem, conforme determina o art. 86, § 2º, da Lei 8.213/91, observando-se a prescrição quinquenal da Súmula 85/STJ (Tema 862 do STJ). (TRF4, AC 5015801-91.2020.4.04.9999, 11ª Turma, Relatora ANA CRISTINA FERRO BLASI, juntado aos autos em 27/02/2023)" },
        { t: "p", x: "Salienta-se que o agendamento pela internet ou pelo telefone 135 sequer prevê o requerimento de auxílio-acidente, sendo inadmissível a exigência de prévio requerimento na via administrativa neste caso. Presume-se que a perícia do INSS negou o auxílio-acidente quando da cessação do auxílio-doença, não havendo necessidade de nova provocação da via administrativa pelo segurado (Súmula 89 do STJ)." },
        { t: "p", x: "Ressalte-se, ainda, que o fato de a parte Autora permanecer em atividade não afasta, por si só, o direito ao benefício, uma vez que o parâmetro estabelecido pelo art. 86 da Lei 8.213/91 é a redução da capacidade para o trabalho habitualmente exercido." },
        { t: "p", x: "Resta claro, portanto, o preenchimento dos requisitos necessários para a concessão do benefício pleiteado, sendo indispensável a intervenção jurisdicional para garantir o direito da parte Autora." },
      ]),
    ],
  };

  /* correção e juros (EC 113/2021) */
  const ENCARGOS = "acrescidas de correção monetária e juros de mora, nos termos do art. 3º da EC 113/2021 (taxa SELIC) a partir de 09/12/2021 e, antes disso, pelos índices da legislação previdenciária (INPC)";

  /* ---------------- tipos de ação ---------------- */
  const tipos = {
    aux_doenca: {
      nome: "Só auxílio-doença",
      descricao: "Benefício por incapacidade temporária: concessão desde a DER ou restabelecimento desde a cessação.",
      perito: "Clínico geral",
      titulo: D => D.situacao === "cessado" ? "AÇÃO DE RESTABELECIMENTO DE BENEFÍCIO POR INCAPACIDADE TEMPORÁRIA (AUXÍLIO-DOENÇA)" : "AÇÃO DE CONCESSÃO DE BENEFÍCIO POR INCAPACIDADE TEMPORÁRIA (AUXÍLIO-DOENÇA)",
      objeto: D => `A presente ação tem por objeto ${D.situacao === "cessado" ? "o restabelecimento" : "a concessão"} do **Benefício por Incapacidade Temporária (auxílio-doença)${nbTxt(D)}**, ${dibTexto(D)}, com o pagamento das parcelas vencidas e vincendas.`,
      quadro: "patologias",
      fundamentos: D => [{ t: "h2", x: "BENEFÍCIO POR INCAPACIDADE TEMPORÁRIA" }, ...SEC.fundTemporaria(D)],
      pedidosMerito: D => [
        { k: "d.1)", x: `${D.situacao === "cessado" ? "Restabelecer" : "Conceder"} o **BENEFÍCIO POR INCAPACIDADE TEMPORÁRIA (AUXÍLIO-DOENÇA)**${nbTxt(D)}, ${dibTexto(D)}, mantendo-o até a efetiva recuperação da capacidade laborativa, constatada em nova perícia, ou a reabilitação profissional;` },
        { k: "d.2)", x: `Pagar as parcelas vencidas e vincendas, ${ENCARGOS};` },
      ],
    },

    incapacidade: {
      nome: "Auxílio-doença e/ou aposentadoria por incapacidade permanente",
      descricao: "Aposentadoria por incapacidade permanente e, subsidiariamente, auxílio-doença (e, se marcado, auxílio-acidente).",
      perito: "Clínico geral",
      titulo: D => `AÇÃO DE CONCESSÃO DE BENEFÍCIO POR INCAPACIDADE PERMANENTE E/OU DE AUXÍLIO-DOENÇA${D.op.subsAcid ? " E/OU DE AUXÍLIO-ACIDENTE" : ""}`,
      objeto: D => `A presente ação tem por objeto ${D.situacao === "cessado" ? "o restabelecimento" : "a concessão"} do **Benefício por Incapacidade Temporária${nbTxt(D)}**, ${dibTexto(D)}, com a conversão em **Aposentadoria por Incapacidade Permanente**, caso constatada a incapacidade total e definitiva.${D.op.subsAcid ? " Subsidiariamente, requer a concessão de **Auxílio-Acidente**, em razão da redução permanente da capacidade laborativa decorrente das sequelas das patologias apresentadas," : " Requer, ainda,"} o pagamento das parcelas vencidas e vincendas.`,
      quadro: "patologias",
      fundamentos: D => [
        { t: "h2", x: "BENEFÍCIO POR INCAPACIDADE PERMANENTE" }, ...SEC.fundPermanente(D),
        { t: "h2", x: "BENEFÍCIO POR INCAPACIDADE TEMPORÁRIA" }, ...SEC.fundTemporaria(D),
        ...(D.op.subsAcid ? [{ t: "h2", x: "DIREITO AO AUXÍLIO-ACIDENTE" }, ...SEC.fundAcidente(D, true)] : []),
      ],
      pedidosMerito: D => {
        const r = [
          { k: "d.1)", x: `Conceder a **APOSENTADORIA POR INCAPACIDADE PERMANENTE**, ${dibTexto(D)}${nbTxt(D)}, ou desde a data em que constatada a incapacidade total e permanente${D.op.maj25 ? ", com o acréscimo de 25% do art. 45 da Lei 8.213/91, caso constatada a necessidade de assistência permanente de outra pessoa" : ""}${D.op.ec103 ? ", com a declaração incidental de inconstitucionalidade do art. 26, § 2º, III, da EC 103/2019, aplicando-se o art. 44 da Lei 8.213/91 (coeficiente de 100% do salário de benefício)" : ""};` },
          { k: "d.2)", x: `Subsidiariamente, caso não reconhecido o direito à aposentadoria por incapacidade permanente, ${D.situacao === "cessado" ? "restabelecer" : "conceder"} o **BENEFÍCIO POR INCAPACIDADE TEMPORÁRIA (AUXÍLIO-DOENÇA)**${nbTxt(D)}, ${dibTexto(D)};` },
        ];
        if (D.op.subsAcid) r.push({ k: "d.3)", x: "Subsidiariamente, caso constatada a redução permanente da capacidade para o trabalho habitual, conceder o **AUXÍLIO-ACIDENTE**, a partir do dia seguinte à cessação do benefício por incapacidade temporária ou da data da consolidação das lesões fixada pela perícia;" });
        r.push({ k: `d.${r.length + 1})`, x: `Pagar as parcelas vencidas e vincendas, ${ENCARGOS};` });
        return r;
      },
    },

    aux_acidente: {
      nome: "Auxílio-acidente",
      descricao: "Indenização pelas sequelas do acidente, desde o dia seguinte à cessação do auxílio-doença.",
      perito: "Medicina do trabalho",
      titulo: () => "AÇÃO DE CONCESSÃO DE AUXÍLIO-ACIDENTE",
      objeto: D => `A presente ação tem por objeto a concessão do **Auxílio-Acidente**, ${dibTexto(D)}${D.nb ? ` (NB ${D.nb})` : ""}, em razão das sequelas decorrentes de ${D.acid.natureza === "trabalho" ? "acidente de trabalho" : "acidente de qualquer natureza"} ocorrido em ${dt(D.acid.data, "DATA DO ACIDENTE")}, que reduziram a capacidade para o trabalho que habitualmente exercia, com o pagamento das parcelas vencidas e vincendas.`,
      quadro: "acidente",
      fundamentos: D => SEC.fundAcidente(D, false),
      pedidosMerito: D => [
        { k: "d.1)", x: `Conceder o benefício de **AUXÍLIO-ACIDENTE**, ${dibTexto(D)}${D.nb ? ` – NB ${D.nb}` : ""}, com o pagamento das parcelas vencidas e vincendas, ${ENCARGOS};` },
        ...(D.op.prescricao ? [{ k: "d.2)", x: `Quanto à prescrição das parcelas vencidas, que seja respeitado o instituto da interrupção${D.der ? ` (DER – ${dt(D.der)}), sendo devidos os valores desde ${dt(addAnos(D.der, -5))}` : ", observada a prescrição quinquenal (Súmula 85 do STJ)"}, conforme o tópico próprio;` }] : []),
      ],
    },
  };

  /* ---------------- BPC/LOAS (28/12/2026) ----------------
     Seguem o fluxo das ações contra o INSS (perícia, documentos, tutela, dano moral), com grupo familiar e estudo social.
     Modelos do escritório: LOAS IDOSO, LOAS - DEF e LOAS - TEA MENOR (2026), enxugados e atualizados (Lei 15.077/2024). */
  const isLoas = D => /^loas_/.test(D.tipo);
  const famRows = D => (D.fam || []).filter(m => m.nome || m.parentesco || m.renda);
  const rendaFam = D => famRows(D).filter(m => !m.excluir).reduce((a, m) => a + num(m.renda), 0);
  const nFam = D => 1 + famRows(D).length;
  const quadroFamilia = D => ({
    t: "tbl", head: ["Integrante", "Parentesco", "Renda mensal"], w: [4, 3, 3], boldFirst: 1,
    rows: [[V(D.c.nome, "NOME"), "Parte Autora", num(D.loas.rendaAutor) ? rs(D.loas.rendaAutor) : "Sem renda"],
      ...famRows(D).map(m => [V(m.nome, "NOME"), V(m.parentesco, "PARENTESCO"), num(m.renda) ? `${rs(m.renda)}${m.excluir ? " (benefício de 1 salário mínimo – excluído, art. 20, § 14)" : ""}` : "Sem renda"])],
  });
  const perCapita = D => (rendaFam(D) + num(D.loas.rendaAutor)) / nFam(D);

  SEC.loasMiserabilidade = D => {
    const sm = num(D.rmi) || 0, pc = perCapita(D);
    return [
      { t: "p", x: "O segundo requisito é não possuir meios de prover a própria manutenção nem de tê-la provida pela família (art. 203, V, da CRFB/88 e art. 20 da Lei 8.742/93). O grupo familiar é composto pelas pessoas que vivem sob o mesmo teto (art. 20, §§ 1º e 3º-A):" },
      quadroFamilia(D),
      { t: "p", x: `A renda mensal per capita do grupo é de ${pc || sm ? `aproximadamente R$ ${moeda(pc)}` : "[RENDA PER CAPITA]"}${sm ? `, o que corresponde a ${moeda(pc / sm * 100).replace(/,00$/, "")}% do salário mínimo` : ""}.${famRows(D).some(m => m.excluir) ? " Não se computa o benefício assistencial ou previdenciário de até um salário mínimo recebido por idoso ou pessoa com deficiência do grupo familiar (art. 20, § 14, da Lei 8.742/93; STF, RE 580.963, Tema 312)." : ""}` },
      ...(sm && pc <= sm / 4 ? [{ t: "p", x: "A renda é inferior a 1/4 do salário mínimo, o que gera presunção absoluta de miserabilidade (art. 20, § 3º, da Lei 8.742/93; STJ, REsp 1.112.557/MG, Tema 185)." }] : [{ t: "p", x: "Ainda que a renda supere 1/4 do salário mínimo, o critério não é absoluto. O Supremo Tribunal Federal declarou a inconstitucionalidade parcial do art. 20, § 3º, da Lei 8.742/93 (RE 567.985, Tema 27), e o Superior Tribunal de Justiça fixou que a renda inferior a 1/4 gera presunção absoluta de miserabilidade, sem impedir que esta seja comprovada por outros meios (REsp 1.112.557/MG, Tema 185). A própria lei manda considerar outros elementos, como o grau da deficiência, a dependência de terceiros e o comprometimento do orçamento com gastos de saúde não fornecidos pelo SUS (art. 20, § 11, e art. 20-B da Lei 8.742/93)." }]),
      ...(D.loas.gastos ? [{ t: "p", x: `No caso, ${D.loas.gastos.replace(/\.$/, "")}.` }] : []),
      ...(D.loas.moradia ? [{ t: "p", x: `Quanto à moradia, ${D.loas.moradia.replace(/\.$/, "")}.` }] : []),
      ...(sm && pc <= sm / 4 ? [] : [{ t: "p", x: "O TRF4 reconhece a vulnerabilidade quando a renda per capita não supera 1/2 salário mínimo:" },
      { t: "cit", x: "[...] O critério objetivo de renda *per capita* de 1/4 do salário mínimo, previsto no art. 20, § 3º, da Lei nº 8.742/1993, foi declarado inconstitucional pelo STF (REs 567.985 e 580.963), permitindo a flexibilização. A renda familiar da autora, embora por vezes superior a 1/4, nunca excedeu 1/2 salário mínimo, patamar considerado razoável para a concessão do benefício assistencial. [...] (TRF4, AC 5008773-76.2024.4.04.7107, 6ª Turma, Relatora TAIS SCHILLING FERRAZ, julgado em 11/03/2026)" }]),
      { t: "p", x: "A situação concreta do grupo familiar será confirmada pelo estudo socioeconômico, que desde já se requer." },
    ];
  };
  const fundDeficiencia = (D, menor) => [
    { t: "p", x: "Considera-se pessoa com deficiência aquela que tem impedimento de longo prazo, de natureza física, mental, intelectual ou sensorial, o qual, em interação com uma ou mais barreiras, pode obstruir sua participação plena e efetiva na sociedade em igualdade de condições com as demais pessoas (art. 20, § 2º, da Lei 8.742/93). Impedimento de longo prazo é o que produz efeitos pelo prazo mínimo de 2 (dois) anos (art. 20, § 10)." },
    { t: "p", x: `A deficiência não exige incapacidade absoluta ou permanente, devendo ser aferida pelo modelo biopsicossocial, que considera a interação entre o impedimento e as barreiras enfrentadas${menor ? "" : " (Súmula 29 da TNU: a incapacidade para a vida independente inclui a impossibilidade de prover o próprio sustento)"}.` },
    ...(menor ? [
      { t: "p", x: "Para a criança e o adolescente menor de 16 anos, avalia-se a existência da deficiência e o seu impacto na limitação do desempenho de atividades e na restrição da participação social, compatíveis com a idade (art. 4º, § 1º, do Decreto 6.214/2007)." },
      ...((D.pat || []).some(p => /^F84/i.test(p.cid || "")) ? [
        { t: "p", x: "A pessoa com Transtorno do Espectro Autista é considerada pessoa com deficiência para todos os efeitos legais (art. 1º, § 2º, da Lei 12.764/2012). Nesse sentido, o TRF4:" },
        { t: "cit", x: "DIREITO PREVIDENCIÁRIO E ASSISTENCIAL. APELAÇÃO CÍVEL. BENEFÍCIO DE PRESTAÇÃO CONTINUADA (BPC). AUTISMO INFANTIL. RECURSO PROVIDO. [...] 6. A jurisprudência do Superior Tribunal de Justiça (REsp n. 1.962.868/SP) corrobora que a legislação não elenca o grau de incapacidade para fins de configuração da deficiência, não cabendo ao intérprete impor requisitos mais rígidos do que os previstos em lei para a concessão do benefício. [...] O autismo infantil é legalmente reconhecido como deficiência para fins de concessão do Benefício de Prestação Continuada (BPC), devendo a avaliação considerar o modelo biopsicossocial e a interação entre os impedimentos e as barreiras sociais [...] (TRF4, AC 5001318-96.2025.4.04.7213, 9ª Turma, Relator PAULO AFONSO BRUM VAZ, julgado em 08/07/2026)" },
      ] : []),
    ] : [
      { t: "cit", x: "PREVIDENCIÁRIO. BENEFÍCIO ASSISTENCIAL. [...] 3. O fato de a incapacidade ser temporária não afasta o direito à percepção do benefício assistencial, visto que a legislação não estabelece que a incapacidade seja irreversível. [...] (TRF4, AC 0005969-66.2013.404.9999, Quinta Turma, Relator Luiz Carlos de Castro Lugon, D.E. 29/11/2013)" },
    ]),
    { t: "p", x: `No caso, ${menor ? "a criança" : "a parte Autora"} apresenta ${patTexto(D) || "[PATOLOGIAS E CID]"}, conforme o quadro do item 1 e a documentação médica anexa, com impedimento que já perdura ou deve perdurar por mais de dois anos.${D.loas.avalMedicaOk ? " A própria avaliação médica do INSS reconheceu o impedimento de longo prazo, o que torna contraditório o indeferimento pelo critério da deficiência." : ""}` },
  ];

  const loasTipos = {
    loas_idoso: {
      loas: "idoso", nome: "BPC/LOAS – pessoa idosa", descricao: "Benefício assistencial ao idoso com 65 anos ou mais em situação de vulnerabilidade.",
      perito: "", semPericia: 1,
      titulo: () => "AÇÃO DE CONCESSÃO DE BENEFÍCIO DE PRESTAÇÃO CONTINUADA À PESSOA IDOSA – BPC/LOAS",
      objeto: D => `A presente ação tem por objeto a concessão do **Benefício de Prestação Continuada à Pessoa Idosa – BPC/LOAS${nbTxt(D)}**, ${dibTexto(D)}, diante do preenchimento do requisito etário e da situação de vulnerabilidade socioeconômica, com o pagamento das parcelas vencidas e vincendas.`,
      quadro: "loas",
      fundamentos: D => [
        { t: "h2", x: "DA PESSOA IDOSA" },
        { t: "p", x: "O benefício de prestação continuada é a garantia de um salário mínimo mensal à pessoa idosa com 65 (sessenta e cinco) anos ou mais que comprove não possuir meios de prover a própria manutenção nem de tê-la provida por sua família (art. 203, V, da CRFB/88; art. 20 da Lei 8.742/93; art. 34 da Lei 10.741/2003)." },
        { t: "p", x: `No caso, a parte Autora nasceu em ${dt(D.c.nascimento, "NASCIMENTO")} e contava ${idade(D.c.nascimento, dib(D)) != null ? `${idade(D.c.nascimento, dib(D))} anos` : "[IDADE]"} na data do requerimento, preenchendo o requisito etário.` },
        { t: "h2", x: "DA MISERABILIDADE" }, ...SEC.loasMiserabilidade(D),
      ],
    },
    loas_deficiente: {
      loas: "deficiente", nome: "BPC/LOAS – pessoa com deficiência", descricao: "Benefício assistencial à pessoa com impedimento de longo prazo (2 anos ou mais) em situação de vulnerabilidade.",
      perito: "Clínico geral",
      titulo: () => "AÇÃO DE CONCESSÃO DE BENEFÍCIO DE PRESTAÇÃO CONTINUADA À PESSOA COM DEFICIÊNCIA – BPC/LOAS",
      objeto: D => `A presente ação tem por objeto a concessão do **Benefício de Prestação Continuada à Pessoa com Deficiência – BPC/LOAS${nbTxt(D)}**, ${dibTexto(D)}, em razão do impedimento de longo prazo e da situação de vulnerabilidade social, com o pagamento das parcelas vencidas e vincendas.`,
      quadro: "patologias",
      fundamentos: D => [{ t: "h2", x: "DA DEFICIÊNCIA" }, ...fundDeficiencia(D, false), { t: "h2", x: "DA MISERABILIDADE" }, ...SEC.loasMiserabilidade(D)],
    },
    loas_menor: {
      loas: "menor", nome: "BPC/LOAS – criança ou adolescente com deficiência (ex.: TEA)", descricao: "Benefício assistencial ao menor com deficiência, representado pelo responsável.",
      perito: "Clínico geral",
      titulo: () => "AÇÃO DE CONCESSÃO DE BENEFÍCIO DE PRESTAÇÃO CONTINUADA À PESSOA COM DEFICIÊNCIA – BPC/LOAS",
      objeto: D => `A presente ação tem por objeto a concessão do **Benefício de Prestação Continuada à Pessoa com Deficiência – BPC/LOAS${nbTxt(D)}** em favor da parte Autora, ${String(D.c.incapaz || "").startsWith("Menor púbere") ? "menor púbere" : "menor impúbere"}${(D.pat || []).some(p => /^F84/i.test(p.cid || "")) ? " com Transtorno do Espectro Autista – TEA" : " com deficiência"}, ${dibTexto(D)}, com o pagamento das parcelas vencidas e vincendas.`,
      quadro: "patologias",
      fundamentos: D => [{ t: "h2", x: "DA DEFICIÊNCIA" }, ...fundDeficiencia(D, true), { t: "h2", x: "DA MISERABILIDADE" }, ...SEC.loasMiserabilidade(D)],
    },
  };
  Object.values(loasTipos).forEach(T => {
    T.pedidosMerito = D => [
      { k: "d.1)", x: `Conceder o **BENEFÍCIO DE PRESTAÇÃO CONTINUADA – BPC/LOAS${T.loas === "idoso" ? " À PESSOA IDOSA" : " À PESSOA COM DEFICIÊNCIA"}**${nbTxt(D)}, ${dibTexto(D)}, no valor de um salário mínimo mensal;` },
      { k: "d.2)", x: `Pagar as parcelas vencidas e vincendas, ${ENCARGOS};` },
    ];
  });
  SEC.loasTutela = D => [
    { t: "p", x: `A probabilidade do direito está demonstrada pela ${D.tipo === "loas_idoso" ? "prova da idade" : "documentação médica, que comprova o impedimento de longo prazo,"} e pelos documentos do Cadastro Único e do processo administrativo, que revelam a vulnerabilidade do grupo familiar. O perigo de dano decorre da natureza alimentar do benefício, destinado a garantir o mínimo existencial a quem não tem meios de prover a própria subsistência (art. 300 do CPC).` },
    { t: "p", x: "Assim, requer a concessão da tutela de urgência, para que o INSS implante imediatamente o benefício, sob pena de multa diária." },
  ];
  Object.assign(tipos, loasTipos);

  /* ---------------- outros grupos de ação (28/12/2026) ----------------
     Peças que não são de incapacidade: sem perícia médica, sem patologias e com estrutura própria.
     Cada tipo traz grupo, reu, objeto, quadro, fatos, fundamentos e pedidosMerito; a montagem fica em montarOutro(). */
  const comp = v => { const m = String(v || "").match(/^(\d{1,2})\/(\d{4})$/); return m ? `${m[1].padStart(2, "0")}/${m[2]}` : V(v, "MM/AAAA"); };
  const rs = v => num(v) ? `R$ ${moeda(num(v))}` : "R$ [VALOR]";
  const REU_INSS = "em face do **INSTITUTO NACIONAL DO SEGURO SOCIAL – INSS**, pessoa jurídica de direito público, autarquia federal, a ser citada por meio eletrônico, pelos fatos e fundamentos que passa a expor.";
  const REU_UNIAO = "em face da **UNIÃO – FAZENDA NACIONAL**, pessoa jurídica de direito público interno, representada pela Procuradoria-Geral da Fazenda Nacional, a ser citada por meio eletrônico, pelos fatos e fundamentos que passa a expor.";
  const especieTxt = e => ({ "42": "aposentadoria por tempo de contribuição", "41": "aposentadoria por idade", "46": "aposentadoria especial", "32": "aposentadoria por incapacidade permanente", "21": "pensão por morte" })[String(e || "").trim()] || "aposentadoria";
  const nbRev = D => `${V(D.rev.especie, "ESP")}/${V(D.nb, "NB")}`;

  const outros = {
    concomitantes: {
      grupo: "revisao",
      nome: "Revisão – atividades concomitantes",
      descricao: "Soma dos salários de contribuição das atividades exercidas ao mesmo tempo (Tema 1.070 do STJ).",
      reu: REU_INSS,
      titulo: () => "AÇÃO DE REVISÃO DE BENEFÍCIO PREVIDENCIÁRIO",
      objeto: D => `A presente ação tem por objeto a revisão da **${especieTxt(D.rev.especie).replace(/^./, c => c.toUpperCase())} NB ${nbRev(D)}**, com DIB em ${dt(D.rev.dib, "DIB")}, para que o salário de benefício seja calculado com a soma dos salários de contribuição das atividades exercidas de forma concomitante, respeitado o teto, com o pagamento das diferenças vencidas e vincendas.`,
      quadro: D => {
        const cs = (D.rev.comps || []).filter(c => c.comp || c.v1 || c.v2);
        return {
          t: "tbl", head: ["Competência", "Atividade 1", "Atividade 2", "Soma"], w: [2, 3, 3, 3], boldFirst: 1,
          rows: cs.length ? cs.map(c => [comp(c.comp), rs(c.v1), rs(c.v2), (num(c.v1) || num(c.v2)) ? `R$ ${moeda(num(c.v1) + num(c.v2))}` : "R$ [SOMA]"]) : [["[MM/AAAA]", "R$ [VALOR]", "R$ [VALOR]", "R$ [SOMA]"]],
        };
      },
      fatos: D => {
        const r = D.rev, n = (r.comps || []).filter(c => c.comp).length;
        return [
          `A parte Autora recebe ${especieTxt(r.especie)}, NB ${nbRev(D)}, desde ${dt(r.dib, "DIB")}.`,
          `No período básico de cálculo, exerceu atividades concomitantes – ${V(r.ativ1, "ATIVIDADE 1")} e ${V(r.ativ2, "ATIVIDADE 2")} –, contribuindo pelas duas ao mesmo tempo${n ? ` em ${n} ${n === 1 ? "competência" : "competências"}, conforme o quadro acima` : ", conforme o quadro acima"} e o CNIS anexo.`,
          "Contudo, ao calcular o salário de benefício, o INSS não somou os salários de contribuição das duas atividades: aplicou o art. 32, II, da Lei 8.213/91, considerando integralmente apenas a atividade tida como principal e só um percentual da secundária, o que reduziu a renda mensal inicial.",
          "Por isso, busca a revisão do benefício, para que os salários de contribuição concomitantes sejam somados, limitados ao teto, com o pagamento das diferenças.",
        ].join("\n\n");
      },
      fundamentos: D => [
        { t: "h2", x: "SOMA DOS SALÁRIOS DE CONTRIBUIÇÃO – TEMA 1.070 DO STJ" },
        { t: "p", x: "O art. 32 da Lei 8.213/91, em sua redação original, restringia o cálculo do benefício de quem exercia atividades concomitantes. A regra fazia sentido quando o salário de benefício era apurado apenas sobre as últimas 36 contribuições, pois impedia que o segurado elevasse artificialmente seus recolhimentos às vésperas da aposentadoria." },
        { t: "p", x: "Esse fundamento desapareceu com a Lei 9.876/99, que passou a calcular o salário de benefício sobre os maiores salários de contribuição de todo o período contributivo (art. 29 da Lei 8.213/91), e com a extinção da escala de salários-base a partir de 01/04/2003 (arts. 9º e 15 da Lei 10.666/03). Desde então, o contribuinte individual pode recolher sobre qualquer valor até o teto, não havendo razão para limitar apenas o segurado que tem duas atividades, sob pena de ofensa à isonomia e à contrapartida entre custeio e benefício." },
        { t: "p", x: "A questão foi pacificada pelo Superior Tribunal de Justiça no julgamento do Tema 1.070 dos recursos repetitivos, de observância obrigatória (art. 927, III, do CPC):" },
        { t: "cit", x: "\"Após o advento da Lei 9.876/99, e para fins de cálculo do benefício de aposentadoria, no caso do exercício de atividades concomitantes pelo segurado, o salário-de-contribuição deverá ser composto da soma de todas as contribuições previdenciárias por ele vertidas ao sistema, respeitado o teto previdenciário.\" (STJ, Primeira Seção, REsp 1.870.793/RS, REsp 1.870.815/PR e REsp 1.870.891/PR, Rel. Min. Sérgio Kukina, Tema 1.070)" },
        { t: "p", x: "No mesmo sentido, a Lei 13.846/2019 deu nova redação ao art. 32 da Lei 8.213/91, que passou a prever expressamente a soma dos salários de contribuição das atividades concomitantes." },
        { t: "p", x: `Assim, o benefício NB ${nbRev(D)} deve ser revisado, somando-se, em cada competência, os salários de contribuição das atividades concomitantes, limitados ao teto, com o recálculo da renda mensal inicial.` },
        ...(D.op.subsArt32 ? [
          { t: "h2", x: "PEDIDO SUBSIDIÁRIO – CORRETA APLICAÇÃO DO ART. 32" },
          { t: "p", x: "Caso se entenda aplicável o art. 32, II, da Lei 8.213/91, deve ser considerada como principal a atividade que gere o maior proveito econômico ao segurado, pois a lei não determina que seja a de maior tempo. Além disso, o fator previdenciário deve incidir uma única vez, após a soma das parcelas das atividades principal e secundária, calculado sobre o tempo total de contribuição (art. 29, § 7º, da Lei 8.213/91), e não separadamente para cada atividade." },
        ] : []),
      ],
      pedidosMerito: D => {
        const r = [{ k: "e.1)", x: `Revisar o benefício **NB ${nbRev(D)}**, afastando a aplicação do art. 32, II, da Lei 8.213/91, para que o salário de benefício seja calculado com a soma dos salários de contribuição das atividades concomitantes em cada competência, respeitado o teto (Tema 1.070 do STJ), com o recálculo da renda mensal inicial;` }];
        if (D.op.subsArt32) r.push({ k: "e.2)", x: "Subsidiariamente, considerar como principal a atividade de maior proveito econômico e aplicar o fator previdenciário uma única vez, após a soma das parcelas, sobre o tempo total de contribuição;" });
        r.push({ k: `e.${r.length + 1})`, x: `Pagar as diferenças vencidas desde a DIB e as vincendas, observada a prescrição quinquenal (Súmula 85 do STJ), ${ENCARGOS};` });
        return r;
      },
      extras: D => [
        ...(D.op.pensoes ? ["Que os efeitos da revisão sejam estendidos a eventual pensão por morte derivada do benefício da parte Autora;"] : []),
        ...(D.op.reducao ? ["Caso se apure que a revisão reduz a renda mensal do benefício, que a revisão não seja implantada, extinguindo-se o feito sem resolução do mérito, para que a parte Autora não sofra prejuízo;"] : []),
      ],
      provas: "Por se tratar de matéria exclusivamente de direito, o julgamento antecipado do mérito (art. 355, I, do CPC) e a intimação do INSS para que junte aos autos o processo administrativo de concessão, com a memória de cálculo da renda mensal inicial, e o CNIS da parte Autora;",
    },

    sal_maternidade: {
      grupo: "tributario",
      nome: "Restituição – INSS sobre salário-maternidade",
      descricao: "Contra a União: inexigibilidade da contribuição da segurada sobre o salário-maternidade e devolução do que foi descontado.",
      reu: REU_UNIAO,
      titulo: () => "AÇÃO DECLARATÓRIA DE INEXIGIBILIDADE DE CONTRIBUIÇÃO PREVIDENCIÁRIA C/C REPETIÇÃO DE INDÉBITO",
      objeto: D => `A presente ação tem por objeto a declaração de inexigibilidade da contribuição previdenciária a cargo da segurada incidente sobre o **salário-maternidade** recebido de ${dt(D.mat.inicio, "INÍCIO")} a ${dt(D.mat.fim, "FIM")}, com a restituição dos valores descontados, ${num(D.mat.valor) ? `que somam ${rs(D.mat.valor)}` : "a serem apurados"}, corrigidos pela taxa SELIC.`,
      quadro: D => ({
        t: "tbl", w: [4, 5], boldFirst: 1, rows: [
          ["CATEGORIA DE SEGURADA", V(D.mat.categoria, "CATEGORIA")],
          ["PERÍODO DO SALÁRIO-MATERNIDADE", `${dt(D.mat.inicio, "INÍCIO")} a ${dt(D.mat.fim, "FIM")}`],
          ["NB (SE PAGO PELO INSS)", D.nb ? D.nb : "Não se aplica (pago pelo empregador)"],
          ["QUEM DESCONTOU A CONTRIBUIÇÃO", V(D.mat.fonte, "EMPREGADOR OU INSS")],
          ["VALOR DESCONTADO", num(D.mat.valor) ? rs(D.mat.valor) : "A apurar (folhas de pagamento anexas)"],
        ],
      }),
      fatos: D => {
        const m = D.mat;
        return [
          `A parte Autora é segurada ${String(V(m.categoria, "CATEGORIA")).toLowerCase()} do Regime Geral de Previdência Social e, em razão do ${V(m.evento, "NASCIMENTO / ADOÇÃO / GUARDA")} de seu filho, recebeu salário-maternidade no período de ${dt(m.inicio, "INÍCIO")} a ${dt(m.fim, "FIM")}.`,
          `Sobre o benefício incidiu a contribuição previdenciária a cargo da segurada, descontada por ${V(m.fonte, "EMPREGADOR OU INSS")}${num(m.valor) ? `, no total de ${rs(m.valor)}` : ""}, conforme as folhas de pagamento anexas, que permitem à Contadoria apurar o valor devido.`,
          "Ocorre que o salário-maternidade não pode compor a base de cálculo da contribuição previdenciária, conforme decidido pelo Supremo Tribunal Federal no Tema 72 da repercussão geral, razão pela qual a parte Autora busca a declaração de inexigibilidade e a restituição do que foi recolhido.",
        ].join("\n\n");
      },
      fundamentos: () => [
        { t: "h2", x: "INEXIGIBILIDADE DA CONTRIBUIÇÃO – TEMA 72 DO STF" },
        { t: "p", x: "O Supremo Tribunal Federal, no RE 576.967/PR (Tema 72 da repercussão geral), declarou incidentalmente a inconstitucionalidade do art. 28, § 2º, e da parte final da alínea \"a\" do § 9º da Lei 8.212/91, dispositivos que incluíam o salário-maternidade no salário de contribuição. A Corte entendeu que o benefício não é contraprestação pelo trabalho e que a sua tributação desestimula a contratação de mulheres, em ofensa à isonomia (arts. 5º, I, e 7º, XX, da CRFB/88):" },
        { t: "cit", x: "\"É inconstitucional a incidência de contribuição previdenciária a cargo do empregador sobre o salário maternidade.\" (STF, Plenário, RE 576.967/PR, Rel. Min. Roberto Barroso, julgado em 04/08/2020)" },
        { t: "p", x: "Afastada a regra que colocava o salário-maternidade no salário de contribuição, também a contribuição a cargo da segurada perdeu a sua base legal, pois ela incide justamente sobre o salário de contribuição (arts. 20 e 28 da Lei 8.212/91). É o entendimento da Turma Recursal de Santa Catarina:" },
        { t: "cit", x: "TRIBUTÁRIO. CONTRIBUIÇÃO PREVIDENCIÁRIA AO RGPS. SALÁRIO-MATERNIDADE. STF - RE 576.967. [...] 2. Com a declaração de inconstitucionalidade do artigo 28, § 2º, e da parte final da alínea \"a\", do §9º, em que se lê \"salvo o salário-maternidade\", da Lei n. 8.212/91 proclamada pelo Supremo Tribunal Federal no RE 576.967, o salário-maternidade deixou de integrar o salário-de-contribuição, razão pela qual também não se pode mais exigir a respectiva contribuição previdenciária da segurada da previdência social. [...] (3ª Turma Recursal de SC, Recurso Cível 5010441-21.2020.4.04.7205, Rel. Juiz Federal Adamastor Nicolau Turnes, julgado em 19/11/2020)" },
        { t: "p", x: "A contribuição da segurada sobre o salário-maternidade é objeto do Tema 1.274 da repercussão geral (RE 1.455.643), originado de acórdão da mesma Turma Recursal de Santa Catarina que reconheceu o direito à restituição." },
        { t: "h2", x: "REPETIÇÃO DO INDÉBITO E PRESCRIÇÃO" },
        { t: "p", x: "O sujeito passivo tem direito à restituição do tributo pago indevidamente, independentemente de prévio protesto (art. 165, I, do CTN), no prazo de 5 (cinco) anos contados do pagamento (art. 168, I, do CTN e art. 3º da LC 118/2005). Os valores devem ser corrigidos exclusivamente pela taxa SELIC desde cada recolhimento (art. 39, § 4º, da Lei 9.250/95)." },
      ],
      pedidosMerito: D => [
        { k: "e.1)", x: `Declarar a inexigibilidade da contribuição previdenciária a cargo da segurada incidente sobre o salário-maternidade recebido de ${dt(D.mat.inicio, "INÍCIO")} a ${dt(D.mat.fim, "FIM")}, inclusive sobre os seus reflexos;` },
        { k: "e.2)", x: "Condenar a União a restituir os valores descontados a esse título, respeitada a prescrição quinquenal, corrigidos pela taxa SELIC desde cada recolhimento;" },
      ],
      extras: () => [],
      provas: "A produção de todas as provas admitidas, em especial a documental, já juntada (folhas de pagamento e comprovantes do benefício);",
    },
    aviso_previo: {
      grupo: "tributario",
      nome: "Restituição – INSS sobre aviso prévio indenizado",
      descricao: "Contra a União: devolução da contribuição do empregado descontada do aviso prévio indenizado na rescisão.",
      reu: REU_UNIAO,
      titulo: () => "AÇÃO DECLARATÓRIA DE INEXIGIBILIDADE DE CONTRIBUIÇÃO PREVIDENCIÁRIA C/C REPETIÇÃO DE INDÉBITO",
      objeto: D => `A presente ação tem por objeto a declaração de inexigibilidade da contribuição previdenciária a cargo do empregado incidente sobre o **aviso prévio indenizado** pago na rescisão do contrato de trabalho em ${dt(D.avi.rescisao, "DATA DA RESCISÃO")}, com a restituição do valor descontado, ${num(D.avi.valor) ? `de ${rs(D.avi.valor)}` : "a ser apurado"}, corrigido pela taxa SELIC.`,
      quadro: D => ({
        t: "tbl", w: [4, 5], boldFirst: 1, rows: [
          ["EMPREGADOR", V(D.avi.empregador, "EMPREGADOR")],
          ["DATA DA RESCISÃO", dt(D.avi.rescisao, "DATA DA RESCISÃO")],
          ["AVISO PRÉVIO INDENIZADO", num(D.avi.valorAviso) ? rs(D.avi.valorAviso) : "[VALOR DO AVISO]"],
          ["CONTRIBUIÇÃO DESCONTADA SOBRE O AVISO", num(D.avi.valor) ? rs(D.avi.valor) : "A apurar (termo de rescisão anexo)"],
        ],
      }),
      fatos: D => {
        const a = D.avi;
        return [
          `A parte Autora foi empregada de ${V(a.empregador, "EMPREGADOR")}, sob o regime da CLT, sujeita à contribuição previdenciária do art. 20 da Lei 8.212/91.`,
          `Dispensada sem justa causa em ${dt(a.rescisao, "DATA DA RESCISÃO")}, recebeu ${num(a.valorAviso) ? `${rs(a.valorAviso)} ` : ""}a título de aviso prévio indenizado. Sobre esse valor, o empregador descontou a contribuição previdenciária a cargo do empregado${num(a.valor) ? `, no montante de ${rs(a.valor)}` : ""}, conforme o termo de rescisão anexo.`,
          "Como o aviso prévio indenizado tem natureza indenizatória, a contribuição não poderia incidir, razão pela qual a parte Autora busca a declaração de inexigibilidade e a restituição do valor descontado.",
        ].join("\n\n");
      },
      fundamentos: () => [
        { t: "h2", x: "NATUREZA INDENIZATÓRIA DO AVISO PRÉVIO INDENIZADO" },
        { t: "p", x: "O salário de contribuição do empregado é a remuneração destinada a retribuir o trabalho (art. 28, I, da Lei 8.212/91). O aviso prévio indenizado não retribui serviço prestado nem tempo à disposição do empregador: compensa o trabalhador pela dispensa sem o cumprimento do aviso (art. 487, § 1º, da CLT). Por isso, não integra a base de cálculo da contribuição." },
        { t: "p", x: "O Superior Tribunal de Justiça firmou a tese em recurso repetitivo:" },
        { t: "cit", x: "\"Não incide contribuição previdenciária a cargo da empresa sobre o valor pago a título de aviso prévio indenizado, por não se tratar de verba salarial.\" (STJ, Primeira Seção, REsp 1.230.957/RS, Rel. Min. Mauro Campbell Marques, Tema 478, julgado em 26/02/2014)" },
        { t: "p", x: "A mesma razão vale para a contribuição do empregado, pois as duas incidem sobre a remuneração pelo trabalho (arts. 22, I, e 28, I, da Lei 8.212/91). Nesse sentido, o TRF4:" },
        { t: "cit", x: "TRIBUTÁRIO. CONTRIBUIÇÃO PREVIDENCIÁRIA. [...] AVISO PRÉVIO INDENIZADO [...] 3. Diante da natureza indenizatória, é indevida a incidência de contribuição previdenciária sobre as verbas pagas a título de aviso prévio indenizado [...]. (TRF4, AC 5016587-62.2012.404.7107, Segunda Turma, Relatora p/ Acórdão Carla Evelise Justino Hendges, juntado aos autos em 27/08/2013)" },
        { t: "h2", x: "REPETIÇÃO DO INDÉBITO E PRESCRIÇÃO" },
        { t: "p", x: "O sujeito passivo tem direito à restituição do tributo pago indevidamente, independentemente de prévio protesto (art. 165, I, do CTN), no prazo de 5 (cinco) anos contados do pagamento (art. 168, I, do CTN e art. 3º da LC 118/2005). O valor deve ser corrigido exclusivamente pela taxa SELIC desde o recolhimento (art. 39, § 4º, da Lei 9.250/95)." },
      ],
      pedidosMerito: D => [
        { k: "e.1)", x: `Declarar a inexigibilidade da contribuição previdenciária a cargo do empregado sobre o aviso prévio indenizado pago na rescisão de ${dt(D.avi.rescisao, "DATA DA RESCISÃO")};` },
        { k: "e.2)", x: "Condenar a União a restituir o valor descontado a esse título, corrigido pela taxa SELIC desde o recolhimento;" },
      ],
      extras: () => [],
      provas: "A produção de todas as provas admitidas, em especial a documental, já juntada (termo de rescisão do contrato de trabalho e contracheques);",
    },
    irrf: {
      grupo: "tributario",
      nome: "Restituição – IR sobre atrasados do INSS",
      descricao: "Contra a União: imposto de renda retido sobre benefício pago de uma vez, calculado mês a mês (Tema 368 do STF) e sem juros de mora (Tema 808).",
      reu: REU_UNIAO,
      titulo: () => "AÇÃO DECLARATÓRIA DE INEXISTÊNCIA DE RELAÇÃO JURÍDICO-TRIBUTÁRIA C/C REPETIÇÃO DE INDÉBITO DE IMPOSTO DE RENDA SOBRE BENEFÍCIO PREVIDENCIÁRIO RECEBIDO ACUMULADAMENTE",
      objeto: D => `A presente ação tem por objeto a restituição do imposto de renda retido sobre os valores atrasados do benefício **NB ${V(D.nb, "NB")}**, pagos de uma só vez em ${dt(D.irr.pagamento, "DATA DO PAGAMENTO")}, para que o imposto seja calculado pelo regime de competência, mês a mês${D.op.jurosMora ? ", e sem incidência sobre os juros de mora" : ""}, com a devolução do que foi retido a maior, corrigido pela taxa SELIC.`,
      quadro: D => ({
        t: "tbl", w: [4, 5], boldFirst: 1, rows: [
          ["BENEFÍCIO", `NB ${V(D.nb, "NB")}`],
          ["ORIGEM DOS ATRASADOS", V(D.irr.origem, "PROCESSO JUDICIAL OU REVISÃO ADMINISTRATIVA")],
          ["PERÍODO A QUE SE REFEREM", `${dt(D.irr.de, "INÍCIO")} a ${dt(D.irr.ate, "FIM")}`],
          ["DATA DO PAGAMENTO", dt(D.irr.pagamento, "DATA DO PAGAMENTO")],
          ["VALOR BRUTO PAGO", rs(D.irr.bruto)],
          ...(D.op.jurosMora ? [["JUROS DE MORA INCLUÍDOS", num(D.irr.juros) ? rs(D.irr.juros) : "A apurar (cálculo da execução anexo)"]] : []),
          ["IMPOSTO DE RENDA RETIDO", rs(D.irr.retido)],
          ["RENDA MENSAL DO BENEFÍCIO", num(D.irr.renda) ? `${rs(D.irr.renda)} (abaixo da faixa tributável, conforme a planilha anexa)` : "[RENDA MENSAL]"],
        ],
      }),
      fatos: D => {
        const i = D.irr;
        return [
          `A parte Autora é titular do benefício previdenciário NB ${V(D.nb, "NB")}. Em razão de ${V(i.origem, "PROCESSO JUDICIAL OU REVISÃO ADMINISTRATIVA")}, recebeu de uma só vez, em ${dt(i.pagamento, "DATA DO PAGAMENTO")}, as parcelas atrasadas de ${dt(i.de, "INÍCIO")} a ${dt(i.ate, "FIM")}, no valor bruto de ${rs(i.bruto)}.`,
          `Sobre esse montante foi retido imposto de renda de ${rs(i.retido)}, calculado sobre o total recebido${D.op.jurosMora ? ", inclusive sobre os juros de mora" : ""}.`,
          "Contudo, se as parcelas tivessem sido pagas na época própria, mês a mês, a renda mensal do benefício estaria isenta ou sujeita a alíquota menor, conforme a planilha anexa. O atraso, imputável exclusivamente ao INSS, não pode agravar a tributação da parte Autora, razão pela qual busca a restituição do imposto retido a maior.",
        ].join("\n\n");
      },
      fundamentos: D => [
        { t: "h2", x: "REGIME DE COMPETÊNCIA – TEMA 368 DO STF" },
        { t: "p", x: "Tributar o total das parcelas atrasadas como se fosse renda de um único mês ofende a isonomia e a capacidade contributiva (arts. 145, § 1º, e 150, II, da CRFB/88): o segurado que recebeu com atraso, por culpa do INSS, pagaria mais imposto do que aquele que recebeu em dia. O Supremo Tribunal Federal fixou a tese em repercussão geral:" },
        { t: "cit", x: "\"O Imposto de Renda incidente sobre verbas recebidas acumuladamente deve observar o regime de competência, aplicável a alíquota correspondente ao valor recebido mês a mês, e não a relativa ao total satisfeito de uma única vez.\" (STF, Plenário, RE 614.406/RS, Tema 368, julgado em 23/10/2014)" },
        { t: "p", x: "No mesmo sentido, o STJ, no REsp 1.118.429/SP (Tema 351 dos repetitivos), decidiu que o imposto sobre benefícios previdenciários pagos acumuladamente deve ser calculado de acordo com as tabelas e alíquotas vigentes nos meses a que se referem os rendimentos. Assim, o imposto deve ser recalculado mês a mês, observadas a faixa de isenção, as alíquotas e as deduções de cada competência." },
        ...(D.op.jurosMora ? [
          { t: "h2", x: "JUROS DE MORA – TEMA 808 DO STF" },
          { t: "p", x: "Os juros de mora pagos sobre os atrasados têm natureza indenizatória: recompõem o prejuízo causado pelo atraso e não representam acréscimo patrimonial. O Supremo Tribunal Federal assim decidiu:" },
          { t: "cit", x: "\"Não incide imposto de renda sobre os juros de mora devidos pelo atraso no pagamento de remuneração por exercício de emprego, cargo ou função.\" (STF, Plenário, RE 855.091/RS, Tema 808, julgado em 15/03/2021)" },
          { t: "p", x: "A mesma razão se aplica aos juros de mora sobre benefício previdenciário pago com atraso, verba que substitui a remuneração do segurado. Por isso, os juros devem ser excluídos da base de cálculo do imposto." },
        ] : []),
        { t: "h2", x: "REPETIÇÃO DO INDÉBITO E PRESCRIÇÃO" },
        { t: "p", x: "O sujeito passivo tem direito à restituição do tributo pago indevidamente, independentemente de prévio protesto (art. 165, I, do CTN), no prazo de 5 (cinco) anos contados da retenção (art. 168, I, do CTN e art. 3º da LC 118/2005). O valor deve ser corrigido exclusivamente pela taxa SELIC desde a retenção (art. 39, § 4º, da Lei 9.250/95), descontado o que já tiver sido restituído na declaração de ajuste anual." },
      ],
      pedidosMerito: D => [
        { k: "e.1)", x: `Declarar que o imposto de renda sobre os atrasados do benefício NB ${V(D.nb, "NB")}, pagos em ${dt(D.irr.pagamento, "DATA DO PAGAMENTO")}, deve ser calculado pelo regime de competência, com as tabelas, alíquotas e deduções vigentes em cada mês a que se referem as parcelas (Tema 368 do STF)${D.op.jurosMora ? ", excluídos da base de cálculo os juros de mora (Tema 808 do STF)" : ""};` },
        { k: "e.2)", x: "Condenar a União a restituir a diferença entre o imposto retido e o devido, corrigida pela taxa SELIC desde a retenção, descontado o que eventualmente tenha sido restituído na declaração de ajuste anual;" },
      ],
      extras: () => [],
      provas: "A produção de todas as provas admitidas, em especial a documental, já juntada (comprovante de pagamento e de retenção, cálculo dos atrasados e planilha da renda mensal), e, se necessário, a remessa à Contadoria para o recálculo mês a mês;",
    },
  };
  Object.assign(tipos, outros);
  const grupo = D => (tipos[D.tipo] || {}).grupo || "incapacidade";

  /* julgados escolhidos na busca de jurisprudência (Tramitação): citação com recuo de 4 cm, fonte 10.
     O texto vem das ementas; marcas que o Word leria como formatação ou como dado faltando são neutralizadas. */
  function limpaCit(t) {
    return String(t || "").replace(/\*\*/g, "*").replace(/_+/g, " ").replace(/\[([^\]\n]*)\]/g, "($1)").replace(/[ \t]+/g, " ").trim();
  }
  function jurisBlocos(D) {
    const js = (D.juris || []).filter(j => String(j.texto || "").trim());
    if (!js.length) return [];
    const B = [{ t: "p", x: js.length > 1 ? "Nesse sentido é a jurisprudência:" : "Nesse sentido já se decidiu:" }];
    js.forEach(j => B.push({ t: "cit", x: limpaCit(j.texto) }));
    return B;
  }

  function montarOutro(D, hoje) {
    const T = tipos[D.tipo], B = [];
    let n = 0; const h = x => { n++; B.push({ t: "h", x: `${n} – ${x}` }); };
    B.push({ t: "end", x: enderecamento(D) }, { t: "blank", n: 8 });
    B.push({ t: "p", x: `${qualificacao(D.c)}, por seu procurador abaixo assinado (endereço eletrônico e profissional constante no rodapé), vem, respeitosamente, à presença de Vossa Excelência, propor a presente` });
    B.push({ t: "title", x: T.titulo(D) });
    B.push({ t: "p", x: T.reu });
    h("OBJETO DA AÇÃO"); B.push({ t: "p", x: T.objeto(D) }, T.quadro(D));
    if (D.op.gratuidade) { h("JUSTIÇA GRATUITA"); B.push(...SEC.gratuidade(D)); }
    h("DOS FATOS");
    String(D.fatos || T.fatos(D)).split(/\n\s*\n/).map(s => s.trim()).filter(Boolean).forEach(x => B.push({ t: "p", x }));
    h("FUNDAMENTOS JURÍDICOS");
    let k = 0; const nh = n;
    T.fundamentos(D).forEach(b => { if (b.t === "h2") { k++; B.push({ t: "h", x: `${nh}.${k} – ${b.x}` }); } else B.push(b); });
    if (jurisBlocos(D).length) { k++; B.push({ t: "h", x: `${nh}.${k} – DA JURISPRUDÊNCIA` }, ...jurisBlocos(D)); }
    if (D.op.tutela && T.grupo === "revisao") {
      h("TUTELA DE URGÊNCIA");
      B.push({ t: "p", x: "A probabilidade do direito está demonstrada pela tese firmada no Tema 1.070 do STJ, de observância obrigatória, e o perigo de dano decorre do caráter alimentar do benefício, pago todos os meses em valor inferior ao devido. Requer, assim, a tutela de urgência (art. 300 do CPC) para a imediata revisão da renda mensal ou, ao menos, a sua concessão na sentença." });
    }
    h("DO PREQUESTIONAMENTO"); B.push(...SEC.prequestionamento(D));
    h("PEDIDOS");
    B.push({ t: "p", x: "Ante todo o exposto, a parte Autora requer:" });
    const L = "abcdefghijklmnopqrstuvwxyz"; let li = 0; const ped = x => B.push({ t: "ped", k: L[li++] + ")", x });
    ped("O recebimento e o deferimento da presente peça inaugural;");
    if (D.op.gratuidade) ped("Os benefícios da Justiça Gratuita, por não poder a parte Autora demandar em juízo sem prejuízo do sustento próprio e de sua família;");
    ped(`A citação ${T.grupo === "tributario" ? "da União" : "da Autarquia Ré"} por meio eletrônico, nos termos do art. 246, caput e § 2º, do CPC;`);
    ped(T.provas);
    const pm = T.pedidosMerito(D), letra = L[li];
    ped(`O julgamento da demanda com **TOTAL PROCEDÊNCIA**, condenando ${T.grupo === "tributario" ? "a União" : "a Autarquia Ré"} a:`);
    pm.forEach(p => B.push({ t: "sub", k: p.k.replace(/^e\./, letra + "."), x: p.x }));
    T.extras(D).forEach(ped);
    if (T.grupo === "revisao") ped("Em cumprimento ao art. 319, inciso VII, do CPC, a parte Autora informa que não tem interesse na audiência de conciliação;");
    if (D.juizo !== "jef") ped("A condenação da parte Ré ao pagamento de custas processuais e honorários advocatícios, nos termos do art. 85, §§ 2º e 3º, do CPC;");
    if (D.op.honContratuais) ped("Com base no art. 22, § 4º, da Lei 8.906/94, que os honorários contratuais (contrato anexo) sejam destacados e expedidos, na RPV ou no precatório, em nome da sociedade **BUSS & HACKBARTH ADVOGADOS ASSOCIADOS**, CNPJ 18.271.295/0001-04, OAB/SC 2081, assim como os eventuais honorários de sucumbência;");
    const intim = ADVS[D.intimAdv] || ADVS["Jorge Buss"];
    ped(`Que todas as publicações, intimações e demais atos de comunicação processual sejam realizados exclusivamente em nome do advogado ${intim.replace(" - OAB/SC ", ", OAB/SC nº ")}, nos termos do art. 272, § 5º, do CPC.`);
    const vc = num(D.valorCausa);
    B.push({ t: "p", x: `Dá-se à presente causa o valor de ${vc ? `R$ ${moeda(vc)} (${extenso(vc)})` : "R$ [VALOR DA CAUSA]"}.` });
    B.push({ t: "c", x: "Nestes termos, pede deferimento." }, { t: "blank", n: 1 });
    B.push({ t: "c", x: `${V(D.local, "CIDADE")}/SC, ${dtExt(D.data || hoje)}.` }, { t: "blank", n: 3 });
    (D.advs && D.advs.length ? D.advs : ["Jorge Buss"]).forEach((a, i) => { if (i) B.push({ t: "blank", n: 3 }); B.push({ t: "c", x: ADVS[a] || a, b: 1 }); });
    return B;
  }

  /* avisos de prazo e cabimento mostrados na tela */
  function avisos(D, hoje) {
    const A = [], g = grupo(D), h = iso(hoje) || new Date().toISOString().slice(0, 10);
    if (g !== "incapacidade" && D.juizo === "estadual") A.push("Esta ação é da Justiça Federal (art. 109, I, da CF). Escolha JEF ou Vara Federal.");
    if (g === "revisao") {
      const d = iso(D.rev && D.rev.dib);
      if (d && d < "1999-11-29") A.push("DIB anterior à Lei 9.876/99: o Tema 1.070 do STJ não alcança este benefício.");
      if (d && addAnos(d, 10) < h) A.push("Mais de 10 anos desde a DIB: confira a decadência (art. 103 da Lei 8.213/91), contada do primeiro dia do mês seguinte ao do primeiro pagamento.");
      if (d && d >= "2019-06-18") A.push("DIB depois da Lei 13.846/2019: a lei já manda somar. Confira na carta de concessão se o INSS realmente deixou de somar.");
    }
    if (D.juizo === "jef" && num(D.valorCausa) > 60 * 1621) A.push("Valor da causa acima de 60 salários mínimos (R$ 97.260,00): no JEF, é preciso renunciar ao excedente ou propor na Vara Federal.");
    if (isLoas(D)) {
      if (D.tipo === "loas_idoso" && idade(D.c.nascimento, D.der) != null && idade(D.c.nascimento, D.der) < 65) A.push("Na DER a parte Autora tinha menos de 65 anos: confira a data pedida.");
      const sm = num(D.rmi);
      if (sm && perCapita(D) > sm / 2) A.push("Renda per capita acima de 1/2 salário mínimo: a chance cai muito. Desde a Lei 15.077/2024 a lei veda deduções não previstas (art. 20, § 3º-A). Foque em gastos com saúde não fornecidos pelo SUS (art. 20-B).");
      if (D.juizo === "estadual") A.push("Competência delegada só vale se a comarca ficar a mais de 70 km de vara federal (art. 109, § 3º, da CF e Lei 13.876/2019).");
    }
    if (D.tipo === "sal_maternidade") {
      const f = iso(D.mat && D.mat.fim);
      if (f && addAnos(f, 5) < h) A.push("Recolhimentos com mais de 5 anos estão prescritos (art. 168, I, do CTN). Só entram os dos últimos 5 anos.");
      A.push("A contribuição da segurada sobre o salário-maternidade está em julgamento no STF (Tema 1.274). Confira o andamento antes de protocolar.");
    }
    if (D.tipo === "aviso_previo") {
      const r = iso(D.avi && D.avi.rescisao);
      if (r && addAnos(r, 5) < h) A.push("Rescisão com mais de 5 anos: o desconto está prescrito (art. 168, I, do CTN).");
      A.push("Não peça o 13º proporcional ao aviso: o STJ decidiu que sobre ele a contribuição incide (Tema 1.170).");
    }
    if (D.tipo === "irrf") {
      const r = iso(D.irr && D.irr.pagamento);
      if (r && addAnos(r, 5) < h) A.push("Retenção com mais de 5 anos: o imposto está prescrito (art. 168, I, do CTN).");
      if (r && r >= "2010-07-28") A.push("Pagamento depois de 2010: confira no informe se a retenção já usou a tabela de rendimentos acumulados (art. 12-A da Lei 7.713/88). Se usou, a ação costuma valer só para os juros de mora.");
    }
    return A;
  }

  /* ---------------- quadros do item 1 ---------------- */
  function quadro(D, kind) {
    if (kind === "loas") return { t: "tbl", w: [4, 5], boldFirst: 1, rows: [
      ["DATA DE NASCIMENTO", `${dt(D.c.nascimento, "NASCIMENTO")}${idade(D.c.nascimento) != null ? ` (${idade(D.c.nascimento)} anos)` : ""}`],
      ["REQUERIMENTO", `NB ${V(D.nb, "NB")}, DER em ${dt(D.der, "DER")}`],
      ["MOTIVO DO INDEFERIMENTO", V(D.motivo, "MOTIVO DO INDEFERIMENTO")],
      ["GRUPO FAMILIAR", `${nFam(D)} pessoa(s), renda per capita de aproximadamente R$ ${moeda(perCapita(D))}`],
    ] };
    if (kind === "acidente") {
      const a = D.acid || {};
      return {
        t: "tbl", w: [4, 5], boldFirst: 1, rows: [
          ["DATA DO ACIDENTE", dt(a.data, "DATA DO ACIDENTE")],
          ["NATUREZA DO ACIDENTE", a.natureza === "trabalho" ? "Acidente de trabalho / doença profissional" : "Acidente de qualquer natureza"],
          ["FOI EMITIDA CAT NA ÉPOCA?", V(a.cat, "SIM/NÃO")],
          ["FUNÇÃO NA ÉPOCA DO ACIDENTE", V(a.funcao || D.ativ, "FUNÇÃO")],
          ["SEQUELAS", V(a.sequelas || patTexto(D), "SEQUELAS")],
          ["RECEBEU BENEFÍCIO?", D.nb || D.dcb ? `Sim – NB ${V(D.nb, "NB")}${D.dib0 ? `, de ${dt(D.dib0)}` : ""} até ${dt(D.dcb, "DCB")}` : "[NB E PERÍODO]"],
          ["PROCESSOS PREVENTOS", "Em atendimento ao art. 129-A, inciso I, alínea \"d\", da Lei 8.213/91, DECLARA inexistir qualquer ação judicial anterior com objeto similar ao presente pedido, razão pela qual não se configura litispendência ou coisa julgada."],
        ],
      };
    }
    const pats = (D.pat || []).filter(p => p.cid || p.nome || p.sint);
    return {
      t: "tbl", head: ["Patologia", "Sintomas e limitações"], w: [3, 6], boldFirst: 1,
      rows: pats.length ? pats.map(p => [`${p.nome || "[PATOLOGIA]"}${p.cid ? ` (CID ${p.cid})` : ""}`, V(p.sint, "SINTOMAS E LIMITAÇÕES")]) : [["[PATOLOGIA (CID)]", "[SINTOMAS E LIMITAÇÕES]"]],
    };
  }

  /* ---------------- fatos (rascunho a partir dos dados) ---------------- */
  function rascunhoFatos(D) {
    if ((tipos[D.tipo] || {}).grupo) return tipos[D.tipo].fatos(D);
    if (isLoas(D)) return fatosLoas(D);
    const c = D.c || {}, id = idade(c.nascimento), P = [];
    const docs = (D.docs || []).filter(d => d.usar !== false && (d.data || d.desc));
    const docsTxt = lista(docs.map(d => `${(d.tipo || "documento médico").toLowerCase()}${d.data ? ` de ${dt(d.data)}` : ""}${d.desc ? ` (${d.desc})` : ""}`), "; ", "; e ");
    if (D.tipo === "aux_acidente") {
      const a = D.acid || {};
      P.push(`A parte Autora${id != null ? `, atualmente com ${id} anos de idade,` : ""} exercia a função de ${V(a.funcao || D.ativ, "FUNÇÃO")} quando, em ${dt(a.data, "DATA DO ACIDENTE")}, sofreu ${a.natureza === "trabalho" ? "acidente de trabalho" : "acidente"}: ${V(a.descricao, "DESCREVA DE FORMA OBJETIVA O ACIDENTE")}.${a.cat === "Sim" ? " Na ocasião, foi emitida a Comunicação de Acidente de Trabalho (CAT)." : ""}`);
      P.push(`Em razão do acidente, esteve em gozo de benefício por incapacidade temporária, sob o NB ${V(D.nb, "NB")}${D.dib0 ? `, de ${dt(D.dib0)}` : ""} até ${dt(D.dcb, "DCB")}, quando o benefício foi cessado sem que o INSS reconhecesse o direito ao auxílio-acidente.`);
      P.push(`Contudo, após a consolidação das lesões, permaneceram sequelas – ${V(a.sequelas || patTexto(D), "SEQUELAS")} – que reduzem a capacidade para o trabalho que habitualmente exercia, obrigando-a a empregar maior esforço no desempenho de suas atividades${docsTxt ? `, conforme ${docsTxt}` : ""}.`);
      P.push("Assim, busca a tutela jurisdicional para obter a concessão do auxílio-acidente, desde o dia seguinte à cessação do benefício por incapacidade temporária, com o pagamento das parcelas devidas.");
      return P.join("\n\n");
    }
    P.push(`No presente caso, a parte Autora${id != null ? `, atualmente com ${id} anos de idade,` : ""} exerce a atividade de ${V(D.ativ, "ATIVIDADE HABITUAL")}${D.ativDetalhe ? `, ${D.ativDetalhe}` : ""}.`);
    const pt = patTexto(D);
    P.push(`É portadora de ${pt || "[PATOLOGIAS E CID]"}${(D.pat || []).some(p => p.sint) ? `, que lhe causam ${lista((D.pat || []).map(p => (p.sint || "").replace(/\.$/, "").toLowerCase()).filter(Boolean), "; ", "; e ")}` : ""}.`);
    if (docsTxt) P.push(`O quadro clínico encontra-se documentado em ${docsTxt}.`);
    if (D.situacao === "cessado") {
      P.push(`Em razão das patologias, esteve em gozo de benefício por incapacidade temporária, sob o NB ${V(D.nb, "NB")}${D.dib0 ? `, desde ${dt(D.dib0)}` : ""}, cessado em ${dt(D.dcb, "DCB")}${D.motivo ? `, sob o fundamento de ${D.motivo.replace(/\.$/, "")}` : ""}${D.dataPericia ? `, após perícia médica realizada em ${dt(D.dataPericia)}` : ""}.`);
    } else if (D.situacao === "indeferido") {
      P.push(`Diante do quadro clínico, requereu administrativamente, em ${dt(D.der, "DER")}, a concessão de benefício por incapacidade, sob o NB ${V(D.nb, "NB")}.`);
      P.push(`Contudo, o pedido foi indeferido pelo INSS, sob o fundamento de ${V(D.motivo && D.motivo.replace(/\.$/, ""), "MOTIVO DO INDEFERIMENTO")}${D.dataPericia ? `, conforme perícia médica realizada em ${dt(D.dataPericia)}` : ""}.`);
    }
    P.push(`Entretanto, a documentação médica demonstra a existência das patologias e de limitações funcionais que repercutem diretamente no desempenho das atividades habituais da parte Autora, ${V(D.limitacaoAtividade, "EXPLIQUE POR QUE NÃO CONSEGUE EXERCER A ATIVIDADE")}.`);
    P.push(D.tipo === "aux_doenca"
      ? `Assim, diante da persistência das patologias e das limitações funcionais, busca a tutela jurisdicional para obter ${D.situacao === "cessado" ? "o restabelecimento" : "a concessão"} do benefício por incapacidade temporária, com o pagamento das parcelas devidas.`
      : `Assim, diante da persistência das patologias, das limitações funcionais e ${D.situacao === "cessado" ? "da cessação" : "do indeferimento"} administrativo, busca a tutela jurisdicional para obter ${D.situacao === "cessado" ? "o restabelecimento" : "a concessão"} do benefício por incapacidade temporária, com posterior conversão em aposentadoria por incapacidade permanente, caso constatada a incapacidade total e definitiva${D.op.subsAcid ? ", ou, subsidiariamente, a concessão de auxílio-acidente, caso reconhecida a redução permanente de sua capacidade laborativa" : ""}, com o pagamento das parcelas devidas.`);
    return P.join("\n\n");
  }

  function fatosLoas(D) {
    const c = D.c || {}, id = idade(c.nascimento), P = [], L = D.loas || {};
    const docs = (D.docs || []).filter(d => d.usar !== false && (d.data || d.desc));
    const docsTxt = lista(docs.map(d => `${(d.tipo || "documento médico").toLowerCase()}${d.data ? ` de ${dt(d.data)}` : ""}${d.desc ? ` (${d.desc})` : ""}`), "; ", "; e ");
    if (D.tipo === "loas_idoso") P.push(`A parte Autora, nascida em ${dt(c.nascimento, "NASCIMENTO")}, tem ${id != null ? id : "[IDADE]"} anos de idade, preenchendo o requisito etário do benefício de prestação continuada à pessoa idosa.`);
    else P.push(`${D.tipo === "loas_menor" ? `A parte Autora, criança${id != null ? ` de ${id} anos de idade` : ""}` : `A parte Autora${id != null ? `, com ${id} anos de idade` : ""}`}, é portadora de ${patTexto(D) || "[PATOLOGIAS E CID]"}${(D.pat || []).some(p => p.sint) ? `, que lhe ${(D.pat || []).filter(p => p.cid || p.nome).length > 1 ? "causam" : "causa"} ${lista((D.pat || []).map(p => (p.sint || "").replace(/\.$/, "").toLowerCase()).filter(Boolean), "; ", "; e ")}` : ""}${docsTxt ? `, conforme ${docsTxt}` : ""}.`);
    P.push(`Em ${dt(D.der, "DER")}, requereu ao INSS o benefício de prestação continuada, sob o NB ${V(D.nb, "NB")}. O grupo familiar declarado é composto por ${nFam(D)} pessoa(s)${famRows(D).length ? `: a parte Autora e ${lista(famRows(D).map(m => `${(m.parentesco || "familiar").toLowerCase()}${m.nome ? ` ${m.nome}` : ""}${num(m.renda) ? `, com renda de ${rs(m.renda)}` : ", sem renda"}`))}` : ""}.`);
    P.push(`O INSS indeferiu o benefício${D.dataPericia ? ` após avaliação realizada em ${dt(D.dataPericia)}` : ""}, sob o fundamento de ${V(D.motivo && D.motivo.replace(/\.$/, ""), "MOTIVO DO INDEFERIMENTO")}.${L.avalMedicaOk && D.tipo !== "loas_idoso" ? " A própria avaliação médica, contudo, reconheceu o impedimento de longo prazo." : ""}`);
    if (L.gastos || L.moradia) P.push(`A renda do grupo familiar é insuficiente diante das despesas essenciais${L.moradia ? `: ${L.moradia.replace(/\.$/, "")}` : ""}${L.gastos ? `${L.moradia ? "; além disso, " : ": "}${L.gastos.replace(/\.$/, "")}` : ""}.`);
    P.push("Assim, busca a tutela jurisdicional para obter a concessão do benefício de prestação continuada desde a DER, com o pagamento das parcelas devidas.");
    return P.join("\n\n");
  }

  /* ---------------- valor da causa (estimativa) ---------------- */
  function estimarValor(D, hoje) {
    if (["sal_maternidade", "aviso_previo", "irrf"].includes(D.tipo)) { const v = num(D.tipo === "irrf" ? D.irr && D.irr.retido : D.tipo === "aviso_previo" ? D.avi && D.avi.valor : D.mat && D.mat.valor); return v ? { tipo: "restituicao", total: v } : null; }
    if (D.tipo === "concomitantes") {
      const dif = num(D.rev && D.rev.dif), ini = iso(D.rev && D.rev.dib); if (!dif || !ini) return null;
      const h = hoje ? new Date(hoje + "T12:00:00") : new Date(), i = new Date(ini + "T12:00:00");
      const meses = Math.max(0, Math.min((h.getFullYear() - i.getFullYear()) * 12 + (h.getMonth() - i.getMonth()), 60));
      return { tipo: "revisao", meses, vencidas: dif * meses, vincendas: dif * 12, dano: 0, total: dif * (meses + 12) };
    }
    const rmi = num(D.rmi); const ini = dib(D);
    if (!rmi || !ini) return null;
    const h = hoje ? new Date(hoje + "T12:00:00") : new Date(), i = new Date(ini + "T12:00:00");
    let meses = (h.getFullYear() - i.getFullYear()) * 12 + (h.getMonth() - i.getMonth()) + (h.getDate() >= i.getDate() ? 1 : 0);
    meses = Math.max(0, Math.min(meses, 60));  // vencidas: até 5 anos (prescrição)
    const vencidas = rmi * meses, vincendas = rmi * 12, dano = D.op.dano ? num(D.op.danoValor) : 0;
    return { meses, vencidas, vincendas, dano, total: vencidas + vincendas + dano };
  }

  /* ---------------- montagem ---------------- */
  function montar(D, hoje) {
    const T = tipos[D.tipo]; if (!T) return [];
    if (T.grupo) return montarOutro(D, hoje);
    const B = [], H = [];  // H: títulos numerados
    let n = 0; const h = x => { n++; B.push({ t: "h", x: `${n} – ${x}` }); };
    B.push({ t: "end", x: enderecamento(D) }, { t: "blank", n: 8 });
    B.push({ t: "p", x: `${qualificacao(D.c)}, por seu procurador abaixo assinado (endereço eletrônico e profissional constante no rodapé), vem, respeitosamente, à presença de Vossa Excelência, propor a presente` });
    B.push({ t: "title", x: T.titulo(D) });
    B.push({ t: "p", x: "em face do **INSTITUTO NACIONAL DO SEGURO SOCIAL – INSS**, pessoa jurídica de direito público, autarquia federal, a ser citada por meio eletrônico, pelos fatos e fundamentos que passa a expor." });
    h("OBJETO DA AÇÃO");
    B.push({ t: "p", x: T.objeto(D) });
    B.push(quadro(D, T.quadro));
    if (D.op.gratuidade) { h("JUSTIÇA GRATUITA"); B.push(...SEC.gratuidade(D)); }
    if (D.tipo === "aux_acidente" && D.op.prescricao) { h("DA FORMA DE APLICAÇÃO DA PRESCRIÇÃO"); B.push(...SEC.prescricao(D)); }
    h("DOS FATOS");
    String(D.fatos || rascunhoFatos(D)).split(/\n\s*\n/).map(s => s.trim()).filter(Boolean).forEach(x => B.push({ t: "p", x }));
    if (D.op.req129 && !isLoas(D)) { h("REQUISITOS DO ART. 129-A DA LEI 8.213/91"); B.push(...SEC.art129A(D)); }
    h("FUNDAMENTOS JURÍDICOS");
    let k = 0; const nh = n;
    T.fundamentos(D).forEach(b => { if (b.t === "h2") { k++; B.push({ t: "h", x: `${nh}.${k} – ${b.x}` }); } else B.push(b); });
    if (jurisBlocos(D).length) { k++; B.push({ t: "h", x: `${nh}.${k} – DA JURISPRUDÊNCIA` }, ...jurisBlocos(D)); }
    if (D.op.tutela) { h("TUTELA DE URGÊNCIA"); B.push(...(isLoas(D) ? SEC.loasTutela(D) : SEC.tutela(D))); }
    if (D.op.dano) { h("DANO MORAL"); B.push(...SEC.dano(D)); }
    h("DO PREQUESTIONAMENTO"); B.push(...SEC.prequestionamento(D));
    h("PEDIDOS");
    B.push({ t: "p", x: "Ante todo o exposto, a parte Autora requer que este Juízo determine:" });
    const L = "abcdefghijklmnopqrstuvwxyz"; let li = 0; const ped = x => B.push({ t: "ped", k: L[li++] + ")", x });
    ped("O recebimento e o deferimento da presente peça inaugural;");
    if (isLoas(D)) ped(D.tipo === "loas_idoso" || (idade(D.c.nascimento) || 0) >= 60 ? "A prioridade na tramitação, por ser a parte Autora pessoa idosa (art. 1.048, I, do CPC e art. 71 da Lei 10.741/2003);" : "A prioridade na tramitação, por ser a parte Autora pessoa com deficiência (art. 9º, VII, da Lei 13.146/2015 e art. 1.048, I, do CPC);");
    if (D.op.gratuidade) ped("Os benefícios da Justiça Gratuita, por não poder a parte Autora demandar em juízo sem prejuízo do sustento próprio e de sua família;");
    if (D.op.tutela) ped("A concessão da tutela de urgência (art. 300 do CPC), determinando ao INSS a implantação imediata do benefício, sob pena de multa diária;");
    if (!T.semPericia) ped(`A designação de exame médico-pericial com ${V(D.perito, "ESPECIALIDADE").toUpperCase()};`);
    if (isLoas(D)) ped("A realização de estudo socioeconômico por assistente social, para verificar as condições de vida do grupo familiar (art. 20, § 6º, da Lei 8.742/93);");
    if (isLoas(D) && D.c.incapaz && D.c.incapaz !== "Não") ped("A intimação do Ministério Público Federal, por envolver interesse de incapaz (art. 178, II, do CPC);");
    const letraMerito = L[li];
    ped(`O julgamento da demanda com **TOTAL PROCEDÊNCIA**, condenando a Autarquia Ré a:`);
    T.pedidosMerito(D).forEach(p => B.push({ t: "sub", k: p.k.replace(/^d\./, letraMerito + "."), x: p.x }));
    if (D.op.dano) ped(`Pagar indenização por danos morais${num(D.op.danoValor) ? ` no montante de R$ ${moeda(num(D.op.danoValor))} (${extenso(num(D.op.danoValor))})` : ", em valor a ser arbitrado por Vossa Excelência"};`);
    if (D.juizo !== "jef") ped("A condenação da parte Ré ao pagamento de custas processuais e honorários advocatícios, estes no montante de 20% sobre o valor da condenação, consoante o art. 85, § 2º, do CPC;");
    ped("A citação da Autarquia Ré por meio eletrônico, nos termos do art. 246, caput e § 2º, do CPC;");
    ped(`Em cumprimento ao art. 319, inciso VII, do CPC, a parte Autora informa que não tem interesse na audiência de conciliação, tendo em vista a necessidade de dilação probatória (${T.semPericia ? "estudo socioeconômico" : "perícia médica judicial"});`);
    ped(`A intimação da Autarquia Ré para que traga aos autos toda a documentação de que dispõe para esclarecimento da causa, em especial o processo administrativo, ${isLoas(D) ? "as avaliações médica e social e os dados do Cadastro Único" : "os laudos das perícias administrativas e o histórico de contribuições da parte Autora"} (arts. 396 e 400 do CPC; art. 11 da Lei 10.259/01);`);
    const intim = ADVS[D.intimAdv] || ADVS["Jorge Buss"];
    ped(`Que todas as publicações, intimações e demais atos de comunicação processual sejam realizados exclusivamente em nome do advogado ${intim.replace(" - OAB/SC ", ", OAB/SC nº ")}, procurador regularmente constituído nos autos, nos termos do art. 272, § 5º, do CPC, com a devida anotação no sistema eletrônico de tramitação processual.`);
    const vc = num(D.valorCausa);
    B.push({ t: "p", x: `Dá-se à presente causa o valor de ${vc ? `R$ ${moeda(vc)} (${extenso(vc)})` : "R$ [VALOR DA CAUSA]"}.` });
    B.push({ t: "c", x: "Nestes termos, pede deferimento." }, { t: "blank", n: 1 });
    B.push({ t: "c", x: `${V(D.local, "CIDADE")}/SC, ${dtExt(D.data || hoje)}.` }, { t: "blank", n: 3 });
    (D.advs && D.advs.length ? D.advs : ["Jorge Buss"]).forEach((a, i) => { if (i) B.push({ t: "blank", n: 3 }); B.push({ t: "c", x: ADVS[a] || a, b: 1 }); });
    return B;
  }

  const ESPECIALIDADES = ["Clínico geral", "Ortopedia", "Medicina do trabalho", "Psiquiatria", "Neurologia", "Cardiologia", "Oftalmologia", "Otorrinolaringologia", "Reumatologia", "Oncologia", "Pneumologia", "Endocrinologia", "Cirurgia vascular", "Fisiatria"];

  G.PetModelos = { jurisBlocos, limpaCit, tipos, grupo, avisos, isLoas, perCapita, montar, rascunhoFatos, estimarValor, dib, ADVS, ESPECIALIDADES, extenso, moeda, num, dt, idade, addDias, qualificacao };
})(typeof window !== "undefined" ? window : globalThis);
