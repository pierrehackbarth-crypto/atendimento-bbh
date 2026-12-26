/* THANOS – sininho de avisos. Entra em todas as telas (app/main.py, SCRIPTS_GLOBAIS).
   Mostra quando OUTRA pessoa mexe no que é seu: prazos da sua equipe ou em que você é responsável,
   casos do Meu Painel / Processo Administrativo que estão (ou estavam) com você, pedidos de documento.
   Não conta as mensagens do chat interno (cada um tem seu número). */
(function () {
  "use strict";
  if (window.__thanosSininho) return;
  window.__thanosSininho = true;

  var NOMES = { prazos: "Controle de Prazos", painel: "Meu Painel", administrativo: "Processo Administrativo" };
  var CSRF = "", naoLidos = -1, ultimo = null, aberto = false, itens = [];
  var botao, num, lista, caixa, aviso, tAviso;

  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }

  function pedir(metodo, url, corpo) {
    var op = { method: metodo, credentials: "same-origin", headers: {} };
    if (corpo !== undefined) { op.headers["Content-Type"] = "application/json"; op.body = JSON.stringify(corpo); }
    if (metodo !== "GET") op.headers["X-CSRF-Token"] = CSRF;
    return fetch(url, op).then(function (r) { if (!r.ok) { var e = new Error("HTTP " + r.status); e.status = r.status; throw e; } return r.json(); });
  }

  function quando(iso) {
    var t = new Date(iso), s = (Date.now() - t.getTime()) / 1000;
    if (!(s >= 0)) return "";
    if (s < 60) return "agora";
    if (s < 3600) return "há " + Math.floor(s / 60) + " min";
    if (s < 86400) return "há " + Math.floor(s / 3600) + " h";
    if (s < 172800) return "ontem, " + t.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    return t.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " " + t.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }

  var SINO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';

  function montar() {
    botao = el("button", "snh-botao snh-on");  /* só é montado depois que o servidor respondeu (pessoa logada) */
    botao.type = "button";
    botao.innerHTML = SINO;
    num = el("span", "snh-num"); num.hidden = true;
    botao.appendChild(num);
    botao.setAttribute("aria-haspopup", "true");
    botao.setAttribute("aria-expanded", "false");
    botao.onclick = function (e) { e.stopPropagation(); aberto ? fechar() : abrir(); };

    lista = el("div", "snh-lista"); lista.hidden = true;
    lista.setAttribute("role", "dialog"); lista.setAttribute("aria-label", "Avisos");
    var topo = el("div", "snh-topo");
    topo.appendChild(el("b", null, "Avisos"));
    var bLidas = el("button", null, "Marcar todas como lidas"); bLidas.type = "button";
    bLidas.onclick = function () { pedir("POST", "/api/avisos/lidos", {}).then(carregarLista).catch(function () {}); };
    var bLimpar = el("button", null, "Limpar lidas"); bLimpar.type = "button"; bLimpar.title = "Apaga da lista os avisos já lidos";
    bLimpar.onclick = function () { pedir("POST", "/api/avisos/limpar").then(carregarLista).catch(function () {}); };
    topo.appendChild(bLidas); topo.appendChild(bLimpar);
    caixa = el("div", "snh-itens");
    lista.appendChild(topo); lista.appendChild(caixa);
    lista.onclick = function (e) { e.stopPropagation(); };

    aviso = el("div", "snh-aviso"); aviso.hidden = true; aviso.setAttribute("role", "status");
    aviso.onclick = function () { aviso.hidden = true; abrir(); };

    document.body.appendChild(lista); document.body.appendChild(aviso);
    docar();
    /* as telas redesenham o cabeçalho: se o sininho sair junto, volta para o lugar */
    new MutationObserver(function () { if (!botao.isConnected || (botao.classList.contains("snh-solto") && !document.contains(botao))) docar(); })
      .observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", function () { if (aberto) posicionar(); });
    document.addEventListener("click", function () { if (aberto) fechar(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && aberto) { fechar(); botao.focus(); } });
  }

  /* Encaixa o sininho no fim da barra de botões do cabeçalho da tela (o botão mais à direita no alto da página).
     Se a tela não tiver cabeçalho com botões (a ficha, por exemplo), ele fica solto no canto superior direito. */
  function docar() {
    var melhor = null, dir = -1, w = window.innerWidth;
    var els = document.querySelectorAll("header a, header button, nav a, nav button, a.btn, button.btn, #userBox a, #userBox button, a, button");
    for (var i = 0; i < els.length && i < 400; i++) {
      var e = els[i];
      if (e === botao || lista.contains(e) || e.closest(".snh-lista,.snh-aviso,[role=dialog],dialog,.modal,#modal")) continue;
      var r = e.getBoundingClientRect();
      if (!r.width || !r.height || r.top < 0 || r.bottom > 110 || r.right < w * 0.55) continue;
      var st = getComputedStyle(e);
      if (st.visibility === "hidden" || st.position === "fixed") continue;
      if (r.right > dir) { dir = r.right; melhor = e; }
    }
    if (melhor && melhor.nextSibling === botao) return;  /* já está no lugar */
    if (melhor) {
      if (botao.parentNode) botao.remove();
      var largura = document.documentElement.scrollWidth, altura = melhor.parentNode.getBoundingClientRect().height;
      botao.classList.remove("snh-solto"); botao.classList.add("snh-preso");
      melhor.after(botao);
      /* não cabe (a tela passa a rolar para o lado ou o cabeçalho quebra linha, comum no celular): fica solto no canto */
      if (document.documentElement.scrollWidth > largura || melhor.parentNode.getBoundingClientRect().height > altura + 4) melhor = null;
    }
    if (!melhor) {
      botao.classList.remove("snh-preso"); botao.classList.add("snh-solto");
      if (botao.parentNode !== document.body) document.body.appendChild(botao);
    }
  }

  function posicionar() {
    var r = botao.getBoundingClientRect();
    lista.style.top = Math.max(8, Math.round(r.bottom + 8)) + "px";
    lista.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + "px";
    aviso.style.top = lista.style.top; aviso.style.right = lista.style.right;
  }

  function mostrarNumero(n) {
    num.hidden = !n;
    num.textContent = n > 99 ? "99+" : String(n);
    botao.title = n ? n + (n === 1 ? " aviso novo" : " avisos novos") : "Avisos";
    botao.setAttribute("aria-label", botao.title);
    botao.classList.toggle("snh-tem", n > 0);
  }

  function desenhar() {
    caixa.textContent = "";
    if (!itens.length) { caixa.appendChild(el("div", "snh-vazio", "Nenhum aviso. Quando alguém mexer num prazo da sua equipe ou num caso seu, aparece aqui.")); return; }
    itens.forEach(function (x) {
      var b = el("button", "snh-item" + (x.lido ? "" : " snh-novo")); b.type = "button";
      b.appendChild(el("span", "snh-cor snh-" + (x.mod || "")));
      var t = el("span", "snh-txt");
      t.appendChild(el("p", null, x.txt));
      t.appendChild(el("small", null, (NOMES[x.mod] ? NOMES[x.mod] + " · " : "") + quando(x.t)));
      b.appendChild(t);
      if (x.link) b.title = "Abrir";
      b.onclick = function () {
        var ir = function () { if (x.link && /^\/[a-z]/i.test(x.link)) location.href = x.link; else carregarLista(); };
        if (x.lido) return ir();
        pedir("POST", "/api/avisos/lidos", { ids: [x.id] }).then(ir, ir);
      };
      caixa.appendChild(b);
    });
  }

  function carregarLista() {
    return pedir("GET", "/api/avisos").then(function (d) {
      CSRF = d.csrf || CSRF; itens = d.itens || []; naoLidos = d.naoLidos || 0;
      mostrarNumero(naoLidos); desenhar();
    }).catch(function () {});
  }

  function abrir() {
    aberto = true; posicionar(); lista.hidden = false; aviso.hidden = true; botao.setAttribute("aria-expanded", "true");
    caixa.textContent = ""; caixa.appendChild(el("div", "snh-vazio", "Carregando…"));
    carregarLista();
  }
  function fechar() { aberto = false; lista.hidden = true; botao.setAttribute("aria-expanded", "false"); }

  function avisar(n) {
    if (aberto) return;
    pedir("GET", "/api/avisos").then(function (d) {
      CSRF = d.csrf || CSRF; itens = d.itens || [];
      var x = itens.find(function (i) { return !i.lido; });
      if (!x) return;
      aviso.textContent = (n > 1 ? n + " avisos novos. " : "") + x.txt;
      posicionar(); aviso.hidden = false;
      clearTimeout(tAviso); tAviso = setTimeout(function () { aviso.hidden = true; }, 9000);
    }).catch(function () {});
  }

  function contar() {
    if (document.visibilityState === "hidden") return;
    pedir("GET", "/api/avisos/contagem").then(function (d) {
      if (!botao) montar();
      if (!botao.classList.contains("snh-on")) { botao.classList.add("snh-on"); botao.classList.remove("snh-preso"); }
      if (!botao.classList.contains("snh-preso")) docar();  /* o cabeçalho pode ter aparecido depois */
      var n = d.naoLidos || 0;
      if (ultimo !== null && d.ultimo && d.ultimo !== ultimo && n > 0) avisar(n);
      ultimo = d.ultimo || ""; naoLidos = n; mostrarNumero(n);
      if (aberto) carregarLista();
    }).catch(function (e) {
      if (botao && e.status === 401) { botao.classList.remove("snh-on"); fechar(); aviso.hidden = true; } /* saiu do sistema */
    });
  }

  function iniciar() {
    contar();
    setInterval(contar, 30000);
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") contar(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})();
