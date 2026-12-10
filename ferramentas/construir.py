#!/usr/bin/env python3
"""Monta o site a partir de site/ e dados/. É o comando de build do Render e também roda localmente.

    python ferramentas/construir.py                         # modo teste (sem Worker), saída em _site/
    python ferramentas/construir.py --url-api https://controle-motores.SEU.workers.dev
    (no Render: URL_API vem da variável de ambiente e a URL do site de RENDER_EXTERNAL_URL)

Valida os dados (UID único e no formato, status válido, estado de cada motor) e para com erro se algo
estiver errado: assim um CSV quebrado nunca chega ao site publicado.

Saída em _site/:
  index.html, css/, js/, etiquetas/      a página do motor e o gerador de etiquetas
  dados/motores.js  dados/motores.json   cadastro + estado + últimos 10 registros de cada motor
  dados/motores_excel.csv                tudo numa tabela (separador ;) para abrir no Excel
  dados/historico_excel.csv              todos os registros, do mais novo para o mais antigo
  fotos/                                 só se existir a pasta fotos/ na raiz (opcional)
Sem dependências fora da biblioteca padrão do Python.
"""
import argparse, csv, json, os, re, shutil, sys
from datetime import datetime, timezone, timedelta

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
sys.path.insert(0, AQUI)
import esquema  # noqa: E402

COLS_ESTADO = ["status", "local", "ult_acao", "ult_requisicao", "ult_mov", "conferido", "data_conf", "conferido_por", "obs_campo"]
CAB_ESTADO = ["STATUS_ATUAL", "LOCAL_ATUAL", "ULTIMA_ACAO", "ULTIMA_REQUISICAO", "ULTIMA_MOVIMENTACAO",
              "CONFERIDO_CAMPO", "DATA_CONFERENCIA", "CONFERIDO_POR", "OBS_CAMPO"]
COLS_HIST = ["id_mov", "data_hora", "uid", "acao", "requisicao", "localizacao", "status_anterior", "status_novo",
             "observacao", "conferido_por", "origem"]


class Erros(list):
    def add(self, msg):
        self.append(msg)


def ler_cadastro(caminho, erros, avisos):
    with open(caminho, encoding="utf-8-sig", newline="") as f:
        amostra = f.read(4096); f.seek(0)
        sep = ";" if amostra.split("\n", 1)[0].count(";") > amostra.split("\n", 1)[0].count(",") else ","
        if sep == ";":
            avisos.append("cadastro.csv está com separador ';' (salvo pelo Excel). Funciona, mas prefira vírgula.")
        r = csv.DictReader(f, delimiter=sep)
        cab = [c.strip() for c in (r.fieldnames or [])]
        if "UID" not in cab:
            erros.add("cadastro.csv: falta a coluna UID")
            return []
        desconhecidas = [c for c in cab if c and c not in esquema.CAB_CADASTRO]
        if desconhecidas:
            avisos.append("cadastro.csv: colunas ignoradas: " + ", ".join(desconhecidas))
        motores, vistos = [], set()
        for n, linha in enumerate(r, start=2):
            linha = {(k or "").strip(): (v or "").strip() for k, v in linha.items()}
            uid = linha.get("UID", "").upper()
            if not uid and not any(linha.values()):
                continue
            if not esquema.RX_UID.fullmatch(uid):
                erros.add(f"cadastro.csv linha {n}: UID inválido '{uid}' (use MTR-0000)")
                continue
            if uid in vistos:
                erros.add(f"cadastro.csv linha {n}: UID repetido {uid}")
                continue
            vistos.add(uid)
            m = {k: linha.get(c, "") for c, k, _ in esquema.CADASTRO}
            m["uid"] = uid
            motores.append(m)
    return motores


