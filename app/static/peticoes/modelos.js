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
      { t: "p", x: `A atuação administrativa do INSS, ao deixar de conceder à parte Autora o benefício previdenciário a que tem direito, submeteu-a a situação de insegurança e vulnerabilidade, privando-a de verba de natureza alimentar${D.tipo === "aux_acidente" ? "" : " justamente no período em que está impossibilitada de trabalhar"} e obrigando-a a recorrer ao Poder Judiciário para ver assegurado direito amparado pela legislação previdenciária.` },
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

  /* ---------------- quadros do item 1 ---------------- */
  function quadro(D, kind) {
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

  /* ---------------- valor da causa (estimativa) ---------------- */
  function estimarValor(D, hoje) {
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
    if (D.op.req129) { h("REQUISITOS DO ART. 129-A DA LEI 8.213/91"); B.push(...SEC.art129A(D)); }
    h("FUNDAMENTOS JURÍDICOS");
    let k = 0; const nh = n;
    T.fundamentos(D).forEach(b => { if (b.t === "h2") { k++; B.push({ t: "h", x: `${nh}.${k} – ${b.x}` }); } else B.push(b); });
    if (D.op.tutela) { h("TUTELA DE URGÊNCIA"); B.push(...SEC.tutela(D)); }
    if (D.op.dano) { h("DANO MORAL"); B.push(...SEC.dano(D)); }
    h("DO PREQUESTIONAMENTO"); B.push(...SEC.prequestionamento(D));
    h("PEDIDOS");
    B.push({ t: "p", x: "Ante todo o exposto, a parte Autora requer que este Juízo determine:" });
    const L = "abcdefghijklmnopqrstuvwxyz"; let li = 0; const ped = x => B.push({ t: "ped", k: L[li++] + ")", x });
    ped("O recebimento e o deferimento da presente peça inaugural;");
    if (D.op.gratuidade) ped("Os benefícios da Justiça Gratuita, por não poder a parte Autora demandar em juízo sem prejuízo do sustento próprio e de sua família;");
    if (D.op.tutela) ped("A concessão da tutela de urgência (art. 300 do CPC), determinando ao INSS a implantação imediata do benefício, sob pena de multa diária;");
    ped(`A designação de exame médico-pericial com ${V(D.perito, "ESPECIALIDADE").toUpperCase()};`);
    ped(`O julgamento da demanda com **TOTAL PROCEDÊNCIA**, condenando a Autarquia Ré a:`);
    T.pedidosMerito(D).forEach(p => B.push({ t: "sub", k: p.k, x: p.x }));
    if (D.op.dano) ped(`Pagar indenização por danos morais${num(D.op.danoValor) ? ` no montante de R$ ${moeda(num(D.op.danoValor))} (${extenso(num(D.op.danoValor))})` : ", em valor a ser arbitrado por Vossa Excelência"};`);
    if (D.juizo !== "jef") ped("A condenação da parte Ré ao pagamento de custas processuais e honorários advocatícios, estes no montante de 20% sobre o valor da condenação, consoante o art. 85, § 2º, do CPC;");
    ped("A citação da Autarquia Ré por meio eletrônico, nos termos do art. 246, caput e § 2º, do CPC;");
    ped("Em cumprimento ao art. 319, inciso VII, do CPC, a parte Autora informa que não tem interesse na audiência de conciliação, tendo em vista a necessidade de dilação probatória (perícia médica judicial);");
    ped("A intimação da Autarquia Ré para que traga aos autos toda a documentação de que dispõe para esclarecimento da causa, em especial o processo administrativo, os laudos das perícias administrativas e o histórico de contribuições da parte Autora (arts. 396 e 400 do CPC; art. 11 da Lei 10.259/01);");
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

  G.PetModelos = { tipos, montar, rascunhoFatos, estimarValor, dib, ADVS, ESPECIALIDADES, extenso, moeda, num, dt, idade, addDias, qualificacao };
})(typeof window !== "undefined" ? window : globalThis);
