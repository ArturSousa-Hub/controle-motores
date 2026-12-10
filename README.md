# Controle de Motores Sobressalentes – Galpão 297

Sistema de controle dos motores elétricos sobressalentes do galpão 297.

Cada motor recebe uma etiqueta com QR Code e um código fixo (UID `MTR-0001`, `MTR-0002`…). Ao ler o QR com o celular, abre-se a página do motor com seus dados de identificação (JDE, matrícula, nº de série, TAG), a ficha técnica, o status atual e o histórico de movimentações.

Pela própria página, sem login, é possível registrar:

- **Retirada**, **devolução**, envio para **oficina** e baixa como **sucata**, sempre com o nº da **requisição** (que identifica quem fez a movimentação), a **localização** e uma **observação**. Data e hora são gravadas automaticamente.
- **Conferência de campo**, para confirmar ou corrigir os dados do motor durante a etiquetagem.

Só aparecem as ações permitidas para o status atual do motor (por exemplo, um motor disponível não pode ser devolvido, e um motor baixado como sucata não pode mais ser movimentado).

Este repositório é a base de dados do sistema: o cadastro dos motores fica em `dados/cadastro.csv` e o status e o histórico de cada motor em `dados/estado/`. Cada movimentação registrada em campo vira um commit, formando um histórico completo e rastreável.

Site: https://controle-motores-yozd.onrender.com
