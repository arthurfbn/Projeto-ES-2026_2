# Setup do ambiente — Shavey

Checklist para deixar contas, máquinas e segredos prontos antes do primeiro código. Marque cada item ao concluir. Menus de serviços externos mudam com frequência: se um nome não bater, procure a opção equivalente.

Legenda: **[A]** Arthur · **[B]** Bruno · **[A+B]** os dois

Tudo aqui é **gratuito** e não pede cartão de crédito (ADR-0015).

---

## 1. Marca [A] (sem custo)

> Domínio próprio fica para depois do MVP (ADR-0015). O app roda em `*.vercel.app`.

1. Busque "SHAVEY" no INPI (busca.inpi.gov.br → Marca), em Radical e Exata, olhando as classes 9, 42 e 35. Anote se aparecer algo.
2. Procure `shavey`, `shaveyapp` e `shavey.app` no Instagram; se estiver livre, crie a conta para reservar o nome.

## 2. GitHub [A]

> ✅ 2.1 e 2.2 concluídos em 16/11.

### 2.1 Adicionar o Bruno
1. Repositório → **Settings → Collaborators** → **Add people**.
2. Busque o usuário do Bruno e envie o convite. Ele precisa aceitar pelo e-mail ou em github.com/notifications.

### 2.2 Proteção contra vazamento de segredos (obrigatório: repo público)
1. **Settings → Code security** (ou "Advanced Security").
2. Ative **Secret scanning** e **Push protection**.
3. Ative **Dependabot alerts** e **Dependabot security updates**.

### 2.3 Proteção da `main` e da `develop` — ✅ `main` concluída
1. **Settings → Rules → Rulesets → New branch ruleset**, alvos `main` e `develop` (ADR-0020).
2. Marque: **Require a pull request before merging**, **Require status checks to pass** (selecionar o job do CI quando existir), **Block force pushes**.
3. Para o Ship/Show (ADR-0009), deixe "Required approvals" em **0**; a revisão do Ask é combinada entre vocês.

### 2.4 Labels para as issues
Com o `gh` instalado (seção 7), na pasta do repo:
```bash
gh label create feature --color 0E8A16
gh label create ask --color B83A2B --description "Revisão obrigatória antes do merge"
gh label create show --color C9973F --description "Merge após CI, revisão depois"
gh label create ship --color 17293F --description "Trivial"
gh label create identidade --color BFD4F2
gh label create barbearias --color BFD4F2
gh label create agenda --color BFD4F2
gh label create pagamentos --color BFD4F2
gh label create comissoes --color BFD4F2
gh label create infra --color D4C5F9
```

---

## 3. Railway (API + Postgres) [B]

> Conta do Bruno, no trial gratuito (ADR-0016).

1. Bruno entra em railway.com com o GitHub dele e anota **a data de início do trial** e o crédito restante (**Account → Usage**).
2. **New Project → Database → PostgreSQL**. Renomeie o projeto para `shavey`.
3. Convide o Arthur em **Project Settings → Members**, se o plano permitir.
4. O serviço da API é criado depois do scaffold:
   - **New → GitHub Repo → Projeto-ES-2026_2** (o Bruno precisa autorizar o Railway a ver o repositório do arthurfbn);
   - **Settings → Source → Root Directory**: deixe a raiz do repositório (o monorepo precisa do workspace inteiro);
   - **Settings → Config-as-code → Railway Config File**: `/apps/api/railway.json` (build, migrations no pre-deploy, start e healthcheck `/health`);
   - **Variables**: `DATABASE_URL = ${{Postgres.DATABASE_URL}}`, `NODE_ENV = production` e as demais da seção 9;
   - **Settings → Networking → Generate Domain**: sai a URL `*.up.railway.app`. Cole essa URL em `apps/web/vercel.json`, no lugar de `TROCAR-PELA-URL-DA-API`, e faça um PR.
5. Toda semana, confira **Usage**. Se o trial for acabar antes de 09/12, aplique o plano B.

## 4. Plano B: Neon + Render (só se o trial do Railway acabar)

1. **Neon** (neon.tech, conta GitHub, plano Free): projeto `shavey`; guarde as strings **pooled** (`DATABASE_URL`) e **direta** (`DIRECT_URL`).
2. **Render** (render.com, plano Free): **New → Web Service → Projeto-ES-2026_2**, instância Free, Health Check `/health`, mesmas variáveis. Dorme após 15 min sem uso.
3. Exporte os dados do Railway com `pg_dump` e importe no Neon com `psql`.
4. Troque a URL da API no `apps/web/vercel.json`.

