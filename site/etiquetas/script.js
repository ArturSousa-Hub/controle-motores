// Gerador de etiquetas QR a partir da base (window.MOTORES, de ../dados/motores.js).
// Mantém o que o gerador antigo fazia (adicionar avulsa, baixar PNG, remover), mas a etiqueta agora é
// do motor: QR com a URL do app + UID, e JDE / matrícula / série para conferir antes de colar.

const MOTORES = Array.isArray(window.MOTORES) ? window.MOTORES : [];
const POR_UID = Object.fromEntries(MOTORES.map(m => [m.uid, m]));
const MODELO_URL = /SEU-SITE|USUARIO\.github\.io|AMBIENTE|ID_DO_FLUXO|ASSINATURA|SEU_DOMINIO|localhost|127\.0\.0\.1|^file:/;
const KEY_URL = "etiquetas_url_base";
const KEY_AVULSAS = "etiquetas_avulsas";

const $ = id => document.getElementById(id);
const urlBase = $("urlBase"), urlAviso = $("urlAviso");
const fDia = $("fDia"), fBusca = $("fBusca"), fPend = $("fPend"), fOrdem = $("fOrdem"), fReserva = $("fReserva");
const sheet = $("sheet"), emptyState = $("emptyState"), counter = $("counter");

// localStorage pode não existir (arquivo aberto de certos locais): tudo protegido
function lerLS(k, padrao) { try { const v = localStorage.getItem(k); return v === null ? padrao : JSON.parse(v); } catch (e) { return padrao; } }
function gravarLS(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sem armazenamento: segue em memória */ } }

let avulsas = lerLS(KEY_AVULSAS, []);
urlBase.value = lerLS(KEY_URL, "") || urlDaBase();

function urlDaBase() {
  // site publicado (Render): a própria raiz do site é a URL do QR
  if (/^https:/.test(location.protocol) && !/localhost|127\.0\.0\.1/.test(location.hostname)) return new URL("../", location.href).href;
  const u = (MOTORES.find(m => m.url_qr) || {}).url_qr || "";
  return u.replace(/[?&]uid=.*$/, "");
}
function montaUrl(uid) {
  const b = urlBase.value.trim();
  return b ? b + (b.includes("?") ? "&" : "?") + "uid=" + encodeURIComponent(uid) : uid;
}
function diaDe(pasta) { const m = /^(\d+) AGOSTO/i.exec(pasta || ""); return m ? m[1].padStart(2, "0") + "/08" : ""; }
function semSufixo(jde) { return (jde || "").replace(/_[A-Z]$/, ""); }

function preencherDias() {
  const dias = [...new Set(MOTORES.flatMap(m => (m.pasta || "").split(";").map(p => diaDe(p.trim())).filter(Boolean)))].sort();
  dias.forEach(d => fDia.insertAdjacentHTML("beforeend", `<option value="${d}">${d}</option>`));
  fDia.insertAdjacentHTML("beforeend", `<option value="sem">Sem foto</option>`);
}

function selecionar() {
  const q = fBusca.value.trim().toLowerCase();
  let lista = MOTORES.filter(m => {
    if (fPend.checked && m.conferido && m.conferido !== "PENDENTE") return false;
    const dias = (m.pasta || "").split(";").map(p => diaDe(p.trim())).filter(Boolean);
    if (fDia.value === "sem" && dias.length) return false;
    if (fDia.value && fDia.value !== "sem" && !dias.includes(fDia.value)) return false;
    if (q && ![m.uid, m.jde, m.matricula, m.matricula_foto, m.serie].some(v => (v || "").toLowerCase().includes(q))) return false;
    return true;
  });
  lista.sort(fOrdem.value === "uid" ? (a, b) => a.uid.localeCompare(b.uid) : (a, b) => a.ordem_campo - b.ordem_campo);
  const itens = lista.map(m => ({ tipo: "motor", m }));
  avulsas.forEach(u => itens.push(POR_UID[u] ? { tipo: "avulsa", m: POR_UID[u] } : { tipo: "reserva", m: { uid: u } }));
  const n = Math.max(0, Math.min(200, parseInt(fReserva.value || "0", 10)));
  const prox = MOTORES.reduce((mx, m) => Math.max(mx, parseInt(m.uid.slice(4), 10)), 0) + 1;
  for (let i = 0; i < n; i++) itens.push({ tipo: "reserva", m: { uid: "MTR-" + String(prox + i).padStart(4, "0") } });
  return itens;
}

