// Teste do Worker sem rede: simula a API de conteúdo do GitHub em memória.
//   node test/teste_worker.mjs            (dentro de worker/)
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import worker from "../src/index.js";

const RAIZ = new URL("../../", import.meta.url);
const arquivos = new Map();   // caminho -> { texto, sha }
let shaSeq = 0, commits = [], conflitarProxima = false;
arquivos.set("dados/cadastro.csv", { texto: readFileSync(new URL("dados/cadastro.csv", RAIZ), "utf8") + "MTR-0193,999999\n", sha: "c" });
for (const a of readdirSync(new URL("dados/estado/", RAIZ))) {
  arquivos.set("dados/estado/" + a, { texto: readFileSync(new URL("dados/estado/" + a, RAIZ), "utf8"), sha: "s" + shaSeq++ });
}

const fetchReal = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  assert.equal(u.host, "api.github.com");
  assert.match(init.headers.Authorization, /^Bearer /);
  const caminho = decodeURIComponent(u.pathname.replace(/^\/repos\/[^/]+\/[^/]+\/contents\//, ""));
  const f = arquivos.get(caminho);
  if (!init.method || init.method === "GET") {
    if (!f) return new Response("{}", { status: 404 });
    return Response.json({ sha: f.sha, content: Buffer.from(f.texto).toString("base64").replace(/(.{60})/g, "$1\n") });
  }
  if (init.method === "PUT") {
    const b = JSON.parse(init.body);
    if (conflitarProxima) { conflitarProxima = false; f.sha = "s" + shaSeq++; return new Response("{}", { status: 409 }); }
    if (f ? b.sha !== f.sha : b.sha !== undefined) return new Response("{}", { status: 409 });
    arquivos.set(caminho, { texto: Buffer.from(b.content, "base64").toString("utf8"), sha: "s" + shaSeq++ });
    commits.push(b.message);
    return Response.json({ content: { sha: "x" } });
  }
  throw new Error("método inesperado");
};

const env = { REPO: "dono/controle-motores", BRANCH: "main", ORIGENS: "https://dono.github.io", FUSO: "America/Sao_Paulo",
              GITHUB_TOKEN: "tok", REQ_REGEX: "^[A-Z0-9][A-Z0-9\\-/.]{3,29}$" };
const ORIGEM = { Origin: "https://dono.github.io", "CF-Connecting-IP": "1.2.3.4" };
const post = (corpo, hdr = ORIGEM) => worker.fetch(new Request("https://w.dev/registrar", {
  method: "POST", headers: { "Content-Type": "application/json", ...hdr }, body: JSON.stringify(corpo) }), env);
const get = (uid, hdr = ORIGEM) => worker.fetch(new Request("https://w.dev/estado?uid=" + uid, { headers: hdr }), env);
const estado = uid => JSON.parse(arquivos.get(`dados/estado/${uid}.json`).texto);

let r, j;
// leitura
r = await get("MTR-0002"); j = await r.json();
assert.equal(r.status, 200); assert.equal(j.status, "DISPONÍVEL");
assert.equal(r.headers.get("Access-Control-Allow-Origin"), "https://dono.github.io");
assert.equal((await get("MTR-9999")).status, 404);
assert.equal((await get("XX")).status, 400);
// origem não permitida
assert.equal((await get("MTR-0002", { Origin: "https://malicioso.com" })).status, 403);
// retirada válida (requisição normalizada)
r = await post({ uid: "mtr-0002", acao: "RETIRADA", requisicao: " rq 2026/0451 ", localizacao: "27-bo-507", observacao: "teste" });
j = await r.json();
assert.equal(r.status, 200, JSON.stringify(j)); assert.equal(j.status_novo, "RETIRADO");
assert.match(j.id_mov, /^\d{8}-\d{6}-MTR-0002$/); assert.match(j.data_hora, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
let e = estado("MTR-0002");
assert.equal(e.status, "RETIRADO"); assert.equal(e.local, "27-BO-507"); assert.equal(e.ult_requisicao, "RQ2026/0451");
assert.equal(e.historico.length, 1); assert.equal(e.historico[0].origem, "QR-WEB");
// transição proibida
r = await post({ uid: "MTR-0002", acao: "RETIRADA", requisicao: "4500123", localizacao: "X1" });
assert.equal(r.status, 422); assert.match((await r.json()).erro, /não permitida/);
// requisição ausente / inválida
assert.equal((await post({ uid: "MTR-0003", acao: "RETIRADA", requisicao: "", localizacao: "X1" })).status, 422);
assert.equal((await post({ uid: "MTR-0003", acao: "RETIRADA", requisicao: "a@#", localizacao: "X1" })).status, 422);
// conflito de gravação: tenta de novo e grava
conflitarProxima = true;
r = await post({ uid: "MTR-0002", acao: "DEVOLUÇÃO", requisicao: "4500124", localizacao: "GALPÃO 297" });
assert.equal(r.status, 200); e = estado("MTR-0002");
assert.equal(e.status, "DISPONÍVEL"); assert.equal(e.historico.length, 2);
// conferência não muda status
r = await post({ uid: "MTR-0003", acao: "CONFERÊNCIA", situacao: "CONFERIDO", conferido_por: "joão", observacao: "CORRIGIR → MATRÍCULA: 044898" });
assert.equal(r.status, 200); e = estado("MTR-0003");
assert.equal(e.conferido, "CONFERIDO"); assert.equal(e.status, "DISPONÍVEL"); assert.equal(e.conferido_por, "JOÃO");
// corpo inválido / grande
assert.equal((await worker.fetch(new Request("https://w.dev/registrar", { method: "POST", headers: ORIGEM, body: "{x" }), env)).status, 400);
assert.equal((await post({ uid: "MTR-0002", acao: "OFICINA", requisicao: "4500125", localizacao: "OF", observacao: "x".repeat(5000) })).status, 413);
// sucata é final
await post({ uid: "MTR-0004", acao: "SUCATA", requisicao: "4500126", localizacao: "PÁTIO" });
r = await post({ uid: "MTR-0004", acao: "DEVOLUÇÃO", requisicao: "4500127", localizacao: "GALPÃO 297" });
assert.equal(r.status, 422);
// motor novo: está no cadastro mas ainda não tem estado -> criado no primeiro registro
r = await get("MTR-0193"); assert.equal(r.status, 200); assert.equal((await r.json()).status, "DISPONÍVEL");
r = await post({ uid: "MTR-0193", acao: "RETIRADA", requisicao: "4500200", localizacao: "27-BO-501" });
assert.equal(r.status, 200); assert.equal(estado("MTR-0193").status, "RETIRADO");
assert.equal((await post({ uid: "MTR-0194", acao: "RETIRADA", requisicao: "4500200", localizacao: "X" })).status, 404);
// pré-voo CORS
r = await worker.fetch(new Request("https://w.dev/registrar", { method: "OPTIONS", headers: ORIGEM }), env);
assert.equal(r.status, 204);

globalThis.fetch = fetchReal;
console.log("Worker OK –", commits.length, "commits simulados:");
commits.forEach(c => console.log("  " + c));
