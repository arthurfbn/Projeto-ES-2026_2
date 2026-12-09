# Plano do MVP — 3 semanas (16/11 → 06/12/2026)

> Apresentação ao vivo na **quarta, 09/12/2026** (era 07/12): sistema rodando + como foi desenvolvido. De 05 a 08/12, só retoques e revisão das fatias já abertas, sem features novas.
> Cada item abaixo vira uma ou mais issues em fatias verticais (skill `spec-e-tickets`). Arthur e Bruno pegam fatias alternadas; todo PR "Ask" é revisado pelo outro.

## Prioridades (MoSCoW)
- **Must:** contas e perfis, barbearia/serviços/vínculos/disponibilidade, horários livres, agendamento sem conflito, agenda do barbeiro, pagamento online e no local, cancelamento com política, comissões (3 tipos), painel do barbeiro, painel do gerente por barbearia, deploy com CI.
- **Should:** cobrança em aberto com restrição global, bloqueio manual por barbeiro/gerente, avaliações, painel geral do gerente (todas as barbearias), diária por convite, fechamento de agenda, remarcação (ADR-0019).
- **Could:** contestação de pagamento presencial, filtro dos painéis por cliente, PWA instalável, busca de barbeiros para diária com avaliações.
- **Won't (agora):** fidelidade/promoções, notificações por e-mail/push (avisos só dentro do sistema), app nativo (ADR-0010).

**Linha de corte:** se ao fim da semana 2 os Must da semana 2 não estiverem em produção, os Could saem e os Should são revistos.

## Semana 1 (16–22/11) — Documentação, fundação e cadastro
- **Incremento 1:** documentação no repositório (README, CLAUDE.md, ADRs, CONTEXT, ODS, skills, template de PR).
- Revisão das regras com o Bruno (CONTEXT.md e ADRs 0011–0014) e grill pontual se surgir ambiguidade na implementação.
- Scaffold do monorepo (pnpm, web, api, contracts), lint/typecheck/Vitest, CI no GitHub Actions, proteção da `main`.
- Infra gratuita (ADR-0015/0016): Railway na conta do Bruno (API + Postgres), Vercel (web) com preview por PR e proxy `/api`, Sentry.
- Schema completo (Prisma + constraints) e seed.
- Fatias: cadastro/login com sessão; `/me` com perfis e Início com Minhas barbearias e Meus vínculos (ADR-0022); gerente cria barbearia, serviços (preço e duração padrão), adiciona gerentes e cria vínculos de barbeiros com preço/duração por barbeiro; barbeiro define disponibilidade.
- **Demo da semana:** gerente monta uma barbearia em produção.

## Semana 2 (23–29/11) — Agenda e pagamento
- Horários livres (core + TDD): passo de 15 min, duração do serviço do barbeiro, sem conflito entre barbearias.
- Cliente agenda escolhendo pagar online ou no local (ADR-0013; constraint EXCLUDE no banco) e vê seus agendamentos.
- Agenda do barbeiro e do gerente; transições de status (confirmar, iniciar, concluir, não compareceu).
- Pagamento online (Stripe Checkout + webhook idempotente) e registro de pagamento presencial.
- Comissões: regras percentual/fixa/escalonada marginal (ADR-0014) e lançamento ao concluir + pagar.
- **Demo da semana:** agendar, pagar e concluir um atendimento.

## Semana 3 (30/11–06/12) — Proteção da renda, painel e qualidade
- Cancelamento com política (core + reembolso parcial Stripe), com aviso aos gerentes da barbearia.
- Fechamento de agenda (cancela em massa com reembolso integral) e remarcação (cliente até 1h antes; barbeiro propõe, cliente confirma).
- Diária por convite (período + regra de comissão; tela de conflitos no aceite).
- Cobrança em aberto + restrição global de agendamento (cai na quitação); bloqueio manual por barbeiro/gerente (persiste até desbloqueio, com indicação de quitação).
- Avaliações.
- Painel do barbeiro: faturamento gerado, comissão, gorjetas, margem, ticket médio, média de avaliações, serviços mais bem avaliados; filtros por período e barbearia (cliente se der tempo).
- Painel do gerente: por barbearia (faturamento, resultado, margem, comissões por barbeiro, cancelamentos, não comparecimentos) e geral.
- Contestação (se couber).
- E2E Playwright das jornadas críticas; revisão de autorização em todas as rotas.
- Métricas para a apresentação: DORA do período, SLO, cobertura das regras.
- README final, diagrama de arquitetura, roteiro da demo, dados de seed para apresentação.
- **Congelamento de features: quinta 04/12.**

## Roteiro da apresentação — quarta, 09/12

Cerca de 16 minutos mais perguntas; ajuste os tempos ao horário da banca. Cada passo da demo diz de que fatia depende: se ela não entrar na release final, pule o passo sem improvisar.