## 5. Vercel (web gratuita) [A]

1. Crie a conta em vercel.com → **Continue with GitHub** (conta arthurfbn), plano **Hobby**.
2. Ao pedir acesso ao GitHub, escolha **Only select repositories → Projeto-ES-2026_2**.
3. O projeto é importado no scaffold, quando existir `apps/web`: **Add New → Project → Projeto-ES-2026_2**, **Root Directory** = `apps/web`, framework **Vite** (a Vercel detecta o pnpm e o workspace; deixe ligada a opção de incluir arquivos fora da pasta raiz). Em **Settings → Domains**, ajuste o subdomínio gratuito para algo como `shavey.vercel.app` (se estiver livre).
4. O `apps/web/vercel.json` (criado no scaffold) faz o proxy `/api/*` → URL da API no Railway. É isso que mantém o cookie de sessão funcionando sem domínio próprio.
5. Se commits do Bruno forem barrados ("commit author não tem acesso"), siga o plano B do ADR-0009 (deploy via GitHub Actions com `VERCEL_TOKEN`).

## 5b. Stripe (pagamentos em teste) [A]

1. Crie a conta em dashboard.stripe.com/register, país **Brasil**. Não ative a conta para pagamentos reais: tudo em **modo teste / sandbox**.
2. **Developers → API keys** (modo teste): anote `pk_test_...` e `sk_test_...`.
3. **Settings → Branding**: nome "Shavey", cor primária `#17293F`, destaque `#C9973F`, ícone exportado de `docs/brand/shavey-simbolo-negativo.svg` como PNG.
4. Convide o Bruno em **Settings → Team** (papel Developer).
5. **Webhooks (um por ambiente, na mesma conta de teste).** Em **Developers → Webhooks → Add endpoint**, com os eventos `checkout.session.completed` e `checkout.session.expired`:

   | Ambiente | URL do endpoint |
   |---|---|
   | `develop` | `https://projeto-es-20262-develop-96aec1f9.up.railway.app/webhooks/payments/stripe` |
   | `production` | `https://projeto-es-20262-production.up.railway.app/webhooks/payments/stripe` |

   - Aponte direto para o Railway, não para o `/api` da Vercel.
   - Cada endpoint tem o seu **Signing secret** (`whsec_...`), que vai no `STRIPE_WEBHOOK_SECRET` do ambiente dele.
   - A `sk_test_...` é a mesma nos dois ambientes. A API recusa `sk_live_` (ADR-0007): até a produção usa modo teste.
   - Os dois endpoints recebem os eventos um do outro. Isso não causa problema: a API responde 200 e ignora pagamento que não é dela.
6. **No Railway** (ambiente → serviço da API → **Variables**): `STRIPE_SECRET_KEY` e `STRIPE_WEBHOOK_SECRET`, sempre as duas juntas, e depois **Deploy**. Sem elas, o pagamento online responde "indisponível" e o webhook responde 503.
7. **Teste:** no site do ambiente, agende com "Online agora" → cartão `4242 4242 4242 4242`, qualquer data futura e qualquer CVC → "Pagamento confirmado.". Em **Developers → Webhooks → endpoint**, a entrega deve estar com 200.
   - 400 = `whsec_` de outro endpoint.
   - 503 = faltou variável.

## 6. Sentry (erros) [A ou B]

1. Crie a conta em sentry.io (plano Developer, gratuito) e uma organização `shavey`.
2. **Projects → Create project**:
   - plataforma **Vue** → nome `shavey-web`;
   - plataforma **Node.js** (ou Fastify, se aparecer) → nome `shavey-api`.
3. Anote o **DSN** de cada um (Project Settings → Client Keys).
4. Convide o outro em **Settings → Members**.

---

## 7. Ferramentas na máquina [A+B] — ✅ concluído (Arthur)

### Windows (PowerShell)
```powershell
winget install Git.Git
winget install OpenJS.NodeJS.LTS
winget install Docker.DockerDesktop
winget install GitHub.cli
winget install Microsoft.VisualStudioCode
```
- **Stripe CLI:** baixe o `.zip` para Windows em github.com/stripe/stripe-cli/releases, extraia `stripe.exe` numa pasta (ex.: `C:\tools\stripe`) e adicione essa pasta ao `PATH`. (Ou `scoop install stripe` se usar Scoop.)
- Docker Desktop no Windows exige **WSL 2**: aceite a instalação quando ele pedir e reinicie.

