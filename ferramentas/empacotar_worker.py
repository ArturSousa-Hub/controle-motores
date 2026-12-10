#!/usr/bin/env python3
"""Junta site/js/regras.js + worker/src/index.js em worker/dist/worker.js (um arquivo só),
para colar no editor do painel da Cloudflare sem instalar Node/wrangler.

    python ferramentas/empacotar_worker.py
"""
import os, re, sys
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
regras = open(os.path.join(RAIZ, "site", "js", "regras.js"), encoding="utf-8").read()
idx = open(os.path.join(RAIZ, "worker", "src", "index.js"), encoding="utf-8").read()
idx, n = re.subn(r'^import "\.\./\.\./site/js/regras\.js";.*$', "/* regras.js embutido acima */", idx, flags=re.M)
if n != 1:
    sys.exit("import de regras.js não encontrado em worker/src/index.js")
saida = os.path.join(RAIZ, "worker", "dist", "worker.js")
os.makedirs(os.path.dirname(saida), exist_ok=True)
with open(saida, "w", encoding="utf-8", newline="\n") as f:
    f.write("// GERADO por ferramentas/empacotar_worker.py – edite site/js/regras.js e worker/src/index.js, não este arquivo.\n")
    f.write(regras.rstrip() + "\n\n" + idx)
print("->", saida)
