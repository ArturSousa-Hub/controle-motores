/* Página do motor: aberta pelo QR Code, sem login.
 * Quem fez a movimentação é identificado pela requisição; data e hora vêm do servidor. */
(function () {
  "use strict";

  var cfg = window.CONFIG;
  var R = window.Regras;
  var api = window.criarAPI(cfg);
  var raiz = document.getElementById("app");
  var dlg = document.getElementById("confirmar");

  var E = { motor: null, historico: [], painel: null, acao: null, enviando: false, recibo: null, erro: null };
  var CH_LOCAIS = "motores_locais_recentes", CH_NOME = "motores_conferente";

  /* ---------------------------------------------------------------- utilidades */
  function h(tag, props) {
    var el = document.createElement(tag), k;
    props = props || {};
    for (k in props) {
      var v = props[k];
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else if (k === "value") el.value = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (var i = 2; i < arguments.length; i++) anexar(el, arguments[i]);
    return el;
  }
  function anexar(el, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { anexar(el, x); }); return; }
    el.appendChild(typeof c === "object" ? c : document.createTextNode(String(c)));
  }

  var ICONES = {
    saida: "M7 17 17 7M9 7h8v8",
    entrada: "M17 7 7 17m8 0H7V9",
    chave: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z",
    lixeira: "M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3",
    check: "M5 12.5 10 17 19 7",
    lista: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
    relogio: "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
    pino: "M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12zm0-9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
    alerta: "M12 9v4m0 4h.01M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
    busca: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zm9 3-4.3-4.3",
    voltar: "M15 18 9 12l6-6",
    doc: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6",
    olho: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
    x: "M6 6l12 12M18 6 6 18"
  };
  function icone(nome, cls) {
    var ns = "http://www.w3.org/2000/svg";
    var s = document.createElementNS(ns, "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
    s.setAttribute("class", "ic" + (cls ? " " + cls : ""));
    var p = document.createElementNS(ns, "path");
    p.setAttribute("d", ICONES[nome] || "");
    s.appendChild(p);
    return s;
  }

  function dataHora(v) {
    if (v == null || v === "") return "";
    var n = Number(v);
    if (!isNaN(n) && /^\d+(\.\d+)?$/.test(String(v))) {               // número de série do Excel
      var d = new Date(Math.round((n - 25569) * 864e5));
      var p = function (x) { return String(x).padStart(2, "0"); };
      return p(d.getUTCDate()) + "/" + p(d.getUTCMonth() + 1) + "/" + d.getUTCFullYear() +
        (n % 1 ? " " + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes()) : "");
    }
    var m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
    if (!m) return String(v);
    return m[3] + "/" + m[2] + "/" + m[1] + (m[4] ? " " + m[4] + ":" + m[5] : "");
  }
  function agora() {
    var d = new Date(), p = function (x) { return String(x).padStart(2, "0"); };
    return p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + d.getFullYear() + " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  function classeStatus(s) {
    return { "DISPONÍVEL": "st-disp", "RETIRADO": "st-ret", "OFICINA": "st-ofi", "SUCATA": "st-suc" }[s] || "st-nd";
  }
  function chip(status) { return h("span", { class: "chip " + classeStatus(status), text: status || "—" }); }
  function tags(m) {
    return String(m.tag || "").split(/[\n;,]+|\s{2,}/).map(R.limpar).filter(function (t) { return t && !/^SEM APLICA/i.test(t); });
  }
  function locaisRecentes() { return api.armazem.ler(CH_LOCAIS, []); }
  function lembrarLocal(l) {
    var a = locaisRecentes().filter(function (x) { return x !== l; });
    a.unshift(l); api.armazem.gravar(CH_LOCAIS, a.slice(0, 8));
  }
  function aviso(tipo, texto, iconeNome) {
    return h("div", { class: "aviso aviso-" + tipo, role: tipo === "erro" ? "alert" : "status" },
      icone(iconeNome || (tipo === "erro" ? "alerta" : "check")), h("div", null, texto));
  }

  /* ----------------------------------------------------------------- carregar */
  function carregar(uid) {
    E.painel = null; E.acao = null; E.recibo = null; E.erro = null;
    raiz.replaceChildren(h("div", { class: "carregando" }, h("span", { class: "spin" }), "Carregando motor…"));
    if (!uid) { E.motor = null; E.historico = []; render(); return; }
    api.carregar(uid).then(function (r) {
      E.motor = r.motor; E.historico = r.historico || []; E.uidPedido = uid; E.aviso = r.aviso || "";
      render();
    }, function (e) {
      raiz.replaceChildren(aviso("erro", "Não foi possível carregar os dados: " + e.message));
    });
  }

  function render() {
    var y = window.scrollY;
    raiz.replaceChildren();
    if (api.modo === "teste") raiz.appendChild(barraTeste());
    if (!E.motor) { raiz.appendChild(telaNaoEncontrado()); return; }
    if (E.recibo) { raiz.appendChild(telaRecibo()); window.scrollTo(0, 0); return; }
    raiz.appendChild(cabecalho());
    var corpo = h("main", { class: "corpo" });
    if (E.aviso) corpo.appendChild(aviso("info", E.aviso, "alerta"));
    corpo.appendChild(cardSituacao());
    if (E.painel === "mov") corpo.appendChild(formMovimento());
    else if (E.painel === "conf") corpo.appendChild(formConferencia());
    else { corpo.appendChild(blocoAcoes()); corpo.appendChild(blocoConferencia()); }
    corpo.appendChild(cardIdentificacao());
    corpo.appendChild(cardHistorico());
    corpo.appendChild(cardFicha());
    var f = cardFotos(); if (f) corpo.appendChild(f);
    corpo.appendChild(rodape());
    raiz.appendChild(corpo);
    if (!E.painel) window.scrollTo(0, y);
  }

  /* ------------------------------------------------------------------ telas */
  function cabecalho() {
    var m = E.motor;
    var desc = [m.fabricante || m.modelo, m.carcaca, m.pot_cv ? m.pot_cv + " CV" : "", m.rpm ? m.rpm + " rpm" : ""]
      .filter(Boolean).join(" · ");
    return h("header", { class: "topo" },
      h("div", { class: "topo-linha" },
        h("span", { class: "marca", text: "Motores sobressalentes · " + cfg.localGalpao }),
        api.modo === "teste" ? h("span", { class: "selo-teste", text: "TESTE" }) : null),
      h("div", { class: "topo-uid" },
        h("h1", { text: m.uid }),
        chip(m.status)),
      h("div", { class: "topo-desc", text: desc || "Sem dados técnicos" }));
  }

  function cardSituacao() {
    var m = E.motor;
    var ult = m.ult_acao && m.ult_acao !== "CADASTRO"
      ? [m.ult_acao, dataHora(m.ult_mov), m.ult_requisicao ? "Req. " + m.ult_requisicao : ""].filter(Boolean).join(" · ")
      : "Nenhuma movimentação registrada";
    return h("section", { class: "card situacao" },
      h("div", { class: "kv" }, icone("pino"), h("div", null, h("small", { text: "Local atual" }), h("strong", { text: m.local || "—" }))),
      h("div", { class: "kv" }, icone("relogio"), h("div", null, h("small", { text: "Última movimentação" }), h("span", { text: ult }))));
  }

  function blocoAcoes() {
    var m = E.motor, perm = R.acoesPermitidas(m.status);
    var sec = h("section", { class: "card" }, h("h2", { text: "Registrar movimentação" }));
    if (!perm.length) {
      sec.appendChild(aviso("info", "Motor baixado como sucata. Não há movimentações possíveis.", "alerta"));
      return sec;
    }
    sec.appendChild(h("div", { class: "acoes" }, perm.map(function (a) {
      var d = R.ACOES[a];
      return h("button", { type: "button", class: "acao acao-" + d.icone + (d.definitiva ? " acao-perigo" : ""),
        onclick: function () { E.painel = "mov"; E.acao = a; E.erro = null; render(); window.scrollTo(0, 0); } },
        icone(d.icone), h("span", { class: "acao-txt" }, h("strong", { text: d.rotulo }), h("small", { text: d.desc })));
    })));
    return sec;
  }

  function blocoConferencia() {
    var m = E.motor;
    if (m.conferido && m.conferido !== "PENDENTE") {
      return h("section", { class: "card conf-feita" },
        icone("check"),
        h("div", null,
          h("strong", { text: "Conferência de campo: " + m.conferido }),
          h("small", { text: [dataHora(m.data_conf), m.conferido_por].filter(Boolean).join(" · ") }),
          h("button", { type: "button", class: "link", text: "Conferir de novo",
            onclick: function () { E.painel = "conf"; render(); window.scrollTo(0, 0); } })));
    }
    return h("section", { class: "card conf-pendente" },
      h("div", { class: "conf-cab" }, icone("lista"),
        h("div", null, h("strong", { text: "Conferência de campo pendente" }),
          h("small", { text: "Confira etiqueta, plaqueta e placa com os dados abaixo." }))),
      h("button", { type: "button", class: "btn btn-sec", text: "Fazer conferência",
        onclick: function () { E.painel = "conf"; render(); window.scrollTo(0, 0); } }));
  }

  /* --------------------------------------------------------- formulário de ação */
  function campo(id, rotulo, ctrl, dica, erro, obrig) {
    return h("div", { class: "campo" + (erro ? " com-erro" : "") },
      h("label", { for: id }, rotulo, obrig ? h("span", { class: "obr", text: " *" }) : null),
      ctrl,
      erro ? h("div", { class: "msg-erro", id: id + "-erro", role: "alert", text: erro }) : (dica ? h("div", { class: "dica", text: dica }) : null));
  }

  function formMovimento() {
    var m = E.motor, a = E.acao, d = R.ACOES[a];
    var rasc = E.rascunho || {};
    var erros = (E.validacao && E.validacao.erros) || {};

    var sug = [];
    if (a === "DEVOLUÇÃO") sug.push(cfg.localGalpao);
    if (a === "RETIRADA") sug = sug.concat(tags(m));
    sug = sug.concat(locaisRecentes()).filter(function (x, i, arr) { return x && arr.indexOf(x) === i; });

    var inReq = h("input", { id: "f-req", name: "requisicao", autocomplete: "off", autocapitalize: "characters",
      spellcheck: "false", maxlength: "30", placeholder: cfg.reqExemplo, value: rasc.requisicao || "",
      "aria-invalid": erros.requisicao ? "true" : null, "aria-describedby": erros.requisicao ? "f-req-erro" : null,
      oninput: function (ev) { var p = ev.target.selectionStart; ev.target.value = ev.target.value.toUpperCase(); ev.target.setSelectionRange(p, p); } });
    var inLoc = h("input", { id: "f-loc", name: "localizacao", autocomplete: "off", autocapitalize: "characters",
      maxlength: "60", list: "f-loc-sug", placeholder: d.dicaLocal,
      value: rasc.localizacao != null ? rasc.localizacao : (a === "DEVOLUÇÃO" ? cfg.localGalpao : ""),
      "aria-invalid": erros.localizacao ? "true" : null });
    var inObs = h("textarea", { id: "f-obs", name: "observacao", rows: "3", maxlength: "500",
      placeholder: "Opcional: estado do motor, motivo, quem recebeu…", value: rasc.observacao || "" });
    var cont = h("span", { class: "contador", text: (rasc.observacao || "").length + "/500" });
    inObs.addEventListener("input", function () { cont.textContent = inObs.value.length + "/500"; });

    var chipsLoc = sug.length ? h("div", { class: "sugestoes" }, sug.slice(0, 6).map(function (s) {
      return h("button", { type: "button", class: "sug", text: s, onclick: function () { inLoc.value = s; inLoc.focus(); } });
    })) : null;

    var form = h("form", { class: "card form", novalidate: true, onsubmit: function (ev) {
      ev.preventDefault();
      var dados = { acao: a, requisicao: inReq.value, localizacao: inLoc.value, observacao: inObs.value };
      E.rascunho = dados;
      E.validacao = R.validar(dados, m, cfg);
      if (!E.validacao.ok) { render(); var p = raiz.querySelector(".com-erro input, .com-erro textarea"); if (p) p.focus(); return; }
      confirmar(R.montarEnvio(m.uid, dados));
    } },
      h("div", { class: "form-cab" },
        h("button", { type: "button", class: "voltar", "aria-label": "Voltar", onclick: fecharPainel }, icone("voltar")),
        h("div", null, h("small", { text: "Registrar" }), h("h2", { text: d.rotulo })),
        h("span", { class: "transicao" }, chip(m.status), "→", chip(d.novo))),
      d.definitiva ? aviso("erro", "Sucata é uma baixa definitiva: depois dela o motor não pode mais ser movimentado.", "alerta") : null,
      erros.acao || erros.geral ? aviso("erro", erros.acao || erros.geral) : null,
      campo("f-req", "Nº da requisição", inReq, "Identifica quem retirou ou movimentou.", erros.requisicao, true),
      campo("f-loc", d.rotuloLocal, h("div", null, inLoc, chipsLoc), null, erros.localizacao, true),
      campo("f-obs", "Observação", h("div", { class: "obs" }, inObs, cont), null, erros.observacao, false),
      h("datalist", { id: "f-loc-sug" }, sug.map(function (s) { return h("option", { value: s }); })),
      h("p", { class: "carimbo" }, icone("relogio"),
        "Data e hora são gravadas automaticamente no envio (agora: " + agora() + ")."),
      h("div", { class: "botoes" },
        h("button", { type: "button", class: "btn btn-ghost", text: "Cancelar", onclick: fecharPainel }),
        h("button", { type: "submit", class: "btn btn-prim" + (d.definitiva ? " btn-perigo" : ""), text: "Revisar e enviar" })));
    setTimeout(function () { if (!inReq.value) inReq.focus(); }, 0);
    return form;
  }

  function formConferencia() {
    var m = E.motor;
    var rasc = E.rascunhoConf || { situacao: "CONFERE" };
    var erros = (E.validacao && E.validacao.erros) || {};
    var opcoes = [
      ["CONFERE", "Confere", "Dados batem com o motor"],
      ["CORRIGIR", "Corrigir", "Algum dado está diferente"],
      ["NÃO LOCALIZADO", "Não localizado", "Motor não encontrado"]
    ];
    var correcoes = {};
    var inNome = h("input", { id: "c-nome", autocomplete: "name", maxlength: "60",
      value: rasc.conferido_por != null ? rasc.conferido_por : api.armazem.ler(CH_NOME, ""),
      placeholder: "Matrícula ou iniciais", "aria-invalid": erros.conferido_por ? "true" : null });
    var inObs = h("textarea", { id: "c-obs", rows: "2", maxlength: "300", placeholder: "Opcional", value: rasc.obs || "" });

    var grupo = h("div", { class: "segmentado", role: "radiogroup", "aria-label": "Resultado da conferência" },
      opcoes.map(function (o) {
        return h("label", { class: "seg" + (rasc.situacao === o[0] ? " on" : "") },
          h("input", { type: "radio", name: "c-sit", value: o[0], checked: rasc.situacao === o[0],
            onchange: function () { E.rascunhoConf = lerConf(); E.rascunhoConf.situacao = o[0]; render(); } }),
          h("strong", { text: o[1] }), h("small", { text: o[2] }));
      }));

    var blocoCorr = null;
    if (rasc.situacao === "CORRIGIR") {
      blocoCorr = h("div", { class: "correcoes" },
        h("p", { class: "dica", text: "Preencha só o que estiver diferente. A correção vai para a equipe de planejamento; a base não é alterada direto." }),
        [["jde", "JDE (etiqueta)", m.jde], ["matricula", "Matrícula (plaqueta)", m.matricula || m.matricula_foto],
         ["serie", "Nº de série (placa)", m.serie], ["tag", "TAG da posição", tags(m).join(", ")]].map(function (c) {
          var inp = h("input", { id: "c-" + c[0], autocapitalize: "characters", maxlength: "40",
            placeholder: c[2] ? "Atual: " + c[2] : "Sem valor na base", value: (rasc.corr && rasc.corr[c[0]]) || "" });
          correcoes[c[0]] = inp;
          return campo("c-" + c[0], c[1], inp, null, null, false);
        }));
    }

    function lerConf() {
      var sel = raiz.querySelector('input[name="c-sit"]:checked');
      var corr = {};
      Object.keys(correcoes).forEach(function (k) { corr[k] = R.limpar(correcoes[k].value).toUpperCase(); });
      return { situacao: sel ? sel.value : rasc.situacao, conferido_por: inNome.value, obs: inObs.value, corr: corr };
    }

    return h("form", { class: "card form", novalidate: true, onsubmit: function (ev) {
      ev.preventDefault();
      var c = lerConf();
      E.rascunhoConf = c;
      var partes = [];
      var nomes = { jde: "JDE", matricula: "MATRÍCULA", serie: "SÉRIE", tag: "TAG" };
      if (c.situacao === "CORRIGIR") Object.keys(c.corr).forEach(function (k) { if (c.corr[k]) partes.push(nomes[k] + ": " + c.corr[k]); });
      var obs = (partes.length ? "CORRIGIR → " + partes.join("; ") : "") + (R.limpar(c.obs) ? (partes.length ? " | " : "") + R.limpar(c.obs) : "");
      var dados = { acao: "CONFERÊNCIA", situacao: c.situacao === "NÃO LOCALIZADO" ? "NÃO LOCALIZADO" : "CONFERIDO",
        conferido_por: c.conferido_por, observacao: obs, requisicao: "", localizacao: m.local || "" };
      E.validacao = R.validar(dados, m, cfg);
      if (c.situacao === "CORRIGIR" && !partes.length) E.validacao = { ok: false, erros: { geral: "Informe pelo menos um dado a corrigir, ou escolha “Confere”." } };
      if (!E.validacao.ok) { render(); return; }
      api.armazem.gravar(CH_NOME, R.limpar(c.conferido_por));
      confirmar(R.montarEnvio(m.uid, dados));
    } },
      h("div", { class: "form-cab" },
        h("button", { type: "button", class: "voltar", "aria-label": "Voltar", onclick: fecharPainel }, icone("voltar")),
        h("div", null, h("small", { text: "Registrar" }), h("h2", { text: "Conferência de campo" }))),
      erros.geral ? aviso("erro", erros.geral) : null,
      resumoIdent(),
      grupo,
      blocoCorr,
      campo("c-nome", "Conferido por", inNome, "O repositório é público: prefira matrícula ou iniciais. Fica salvo neste celular.", erros.conferido_por, true),
      campo("c-obs", "Observação", inObs, null, erros.observacao, false),
      h("p", { class: "carimbo" }, icone("relogio"), "Data e hora são gravadas automaticamente no envio."),
      h("div", { class: "botoes" },
        h("button", { type: "button", class: "btn btn-ghost", text: "Cancelar", onclick: fecharPainel }),
        h("button", { type: "submit", class: "btn btn-prim", text: "Revisar e enviar" })));
  }

  function fecharPainel() { E.painel = null; E.acao = null; E.validacao = null; E.rascunho = null; E.rascunhoConf = null; render(); }

  /* ------------------------------------------------------ confirmação e envio */
  function confirmar(envio) {
    var conf = envio.acao === "CONFERÊNCIA";
    var linhas = conf
      ? [["Motor", envio.uid], ["Resultado", envio.situacao], ["Conferido por", envio.conferido_por], ["Observação", envio.observacao || "—"]]
      : [["Motor", envio.uid], ["Ação", R.ACOES[envio.acao].rotulo], ["Requisição", envio.requisicao],
         ["Localização", envio.localizacao], ["Observação", envio.observacao || "—"],
         ["Status", E.motor.status + " → " + R.statusNovo(envio.acao, E.motor.status)]];
    var msg = h("div", { class: "dlg-msg", "aria-live": "polite" });
    var btnOk = h("button", { type: "button", class: "btn btn-prim" + (envio.acao === "SUCATA" ? " btn-perigo" : ""), text: "Confirmar registro" });
    var btnVolta = h("button", { type: "button", class: "btn btn-ghost", text: "Corrigir" });

    btnVolta.addEventListener("click", function () { if (!E.enviando) fecharDlg(); });
    btnOk.addEventListener("click", function () {
      if (E.enviando) return;                       // evita envio duplicado
      E.enviando = true;
      btnOk.disabled = true; btnVolta.disabled = true;
      btnOk.replaceChildren(h("span", { class: "spin spin-claro" }), "Enviando…");
      msg.replaceChildren();
      api.registrar(envio).then(function (r) {
        E.enviando = false;
        aplicarResultado(envio, r);
        fecharDlg();
        render();
      }, function (e) {
        E.enviando = false;
        btnOk.disabled = false; btnVolta.disabled = false;
        btnOk.textContent = "Tentar de novo";
        msg.replaceChildren(aviso("erro", e.rede
          ? e.message + " Verifique o sinal. Se a mensagem apareceu depois de enviar, atualize a página e confira o histórico antes de repetir."
          : "Registro recusado: " + e.message));
      });
    });

    dlg.replaceChildren(
      h("div", { class: "dlg-corpo" },
        h("h2", { id: "dlg-titulo", text: conf ? "Confirmar conferência" : "Confirmar " + R.ACOES[envio.acao].rotulo.toLowerCase() }),
        h("dl", { class: "resumo" }, linhas.map(function (l) { return [h("dt", { text: l[0] }), h("dd", { text: l[1] })]; })),
        h("p", { class: "carimbo" }, icone("relogio"), "Data e hora: registradas pelo servidor."),
        msg,
        h("div", { class: "botoes" }, btnVolta, btnOk)));
    if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", "");
    btnOk.focus();
  }
  function fecharDlg() { if (typeof dlg.close === "function" && dlg.open) dlg.close(); else dlg.removeAttribute("open"); }
  dlg.addEventListener("cancel", function (ev) { if (E.enviando) ev.preventDefault(); });

  function aplicarResultado(envio, r) {
    var m = E.motor, conf = envio.acao === "CONFERÊNCIA";
    var mov = { id_mov: r.id_mov, data_hora: r.data_hora, acao: envio.acao, requisicao: envio.requisicao,
      localizacao: envio.localizacao, status_anterior: m.status, status_novo: r.status_novo || m.status,
      observacao: envio.observacao, conferido_por: envio.conferido_por };
    if (conf) {
      m.conferido = envio.situacao; m.data_conf = r.data_hora; m.conferido_por = envio.conferido_por; m.obs_campo = envio.observacao;
    } else {
      m.status = r.status_novo || m.status; m.local = r.local_atual || envio.localizacao;
      m.ult_acao = envio.acao; m.ult_requisicao = envio.requisicao; m.ult_mov = r.data_hora;
      lembrarLocal(envio.localizacao);
    }
    E.historico = [mov].concat(E.historico).slice(0, 10);
    E.recibo = { envio: envio, r: r, mov: mov };
    E.painel = null; E.acao = null; E.rascunho = null; E.rascunhoConf = null; E.validacao = null;
  }

  function telaRecibo() {
    var rc = E.recibo, conf = rc.envio.acao === "CONFERÊNCIA";
    var titulo = conf ? "Conferência registrada" : R.ACOES[rc.envio.acao].rotulo + " registrada";
    var linhas = [["Motor", E.motor.uid], ["Registro", rc.r.id_mov], ["Data e hora", dataHora(rc.r.data_hora)]];
    if (conf) linhas.push(["Resultado", rc.envio.situacao], ["Conferido por", rc.envio.conferido_por]);
    else linhas.push(["Requisição", rc.envio.requisicao], ["Localização", rc.envio.localizacao]);
    if (rc.envio.observacao) linhas.push(["Observação", rc.envio.observacao]);
    return h("main", { class: "recibo" },
      h("div", { class: "recibo-ok" }, icone("check")),
      h("h1", { text: titulo }),
      conf ? null : h("p", { class: "recibo-st" }, "Novo status ", chip(E.motor.status)),
      h("dl", { class: "resumo card" }, linhas.map(function (l) { return [h("dt", { text: l[0] }), h("dd", { text: l[1] })]; })),
      h("p", { class: "dica centro", text: "Pronto. Você já pode fechar esta página." }),
      h("button", { type: "button", class: "btn btn-sec largo", text: "Voltar ao motor",
        onclick: function () { E.recibo = null; render(); window.scrollTo(0, 0); } }));
  }

  /* ---------------------------------------------------------- dados do motor */
  function valorComFoto(base, foto) {
    base = R.limpar(base); foto = R.limpar(foto);
    if (!base && foto) return h("span", null, foto, h("em", { class: "marca-foto", text: "lido na foto" }));
    if (base && foto && base.replace(/^0+/, "") !== foto.replace(/^0+/, "") && base.replace(/_.*$/, "") !== foto)
      return h("span", { class: "diverge" }, base, h("em", { class: "marca-foto", text: "foto: " + foto }));
    return base || "—";
  }
  function resumoIdent() {
    var m = E.motor;
    return h("dl", { class: "ident" },
      h("dt", { text: "JDE" }), h("dd", null, valorComFoto(m.jde, m.jde_foto)),
      h("dt", { text: "Matrícula" }), h("dd", null, valorComFoto(m.matricula, m.matricula_foto)),
      h("dt", { text: "Nº série" }), h("dd", null, valorComFoto(m.serie, m.serie_foto)),
      h("dt", { text: "TAG" }), h("dd", { text: tags(m).join(", ") || "—" }));
  }
  function cardIdentificacao() {
    var m = E.motor;
    return h("section", { class: "card" },
      h("h2", { text: "Identificação" }),
      resumoIdent(),
      m.pendencia ? h("details", { class: "pend" },
        h("summary", null, icone("alerta"), "Pendência de cadastro"),
        h("p", { text: m.pendencia })) : null,
      m.obs_campo ? h("p", { class: "obs-campo" }, h("strong", { text: "Obs. de campo: " }), m.obs_campo) : null);
  }

  function cardHistorico() {
    var lista = E.historico || [];
    return h("section", { class: "card" },
      h("h2", null, "Histórico", h("span", { class: "cont", text: lista.length ? "últimos " + lista.length : "" })),
      lista.length ? h("ol", { class: "linha-tempo" }, lista.map(function (x) {
        var conf = x.acao === "CONFERÊNCIA";
        return h("li", { class: conf ? "lt-conf" : "lt-" + classeStatus(x.status_novo) },
          h("div", { class: "lt-cab" }, h("strong", { text: conf ? "Conferência" : (R.ACOES[x.acao] ? R.ACOES[x.acao].rotulo : x.acao) }),
            h("time", { text: dataHora(x.data_hora) })),
          h("div", { class: "lt-det", text: (conf
            ? [x.conferido_por]
            : ["Req. " + (x.requisicao || "—"), x.localizacao]).filter(Boolean).join(" · ") }),
          x.observacao ? h("div", { class: "lt-obs", text: x.observacao }) : null);
      })) : h("p", { class: "vazio", text: "Sem movimentações registradas." }));
  }

  function cardFicha() {
    var m = E.motor;
    var itens = [["Fabricante", m.fabricante], ["Modelo", m.modelo], ["Carcaça", m.carcaca], ["Potência", m.pot_cv && m.pot_cv + " CV"],
      ["Tensão", m.tensao && m.tensao + " V"], ["Corrente", m.corrente && m.corrente + " A"], ["Rotação", m.rpm && m.rpm + " rpm"],
      ["Polos", m.polos], ["Grau de proteção", m.ip], ["Fator de serviço", m.fs], ["Isolação", m.isolacao],
      ["Rolamento dianteiro", m.rol_dnt], ["Rolamento traseiro", m.rol_trs], ["Forma construtiva", m.forma],
      ["Fabricação", dataHora(m.data_fab)], ["Acessório", m.acessorio], ["Condição", m.condicao]]
      .filter(function (x) { return x[1]; });
    return h("details", { class: "card ficha" },
      h("summary", null, icone("doc"), "Ficha técnica", h("span", { class: "cont", text: itens.length + " itens" })),
      h("dl", { class: "grade" }, itens.map(function (x) { return [h("dt", { text: x[0] }), h("dd", { text: x[1] })]; })));
  }

  function cardFotos() {
    var m = E.motor;
    if (!cfg.fotosBase || !m.fotos || !m.fotos.length) return null;
    return h("details", { class: "card" },
      h("summary", null, icone("olho"), "Fotos do levantamento", h("span", { class: "cont", text: m.fotos.length })),
      h("div", { class: "fotos" }, m.fotos.map(function (f) {
        var src = cfg.fotosBase + encodeURIComponent(m.uid) + "/" + encodeURIComponent(f);
        return h("a", { href: src, target: "_blank", rel: "noopener" },
          h("img", { src: src, alt: "Foto " + f, loading: "lazy", onerror: function (ev) { ev.target.parentNode.remove(); } }));
      })));
  }

  function formBusca() {
    var inp = h("input", { id: "b-uid", placeholder: "MTR-0000", autocapitalize: "characters", maxlength: "8",
      inputmode: "text", autocomplete: "off", "aria-label": "UID do motor" });
    var msg = h("div", { class: "msg-erro" });
    return h("form", { class: "busca", onsubmit: function (ev) {
      ev.preventDefault();
      var v = inp.value.trim().toUpperCase();
      if (/^\d{1,4}$/.test(v)) v = "MTR-" + v.padStart(4, "0");
      if (!/^MTR-\d{4}$/.test(v)) { msg.textContent = "Use o formato MTR-0000 (ou só o número)."; return; }
      api.navegar(v);
    } }, h("div", { class: "busca-linha" }, inp, h("button", { class: "btn btn-sec", type: "submit", "aria-label": "Abrir motor" }, icone("busca"))), msg);
  }

  function rodape() {
    return h("footer", { class: "rodape" },
      h("label", { for: "b-uid", text: "Abrir outro motor" }), formBusca(),
      h("nav", { class: "links" },
        h("a", { href: "dados/motores_excel.csv", download: "motores.csv", text: "Planilha de motores" }),
        h("a", { href: "dados/historico_excel.csv", download: "historico.csv", text: "Histórico completo" }),
        h("a", { href: "etiquetas/", text: "Etiquetas" })),
      h("p", { class: "dica", text: "Sem login: a requisição identifica quem fez cada movimentação. Publicado em " + cfg.versao + "." }));
  }

  function telaNaoEncontrado() {
    var uid = E.uidPedido || api.uidInicial();
    return h("main", { class: "corpo vazio-total" },
      h("div", { class: "recibo-ok erro" }, icone("x")),
      h("h1", { text: uid ? "Motor " + uid + " não encontrado" : "Informe o motor" }),
      h("p", { class: "dica centro", text: uid
        ? "O código não está cadastrado na base. Confira a etiqueta ou digite o UID."
        : "Leia o QR Code da etiqueta do motor ou digite o UID abaixo." }),
      formBusca());
  }

  /* ------------------------------------------------------------- modo teste */
  function barraTeste() {
    var t = api;
    var sel = h("input", { list: "t-uids", value: E.motor ? E.motor.uid : "", "aria-label": "Escolher motor", class: "t-uid" });
    var dl = h("datalist", { id: "t-uids" }, t.uids().map(function (u) { return h("option", { value: u, label: t.resumo(u) }); }));
    var falha = h("input", { type: "checkbox", checked: t.falhaAtiva(), onchange: function (ev) { t.simularFalha(ev.target.checked); } });
    return h("div", { class: "barra-teste" },
      h("strong", { text: "Modo teste" }), h("span", { text: "dados locais, nada vai para a planilha" }),
      h("div", { class: "t-ctrl" },
        sel, dl,
        h("button", { type: "button", text: "Abrir", onclick: function () { var v = sel.value.trim().toUpperCase(); if (v) t.navegar(v); } }),
        h("label", null, falha, " simular falha de rede"),
        h("button", { type: "button", text: "Exportar histórico (" + t.totalMovs() + ")", onclick: function () {
          var a = h("a", { href: URL.createObjectURL(new Blob([t.exportarCSV()], { type: "text/csv;charset=utf-8" })), download: "historico_teste.csv" });
          document.body.appendChild(a); a.click(); a.remove();
        } }),
        h("button", { type: "button", text: "Zerar testes", onclick: function () { t.zerar(); carregar(E.motor ? E.motor.uid : t.uidInicial()); } })));
  }
  window.addEventListener("motor:navegar", function (ev) { carregar(ev.detail); });
  window.addEventListener("popstate", function () { carregar(api.uidInicial()); });

  carregar(api.uidInicial());
})();
