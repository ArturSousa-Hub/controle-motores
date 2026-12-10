"""
Gera o PDF das etiquetas QR (A4) a partir de _site/dados/motores.js (rode antes ferramentas/construir.py),
na ordem de campo (ordem das fotos ≈ pallets).

Cada etiqueta: QR com a URL do site + UID grande + JDE, matrícula e nº de série para conferência
antes de colar, e a pasta de origem das fotos (onde o motor estava).

Uso típico:
    python ferramentas/gerar_etiquetas.py --url-base "https://controle-motores.onrender.com/"
    python ferramentas/gerar_etiquetas.py --dia "18 AGOSTO"            # só um dia de fotos
    python ferramentas/gerar_etiquetas.py --so-pendentes --reserva 40    # + 40 etiquetas em branco a partir do próximo UID

Sem --url-base, usa a URL_QR montada pelo construir.py. Se ainda for o modelo (SEU-SITE.onrender.com),
o PDF sai com a marca "TESTE – NÃO COLAR": QR impresso com URL errada não tem conserto em campo.

Requer: pip install reportlab
"""
import argparse, json, os, re, sys

try:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import mm
    from reportlab.pdfgen import canvas
    from reportlab.graphics.barcode.qr import QrCodeWidget
    from reportlab.graphics.shapes import Drawing
    from reportlab.graphics import renderPDF
except ImportError:
    sys.exit("Instale o reportlab:  pip install reportlab")

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
MODELO_URL = ("SEU-SITE", "USUARIO.github.io", "AMBIENTE", "ID_DO_FLUXO", "ASSINATURA", "SEU_DOMINIO")


def ler_js(caminho):
    s = open(caminho, encoding="utf-8").read()
    i = s.index("window.MOTORES = ") + len("window.MOTORES = ")
    return json.loads(s[i: s.rindex("]") + 1])


def url_de(m_uid, base, url_qr):
    if base:
        return base + ("&" if "?" in base else "?") + "uid=" + m_uid
    return url_qr


def qr(c, texto, x, y, lado):
    w = QrCodeWidget(texto, barLevel="M")
    x0, y0, x1, y1 = w.getBounds()
    d = Drawing(lado, lado, transform=[lado / (x1 - x0), 0, 0, lado / (y1 - y0), 0, 0])
    d.add(w)
    renderPDF.draw(d, c, x, y)


