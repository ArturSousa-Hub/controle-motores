/* Acesso a dados.
 *  - GitHubAPI: cadastro publicado no site (dados/motores.js) + estado/histórico/registro no Worker (dados no GitHub).
 *  - TesteAPI: mesmo cadastro, registro simulado no navegador (localStorage). Usado quando não há urlApi. */
(function (g) {
  "use strict";

  /* Coluna da TabelaMotores -> chave usada na página */
  var COL_MOTOR = {
    "UID": "uid", "JDE Atual": "jde", "TAG": "tag", "MATRICULA": "matricula", "MODELO": "modelo",
    "FABRICANTE": "fabricante", "CARCAÇA": "carcaca", "POT. (CV)": "pot_cv", "TENSÃO (V)": "tensao",
    "CORRENTE (AMPS)": "corrente", "ROTAÇÃO": "rpm", "POLOS": "polos", "GR. PROT": "ip",
    "FATOR DE SERVIÇO (F.S)": "fs", "CLASS. ISOL.": "isolacao", "ROL. DNT": "rol_dnt", "ROL. TRS": "rol_trs",
    "NR SÉRIE": "serie", "DATA FAB.": "data_fab", "FORM. CONST.": "forma",
    "ACESSORIO (POLIA, BOMBA, REDUTOR)": "acessorio", "CONDIÇÃO (RUIM, BOM, NOVO)": "condicao",
    "STATUS_ATUAL": "status", "LOCAL_ATUAL": "local", "ULTIMA_ACAO": "ult_acao",
    "ULTIMA_REQUISICAO": "ult_requisicao", "ULTIMA_MOVIMENTACAO": "ult_mov",
    "DIVERGENCIA_ACAO": "pendencia", "CONFERIDO_CAMPO": "conferido", "DATA_CONFERENCIA": "data_conf",
    "CONFERIDO_POR": "conferido_por", "OBS_CAMPO": "obs_campo",
    "JDE_FOTO": "jde_foto", "MATRICULA_FOTO": "matricula_foto", "SERIE_FOTO": "serie_foto"
  };
  /* Coluna da TabelaHistorico -> chave */
  var COL_HIST = {
    "ID_MOV": "id_mov", "DATA_HORA": "data_hora", "UID": "uid", "ACAO": "acao", "REQUISICAO": "requisicao",
    "LOCALIZACAO": "localizacao", "STATUS_ANTERIOR": "status_anterior", "STATUS_NOVO": "status_novo",
    "OBSERVACAO": "observacao", "CONFERIDO_POR": "conferido_por", "ORIGEM": "origem"
  };

  function txt(v) { return v == null ? "" : String(v).trim(); }

  function mapear(obj, mapa) {
    if (!obj) return null;
    var out = {}, k;
    if (!("UID" in obj) && !("ID_MOV" in obj)) {           // já vem com chaves curtas (modo teste)
      for (k in obj) out[k] = Array.isArray(obj[k]) ? obj[k] : txt(obj[k]);
      return out;
    }
    /* compara nomes sem acento/pontuação: o conector do Excel pode alterar caracteres especiais do cabeçalho */
    var chave = function (s) { return String(s).normalize("NFD").replace(/[^A-Za-z0-9]/g, "").toUpperCase(); };
    var idx = {};
    for (k in obj) idx[chave(k)] = obj[k];
    for (k in mapa) { var c = chave(k); if (c in idx) out[mapa[k]] = txt(idx[c]); }
    return out;
  }
  function normalizarMotor(o) { var m = mapear(o, COL_MOTOR); if (m && !m.status) m.status = "DISPONÍVEL"; return m; }
  function normalizarHist(lista) { return (lista || []).map(function (h) { return mapear(h, COL_HIST); }); }

  function uidDaURL() {
    var u = new URLSearchParams(location.search).get("uid") || "";
    u = u.trim().toUpperCase();
    return /^MTR-\d{4}$/.test(u) ? u : "";
  }

  /* -------- armazenamento local, tolerante a navegador sem storage -------- */
  var memoria = {};
  var Armazem = {
    ler: function (k, padrao) {
      try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : padrao; }
      catch (e) { return k in memoria ? memoria[k] : padrao; }
    },
    gravar: function (k, v) {
      try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { memoria[k] = v; }
    },
    apagar: function (k) { try { localStorage.removeItem(k); } catch (e) { delete memoria[k]; } }
  };

  function agoraTexto() {
    var d = new Date(), p = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " +
           p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  }
  function idMov(uid, dataHora) { return dataHora.replace(/[-: ]/g, "").replace(/^(\d{8})(\d{6})$/, "$1-$2") + "-" + uid; }

  function copia(o) { var r = {}, k; for (k in o) r[k] = o[k]; return r; }

  function postJSON(url, corpo, timeoutMs) {
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, timeoutMs);
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
      signal: ctl ? ctl.signal : undefined
    }).then(function (r) {
      return r.text().then(function (txt) {
        var j = null;
        try { j = JSON.parse(txt); } catch (e) { /* resposta não-JSON */ }
        if (!r.ok || !j || !j.ok) {
          var err = new Error((j && j.erro) || ("O servidor respondeu " + r.status + "."));
          err.servidor = true;
          throw err;
        }
        return j;
      });
    }, function (e) {
      var err = new Error(e && e.name === "AbortError" ? "Sem resposta do servidor dentro do tempo limite." : "Falha de conexão.");
      err.rede = true;
      throw err;
    }).finally(function () { clearTimeout(t); });
  }

  function getJSON(url, timeoutMs) {
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, timeoutMs);
    return fetch(url, { signal: ctl ? ctl.signal : undefined, cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .finally(function () { clearTimeout(t); });
  }

  function navegarSPA(uid) {
    var u = new URL(location.href);
    u.searchParams.set("uid", uid);
    history.pushState(null, "", u.toString());
    g.dispatchEvent(new CustomEvent("motor:navegar", { detail: uid }));
  }

  /* ===================== site publicado + Cloudflare Worker ===================== */
  /* Cadastro: dados/motores.js publicado no site (pode estar 1–2 min atrasado).
   * Estado e histórico: lidos ao vivo no Worker. Se o Worker não responder, mostra o publicado. */
  function GitHubAPI(cfg) {
    var porUid = {};
    (g.MOTORES || []).forEach(function (m) { porUid[m.uid] = normalizarMotor(m); });
    var CAMPOS_ESTADO = ["status", "local", "ult_acao", "ult_requisicao", "ult_mov", "conferido", "data_conf", "conferido_por", "obs_campo"];
    return {
      modo: "github",
      uidInicial: uidDaURL,
      carregar: function (uid) {
        var base = porUid[uid];
        if (!base) return Promise.resolve({ motor: null, historico: [] });
        var m = copia(base);
        return getJSON(cfg.urlApi + "/estado?uid=" + encodeURIComponent(uid), 10000).then(function (e) {
          CAMPOS_ESTADO.forEach(function (k) { if (e[k] != null) m[k] = txt(e[k]); });
          var h = Array.isArray(e.historico) ? e.historico.slice(-10).reverse() : [];
          return { motor: m, historico: normalizarHist(h) };
        }, function () {
          return { motor: m, historico: normalizarHist(base.historico || []),
                   aviso: "Sem conexão com o servidor. Mostrando os dados publicados em " + dataCurta(g.MOTORES_GERADO) +
                          "; o status pode estar desatualizado." };
        });
      },
      registrar: function (envio) {
        if (!cfg.urlApi) return Promise.reject(new Error("Servidor de registro não configurado."));
        return postJSON(cfg.urlApi + "/registrar", envio, cfg.timeoutMs);
      },
      navegar: navegarSPA,
      armazem: Armazem
    };
  }
  function dataCurta(s) {
    var m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})/);
    return m ? m[3] + "/" + m[2] + " " + m[4] : "última publicação";
  }

  /* ============================== teste ============================== */
  function TesteAPI(cfg) {
    var CHAVE = "motores_teste_v2";
    var base = (g.MOTORES || []).map(normalizarMotor);
    var porUid = {};
    base.forEach(function (m) { porUid[m.uid] = m; });
    var falhar = false;

    function estado() { return Armazem.ler(CHAVE, { movs: [], motores: {} }); }
    function motorAtual(uid) {
      var m = porUid[uid];
      if (!m) return null;
      var o = estado().motores[uid] || {};
      var r = {}, k;
      for (k in m) r[k] = m[k];
      for (k in o) r[k] = o[k];
      return r;
    }

    return {
      modo: "teste",
      uidInicial: function () { return uidDaURL() || (base[0] && base[0].uid) || ""; },
      carregar: function (uid) {
        var locais = estado().movs.filter(function (x) { return x.uid === uid; }).reverse();
        var hist = locais.concat(normalizarHist((porUid[uid] && porUid[uid].historico) || [])).slice(0, 10);
        return new Promise(function (ok) {
          setTimeout(function () { ok({ motor: motorAtual(uid), historico: hist }); }, 150);
        });
      },
      registrar: function (envio) {
        return new Promise(function (ok, nok) {
          setTimeout(function () {
            if (falhar) { var e = new Error("Falha de conexão (simulada)."); e.rede = true; return nok(e); }
            var m = motorAtual(envio.uid);
            var v = g.Regras.validar(envio, m, cfg);
            if (!v.ok) { var e2 = new Error(v.erros[Object.keys(v.erros)[0]]); e2.servidor = true; return nok(e2); }
            var st = estado(), dh = agoraTexto(), conf = envio.acao === "CONFERÊNCIA";
            var novo = conf ? m.status : g.Regras.statusNovo(envio.acao, m.status);
            var mov = {
              id_mov: idMov(envio.uid, dh), data_hora: dh, uid: envio.uid, acao: envio.acao,
              requisicao: envio.requisicao, localizacao: envio.localizacao,
              status_anterior: m.status, status_novo: novo, observacao: envio.observacao,
              conferido_por: envio.conferido_por, origem: "TESTE"
            };
            st.movs.push(mov);
            var o = st.motores[envio.uid] || {};
            if (conf) {
              o.conferido = envio.situacao; o.data_conf = dh; o.conferido_por = envio.conferido_por;
              o.obs_campo = envio.observacao;
            } else {
              o.status = novo; o.local = envio.localizacao; o.ult_acao = envio.acao;
              o.ult_requisicao = envio.requisicao; o.ult_mov = dh;
            }
            st.motores[envio.uid] = o;
            Armazem.gravar(CHAVE, st);
            ok({ ok: true, id_mov: mov.id_mov, data_hora: dh, status_novo: novo,
                 local_atual: conf ? m.local : envio.localizacao, erro: "" });
          }, 700);
        });
      },
      navegar: navegarSPA,
      armazem: Armazem,
      /* utilidades só do modo teste */
      uids: function () { return base.map(function (m) { return m.uid; }); },
      resumo: function (uid) { var m = porUid[uid]; return m ? (m.jde + " · " + (m.carcaca || "") + " · " + (m.pot_cv ? m.pot_cv + " CV" : "")) : ""; },
      simularFalha: function (b) { falhar = !!b; },
      falhaAtiva: function () { return falhar; },
      zerar: function () { Armazem.apagar(CHAVE); },
      totalMovs: function () { return estado().movs.length; },
      exportarCSV: function () {
        var cab = ["ID_MOV", "DATA_HORA", "UID", "ACAO", "REQUISICAO", "LOCALIZACAO", "STATUS_ANTERIOR",
                   "STATUS_NOVO", "OBSERVACAO", "CONFERIDO_POR", "ORIGEM"];
        var ch = ["id_mov", "data_hora", "uid", "acao", "requisicao", "localizacao", "status_anterior",
                  "status_novo", "observacao", "conferido_por", "origem"];
        var esc = function (s) { s = String(s == null ? "" : s); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
        var linhas = [cab.join(";")].concat(estado().movs.map(function (m) {
          return ch.map(function (c) { return esc(m[c]); }).join(";");
        }));
        return "﻿" + linhas.join("\r\n");
      }
    };
  }

  g.criarAPI = function (cfg) {
    /* teste local contra worker/test/servidor_local.mjs: ?api=http://127.0.0.1:8787 (só em localhost) */
    var api = new URLSearchParams(location.search).get("api");
    if (api && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(api)) {
      cfg.modo = "github"; cfg.urlApi = api;
    }
    return cfg.modo === "github" && cfg.urlApi ? GitHubAPI(cfg) : TesteAPI(cfg);
  };
  g.criarAPI._normalizarMotor = normalizarMotor;
  g.criarAPI._normalizarHist = normalizarHist;
})(window);
