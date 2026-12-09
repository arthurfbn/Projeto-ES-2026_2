<p align="center"><img src="docs/brand/shavey-simbolo.svg" alt="Símbolo da Shavey: maquininha de cortar inclinada" width="96"></p>

<h1 align="center">shavey</h1>

<p align="center"><em>Passa a máquina na fila.</em></p>

> Agendamento e gestão de barbearias com transparência para quem corta cabelo. MVP desenvolvido na disciplina de Engenharia de Software (UNIFESP · ICT · 2026/2), pensado como base de um produto comercial: **site primeiro, app depois**.

[![release](https://img.shields.io/github/v/release/arthurfbn/Projeto-ES-2026_2)](https://github.com/arthurfbn/Projeto-ES-2026_2/releases) [![CI](https://github.com/arthurfbn/Projeto-ES-2026_2/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/arthurfbn/Projeto-ES-2026_2/actions/workflows/ci.yml)

## Sumário
- [Problema](#problema)
- [O que o MVP entrega](#o-que-o-mvp-entrega)
- [Andamento](#andamento)
- [Diferenciais](#diferenciais)
- [Impacto social — ODS 8](#impacto-social--ods-8)
- [Identidade visual](#identidade-visual)
- [Stack](#stack)
- [Arquitetura](#arquitetura)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Como rodar](#como-rodar)
- [Como trabalhamos](#como-trabalhamos)
- [Métricas](#métricas)
- [Documentação](#documentação)
- [Equipe](#equipe)

## Problema
O setor de barbearias é majoritariamente informal: agendas no WhatsApp e no caderno, acordos de comissão verbais e instáveis, dificuldade de comprovar jornada e ganhos e conflitos de horário para barbeiros que trabalham em mais de um lugar. Cancelamentos de última hora e faltas viram prejuízo direto do barbeiro.

O Shavey atende várias barbearias ao mesmo tempo e foi desenhado em torno da relação de trabalho do barbeiro.

## O que o MVP entrega
Uma mesma conta pode atuar em três perfis, alternando entre visões:

| Perfil | O quê |
|---|---|
| **Cliente** | Encontrar barbearias, escolher serviço e barbeiro, agendar um horário livre, pagar online ou no local, cancelar seguindo a política, avaliar o atendimento |
| **Gerente** | Cadastrar a barbearia, serviços (preço e duração padrão), vínculos com barbeiros (com preço e duração por barbeiro) e regras de comissão; acompanhar a agenda; registrar pagamentos no local; decidir contestações; painel por barbearia e geral com faturamento, resultado, margem, comissões, cancelamentos e não comparecimentos |
| **Barbeiro** | Definir disponibilidade por barbearia, ver uma agenda única entre barbearias, conduzir atendimentos e acompanhar um painel de faturamento gerado, comissão, gorjetas, margem, ticket médio e avaliações, com filtros por período, cliente e barbearia |

**Regras centrais:** horários em passos de 15 min sem conflito entre barbearias · pagamento online (confirma ao pagar) ou no local (confirma na hora) · cancelamento sem custo até 24h antes e com reembolso de 75%, 50% ou 25% conforme a proximidade (nada com 1h ou menos; agendamentos feitos para menos de 24h depois reembolsam tudo até 1h antes) · cancelamento ou falta sem pagamento gera cobrança em aberto que impede agendar em qualquer barbearia · todo pagamento, inclusive em dinheiro, é registrado e pode ser contestado.

Cronograma: [`docs/plano-mvp.md`](docs/plano-mvp.md) — 3 semanas, apresentação em 09/12/2026.

## Andamento
Uma release por semana na `main`, com tag e [GitHub Release](https://github.com/arthurfbn/Projeto-ES-2026_2/releases) ([ADR-0024](docs/adr/0024-versionamento-semantico-e-releases.md)):

| Versão | Data | O que entrou |
|---|---|---|
| **v0.1.0** | 27/11 | Contas e sessão, tema claro/escuro, barbearia com endereço, serviços, convites, vínculos com preço e duração por barbeiro, turno e disponibilidade ([spec 001](docs/specs/001-contas-e-montagem-da-barbearia.md), [spec 002](docs/specs/002-nome-e-endereco-da-barbearia.md)) |
| **v0.2.0** | 04/12 | Horários livres, busca e página da barbearia, agendamento pagando no local ou online (Stripe), agenda do barbeiro e do gerente, atendimento, catálogo de comissões e lançamento ao concluir ([spec 003](docs/specs/003-agenda-pagamento-e-comissao.md)) |
| **v0.3.0** | 07/12 | Cancelamento com política e avisos, fechamento de agenda, remarcação, diária, avaliações, reembolso e cobrança em aberto, quitação e restrição, bloqueio, contestação, painéis do barbeiro e do gerente, proposta de comissão com aceite do barbeiro, E2E ([spec 004](docs/specs/004-protecao-da-renda-painel-e-qualidade.md)) |

**Ambientes** ([ADR-0020](docs/adr/0020-branch-develop-e-ambiente-de-homologacao.md)):

| Branch | Papel | Web | API + banco |
|---|---|---|---|
| `main` | produção (demo) | Vercel, domínio de produção | Railway, ambiente `production` |
| `develop` | homologação (fatias validadas juntas) | Vercel, domínio da `develop` | Railway, ambiente `develop` |

## Diferenciais
A agenda online, o lembrete e o controle de comissão já são comuns no mercado. O Shavey se diferencia por ser desenhado em torno do **barbeiro como trabalhador**, e não apenas do dono do estabelecimento:

1. **Um barbeiro, várias barbearias, uma agenda.** O mesmo profissional atende em mais de uma barbearia com uma conta só; o sistema impede conflito de horário *entre* barbearias, inclusive no banco de dados. Na **diária**, uma barbearia convida um barbeiro para um dia, e o aceite mostra os conflitos com a agenda dele nas outras barbearias e os resolve antes de confirmar.
2. **Comissão transparente para quem recebe.** Regras percentuais, fixas ou escalonadas, com vigência, ficam visíveis para o barbeiro, que acompanha sua comissão atualizada a cada atendimento. A escalonada é marginal: passar de faixa nunca diminui o que já foi ganho.
3. **Vínculo de trabalho formalizado.** Data de contratação, aprovação, exclusividade, turno e serviços/preços por barbeiro ficam registrados — histórico que o barbeiro pode usar para comprovar trabalho e renda.
4. **Proteção da renda contra cancelamentos e faltas.** Política de cancelamento por faixas aplicada automaticamente, com reembolso parcial no pagamento online e **cobrança em aberto** quando o cliente não pagou.
5. **Inadimplência vale para a rede inteira.** Cliente com cobrança em aberto não agenda em *nenhuma* barbearia da plataforma até quitar — algo que um sistema de barbearia isolada não consegue fazer.
6. **Todo pagamento conta, inclusive em dinheiro.** Pagamentos no local são registrados no app, com contestação mediada pelo gerente, de modo que comissão e faturamento refletem a realidade.
7. **Preço congelado.** Mudanças de tabela não alteram o que foi combinado em agendamentos já feitos.
8. **Uma conta, vários papéis.** A mesma pessoa pode ser cliente, barbeiro e gerente, alternando visões, sem cadastros duplicados.

> Diferenciais ainda a validar com barbearias e barbeiros reais — parte dos próximos passos do produto.

## Impacto social — ODS 8
Alinhado à **ODS 8 — Trabalho Decente e Crescimento Econômico**, metas 8.3, 8.5 e 8.8: o sistema formaliza o vínculo barbeiro ↔ barbearia, torna a remuneração (comissões, gorjetas, preço congelado) transparente e rastreável, protege a renda contra cancelamentos tardios e evita sobrecarga e conflito de jornada. A ODS está no modelo de dados, não colada por cima. Detalhes e rastreabilidade em [`docs/ods.md`](docs/ods.md).

## Identidade visual
A marca é uma **maquininha de cortar inclinada**, como na mão do barbeiro, com as duas listras do poste de barbearia na pegada. Wordmark `shavey` em minúsculas.

| Marinho | Latão | Vermelho poste | Papel |
|---|---|---|---|
| `#17293F` | `#C9973F` | `#B83A2B` | `#F4EDE1` |

- **Tipografia:** Bricolage Grotesque 800 nos títulos, Inter 400/600 no texto.
- **Forma:** cartões brancos sobre fundo papel, bordas `#E2D6C2`, cantos arredondados (12–28 px), sem gradientes.
- **Tema claro e escuro:** escuro com fundo marinho, ação em latão e símbolo negativo, todos os pares com contraste AA.
- **Voz:** direta e leve, com vocabulário de barbearia ("Máquina ligada, horário marcado"); sóbria quando o assunto é dinheiro.
- **Acessibilidade:** latão nunca é cor de texto sobre fundo claro (contraste 2,3:1).

Guia completo, tabela de contraste e tokens do Tailwind: [`docs/design-system.md`](docs/design-system.md).

## Stack
| Camada | Tecnologia | Hospedagem |
|---|---|---|
| Web | Vue 3, Vite, TypeScript, Vue Router, Pinia, TanStack Query, Tailwind v4, shadcn-vue | Vercel (preview por PR) |
| API | Node.js, Fastify 5, TypeScript, Zod, Prisma, pino | Railway (trial gratuito), servida pela Vercel em `/api` |
| Banco | PostgreSQL | Railway |
| Pagamentos | Stripe Checkout (modo teste) | — |
| Testes | Vitest, Vue Test Utils, MSW, Playwright | GitHub Actions |
| Erros | Sentry | — |

Monorepo com **pnpm workspaces**. Toda a infraestrutura roda em planos gratuitos ([ADR-0015](docs/adr/0015-hospedagem-gratuita.md), [ADR-0016](docs/adr/0016-api-e-banco-no-railway-conta-bruno.md)). Justificativas em [`docs/adr/`](docs/adr/).

## Arquitetura
Monólito modular com **Functional Core / Imperative Shell** ([ADR-0003](docs/adr/0003-monolito-modular-functional-core.md)). Cada módulo é um contexto do domínio e só fala com outro por portas, ligadas num único ponto de composição (`apps/api/src/server.ts`):

```mermaid
flowchart LR
  web["Web · Vue 3<br/>Vercel"] -- "/api + cookie de sessão" --> api
  subgraph api["API · Fastify · Railway"]
    identidade["identidade<br/>contas e sessão"]
    barbearias["barbearias<br/>serviços, convites, vínculos, diária"]
    agenda["agenda<br/>horários, agendamentos, cancelamento"]
    pagamentos["pagamentos<br/>no local e online"]
    comissoes["comissoes<br/>catálogo e lançamentos"]
    avisos["avisos<br/>dentro do sistema"]
  end
  agenda -- "catálogo de reserva" --> barbearias
  agenda -- "checkout online" --> pagamentos
  agenda -- "lança comissão" --> comissoes
  agenda -- "avisa gerentes e clientes" --> avisos
  barbearias -- "diária: fecha agenda" --> agenda
  barbearias -- "diária: ativa regra" --> comissoes
  pagamentos -- "confirma ou expira" --> agenda
  api --> db[("PostgreSQL<br/>Railway")]
  pagamentos <-- "Checkout e webhook" --> stripe["Stripe<br/>modo teste"]
```

- Cada módulo: `core/` (regras puras e testáveis) → `app/` (casos de uso) → `adapters/` (Prisma, Stripe) → `http/` (rotas). Um módulo nunca importa arquivos internos de outro nem lê tabelas de outro.
- Contratos de API (schemas Zod) compartilhados entre web e API em `packages/contracts`.
- Garantias críticas também no banco: constraints `EXCLUDE` impedem agendamentos sobrepostos do mesmo barbeiro e janelas de disponibilidade sobrepostas entre barbearias.

**Pagamento online** ([ADR-0007](docs/adr/0007-pagamentos-stripe-checkout.md), [ADR-0013](docs/adr/0013-confirmacao-e-forma-de-pagamento.md)): o horário fica reservado enquanto o cliente paga, e só o webhook confirma.

```mermaid
sequenceDiagram
  actor C as Cliente
  participant W as Web
  participant A as agenda
  participant P as pagamentos
  participant S as Stripe
  participant B as Barbeiro
  participant K as comissoes
  C->>W: escolhe serviço, barbeiro, horário e "pagar online"
  W->>A: POST /barbershops/:id/appointments
  A->>P: inicia checkout (porta)
  P->>S: cria sessão de Checkout (31 min)
  A-->>W: agendamento pendente + URL do Checkout
  C->>S: paga com cartão de teste
  S->>P: POST /webhooks/payments/stripe
  P->>P: valida assinatura e descarta evento repetido
  P->>A: confirma o agendamento (porta)
  Note over A,P: sem pagamento no prazo, o evento de expiração cancela o pendente e libera o horário
  B->>A: conclui o atendimento
  A->>K: lança a comissão pela regra vigente
```

**Sem dependência de fornecedor** ([ADR-0017](docs/adr/0017-fronteiras-de-dependencia.md)): todo serviço externo fica atrás de uma porta, e trocar um deles é escrever um adapter e mudar configuração.

| Serviço externo | Porta | Hoje | Trocar por outro exige |
|---|---|---|---|
| Pagamentos | `PaymentGateway` + `PaymentEventParser` | Stripe (teste) | novo adapter + variáveis |
| Banco | repositórios por módulo | Postgres no Railway | só `DATABASE_URL` (qualquer Postgres) |
| Erros | `ErrorReporter` | Sentry / console | novo adapter + variável |
| API | variáveis de ambiente | Railway | novo serviço + URL no `vercel.json` |
| Web | build estático + proxy `/api` | Vercel | qualquer host estático com rewrite |

## Estrutura do repositório
```
apps/
  web/                 frontend Vue
  api/                 API Fastify + Prisma
packages/
  contracts/           schemas Zod compartilhados
docs/
  CONTEXT.md           linguagem do domínio
  adr/                 decisões de arquitetura
  specs/               especificações de features
  referencias/         modelo da disciplina de BD (só referência)
  plano-mvp.md         cronograma e roteiro da apresentação
  metricas.md          DORA, SLO e testes
scripts/               medição do SLO
.claude/
  skills/              skills de desenvolvimento assistido por IA
CLAUDE.md              regras do projeto para agentes de IA
```

## Como rodar
Pré-requisitos: Node.js 22.12+ (recomendado 24 LTS, ver `.nvmrc`), pnpm via Corepack, Docker e Stripe CLI.

```bash
corepack enable
pnpm install
cp apps/api/.env.example apps/api/.env
docker compose up -d          # Postgres local
pnpm db:migrate               # aplica as migrations no banco local
SEED_DEMO_PASSWORD="<senha da demo>" pnpm db:seed   # opcional: dados da demo
pnpm dev                      # web em http://localhost:5173 e API em http://localhost:3333
```

> **Windows:** se a API não subir com `pnpm dev` (a web abre, mas o status fica sem resposta), rode em dois terminais: `pnpm dev:api` e `pnpm dev:web`.

A página inicial mostra o **status do sistema**: se aparecer "Máquina ligada: servidor e banco no ar.", web, API e banco estão conversando. Dali dá para criar conta (`/cadastro`) e entrar (`/entrar`).

**Contas da demo.** A seed (`pnpm db:seed`) cria quatro barbearias em São Paulo e contas `<login>@shavey.test`, todas com a senha de `SEED_DEMO_PASSWORD`. A senha nunca vai para o repositório: a dupla guarda a de produção no gerenciador de senhas.

| Conta | Papel na demo |
|---|---|
| `joao.souza` | gerente e barbeiro da Barbearia Navalha |
| `pedro.ribeiro` | gerente da Barbearia Capital |
| `lucas.alves` · `mateus.moraes` | gerentes e barbeiros da Lâmina e da Tesoura |
| `carlos.melo` | barbeiro em duas barbearias: Navalha de manhã, Capital à tarde (agenda única) |
| `eduardo.lima` · `marina.pinto` | barbeiros com vínculo exclusivo |
| `cliente01` … `cliente20` | clientes |

| Comando | O que faz |
|---|---|
| `pnpm dev` | web e API em modo desenvolvimento (a web repassa `/api/*` para a API) |
| `pnpm lint` | ESLint, incluindo as fronteiras de dependência (ADR-0017) |
| `pnpm typecheck` | TypeScript em todos os pacotes |
| `pnpm test` | testes de unidade (sem banco) |
| `pnpm test:int` | testes de integração; precisam de `DATABASE_URL` de um banco descartável |
| `pnpm e2e` | jornadas E2E no navegador (Playwright): agendar, atender e cancelar. Usa um banco próprio (`shavey_e2e`, criado e apagado a cada rodada) e sobe API e web nas portas 3334 e 5174, sem tocar no banco nem no `pnpm dev` do dia a dia. Na primeira vez: `pnpm --filter @shavey/web exec playwright install chromium` |
| `pnpm build` | build de produção da web e da API |
| `pnpm db:migrate` | cria/aplica migrations no banco local |
| `pnpm db:seed` | dados da demo (precisa de `SEED_DEMO_PASSWORD`) |
| `stripe listen --forward-to localhost:3333/webhooks/payments/stripe` | webhooks do Stripe em desenvolvimento |

## Como trabalhamos
Fluxo baseado no conteúdo da disciplina e apoiado por IA:

```
Ideia → Grill (discovery) → CONTEXT.md + ADR → Spec → Issues em fatias verticais → TDD → PR → CI → Deploy → Métricas
```
- **Git:** branches curtas saindo da `develop` (homologação) e voltando por PR; a `main` (produção) recebe só a `develop` validada. Conventional Commits, PRs Ship/Show/Ask ([ADR-0009](docs/adr/0009-fluxo-git-e-ci.md), [ADR-0020](docs/adr/0020-branch-develop-e-ambiente-de-homologacao.md)).
- **Versões:** cada release na `main` vira tag e [GitHub Release](https://github.com/arthurfbn/Projeto-ES-2026_2/releases) em Semantic Versioning, `0.x` até a apresentação ([ADR-0024](docs/adr/0024-versionamento-semantico-e-releases.md)).
- **CI:** lint, typecheck, testes de unidade e integração e checagem de migrations em todo PR.
- **Testes:** pirâmide com foco no núcleo de regras ([ADR-0008](docs/adr/0008-estrategia-de-testes.md)).
- **IA:** regras em [`CLAUDE.md`](CLAUDE.md) e skills em [`.claude/skills/`](.claude/skills/).

## Métricas
Período de 16/11 a 04/12/2026. Detalhes, método e como refazer em [`docs/metricas.md`](docs/metricas.md).

| Métrica | Resultado |
|---|---|
| Frequência de deploy | homologação: 34 deploys em 9 dias · produção: release semanal (v0.1.0, v0.2.0) |
| Lead time (PR aberto → no ar) | homologação: mediana de 13 h · produção: mediana de 5,5 dias, por causa da release semanal |
| Taxa de falha de mudança | 0 de 34 na homologação · produção: 2 de 8, ambas montando a infraestrutura, e 0 desde o primeiro deploy verde |
| Tempo de restauração | 5,5 h, na falha do deploy do scaffold (19/11) |
| SLO: 95% das criações de agendamento em < 500 ms | medição local: p95 de 43 ms um por vez e de 92 ms com 10 clientes ao mesmo tempo |
| Testes | 209 casos no núcleo de regras, 286 de unidade e 173 de integração na API, 187 na web, 110 nos contratos |

## Documentação
- [Linguagem do domínio](docs/CONTEXT.md)
- [Decisões de arquitetura (ADRs)](docs/adr/)
- [ODS 8 e rastreabilidade](docs/ods.md)
- [Design system](docs/design-system.md)
- [Setup do ambiente](docs/setup-ambiente.md)
- [Plano do MVP e roteiro da apresentação](docs/plano-mvp.md)
- [Métricas](docs/metricas.md)
- [Estratégia e visão de futuro](docs/estrategia.md)
- [Specs](docs/specs/) e [referências da disciplina de BD](docs/referencias/)

## Equipe
| Pessoa | Atuação |
|---|---|
| Arthur Falcão Braga | Full stack — fatias verticais de ponta a ponta |
| Bruno | Full stack — fatias verticais de ponta a ponta |

Front, back, banco, deploy, testes e documentação são divididos entre os dois por fatia; cada PR de regra de negócio é revisado pelo outro.

## Licença
Código público para fins acadêmicos, **sem licença de código aberto**: todos os direitos reservados aos autores. Não é permitido copiar, modificar ou distribuir sem autorização.
