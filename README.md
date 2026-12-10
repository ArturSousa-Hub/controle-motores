# Controle de Motores Sobressalentes – Galpão 297

Cada motor tem uma etiqueta com QR Code. O QR abre no celular a página do motor, **sem login**.
Quem movimenta se identifica pela **requisição**. Data e hora são gravadas pelo servidor.

- **Site:** GitHub Pages, gerado a partir deste repositório.
- **Base de dados:** os arquivos em `dados/`. Cada registro de campo vira um commit, então o histórico do Git é a trilha de auditoria.
- **Gravação:** um Cloudflare Worker (plano gratuito) guarda o token do GitHub e grava no repositório. O token nunca vai para a página.

```
Celular ──QR──▶ GitHub Pages (página + cadastro publicado)
                     │  GET /estado    (status e histórico ao vivo)
                     │  POST /registrar
                     ▼
              Cloudflare Worker ──API do GitHub──▶ commit em dados/estado/MTR-xxxx.json
                                                        │
                                   GitHub Action ◀──────┘  valida e republica o site (~1 min)
```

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
  construir.py              valida dados/ e monta o site em _site/ (roda na Action)
  gerar_etiquetas.py        PDF A4 de etiquetas 3 × 7 na ordem de campo
  empacotar_worker.py       gera worker/dist/worker.js
  migrar_planilha.py        migração única a partir do Motores_Consolidado.xlsx (já feita)
.github/workflows/
  publicar.yml              a cada push na main: valida e publica o Pages
  validar.yml               em pull requests: valida dados, testa o Worker
```

`site/js/regras.js` (transições de status e validação) é **o mesmo arquivo** na página e no Worker.

## Implantação (uma vez)

### 1. Repositório e GitHub Pages
1. Envie este conteúdo para o repositório (público).
2. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
3. Aba **Actions** → "Publicar site" → *Run workflow*. Ao terminar, o site fica em
   `https://<usuario>.github.io/<repositorio>/`. Sem o Worker ele abre em **modo teste**: as gravações ficam só no navegador.

### 2. Token do GitHub (só para o Worker)
**Settings da sua conta → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**
- Repository access: **Only select repositories** → este repositório.
- Permissions → Repository → **Contents: Read and write**. Nada mais.
- Validade: até 1 ano. Anote a data para renovar.

### 3. Cloudflare Worker (conta gratuita)
1. Em dash.cloudflare.com: **Workers & Pages → Create → Worker** → nome `controle-motores` → Deploy.
2. **Edit code**: apague o exemplo, cole o conteúdo de `worker/dist/worker.js` e clique em **Deploy**.
3. **Settings → Variables and Secrets**:

   | Nome | Tipo | Valor |
   |---|---|---|
   | `GITHUB_TOKEN` | Secret | o token do passo 2 |
   | `REPO` | Text | `usuario/repositorio` |
   | `BRANCH` | Text | `main` |
   | `ORIGENS` | Text | `https://usuario.github.io` (só a origem, sem o caminho) |
   | `FUSO` | Text | `America/Sao_Paulo` |
   | `REQ_REGEX` | Text | `^[A-Z0-9][A-Z0-9\-/.]{3,29}$` |

4. Anote a URL do Worker (`https://controle-motores.<sua-conta>.workers.dev`).
5. Recomendado: **Security → WAF → Rate limiting rules** com limite de POST em `/registrar`.

*(Pela linha de comando, a alternativa é editar `worker/wrangler.toml`, rodar `npx wrangler deploy` e depois `npx wrangler secret put GITHUB_TOKEN`.)*

### 4. Ligar o site ao Worker
**Settings → Secrets and variables → Actions → Variables → New repository variable**
`URL_API` = URL do Worker. Rode "Publicar site" de novo. O rodapé da página passa a mostrar a data da publicação, e a faixa amarela de teste some.

### 5. Testar antes de imprimir
1. No celular, abra `https://usuario.github.io/repositorio/?uid=MTR-0002`.
2. Faça uma retirada e uma devolução com requisição de teste e confira os 2 commits em `dados/estado/MTR-0002.json`.
3. Tente uma ação proibida (ex.: devolver um motor disponível): o Worker recusa.
4. Desfaça o teste: edite o `MTR-0002.json` voltando ao estado inicial, ou reverta os commits.

### 6. Etiquetas
```
python ferramentas/construir.py --url-site https://usuario.github.io/repositorio/
python ferramentas/gerar_etiquetas.py --ordem campo --reserva 9
```
Também é possível pelo navegador em `…/etiquetas/`. Enquanto a URL for o modelo (`USUARIO.github.io`), o PDF sai marcado "TESTE – NÃO COLAR".
A URL do GitHub Pages é estável enquanto o nome do usuário e o do repositório não mudarem.

## Uso no dia a dia

- **Campo:** leia o QR → escolha a ação permitida → requisição + localização (+ observação) → confirmar.
  Disponível → Retirada/Oficina/Sucata · Retirado → Devolução/Oficina/Sucata · Oficina → Devolução/Sucata · Sucata é final.
- **Conferência de campo:** Confere, Corrigir (vai para a observação de campo; o cadastro não muda sozinho) ou Não localizado.
- **Planilhas:** no rodapé da página há links para `motores_excel.csv` (cadastro + status) e `historico_excel.csv`, prontos para o Excel.
- **Corrigir o cadastro:** edite `dados/cadastro.csv` no próprio GitHub (lápis → *Commit changes*). A Action valida.
  Se algo estiver errado (UID repetido, formato inválido), o site **não** é republicado e o erro aparece na aba Actions.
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
- **Diretrizes da empresa:** confirme com a TI se dados de ativos podem ficar em serviço externo público (GitHub/Cloudflare).
