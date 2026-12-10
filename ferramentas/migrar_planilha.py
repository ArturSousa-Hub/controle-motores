#!/usr/bin/env python3
"""Migração única: Motores_Consolidado.xlsx (+ pasta de fotos) -> dados/ do repositório.

    python ferramentas/migrar_planilha.py --base Motores_Consolidado.xlsx --fotos Fotos_Motores

Gera dados/cadastro.csv e um dados/estado/MTR-xxxx.json por motor.
Não sobrescreve um estado que já exista (para não apagar histórico), a não ser com --recriar-estado.
Requer openpyxl (só para esta migração; o site e o Worker não precisam).
"""
import argparse, csv, json, os, re, sys

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
sys.path.insert(0, AQUI)
import esquema  # noqa: E402
import planilha_antiga as pa  # noqa: E402


def normaliza_tag(t):
    partes = [p.strip() for p in re.split(r"[\n;,]+|\s{2,}", t or "") if p.strip()]
    return "; ".join(partes)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base", required=True)
    ap.add_argument("--fotos", help="pasta Fotos_Motores (subpastas MTR-xxxx) – só para a ordem de campo")
    ap.add_argument("--saida", default=os.path.join(RAIZ, "dados"))
    ap.add_argument("--recriar-estado", action="store_true")
    a = ap.parse_args()

    motores = pa.ler_base(a.base)
    _, quando = pa.ler_fotos(a.fotos)
    com = sorted((m for m in motores if m["uid"] in quando), key=lambda m: (quando[m["uid"]], m["uid"]))
    sem = sorted((m for m in motores if m["uid"] not in quando), key=lambda m: m["uid"])
    for i, m in enumerate(com + sem, 1):
        m["ordem_campo"] = str(i)
    for m in motores:
        m["tag"] = normaliza_tag(m.get("tag"))
        m["data_fab"] = (m.get("data_fab") or "")[:10]

    uids = [m["uid"] for m in motores]
    if len(set(uids)) != len(uids) or not all(esquema.RX_UID.fullmatch(u) for u in uids):
        sys.exit("UIDs repetidos ou fora do formato MTR-0000.")

    os.makedirs(os.path.join(a.saida, "estado"), exist_ok=True)
    with open(os.path.join(a.saida, "cadastro.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(esquema.CAB_CADASTRO)
        for m in sorted(motores, key=lambda m: m["uid"]):
            w.writerow([str(m.get(k, "") or "").replace("\r", "") for _, k, _ in esquema.CADASTRO])

    novos = 0
    for m in motores:
        p = os.path.join(a.saida, "estado", m["uid"] + ".json")
        if os.path.exists(p) and not a.recriar_estado:
            continue
        e = esquema.estado_inicial(m["uid"])
        for k in ("status", "local", "ult_acao", "ult_requisicao", "ult_mov", "conferido", "data_conf", "conferido_por", "obs_campo"):
            if m.get(k):
                e[k] = m[k]
        with open(p, "w", encoding="utf-8", newline="\n") as f:
            json.dump(e, f, ensure_ascii=False, indent=1)
            f.write("\n")
        novos += 1
    print(f"{len(motores)} motores -> {a.saida}/cadastro.csv | estados novos: {novos} | ordem de campo: {len(com)} com foto")


if __name__ == "__main__":
    main()