### macOS (Homebrew)
```bash
brew install git node gh stripe/stripe-cli/stripe
brew install --cask docker visual-studio-code
```

### Linux (Debian/Ubuntu)
Node via nvm (`nvm install --lts`), Docker Engine pelo repositório oficial, `gh` e Stripe CLI pelos repositórios apt indicados nas documentações oficiais.

### Depois de instalar (todos os sistemas)
```bash
node -v                 # deve mostrar a LTS atual (v24.x ou superior)
corepack enable
corepack prepare pnpm@latest --activate
pnpm -v
docker run --rm hello-world   # confirma que o Docker funciona
gh auth login           # GitHub.com → HTTPS → login pelo navegador, com a conta certa
stripe login            # abre o navegador e pareia com a conta Stripe
```

### Claude Code
Instale seguindo a documentação oficial (docs.claude.com → Claude Code → instalação) e faça login. Ao abrir dentro da pasta do repositório, ele carrega o `CLAUDE.md` e as skills de `.claude/skills/` automaticamente.

### VS Code — extensões
Vue (Official) · Tailwind CSS IntelliSense · ESLint · Prettier · Prisma · Playwright Test · EditorConfig · GitLens (opcional)

---

## 8. Git com a conta certa [A+B] — ✅ concluído (Arthur)

Na pasta do repositório (vale só para ele):
```bash
git config user.name "Seu Nome"
git config user.email "email-da-sua-conta-github"
git config pull.rebase true          # trunk-based: rebase em vez de merge ao puxar
git config core.autocrlf input       # Windows: evita diffs de fim de linha (use "true" se preferir CRLF no editor)
```
Confira: `git config user.email`.

---

## 9. Segredos [A]

Guarde num gerenciador de senhas compartilhado (ex.: Bitwarden com uma coleção "Shavey" para os dois). **Nunca** em arquivo do repositório, issue, PR ou chat.

| Variável | Onde vai | Como obter |
|---|---|---|
| `DATABASE_URL` | Railway (API) | `${{Postgres.DATABASE_URL}}` |
| `SESSION_SECRET` | Railway (API) | gerar (abaixo) |
| `STRIPE_SECRET_KEY` | Railway (API), `develop` e `production` | Stripe → API keys (`sk_test_...`), a mesma nos dois |
| `STRIPE_WEBHOOK_SECRET` | Railway (API), `develop` e `production` | o `whsec_...` do endpoint **daquele** ambiente (seção 5b) |
| `SEED_DEMO_PASSWORD` | só na sua máquina, ao rodar a seed | senha das contas `@shavey.test` (seção 11) |
| `SENTRY_DSN` | Railway (API) | Sentry → `shavey-api` |
| `API_URL` (rewrite) | `apps/web/vercel.json` | URL `*.up.railway.app` (não é segredo) |
| `VITE_SENTRY_DSN` | Vercel (web) | Sentry → `shavey-web` |

Gerar o `SESSION_SECRET`:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Variáveis `VITE_*` são públicas (vão para o navegador): nunca coloque segredo nelas. A web não precisa de chave do Stripe: o Checkout é hospedado pelo Stripe, e a API devolve a URL dele.

---

## 10. Alinhamento da dupla (30 min) [A+B]

1. Bruno lê antes: `README.md`, `CLAUDE.md`, `docs/CONTEXT.md`, `docs/design-system.md` e ADRs 0011–0014. Discordâncias viram conversa agora, não depois do código.
2. Combinem:
   - sincronização diária curta (ex.: 15 min, horário fixo);
   - prazo de revisão de PR "Ask": no mesmo dia;
   - canal para avisar "main quebrou" (prioridade zero).
3. Divisão inicial da semana 1:
   - **Arthur:** scaffold do monorepo + CI + walking skeleton (API `/health` no Railway ↔ página na Vercel via `/api`).
   - **Bruno:** schema Prisma completo + seed, a partir do `CONTEXT.md`.
   - Depois: fatias de cadastro/login/visões e cadastro de barbearia, alternadas.
4. Criem as issues da semana 1 (skill `spec-e-tickets`) e atribuam.

---

## 11. Ambiente de homologação da `develop` [A+B] (ADR-0020)