### Antes de começar
- [ ] `main` com a release final e o Railway de produção no commit dela: confira em *Deployments* no GitHub, não pelo cache do navegador.
- [ ] **09/12, manhã: seed na develop** ([setup-ambiente](setup-ambiente.md#seed-da-demo-num-ambiente-do-railway), pelo Railway SSH). Ela cria:
  - atendimentos concluídos e pagos desde 23/11, com comissões, gorjetas e avaliações, além de cancelamentos e faltas;
  - uma cobrança em aberto de `cliente05` na Navalha;
  - cortes de hoje (15h–18h) para o `carlos.melo` concluir na Capital;
  - um Corte de `cliente06` com o João amanhã às 11:00, feito há 3 dias.
- [ ] **09/12: jornada ensaiada na develop**, do começo ao fim. O passo do `cliente06` só depois das **11:00**: antes disso o cancelamento ainda está a 24h ou mais e recupera 100%; entre 11:00 e 23:00, recupera 75%. A seed roda **uma vez por banco**, então os passos que consomem dados (cancelar o Corte do `cliente06`, concluir os cortes de hoje) só podem ser ensaiados uma vez na develop.
- [ ] **09/12: vídeo do Arthur gravado na develop.** Os slides e os trechos do app usam a develop; a jornada de plano B (apêndice do vídeo) é gravada depois das 11:00.
- [ ] **09/12, tarde: release v0.4.0** (`develop` → `main`, tag e GitHub Release) e o deploy de produção conferido em *Deployments*.
- [ ] **09/12, tarde, até umas 18h: seed na produção**, pelo mesmo caminho. **Não ensaiar em produção**: a jornada consome os dados (o `cliente06` só cancela uma vez, os cortes de hoje só são concluídos uma vez). Na produção, confira só sem mudar nada: login, Agenda e Painel.
- [ ] 15 minutos antes, abra a página inicial para acordar a API do plano gratuito ([ADR-0015](adr/0015-hospedagem-gratuita.md)) e espere "Máquina ligada: servidor e banco no ar."
- [ ] Três janelas (perfis ou anônimas) já logadas: gerente `joao.souza`, barbeiro `carlos.melo` e cliente `cliente01`.
- [ ] Uma regra de comissão que vale na quarta, para a tela mostrar "Vale hoje".
- [ ] Cartão de teste do Stripe à mão: `4242 4242 4242 4242`, qualquer validade futura e qualquer CVC.
- [ ] Plano B: vídeo gravado deste roteiro e o ambiente local pronto (`pnpm db:seed`, `pnpm dev`). Se a produção cair, troque e siga.

### Roteiro

**1. Problema e ODS 8 (2 min).** Agenda no WhatsApp, comissão combinada de boca, barbeiro que atende em duas barbearias sem uma agenda só, cancelamento em cima da hora pago pelo barbeiro. ODS 8, metas 8.3, 8.5 e 8.8: a formalização está no modelo de dados (vínculo, comissão com vigência, preço congelado, registro de todo pagamento), não num slide.

**2. Demo ao vivo (7 min).** Um papel por janela:

| Passo | Conta | O que mostrar | Depende de |
|---|---|---|---|
| a. Montagem | `joao.souza` (gerente) | Barbearia Navalha: equipe com exclusividade e preço por barbeiro, catálogo de comissões com "Vale hoje", convite de diária com data, período e regra | v0.2.0; diária: #69 |
| b. Agendar e pagar | `cliente01` | Busca → Navalha → Corte com Carlos Melo. Os horários vão só até 13:00, porque à tarde ele atende na Capital. Pagar online → Checkout com o cartão de teste → volta confirmado | v0.2.0 |
| c. Atender | `carlos.melo` (barbeiro) | Agenda única com as duas barbearias → inicia e conclui um atendimento de hoje → a comissão aparece | v0.2.0 + seed com histórico |
| d. Proteção da renda | `cliente01`, depois `joao.souza` | Cancelamento tardio: `cliente06` cancela o Corte de amanhã às 11:00 (feito há 3 dias) e vê que recupera 75%, com 25% em cobrança em aberto e aviso ao gerente. Um agendamento novo nunca cai nas faixas parciais (R2). Cliente com falta sem pagamento (`cliente05`, falta na Navalha): cobrança em aberto, e ele não agenda nem na Capital, outra barbearia | #62, #64, #67 |
| e. Painéis | `carlos.melo`, depois `joao.souza` | Painel do barbeiro (faturamento gerado, comissão, gorjetas, ticket médio, avaliações, filtro por barbearia) e painel do gerente por barbearia | #63, #71, #72 |

**3. Como foi feito (4 min).** Ideia → grill → [CONTEXT.md](CONTEXT.md) e ADRs 0001–0026 → spec → issues em fatias verticais → TDD no núcleo de regras → PR revisado pelo colega → CI → `develop` (homologação) → release semanal com tag na `main`. IA com regras no `CLAUDE.md` e uma skill por etapa (`.claude/skills/`); o lint barra SDK de fornecedor fora dos adapters (ADR-0017).

**4. Métricas (2 min).** A tabela de [`metricas.md`](metricas.md): deploy contínuo na homologação, release semanal na produção, nenhum deploy falho desde o primeiro verde, SLO de agendamento folgado e a pirâmide de testes.

**5. Próximos passos (1 min).** Os cinco pontos de [estrategia.md](estrategia.md#pontos-para-citar-na-apresentação) (barbeiro como parte da relação, agenda multi-barbearia, crescimento puxado pelo barbeiro, monetização ligada ao impacto, qualidade para evoluir). Depois: app (PWA instalável, depois nativo), fidelidade e promoções, avisos por e-mail ou push, validar os diferenciais com barbearias e barbeiros reais, e domínio próprio com plano pago quando houver cliente pagante.
