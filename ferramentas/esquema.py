"""Formato dos dados do repositório (usado por migrar_planilha.py, construir.py e gerar_etiquetas.py).

dados/cadastro.csv          um motor por linha: identificação e dados técnicos.
                            Editado pelos membros da área (no GitHub ou no Excel, salvando como CSV UTF-8).
dados/estado/MTR-xxxx.json  status, local, conferência e histórico do motor.
                            Escrito só pelo Worker (página do QR). Não editar à mão.
"""
import re

RX_UID = re.compile(r"MTR-\d{4}")

# (cabeçalho no CSV, chave usada na página, descrição)
CADASTRO = [
    ("UID", "uid", "Código fixo do QR. Nunca renumerar nem reaproveitar."),
    ("JDE", "jde", "Código do item (etiqueta amarela/branca)."),
    ("MATRICULA", "matricula", "Matrícula patrimonial (plaqueta metálica)."),
    ("NR_SERIE", "serie", "Número de série da placa do motor."),
    ("TAG", "tag", "Posições (KKS) onde o motor se aplica; separar por ponto e vírgula."),
    ("MODELO", "modelo", ""),
    ("FABRICANTE", "fabricante", ""),
    ("CARCACA", "carcaca", ""),
    ("POT_CV", "pot_cv", ""),
    ("TENSAO_V", "tensao", ""),
    ("CORRENTE_A", "corrente", ""),
    ("ROTACAO_RPM", "rpm", ""),
    ("POLOS", "polos", ""),
    ("GRAU_PROTECAO", "ip", ""),
    ("FATOR_SERVICO", "fs", ""),
    ("CLASSE_ISOLACAO", "isolacao", ""),
    ("ROL_DIANTEIRO", "rol_dnt", ""),
    ("ROL_TRASEIRO", "rol_trs", ""),
    ("DATA_FAB", "data_fab", "AAAA-MM-DD"),
    ("FORMA_CONSTRUTIVA", "forma", ""),
    ("ACOPLAMENTO", "acoplamento", ""),
    ("ACESSORIO", "acessorio", ""),
    ("CONDICAO", "condicao", ""),
    ("OBS_TECNICA", "obs_tecnica", ""),
    ("COD_PRODUTO", "cod_produto", ""),
    ("JDE_FOTO", "jde_foto", "Lido na foto do levantamento (ago/2026)."),
    ("MATRICULA_FOTO", "matricula_foto", "Lido na foto do levantamento."),
    ("SERIE_FOTO", "serie_foto", "Lido na foto do levantamento."),
    ("VERIF_FOTOS", "verif", "Resultado da comparação foto × planilha."),
    ("PASTA_FOTOS", "pasta", "Pasta de origem das fotos."),
    ("PENDENCIA", "pendencia", "Divergência de cadastro a resolver."),
    ("LINHA_ORIGEM", "linha_origem", "Linha na planilha MOT. GALPÃO original."),
    ("ORDEM_CAMPO", "ordem_campo", "Ordem física no galpão (ordem das fotos); usada nas etiquetas."),
]
CAB_CADASTRO = [c for c, _, _ in CADASTRO]

STATUS = ["DISPONÍVEL", "RETIRADO", "OFICINA", "SUCATA"]
CONFERENCIA = ["PENDENTE", "CONFERIDO", "NÃO LOCALIZADO"]


def estado_inicial(uid, local="GALPÃO 297"):
    return {
        "uid": uid,
        "status": "DISPONÍVEL",
        "local": local,
        "ult_acao": "CADASTRO",
        "ult_requisicao": "",
        "ult_mov": "",
        "conferido": "PENDENTE",
        "data_conf": "",
        "conferido_por": "",
        "obs_campo": "",
        "historico": [],
    }
