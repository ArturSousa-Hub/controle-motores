"""Leitura da planilha antiga (Motores_Consolidado.xlsx). Usado só por migrar_planilha.py."""
import argparse, csv, json, os, re, sys
from datetime import datetime

try:
    import openpyxl
except ImportError:
    sys.exit("Instale o openpyxl:  pip install openpyxl")

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)

# coluna da TabelaMotores -> chave curta usada nas páginas
CAMPOS = [
    ("UID", "uid"), ("JDE Atual", "jde"), ("TAG", "tag"), ("MATRICULA", "matricula"),
    ("MODELO", "modelo"), ("FABRICANTE", "fabricante"), ("CARCAÇA", "carcaca"),
    ("POT. (CV)", "pot_cv"), ("TENSÃO (V)", "tensao"), ("CORRENTE (AMPS)", "corrente"),
    ("ROTAÇÃO", "rpm"), ("POLOS", "polos"), ("GR. PROT", "ip"), ("FATOR DE SERVIÇO (F.S)", "fs"),
    ("CLASS. ISOL.", "isolacao"), ("ROL. DNT", "rol_dnt"), ("ROL. TRS", "rol_trs"),
    ("NR SÉRIE", "serie"), ("DATA FAB.", "data_fab"), ("FORM. CONST.", "forma"),
    ("ACESSORIO (POLIA, BOMBA, REDUTOR)", "acessorio"), ("CONDIÇÃO (RUIM, BOM, NOVO)", "condicao"),
    ("STATUS_ATUAL", "status"), ("LOCAL_ATUAL", "local"), ("ULTIMA_ACAO", "ult_acao"),
    ("ULTIMA_REQUISICAO", "ult_requisicao"), ("ULTIMA_MOVIMENTACAO", "ult_mov"),
    ("VERIF_FOTOS", "verif"), ("PASTA_FOTOS", "pasta"), ("DIVERGENCIA_ACAO", "pendencia"),
    ("LINHA_ORIGEM_MOT_GALPAO", "linha_origem"), ("URL_QR", "url_qr"),
    ("CONFERIDO_CAMPO", "conferido"), ("DATA_CONFERENCIA", "data_conf"),
    ("CONFERIDO_POR", "conferido_por"), ("OBS_CAMPO", "obs_campo"),
    ("ACOPLAMENTO (FLANGE FF)", "acoplamento"), ("OBS (Escova de aterramentos, PT 100", "obs_tecnica"),
    ("Cód do Produto", "cod_produto"),
]
RX_FOTO = re.compile(r"(\d{8})_(\d{6})")


def texto(v):
    if v is None:
        return ""
    if isinstance(v, datetime):
        return v.strftime("%Y-%m-%d %H:%M") if (v.hour or v.minute) else v.strftime("%Y-%m-%d")
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v).strip()


def ler_base(caminho):
    wb = openpyxl.load_workbook(caminho, data_only=True, read_only=True)
    if "TabelaMotores" not in wb.sheetnames:
        sys.exit("A planilha não tem a aba TabelaMotores.")
    ws = wb["TabelaMotores"]
    linhas = ws.iter_rows(values_only=True)
    cab = [re.sub(r"\s+", " ", str(c or "")).strip() for c in next(linhas)]
    falta = [c for c, _ in CAMPOS if c not in cab]
    if falta:
        sys.exit("Colunas não encontradas na TabelaMotores: " + ", ".join(falta))
    idx = {c: cab.index(c) for c, _ in CAMPOS}
    opc = {c: cab.index(c) for c in ("JDE_FOTO", "MATRICULA_FOTO", "SERIE_FOTO") if c in cab}
    motores = []
    for r in linhas:
        if not r or not r[idx["UID"]]:
            continue
        m = {k: texto(r[idx[c]]) for c, k in CAMPOS}
        for c, i in opc.items():          # lido nas fotos (colunas da TabelaMotores, quando existem)
            m[c.lower()] = texto(r[i])
        motores.append(m)
    # URL_QR é fórmula: sem valor em cache (arquivo salvo por script) -> monta a partir de Listas!E2
    if any(not m["url_qr"] for m in motores) and "Listas" in wb.sheetnames:
        base = texto(wb["Listas"]["E2"].value)
        for m in motores:
            if not m["url_qr"] and base:
                m["url_qr"] = base + ("&" if "?" in base else "?") + "uid=" + m["uid"]
    # Verificacao_Fotos: o que foi lido nas fotos (preenche matrícula/JDE que faltam na planilha)
    if "Verificacao_Fotos" in wb.sheetnames:
        wv = wb["Verificacao_Fotos"]
        it = wv.iter_rows(values_only=True)
        cv = [str(c or "").strip() for c in next(it)]
        try:
            iu, iid = cv.index("UID ATRIBUÍDO"), cv.index("ID")
            ij, im, isr = cv.index("JDE (etiqueta)"), cv.index("MATRÍCULA (plaqueta)"), cv.index("Nº SÉRIE (placa)")
        except ValueError:
            iu = None
        if iu is not None:
            foto = {}
            for r in it:
                u = texto(r[iu])
                if not re.fullmatch(r"MTR-\d{4}", u):
                    continue
                f = foto.setdefault(u, {"ids": [], "jde": "", "mat": "", "serie": ""})
                f["ids"].append(texto(r[iid]))
                j = re.search(r"\d{6}", texto(r[ij])); mt = re.search(r"\b\d{6}\b", texto(r[im]))
                f["jde"] = f["jde"] or (j.group(0) if j else "")
                f["mat"] = f["mat"] or (mt.group(0) if mt else "")
                f["serie"] = f["serie"] or texto(r[isr])
            for m in motores:
                f = foto.get(m["uid"], {})
                m["ids_foto"] = f.get("ids", [])
                m["jde_foto"] = m.get("jde_foto") or f.get("jde", "")
                m["matricula_foto"] = m.get("matricula_foto") or f.get("mat", "")
                m["serie_foto"] = m.get("serie_foto") or f.get("serie", "")
    for m in motores:
        m.setdefault("ids_foto", []); m.setdefault("jde_foto", ""); m.setdefault("matricula_foto", ""); m.setdefault("serie_foto", "")
    return motores


def ler_fotos(pasta):
    """{UID: [arquivos]} e a data/hora da foto mais recente de cada UID (ordem de campo)."""
    fotos, quando = {}, {}
    if not pasta or not os.path.isdir(pasta):
        return fotos, quando
    for nome in sorted(os.listdir(pasta)):
        d = os.path.join(pasta, nome)
        if not (os.path.isdir(d) and re.fullmatch(r"MTR-\d{4}", nome)):
            continue
        arqs = sorted(a for a in os.listdir(d) if a.lower().endswith((".jpg", ".jpeg", ".png")))
        fotos[nome] = arqs
        # dia mais recente em que o motor foi fotografado; dentro do dia, a primeira foto
        porDia = {}
        for a in arqs:
            m = RX_FOTO.search(a)
            if m:
                porDia.setdefault(m.group(1), []).append(m.group(2))
        if porDia:
            dia = max(porDia)
            quando[nome] = dia + min(porDia[dia])
    return fotos, quando