def ler_estado(pasta, uid, erros, avisos):
    p = os.path.join(pasta, uid + ".json")
    if not os.path.exists(p):
        avisos.append(f"{uid}: sem arquivo de estado; usando o inicial (DISPONÍVEL)")
        return esquema.estado_inicial(uid)
    try:
        with open(p, encoding="utf-8") as f:
            e = json.load(f)
    except ValueError as ex:
        erros.add(f"estado/{uid}.json inválido: {ex}")
        return esquema.estado_inicial(uid)
    if e.get("uid") != uid:
        erros.add(f"estado/{uid}.json: campo uid diferente do nome do arquivo")
    if e.get("status") not in esquema.STATUS:
        erros.add(f"estado/{uid}.json: status inválido '{e.get('status')}'")
    if e.get("conferido", "PENDENTE") not in esquema.CONFERENCIA:
        erros.add(f"estado/{uid}.json: conferência inválida '{e.get('conferido')}'")
    if not isinstance(e.get("historico", []), list):
        erros.add(f"estado/{uid}.json: historico deve ser uma lista")
        e["historico"] = []
    return e


def listar_fotos(pasta):
    fotos = {}
    if not os.path.isdir(pasta):
        return fotos
    for uid in sorted(os.listdir(pasta)):
        d = os.path.join(pasta, uid)
        if os.path.isdir(d) and esquema.RX_UID.fullmatch(uid):
            fotos[uid] = sorted(a for a in os.listdir(d) if a.lower().endswith((".jpg", ".jpeg", ".png", ".webp")))
    return fotos