def corta(c, txt, fonte, tam, largura):
    while txt and c.stringWidth(txt, fonte, tam) > largura:
        txt = txt[:-1]
    return txt


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dados", default=os.path.join(RAIZ, "_site", "dados", "motores.js"), help="gerado por construir.py")
    ap.add_argument("--saida", default=os.path.join(RAIZ, "etiquetas_QR.pdf"))
    ap.add_argument("--url-base", help="URL da página do motor (sem o uid). Padrão: URL_QR da base")
    ap.add_argument("--dia", help='filtra pela pasta de origem, ex.: "18 AGOSTO"')
    ap.add_argument("--uids", help="faixa, ex.: MTR-0001:MTR-0050")
    ap.add_argument("--so-pendentes", action="store_true", help="só CONFERIDO_CAMPO = PENDENTE")
    ap.add_argument("--ordem", choices=["campo", "uid"], default="campo")
    ap.add_argument("--reserva", type=int, default=0, help="etiquetas em branco a partir do próximo UID livre")
    ap.add_argument("--colunas", type=int, default=3)
    ap.add_argument("--linhas", type=int, default=7)
    a = ap.parse_args()

    motores = ler_js(a.dados)
    prox = max(int(m["uid"][4:]) for m in motores) + 1
    sel = motores
    if a.dia:
        sel = [m for m in sel if any(p.strip().upper().startswith(a.dia.upper()) for p in m["pasta"].split(";"))]
    if a.uids:
        ini, fim = a.uids.upper().split(":")
        sel = [m for m in sel if ini <= m["uid"] <= fim]
    if a.so_pendentes:
        sel = [m for m in sel if m["conferido"] in ("", "PENDENTE")]
    sel = sorted(sel, key=(lambda m: m["ordem_campo"]) if a.ordem == "campo" else (lambda m: m["uid"]))
    itens = [("motor", m) for m in sel] + [("reserva", {"uid": f"MTR-{prox + i:04d}"}) for i in range(a.reserva)]
    if not itens:
        sys.exit("Nenhuma etiqueta com esses filtros.")

    base = a.url_base or ""
    amostra = url_de("MTR-0000", base, (sel[0]["url_qr"] if sel else "")) if (base or sel) else base
    if not amostra and a.reserva:
        sys.exit("Para etiquetas de reserva informe --url-base.")
    teste = any(t in amostra for t in MODELO_URL) or amostra.startswith("http://127.") or "localhost" in amostra

    W, H = A4
    cw, ch = W / a.colunas, H / a.linhas
    pad = 3 * mm
    c = canvas.Canvas(a.saida, pagesize=A4)
    c.setTitle("Etiquetas QR – Motores sobressalentes")
    porpag = a.colunas * a.linhas
    for i, (tipo, m) in enumerate(itens):
        if i and i % porpag == 0:
            c.showPage()
        col, lin = (i % porpag) % a.colunas, (i % porpag) // a.colunas
        x, y = col * cw, H - (lin + 1) * ch
        # linha de corte
        c.setStrokeColorRGB(.8, .8, .8); c.setLineWidth(.3); c.rect(x, y, cw, ch)
        lado = ch - 2 * pad
        url = url_de(m["uid"], base, m.get("url_qr", ""))
        qr(c, url, x + pad, y + pad, lado)
        tx, tw = x + pad + lado + 2 * mm, cw - lado - 2 * pad - 2 * mm
        c.setFillColorRGB(0, 0, 0)
        c.setFont("Helvetica-Bold", 15); c.drawString(tx, y + ch - pad - 13, m["uid"])
        c.setFont("Helvetica", 7.2)
        if tipo == "motor":
            jde = re.sub(r"_[A-Z]$", "", m["jde"]) or (m.get("jde_foto") and m["jde_foto"] + "*") or "—"
            mat = m["matricula"] or (m.get("matricula_foto") and m["matricula_foto"] + "*") or "—"
            pot = m["pot_cv"] or "?"
            pot = pot if re.search(r"[a-zA-Z]", pot) else pot + " cv"
            linhas = [f"JDE {jde}", f"Matr. {mat}", f"Série {m['serie'] or m.get('serie_foto') or '—'}",
                      f"{pot} · {m['carcaca'] or '?'} · {m['rpm'] or '?'} rpm"]
            yy = y + ch - pad - 24
            for t in linhas:
                c.drawString(tx, yy, corta(c, t, "Helvetica", 7.2, tw)); yy -= 8.6
            c.setFont("Helvetica", 5.6); c.setFillColorRGB(.35, .35, .35)
            origem = (m["pasta"].split(";")[0].strip() or "sem foto").replace(" AGOSTO", " AGO").replace("FALTA INFORMACAO", "F.INFO").replace("FALTA INFO", "F.INFO")
            origem = re.sub(r" \(fotos? .*\)$", "", origem)
            c.drawString(tx, y + pad, corta(c, f"#{m['ordem_campo']:03d} · {origem}", "Helvetica", 5.6, tw))
        else:
            c.drawString(tx, y + ch - pad - 24, "RESERVA – preencher:")
            c.drawString(tx, y + ch - pad - 34, "JDE ________")
            c.drawString(tx, y + ch - pad - 44, "Matr. _______")
        if teste:
            c.saveState(); c.setFillColorRGB(.85, 0, 0); c.setFont("Helvetica-Bold", 9)
            c.translate(x + cw / 2, y + ch / 2); c.rotate(18); c.drawCentredString(0, -3, "TESTE – NÃO COLAR"); c.restoreState()
    if any(t == "motor" for t, _ in itens):
        c.showPage(); c.setFont("Helvetica", 9)
        c.drawString(20 * mm, H - 20 * mm, "Legenda: * = lido na foto (vazio na planilha; preencher na conferência).  # = ordem de campo (ordem das fotos ≈ pallets).")
        c.drawString(20 * mm, H - 26 * mm, "Antes de colar: confira a matrícula (ou JDE + série) da etiqueta com a plaqueta do motor.")
    c.save()
    n_m = sum(1 for t, _ in itens if t == "motor")
    print(f"{len(itens)} etiquetas ({n_m} motores + {len(itens) - n_m} reserva) -> {a.saida}"
          + ("  [TESTE: URL ainda é o modelo]" if teste else ""))


if __name__ == "__main__":
    main()
