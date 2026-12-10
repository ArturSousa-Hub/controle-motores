/* Cloudflare Worker – grava os registros da página do QR no repositório do GitHub.
 *
 *  GET  /estado?uid=MTR-0001   estado + histórico do motor (lido do repositório, ao vivo)
 *  POST /registrar             { uid, acao, requisicao, localizacao, observacao, situacao, conferido_por }
 *
 * Cada registro vira um commit em dados/estado/MTR-xxxx.json: o histórico do Git é a trilha de auditoria.
 * O token do GitHub fica só aqui (secret GITHUB_TOKEN), nunca na página.
 *
 * Variáveis (wrangler.toml [vars]): REPO, BRANCH, ORIGENS, FUSO, LOCAL_GALPAO, REQ_REGEX, REQ_EXEMPLO
 * Secret: GITHUB_TOKEN  (token "fine-grained" só deste repositório, permissão Contents: Read and write)
 */
import "../../site/js/regras.js";   // as mesmas regras da página

const R = globalThis.Regras;
const RX_UID = /^MTR-\d{4}$/;
const LIMITE_CORPO = 4096;
const TENTATIVAS = 4;

/* limite simples por IP (por instância do Worker). Para algo mais forte, crie uma regra de
 * Rate Limiting no painel da Cloudflare. */
const acessos = new Map();
function limitado(ip, max = 30, janelaMs = 10 * 60 * 1000) {
  const agora = Date.now();
  const a = (acessos.get(ip) || []).filter(t => agora - t < janelaMs);
  a.push(agora);
  acessos.set(ip, a);
  if (acessos.size > 5000) acessos.clear();
  return a.length > max;
}

function cfgRegras(env) {
  return { reqRegex: env.REQ_REGEX || "^[A-Z0-9][A-Z0-9\\-/.]{3,29}$", reqExemplo: env.REQ_EXEMPLO || "ex.: 4500123" };
}

function cors(req, env) {
  const origem = req.headers.get("Origin") || "";
  const permitidas = String(env.ORIGENS || "").split(",").map(s => s.trim()).filter(Boolean);
  const ok = permitidas.includes(origem);
  return {
    ok: ok || !origem,                        // sem Origin = chamada fora do navegador (ex.: teste com curl)
    headers: ok ? {
      "Access-Control-Allow-Origin": origem,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin"
    } : { "Vary": "Origin" }
  };
}

function json(corpo, status, extra) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra }
  });
}

function agoraLocal(fuso) {
  // "2026-12-10 08:27:00" no fuso da unidade
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: fuso || "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
  }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