### GitHub
1. A branch padrão **continua `main`** (produção). Ao abrir PR de fatia pelo site, troque a base para `develop`.
2. Ruleset da seção 2.3 incluindo a `develop` (PR obrigatório + os dois checks do CI).

### Railway
1. No projeto `shavey`: **Environments → New Environment → Duplicate `production`**, nome `develop`. Isso cria **outro Postgres**, com dados separados.
2. No ambiente `develop`, serviço da API: **Settings → Source → Branch** = `develop`.
3. **Variables** (só deste ambiente): `DATABASE_URL = ${{Postgres.DATABASE_URL}}`, `NODE_ENV = production`, `SENTRY_DSN` (o mesmo da API) e `WEB_ORIGINS` = URL da Vercel da `develop` (item abaixo).
4. **Settings → Networking → Generate Domain**: anote a URL `*.up.railway.app` da API da `develop`.
5. O pre-deploy aplica as migrations (`railway.json`). Confira `/health` da nova URL.
6. Dois ambientes consomem o trial em dobro: acompanhe **Usage**.

### Vercel
1. **Settings → Domains → Add**: um subdomínio gratuito para a `develop` (ex.: `shavey-develop.vercel.app`) e, em **Git Branch**, escolha `develop`.
2. Passe as duas URLs (domínio da `develop` e API da `develop`) para atualizar o `apps/web/vercel.json`: a regra `has` por host manda esse domínio (e os previews) para a API da `develop`.
3. **Settings → Git → Production Branch** continua `main`.

### Produção (`main`)
- No Railway, ambiente `production`, serviço da API: `WEB_ORIGINS` = URL de produção da Vercel.

### Seed da demo num ambiente do Railway
A seed cria as contas `@shavey.test`, as barbearias da demo e a comissão "Padrão 40%". É idempotente: num banco já semeado, ela acrescenta só o que faltar (por exemplo, a comissão).

Depois dela vem o **histórico** (spec 004, R24): atendimentos desde 23/11 para os painéis, atendimentos **de hoje** e um agendamento de `cliente06` para **amanhã às 11:00**. As datas contam a partir de quando a seed roda, e o histórico entra **uma vez por banco**: rodar de novo não refaz nada. Por isso, rode a seed no próprio dia em que for usar os dados.

**Pelo Railway SSH (sem URL pública do banco).** O container da API já tem a `DATABASE_URL` interna:
```
railway login
railway link                 # projeto → ambiente (develop ou production) → serviço da API
railway ssh                  # abre um shell no container da API
read -s SEED_DEMO_PASSWORD && export SEED_DEMO_PASSWORD   # cole a senha da demo; só vale para contas novas
pnpm --filter @shavey/api db:seed
```
A saída esperada termina em "Histórico da demo criado". Se aparecer `tsx: not found`, rode `cd apps/api && npx -y tsx prisma/seed.ts`.

**Pela URL pública do banco:**

1. Ambiente → serviço **Postgres** → **Variables**: copie a `DATABASE_PUBLIC_URL`.
   - Se ela não existir, habilite o **TCP Proxy** em **Settings → Networking**.
   - A `DATABASE_URL` (host `postgres.railway.internal`) só funciona dentro do Railway.
2. Na sua máquina, em `apps/api`:
   ```
   DATABASE_URL="<DATABASE_PUBLIC_URL>" SEED_DEMO_PASSWORD="<senha da demo>" pnpm db:seed
   ```
3. Alternativa com o Railway CLI, sem colar a URL: `railway link` (projeto e ambiente) → `railway status` (nome do serviço Postgres) → com `SEED_DEMO_PASSWORD` exportada na sessão:
   ```
   railway run -s <serviço Postgres> bash -c 'DATABASE_URL="$DATABASE_PUBLIC_URL" pnpm --filter @shavey/api db:seed'
   ```

## Pronto para começar quando
- [ ] Bruno aceitou o convite do repositório
- [ ] Secret scanning e push protection ativos
- [ ] Postgres criado no Railway do Bruno (data de fim do trial anotada)
- [ ] Conta Vercel ligada ao repositório
- [ ] Chaves de teste do Stripe guardadas
- [ ] DSNs do Sentry guardados
- [ ] `node`, `pnpm`, `docker`, `gh`, `stripe` funcionando nas duas máquinas
- [ ] Git configurado com a conta certa nas duas máquinas
- [ ] Issues da semana 1 criadas
