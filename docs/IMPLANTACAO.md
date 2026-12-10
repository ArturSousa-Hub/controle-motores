# Implantação e operação – Controle de Motores Sobressalentes

Cada motor tem uma etiqueta com QR Code. O QR abre no celular a página do motor, **sem login**.
Quem movimenta se identifica pela **requisição**; data e hora são gravadas pelo servidor.

| Papel | Onde | Custo |
|---|---|---|
| **Base de dados** | este repositório (`dados/`) – cada registro de campo é um commit | GitHub gratuito |
| **Site** | Render, site estático gerado a partir do repositório | plano gratuito |
| **Gravação** | Cloudflare Worker: guarda o token do GitHub e grava os registros | plano gratuito |

```
Celular ──QR──▶ Site no Render (página + cadastro publicado)
                     │  GET /estado     status e histórico ao vivo
                     │  POST /registrar
                     ▼
              Cloudflare Worker ──API do GitHub──▶ commit em dados/estado/MTR-xxxx.json

Editar dados/cadastro.csv ou site/ ──push──▶ Render reconstrói o site (~1 min)
Todo dia às 06:17 ──GitHub Action──▶ Render reconstrói (atualiza as planilhas de exportação)
```

Os registros de campo **não** disparam build no Render: a página lê o status ao vivo no Worker. Isso poupa os
minutos de build do plano gratuito.

## Estrutura

```
dados/
  cadastro.csv              identificação e dados técnicos (editado pelos membros)
  estado/MTR-xxxx.json      status, local, conferência e histórico (escrito só pelo Worker)
site/                       página do motor (index.html, css/, js/) e gerador de etiquetas (etiquetas/)
worker/
  src/index.js              Worker: GET /estado e POST /registrar
  dist/worker.js            o mesmo em um arquivo só, para colar no painel da Cloudflare
  wrangler.toml             configuração para publicar pela linha de comando (opcional)
  test/                     teste automático e servidor local
ferramentas/
  construir.py              valida dados/ e monta o site em _site/ (comando de build do Render)
  gerar_etiquetas.py        PDF A4 de etiquetas 3 × 7 na ordem de campo
  empacotar_worker.py       gera worker/dist/worker.js
  migrar_planilha.py        migração única a partir do Motores_Consolidado.xlsx (já feita)
render.yaml                 configuração do site no Render (Blueprint)
.github/workflows/
  validar.yml               a cada push/PR: valida dados e testa o Worker
  atualizar-site.yml        build diário no Render (deploy hook)
```

`site/js/regras.js` (transições de status e validação) é **o mesmo arquivo** na página e no Worker.

## Implantação (uma vez)

### 1. Repositório no GitHub
Crie o repositório **público** (ex.: `controle-motores`) e envie este conteúdo.

### 2. Site no Render
1. Em dashboard.render.com: **New → Blueprint** → conecte a conta do GitHub → escolha o repositório.
   O Render lê o `render.yaml` e cria o site estático `controle-motores`.
2. Quando pedir `URL_API`, deixe em branco por enquanto (o site sobe em **modo teste**: gravações só no navegador).
3. Ao terminar o primeiro deploy, anote o endereço: `https://controle-motores-yozd.onrender.com` (ou o nome que o Render der).
   O build usa `python3` (só a biblioteca padrão). Se o log acusar falta de Python, troque o buildCommand por
   `python ferramentas/construir.py --saida _site`.

### 3. Token do GitHub (só para o Worker)
**Settings da sua conta → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**
- Repository access: **Only select repositories** → este repositório.
- Permissions → Repository → **Contents: Read and write**. Nada mais.
- Validade: até 1 ano (anote para renovar).

### 4. Cloudflare Worker (conta gratuita)
1. Em dash.cloudflare.com: **Workers & Pages → Create → Worker** → nome `controle-motores` → Deploy.
2. **Edit code**: apague o exemplo, cole o conteúdo de `worker/dist/worker.js` e clique em **Deploy**.
3. **Settings → Variables and Secrets**:

   | Nome | Tipo | Valor |
   |---|---|---|
   | `GITHUB_TOKEN` | Secret | o token do passo 3 |
   | `REPO` | Text | `ArturSousa-Hub/controle-motores` |
   | `BRANCH` | Text | `main` |
   | `ORIGENS` | Text | `https://controle-motores-yozd.onrender.com` (endereço do passo 2, sem barra no fim) |
   | `FUSO` | Text | `America/Sao_Paulo` |
   | `REQ_REGEX` | Text | `^[A-Z0-9][A-Z0-9\-/.]{3,29}$` |