/* ---------------- GitHub (API de conteúdo) ---------------- */
const b64dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, "")), c => c.charCodeAt(0)));
function b64enc(txt) {
  const bytes = new TextEncoder().encode(txt);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function gh(env, caminho, init = {}) {
  return fetch(`https://api.github.com/repos/${env.REPO}/contents/${caminho}`, {
    ...init,
    headers: {
      "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "controle-motores-worker",
      ...(init.headers || {})
    }
  });
}

async function lerEstado(env, uid) {
  const r = await gh(env, `dados/estado/${uid}.json?ref=${encodeURIComponent(env.BRANCH || "main")}&t=${Date.now()}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`GitHub respondeu ${r.status} ao ler ${uid}`);
  const j = await r.json();
  return { estado: JSON.parse(b64dec(j.content)), sha: j.sha };
}

/* Motor novo (linha incluída no cadastro.csv, ainda sem arquivo de estado): confere no cadastro
 * e começa do estado inicial. O arquivo é criado no primeiro registro. */
function estadoInicial(uid) {
  return { uid, status: "DISPONÍVEL", local: "GALPÃO 297", ult_acao: "CADASTRO", ult_requisicao: "", ult_mov: "",
           conferido: "PENDENTE", data_conf: "", conferido_por: "", obs_campo: "", historico: [] };
}
async function lerOuIniciar(env, uid) {
  const lido = await lerEstado(env, uid);
  if (lido) return lido;
  const r = await gh(env, `dados/cadastro.csv?ref=${encodeURIComponent(env.BRANCH || "main")}&t=${Date.now()}`);
  if (!r.ok) return null;
  const csv = b64dec((await r.json()).content || "");
  if (!new RegExp("^\\uFEFF?" + uid + "[,;]", "m").test(csv)) return null;
  return { estado: estadoInicial(uid), sha: undefined };
}

async function gravarEstado(env, uid, estado, sha, mensagem) {
  const r = await gh(env, `dados/estado/${uid}.json`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: mensagem,
      content: b64enc(JSON.stringify(estado, null, 1) + "\n"),
      sha,
      branch: env.BRANCH || "main",
      committer: { name: "Registro QR", email: "registro-qr@users.noreply.github.com" }
    })
  });
  if (r.status === 409 || r.status === 422) return "conflito";   // alguém gravou antes: ler de novo
  if (!r.ok) throw new Error(`GitHub respondeu ${r.status} ao gravar ${uid}`);
  return "ok";
}

/* ---------------- regras de gravação ---------------- */
function aplicar(estado, envio, dataHora) {
  const conf = envio.acao === "CONFERÊNCIA";
  const statusAnt = estado.status || "DISPONÍVEL";
  const statusNovo = conf ? statusAnt : R.statusNovo(envio.acao, statusAnt);
  const idMov = dataHora.replace(/[-: ]/g, "").replace(/^(\d{8})(\d{6})$/, "$1-$2") + "-" + envio.uid;
  const mov = {
    id_mov: idMov, data_hora: dataHora, acao: envio.acao, requisicao: envio.requisicao,
    localizacao: envio.localizacao, status_anterior: statusAnt, status_novo: statusNovo,
    observacao: envio.observacao, conferido_por: envio.conferido_por, origem: "QR-WEB"
  };
  estado.historico = Array.isArray(estado.historico) ? estado.historico : [];
  estado.historico.push(mov);
  if (conf) {
    estado.conferido = envio.situacao;
    estado.data_conf = dataHora;
    estado.conferido_por = envio.conferido_por;
    estado.obs_campo = envio.observacao;
  } else {
    estado.status = statusNovo;
    estado.local = envio.localizacao;
    estado.ult_acao = envio.acao;
    estado.ult_requisicao = envio.requisicao;
    estado.ult_mov = dataHora;
  }
  return mov;
}

async function registrar(req, env, h) {
  const bruto = await req.text();
  if (bruto.length > LIMITE_CORPO) return json({ ok: false, erro: "Requisição muito grande." }, 413, h);
  let corpo;
  try { corpo = JSON.parse(bruto); } catch { return json({ ok: false, erro: "JSON inválido." }, 400, h); }
  if (!corpo || typeof corpo !== "object") return json({ ok: false, erro: "Corpo inválido." }, 400, h);

  const uid = String(corpo.uid || "").trim().toUpperCase();
  if (!RX_UID.test(uid)) return json({ ok: false, erro: "UID inválido." }, 400, h);
  const envio = R.montarEnvio(uid, {
    acao: String(corpo.acao || ""), requisicao: String(corpo.requisicao || ""),
    localizacao: String(corpo.localizacao || ""), observacao: String(corpo.observacao || ""),
    situacao: String(corpo.situacao || ""), conferido_por: String(corpo.conferido_por || "")
  });

  for (let tentativa = 1; tentativa <= TENTATIVAS; tentativa++) {
    const lido = await lerOuIniciar(env, uid);
    if (!lido) return json({ ok: false, erro: "Motor não encontrado." }, 404, h);
    const motor = { uid, status: lido.estado.status || "DISPONÍVEL" };
    const v = R.validar(envio, motor, cfgRegras(env));
    if (!v.ok) return json({ ok: false, erro: v.erros[Object.keys(v.erros)[0]] }, 422, h);

    const dataHora = agoraLocal(env.FUSO);
    const mov = aplicar(lido.estado, envio, dataHora);
    const msg = envio.acao === "CONFERÊNCIA"
      ? `${uid}: CONFERÊNCIA ${envio.situacao} por ${envio.conferido_por} [QR]`
      : `${uid}: ${envio.acao} req ${envio.requisicao} → ${mov.status_novo} (${envio.localizacao}) [QR]`;
    const r = await gravarEstado(env, uid, lido.estado, lido.sha, msg);
    if (r === "ok") {
      return json({ ok: true, id_mov: mov.id_mov, data_hora: dataHora, status_novo: mov.status_novo,
                    local_atual: lido.estado.local, erro: "" }, 200, h);
    }
    await new Promise(res => setTimeout(res, 300 * tentativa));
  }
  return json({ ok: false, erro: "O motor foi movimentado ao mesmo tempo por outra pessoa. Atualize a página e confira." }, 409, h);
}

export default {
  async fetch(req, env) {
    const c = cors(req, env);
    const h = c.headers;
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: c.ok ? 204 : 403, headers: h });
    if (!c.ok) return json({ ok: false, erro: "Origem não permitida." }, 403, h);
    if (!env.GITHUB_TOKEN || !env.REPO) return json({ ok: false, erro: "Servidor sem configuração (REPO/GITHUB_TOKEN)." }, 500, h);

    try {
      if (req.method === "GET" && url.pathname === "/estado") {
        const uid = String(url.searchParams.get("uid") || "").toUpperCase();
        if (!RX_UID.test(uid)) return json({ ok: false, erro: "UID inválido." }, 400, h);
        const lido = await lerOuIniciar(env, uid);
        if (!lido) return json({ ok: false, erro: "Motor não encontrado." }, 404, h);
        const e = lido.estado;
        e.historico = (e.historico || []).slice(-10);
        return json({ ok: true, ...e }, 200, h);
      }
      if (req.method === "POST" && url.pathname === "/registrar") {
        const ip = req.headers.get("CF-Connecting-IP") || "?";
        if (limitado(ip)) return json({ ok: false, erro: "Muitos registros seguidos. Aguarde alguns minutos." }, 429, h);
        return await registrar(req, env, h);
      }
      if (req.method === "GET" && url.pathname === "/") return json({ ok: true, servico: "controle-motores" }, 200, h);
      return json({ ok: false, erro: "Rota não encontrada." }, 404, h);
    } catch (e) {
      return json({ ok: false, erro: "Falha ao acessar o repositório. Tente de novo em instantes." }, 502, h);
    }
  }
};

export { aplicar, agoraLocal, b64enc, b64dec };
