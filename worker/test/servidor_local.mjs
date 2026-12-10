// Roda o Worker no computador, sem Cloudflare e sem GitHub: a "API do GitHub" é simulada
// lendo e gravando os arquivos de dados/estado/ da sua cópia local do repositório.
//
//   node worker/test/servidor_local.mjs                 (na raiz do repositório)
//   python ferramentas/construir.py --url-api http://127.0.0.1:8787   ← não aceito: o construir exige https
//
// Para testar a página contra ele, use o parâmetro ?api= (só aceito em localhost):
//   python -m http.server 8000 -d _site    →   http://localhost:8000/?uid=MTR-0002&api=http://127.0.0.1:8787
//
// Variáveis: PORTA (8787), ORIGENS (http://localhost:8000), DADOS_DIR (pasta com estado/, padrão dados/)
import http from "node:http";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import worker from "../src/index.js";

const RAIZ = new URL("../../", import.meta.url).pathname;
const DADOS = process.env.DADOS_DIR || join(RAIZ, "dados");
const sha = t => createHash("sha1").update(t).digest("hex");

const fetchReal = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  if (u.host !== "api.github.com") return fetchReal(url, init);
  const rel = decodeURIComponent(u.pathname.replace(/^\/repos\/[^/]+\/[^/]+\/contents\//, "")).replace(/^dados\//, "");
  const p = join(DADOS, rel);
  if (!init.method || init.method === "GET") {
    if (!existsSync(p)) return new Response("{}", { status: 404 });
    const t = readFileSync(p, "utf8");
    return Response.json({ sha: sha(t), content: Buffer.from(t).toString("base64") });
  }
  const b = JSON.parse(init.body);
  const atual = existsSync(p) ? readFileSync(p, "utf8") : "";
  if (b.sha !== sha(atual)) return new Response("{}", { status: 409 });
  writeFileSync(p, Buffer.from(b.content, "base64").toString("utf8"));
  console.log("commit:", b.message);
  return Response.json({ content: {} });
};

const env = {
  REPO: "local/controle-motores", BRANCH: "main", GITHUB_TOKEN: "local", FUSO: "America/Sao_Paulo",
  ORIGENS: process.env.ORIGENS || "http://localhost:8000",
  REQ_REGEX: "^[A-Z0-9][A-Z0-9\\-/.]{3,29}$"
};
const porta = Number(process.env.PORTA || 8787);
http.createServer(async (req, res) => {
  const corpo = await new Promise(ok => { let d = ""; req.on("data", c => d += c); req.on("end", () => ok(d)); });
  const r = await worker.fetch(new Request("http://127.0.0.1:" + porta + req.url, {
    method: req.method, headers: req.headers, body: ["GET", "HEAD", "OPTIONS"].includes(req.method) ? undefined : corpo
  }), env);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(await r.text());
}).listen(porta, () => console.log(`Worker local em http://127.0.0.1:${porta} | dados: ${DADOS} | origens: ${env.ORIGENS}`));
