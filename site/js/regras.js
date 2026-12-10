/* Regras de negócio. Este MESMO arquivo é usado pela página e pelo Worker (worker/src/index.js),
 * então página e servidor nunca discordam. A página valida antes de enviar para poupar ida e volta;
 * quem decide é o Worker. */
(function (g) {
  "use strict";

  var ACOES = {
    "RETIRADA":  { novo: "RETIRADO",   rotulo: "Retirada",  desc: "Sai do galpão para aplicação", icone: "saida",
                   rotuloLocal: "Destino (TAG ou área)", dicaLocal: "Onde o motor será instalado" },
    "DEVOLUÇÃO": { novo: "DISPONÍVEL", rotulo: "Devolução", desc: "Volta ao estoque do galpão",   icone: "entrada",
                   rotuloLocal: "Posição no galpão",     dicaLocal: "Palete, prateleira ou área" },
    "OFICINA":   { novo: "OFICINA",    rotulo: "Oficina",   desc: "Enviado para reparo",          icone: "chave",
                   rotuloLocal: "Oficina / reparador",   dicaLocal: "Oficina interna ou empresa" },
    "SUCATA":    { novo: "SUCATA",     rotulo: "Sucata",    desc: "Baixa definitiva",             icone: "lixeira", definitiva: true,
                   rotuloLocal: "Local de descarte",     dicaLocal: "Pátio, caçamba ou área" }
  };

  var TRANSICOES = {
    "DISPONÍVEL": ["RETIRADA", "OFICINA", "SUCATA"],
    "RETIRADO":   ["DEVOLUÇÃO", "OFICINA", "SUCATA"],
    "OFICINA":    ["DEVOLUÇÃO", "SUCATA"],
    "SUCATA":     []
  };

  var SITUACOES_CONF = ["CONFERIDO", "NÃO LOCALIZADO"];

  function limpar(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }
  function normReq(s) { return limpar(s).toUpperCase().replace(/\s+/g, ""); }

  function acoesPermitidas(status) { return (TRANSICOES[limpar(status).toUpperCase()] || []).slice(); }

  /* dados: {acao, requisicao, localizacao, observacao, situacao, conferido_por}
   * devolve {ok, erros: {campo: mensagem}} */
  function validar(dados, motor, cfg) {
    var e = {};
    var acao = limpar(dados.acao).toUpperCase();
    if (!motor) e.geral = "Motor não encontrado.";
    if (acao === "CONFERÊNCIA") {
      if (limpar(dados.conferido_por).length < 3) e.conferido_por = "Informe seu nome ou matrícula.";
      if (SITUACOES_CONF.indexOf(dados.situacao) < 0) e.situacao = "Escolha o resultado da conferência.";
    } else if (!ACOES[acao]) {
      e.acao = "Ação inválida.";
    } else if (motor && acoesPermitidas(motor.status).indexOf(acao) < 0) {
      e.acao = "Ação não permitida para motor " + (motor.status || "sem status") + ".";
    } else {
      var re = new RegExp(cfg.reqRegex);
      var req = normReq(dados.requisicao);
      if (!req) e.requisicao = "A requisição é obrigatória: é ela que identifica quem fez a movimentação.";
      else if (!re.test(req)) e.requisicao = "Formato de requisição não reconhecido (" + cfg.reqExemplo + ").";
      if (limpar(dados.localizacao).length < 2) e.localizacao = "Informe a localização.";
    }
    if (limpar(dados.observacao).length > 500) e.observacao = "Máximo de 500 caracteres.";
    return { ok: Object.keys(e).length === 0, erros: e };
  }

  /* Normaliza o que vai para o servidor (o fluxo repete estas mesmas regras). */
  function montarEnvio(uid, dados) {
    var acao = limpar(dados.acao).toUpperCase();
    return {
      uid: uid,
      acao: acao,
      requisicao: normReq(dados.requisicao),
      localizacao: limpar(dados.localizacao).toUpperCase(),
      observacao: limpar(dados.observacao),
      situacao: acao === "CONFERÊNCIA" ? dados.situacao : "",
      conferido_por: limpar(dados.conferido_por).toUpperCase()
    };
  }

  g.Regras = {
    ACOES: ACOES, TRANSICOES: TRANSICOES, SITUACOES_CONF: SITUACOES_CONF,
    acoesPermitidas: acoesPermitidas, validar: validar, montarEnvio: montarEnvio,
    normReq: normReq, limpar: limpar,
    statusNovo: function (acao, statusAtual) { return ACOES[acao] ? ACOES[acao].novo : statusAtual; }
  };
})(typeof window !== "undefined" ? window : globalThis);