def trocar_config(js, chave, valor):
    novo, n = re.subn(r'^(\s*%s:\s*)("(?:[^"\\]|\\.)*")' % re.escape(chave),
                      lambda m: m.group(1) + json.dumps(valor, ensure_ascii=False), js, count=1, flags=re.M)
    if n != 1:
        sys.exit(f"site/js/config.js: chave {chave!r} não encontrada")
    return novo


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--saida", default=os.path.join(RAIZ, "_site"))
    ap.add_argument("--url-api", default=os.environ.get("URL_API", ""), help="URL do Worker (vazio = modo teste)")
    ap.add_argument("--url-site", default=os.environ.get("URL_SITE") or os.environ.get("RENDER_EXTERNAL_URL", ""),
                    help="URL pública do site (para o QR). No Render vem de RENDER_EXTERNAL_URL")
    ap.add_argument("--so-validar", action="store_true")
    a = ap.parse_args()

    url_site = a.url_site or "https://SEU-SITE.onrender.com/"
    if not url_site.endswith("/"):
        url_site += "/"
    url_api = a.url_api.strip().rstrip("/")
    if url_api and not url_api.startswith("https://"):
        sys.exit("--url-api deve começar com https://")

    erros, avisos = Erros(), []
    motores = ler_cadastro(os.path.join(RAIZ, "dados", "cadastro.csv"), erros, avisos)
    pasta_estado = os.path.join(RAIZ, "dados", "estado")
    uids = {m["uid"] for m in motores}
    for arq in sorted(os.listdir(pasta_estado)) if os.path.isdir(pasta_estado) else []:
        if arq.endswith(".json") and arq[:-5] not in uids:
            erros.add(f"estado/{arq} não tem motor correspondente no cadastro.csv")
    fotos = listar_fotos(os.path.join(RAIZ, "fotos"))

    historico_geral = []
    for m in motores:
        e = ler_estado(pasta_estado, m["uid"], erros, avisos)
        for k in COLS_ESTADO:
            m[k] = str(e.get(k, "") or "")
        hist = [h for h in e.get("historico", []) if isinstance(h, dict)]
        for h in hist:
            h.setdefault("uid", m["uid"])
        historico_geral.extend(hist)
        m["historico"] = list(reversed(hist[-10:]))
        m["url_qr"] = url_site + "?uid=" + m["uid"]
        m["fotos"] = fotos.get(m["uid"], [])
        try:
            m["ordem_campo"] = int(m.get("ordem_campo") or 0) or 99999
        except ValueError:
            m["ordem_campo"] = 99999

    for a_ in avisos:
        print("aviso:", a_)
    if erros:
        for e in erros:
            print("ERRO:", e)
        sys.exit(f"{len(erros)} erro(s) nos dados. O site não foi gerado.")
    if a.so_validar:
        print(f"Dados válidos: {len(motores)} motores, {len(historico_geral)} registros.")
        return

    # ---------- monta _site ----------
    saida = a.saida
    if os.path.isdir(saida):
        shutil.rmtree(saida)
    shutil.copytree(os.path.join(RAIZ, "site"), saida)
    if fotos:
        shutil.copytree(os.path.join(RAIZ, "fotos"), os.path.join(saida, "fotos"))
    open(os.path.join(saida, ".nojekyll"), "w").close()
    # versão na URL dos arquivos: o celular nunca fica com CSS/JS antigo em cache depois de um deploy
    vq = datetime.now().strftime("%Y%m%d%H%M%S")
    for pag in ("index.html", os.path.join("etiquetas", "index.html")):
        pp = os.path.join(saida, pag)
        if os.path.exists(pp):
            h = open(pp, encoding="utf-8").read()
            h = re.sub(r'((?:src|href)="(?!https?:|//|#|data:)[^"?]+\.(?:js|css))"', r'\1?v=' + vq + '"', h)
            open(pp, "w", encoding="utf-8").write(h)

    agora = datetime.now(timezone(timedelta(hours=-3))).strftime("%Y-%m-%d %H:%M")
    sha = os.environ.get("GITHUB_SHA", "")[:7]
    cfg_p = os.path.join(saida, "js", "config.js")
    js = open(cfg_p, encoding="utf-8").read()
    js = trocar_config(js, "modo", "github" if url_api else "teste")
    js = trocar_config(js, "urlApi", url_api)
    js = trocar_config(js, "fotosBase", "fotos/" if fotos else "")
    js = trocar_config(js, "versao", agora + (" · " + sha if sha else ""))
    open(cfg_p, "w", encoding="utf-8").write(js)

    os.makedirs(os.path.join(saida, "dados"), exist_ok=True)
    with open(os.path.join(saida, "dados", "motores.json"), "w", encoding="utf-8") as f:
        json.dump({"gerado": agora, "motores": motores}, f, ensure_ascii=False)
    with open(os.path.join(saida, "dados", "motores.js"), "w", encoding="utf-8") as f:
        f.write("// Gerado por ferramentas/construir.py em %s. Não editar.\n" % agora)
        f.write("window.MOTORES_GERADO = %s;\n" % json.dumps(agora))
        f.write("window.MOTORES = %s;\n" % json.dumps(motores, ensure_ascii=False))

    with open(os.path.join(saida, "dados", "motores_excel.csv"), "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(esquema.CAB_CADASTRO + CAB_ESTADO + ["URL_QR"])
        for m in motores:
            w.writerow([m.get(k, "") if k != "ordem_campo" else (m[k] if m[k] != 99999 else "")
                        for _, k, _ in esquema.CADASTRO] + [m[k] for k in COLS_ESTADO] + [m["url_qr"]])
    historico_geral.sort(key=lambda h: str(h.get("data_hora", "")), reverse=True)
    with open(os.path.join(saida, "dados", "historico_excel.csv"), "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow([c.upper() for c in COLS_HIST])
        for h in historico_geral:
            w.writerow([h.get(c, "") for c in COLS_HIST])

    # cópia para desenvolvimento: com isto o Live Server do VS Code abre site/index.html direto
    # (site/dados/ está no .gitignore)
    if not os.environ.get("RENDER"):
        os.makedirs(os.path.join(RAIZ, "site", "dados"), exist_ok=True)
        shutil.copy(os.path.join(saida, "dados", "motores.js"), os.path.join(RAIZ, "site", "dados", "motores.js"))

    modo = "github → " + url_api if url_api else "teste (sem Worker)"
    print(f"Site em {saida}: {len(motores)} motores, {len(historico_geral)} registros, "
          f"{sum(1 for m in motores if m['fotos'])} com fotos | modo {modo} | QR: {url_site}?uid=…")


if __name__ == "__main__":
    main()
