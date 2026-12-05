# Métricas do MVP

Números do período de desenvolvimento (16/11 a 04/12/2026), para a apresentação. Fontes: PRs do GitHub, deploys que o Railway registra no GitHub (ambientes `production` e `develop`) e uma medição local do SLO. Como refazer cada conta está no fim do documento.

## DORA

A `develop` é a homologação e recebe cada fatia assim que o PR é aprovado. A `main` é a produção e recebe a `develop` validada em releases semanais ([ADR-0020](adr/0020-branch-develop-e-ambiente-de-homologacao.md), [ADR-0024](adr/0024-versionamento-semantico-e-releases.md)). Por isso as métricas aparecem nos dois ambientes.

| Métrica | Produção (`main`) | Homologação (`develop`) |
|---|---|---|
| **Frequência de deploy** | 6 deploys com sucesso em 17 dias. Desses, 2 são releases versionadas, **v0.1.0** em 27/11 e **v0.2.0** em 04/12; os outros puseram no ar o walking skeleton e uma atualização de dependências | 34 deploys em 9 dias com deploy, média de 3,8 por dia com deploy |
| **Lead time** (PR aberto → no ar) | mediana de **5,5 dias** (133 h; mínimo 8 h, máximo 8,5 dias), dominada pela espera da release semanal | mediana de **13 h** do PR aberto ao deploy; o deploy começa logo após o merge (mediana de 6 s, máximo 5 min) |
| **Taxa de falha de mudança** | 2 de 8 deploys (25%), os dois em 18–19/11, montando a infraestrutura. Desde o primeiro deploy verde: **0 de 6** | **0 de 34** |
| **Tempo de restauração** | **5,5 h**: a falha de 19/11, às 12:48 (faltava o script `start` para o Railpack), voltou ao verde às 18:18 com o deploy da correção | sem falhas a restaurar |

Outros números do fluxo:
- 33 PRs de pessoas entraram na `develop` (mais 3 do Dependabot). A mediana do PR aberto ao merge é de **7 h**, revisão do colega incluída.
- Desde o scaffold (19/11), a `main` só recebeu PRs: as releases vindas da `develop` e uma atualização de dependências do Dependabot. Nenhum hotfix.
- Bugs achados na revisão dos PRs da semana 2 que chegaram à v0.2.0 (retentativa do webhook, gorjeta sem limite, "Encerrar hoje" da comissão, conclusão e comissão em duas escritas) estão anotados nos PRs #85, #86 e #88 para a v0.2.1. Eles não entram na taxa de falha, que conta deploys que falharam ou foram revertidos.

**Leitura:** a homologação tem deploy contínuo, e a produção, entrega semanal de propósito, porque a demo da semana precisa de uma versão estável. O lead time de produção é o custo dessa escolha. Ele cairia para horas se a `main` recebesse cada fatia validada, mas, com duas pessoas e três semanas, preferimos releases revisadas em lote.

## SLO: criação de agendamento

**Objetivo** ([ADR-0010](adr/0010-limites-de-robustez-do-mvp.md)): 95% das criações de agendamento em menos de 500 ms, medidas com o serviço aquecido, porque o plano gratuito do Railway pode adormecer a API ([ADR-0015](adr/0015-hospedagem-gratuita.md)).

**Medição local, em 04/12/2026.** `POST /barbershops/:id/appointments` com pagamento no local, pela pilha completa da semana 3 (até a diária, #69). Ambiente: API em modo desenvolvimento, Postgres no Docker, notebook Windows e chamadas pelo proxy `/api` da web. Os 10 primeiros agendamentos aquecem o serviço e ficam fora da conta.

| Cenário | Agendamentos | p50 | p95 | p99 | Máximo | Abaixo de 500 ms |
|---|---|---|---|---|---|---|
| Um por vez | 200 | 23 ms | 43 ms | 51 ms | 52 ms | **100%** |
| 10 clientes ao mesmo tempo, mesmo barbeiro | 300 | 66 ms | 92 ms | 121 ms | 140 ms | **100%** |

Cada criação passa por toda a regra: horário livre no passo de 15 min, conflito entre barbearias, preço congelado e a constraint de não sobreposição do banco (EXCLUDE). Com 10 clientes disputando a agenda do mesmo barbeiro, o p95 fica em um quinto do limite.

**O que falta:** a medição foi local. Em produção entram a rede (navegador → Vercel → Railway) e a máquina do plano gratuito. O próximo passo é rodar o mesmo script no ambiente `develop`, com a dupla de acordo, porque ele cria contas de teste lá.

## Testes

Na pilha completa da semana 3 (branch da diária, 04/12):

| Nível | Testes |
|---|---|
| Núcleo de regras (`core/`, funções puras, escritos antes do código) | 209 casos: barbearias 101, agenda 54, comissões 45, pagamentos 6, identidade 3 |
| Unidade da API (core + casos de uso) | 286 |
| Integração da API contra Postgres real (rotas, authz, constraints, webhook) | 173 |
| Web (componentes e telas com MSW) | 187 |
| Contratos Zod compartilhados | 110 |

O CI roda lint (com as fronteiras de dependência do ADR-0017), tipos, unidade, build, integração com Postgres e checagem de drift das migrations em todo PR.

## Como refazer

**DORA.** Deploys de produção, com o estado de cada um:

```bash
gh api "repos/arthurfbn/Projeto-ES-2026_2/deployments?per_page=100" --paginate \
  -q '.[] | select(.environment|test("production")) | [.id,.sha[0:7],.created_at] | @tsv'
gh api repos/arthurfbn/Projeto-ES-2026_2/deployments/<id>/statuses -q '.[0].state'
```

PRs com datas de abertura e merge e o commit de merge:

```bash
gh pr list --repo arthurfbn/Projeto-ES-2026_2 --state merged --limit 200 \
  --json number,baseRefName,createdAt,mergedAt,mergeCommit
```

O lead time de produção de um PR vai da abertura dele ao primeiro deploy de produção cujo commit contém o merge (`git merge-base --is-ancestor <merge> <deploy>`). PRs do Dependabot ficam fora.

**SLO.** Com `pnpm dev` no ar e um banco descartável:

```bash
node scripts/slo-agendamento.mjs 200 1    # um por vez
node scripts/slo-agendamento.mjs 300 10   # 10 ao mesmo tempo
```

O script cria um gerente-barbeiro, uma barbearia com disponibilidade na semana inteira e clientes `@slo.test`, e imprime p50, p95, p99 e a fração abaixo de 500 ms. Por padrão usa `http://localhost:5173/api`. Outro endereço vai em `SLO_BASE_URL`, mas só aponte para um ambiente compartilhado com a dupla de acordo, porque o script cria contas e agendamentos de verdade lá.