4. Anote a URL do Worker (`https://controle-motores.<sua-conta>.workers.dev`).
5. Recomendado: **Security → WAF → Rate limiting rules** limitando POST em `/registrar`.

*(Alternativa pela linha de comando: editar `worker/wrangler.toml`, `npx wrangler deploy` e `npx wrangler secret put GITHUB_TOKEN`.)*

### 5. Ligar o site ao Worker
No Render: site → **Environment** → `URL_API` = URL do Worker → **Save, rebuild and deploy**.
A faixa amarela de teste some e o rodapé mostra a data da publicação.

### 6. Build diário
No Render: site → **Settings → Deploy Hook** → copie a URL.
No GitHub: **Settings → Secrets and variables → Actions → New repository secret** `RENDER_DEPLOY_HOOK` = essa URL.
Teste em **Actions → Atualizar site (diário) → Run workflow**.

### 7. Testar antes de imprimir
1. No celular, abra `https://controle-motores-yozd.onrender.com/?uid=MTR-0002`.
2. Faça uma retirada e uma devolução com requisição de teste e confira os 2 commits em `dados/estado/MTR-0002.json`.
3. Tente uma ação proibida (ex.: devolver um motor disponível): o Worker recusa.
4. Desfaça o teste: reverta os commits ou volte o `MTR-0002.json` ao estado inicial.

### 8. Etiquetas
Pelo navegador em `…onrender.com/etiquetas/`, ou:
```
python ferramentas/construir.py --url-site https://controle-motores-yozd.onrender.com/
python ferramentas/gerar_etiquetas.py --ordem campo --reserva 9
```
Enquanto a URL for o modelo (`SEU-SITE.onrender.com`), o PDF sai marcado "TESTE – NÃO COLAR".
O endereço do Render é fixo enquanto o nome do serviço não mudar; um domínio próprio pode ser ligado depois sem
reimprimir, desde que o endereço antigo continue ativo.

## Uso no dia a dia

- **Campo:** leia o QR → escolha a ação permitida → requisição + localização (+ observação) → confirmar.
  Disponível → Retirada/Oficina/Sucata · Retirado → Devolução/Oficina/Sucata · Oficina → Devolução/Sucata · Sucata é final.
- **Conferência de campo:** Confere, Corrigir (vai para a observação de campo; o cadastro não muda sozinho) ou Não localizado.
- **Planilhas:** no rodapé da página há links para `motores_excel.csv` (cadastro + status) e `historico_excel.csv`, prontos para o Excel.
- **Corrigir o cadastro:** edite `dados/cadastro.csv` no próprio GitHub (lápis → *Commit changes*). O Render reconstrói o site.
  Se algo estiver errado (UID repetido, formato inválido), o build falha, o site continua na versão anterior e o erro
  aparece no log do Render e na aba Actions do GitHub.
  - Pelo Excel: cuidado com zeros à esquerda (matrícula `044898`). Importe como texto e salve como **CSV UTF-8**.
- **Motor novo:** acrescente uma linha no `cadastro.csv` com o próximo UID livre (**MTR-0193**). O estado é criado no primeiro registro.
  Um UID nunca é renumerado nem reaproveitado.
- **Nunca edite `dados/estado/` à mão**, a não ser para desfazer um registro de teste.

## Testar no computador

```
python ferramentas/construir.py                          # monta _site/ em modo teste
python -m http.server 8000 -d _site                      # http://localhost:8000/?uid=MTR-0002
node worker/test/servidor_local.mjs                      # Worker local gravando em dados/estado/
#  → http://localhost:8000/?uid=MTR-0002&api=http://127.0.0.1:8787
node worker/test/teste_worker.mjs                        # teste automático do Worker
```
Fotos (opcional): crie `fotos/MTR-xxxx/*.jpg`. O construir.py publica a pasta e a página mostra as fotos.
Use fotos reduzidas (~800 px) para não pesar o repositório.

## Segurança: o que este desenho garante e o que não garante

- **Repositório e site são públicos.** Cadastro, status, requisições e histórico podem ser vistos por qualquer pessoa.
  No campo "Conferido por", use matrícula ou iniciais, não nomes.
- **Não há login.** Quem tiver o link pode registrar. O Worker confere o formato da requisição e as transições, e limita a frequência por IP.
- **Trilha imutável:** cada registro é um commit com data e hora do servidor. Um registro indevido pode ser revertido, mas não apagado do histórico.
- **O token fica só no Worker**, com acesso a este repositório apenas. Se vazar, revogue no GitHub e gere outro.
- **Diretrizes da empresa:** confirme com a TI se dados de ativos podem ficar em serviços externos públicos (GitHub, Render, Cloudflare).
