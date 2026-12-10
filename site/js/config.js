/* Configuração da página do motor.
 * ferramentas/construir.py preenche modo, urlApi, fotosBase e versao ao montar o site: não edite esses aqui.
 * Uma chave por linha (o construir.py troca o valor pela chave). */
window.CONFIG = {
  modo: "teste",                      // "teste" (grava só no navegador) | "github" (grava pelo Worker)
  urlApi: "",                         // URL do Cloudflare Worker (variável URL_API do repositório)
  localGalpao: "GALPÃO 297",          // sugerido na devolução
  reqRegex: "^[A-Z0-9][A-Z0-9\\-/.]{3,29}$", // formato aceito para a requisição (já em maiúsculas); igual no Worker
  reqExemplo: "ex.: 4500123 ou RQ-2026/0451",
  fotosBase: "",                      // "fotos/" quando a pasta fotos/ existir no repositório
  timeoutMs: 20000,                   // tempo máximo de espera do Worker
  versao: "local"
};