function esc(s) { return String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

function renderAll() {
  const teste = !urlBase.value.trim() || MODELO_URL.test(urlBase.value);
  urlAviso.textContent = teste
    ? "URL ainda é o modelo ou está vazia: as etiquetas saem marcadas TESTE – NÃO COLAR. Publique o app e cole a URL real."
    : "";
  const itens = selecionar();
  sheet.innerHTML = "";
  counter.textContent = `${itens.length} etiqueta${itens.length !== 1 ? "s" : ""}`;
  emptyState.style.display = itens.length ? "none" : "block";

  itens.forEach(({ tipo, m }, idx) => {
    const card = document.createElement("div");
    card.className = "label";
    const qrBox = document.createElement("div");
    qrBox.className = "qr";
    card.appendChild(qrBox);

    const txt = document.createElement("div");
    txt.className = "txt";
    if (tipo === "reserva") {
      txt.innerHTML = `<div class="uid">${esc(m.uid)}</div>
        <div class="linha">RESERVA – preencher:</div><div class="linha">JDE ________</div>
        <div class="linha">Matr. _______</div><div class="orig">motor encontrado sem UID</div>`;
    } else {
      const jde = semSufixo(m.jde) || (m.jde_foto ? m.jde_foto + "*" : "—");
      const mat = m.matricula || (m.matricula_foto ? m.matricula_foto + "*" : "—");
      const pot = m.pot_cv ? (/[a-z]/i.test(m.pot_cv) ? m.pot_cv : m.pot_cv + " cv") : "?";
      const orig = ((m.pasta || "").split(";")[0].trim() || "sem foto").replace(" AGOSTO", " AGO").replace(/FALTA INFO(RMACAO)?/, "F.INFO");
      txt.innerHTML = `<div class="uid">${esc(m.uid)}</div>
        <div class="linha">JDE ${esc(jde)}</div><div class="linha">Matr. ${esc(mat)}</div>
        <div class="linha">Série ${esc(m.serie || m.serie_foto || "—")}</div>
        <div class="linha">${esc(pot)} · ${esc(m.carcaca || "?")} · ${esc(m.rpm || "?")} rpm</div>
        <div class="orig">#${String(m.ordem_campo || 0).padStart(3, "0")} · ${esc(orig)}</div>`;
    }
    card.appendChild(txt);
    if (teste) card.insertAdjacentHTML("beforeend", `<div class="teste">TESTE – NÃO COLAR</div>`);

    new QRCode(qrBox, {
      text: montaUrl(m.uid), width: 256, height: 256,
      colorDark: "#000000", colorLight: "#ffffff", correctLevel: QRCode.CorrectLevel.M
    });

    const acoes = document.createElement("div");
    acoes.className = "acoes";
    const baixar = document.createElement("button");
    baixar.textContent = "PNG";
    baixar.onclick = () => downloadQR(qrBox, m.uid);
    acoes.appendChild(baixar);
    if (tipo === "avulsa" || (tipo === "reserva" && avulsas.includes(m.uid))) {
      const rem = document.createElement("button");
      rem.textContent = "×";
      rem.onclick = () => { avulsas = avulsas.filter(u => u !== m.uid); gravarLS(KEY_AVULSAS, avulsas); renderAll(); };
      acoes.appendChild(rem);
    }
    card.appendChild(acoes);
    sheet.appendChild(card);
  });
}

function downloadQR(qrBox, uid) {
  const img = qrBox.querySelector("img");
  const canvas = qrBox.querySelector("canvas");
  const dataUrl = canvas ? canvas.toDataURL("image/png") : (img && img.src ? img.src : null);
  if (!dataUrl) return;
  const link = document.createElement("a");
  link.download = `qrcode_${uid}.png`;
  link.href = dataUrl;
  link.click();
}

function addTag() {
  const v = $("tagInput").value.trim().toUpperCase();
  if (!/^MTR-\d{4}$/.test(v)) { $("tagInput").setCustomValidity("Use o formato MTR-0000"); $("tagInput").reportValidity(); return; }
  $("tagInput").setCustomValidity("");
  if (!avulsas.includes(v)) avulsas.push(v);
  gravarLS(KEY_AVULSAS, avulsas);
  $("tagInput").value = "";
  // mostra a avulsa mesmo com filtros ativos
  renderAll();
}

$("addBtn").addEventListener("click", addTag);
$("tagInput").addEventListener("keydown", e => { if (e.key === "Enter") addTag(); });
$("clearAllBtn").addEventListener("click", () => { avulsas = []; gravarLS(KEY_AVULSAS, avulsas); renderAll(); });
$("printBtn").addEventListener("click", () => window.print());
urlBase.addEventListener("change", () => { gravarLS(KEY_URL, urlBase.value.trim()); renderAll(); });
[fDia, fPend, fOrdem, fReserva].forEach(el => el.addEventListener("change", renderAll));
fBusca.addEventListener("input", renderAll);

if (!MOTORES.length) {
  emptyState.textContent = "dados/motores.js não encontrado. Rode ferramentas/gerar_dados.py antes.";
  emptyState.style.display = "block";
} else {
  preencherDias();
  renderAll();
}
