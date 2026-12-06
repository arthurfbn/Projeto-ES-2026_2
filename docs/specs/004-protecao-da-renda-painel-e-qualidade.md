# 004 — Proteção da renda, painel e qualidade (semana 3)

## Objetivo / outcome
O barbeiro tem a renda protegida e visível: cancelamentos seguem a política (reembolso parcial ou cobrança em aberto), o cliente inadimplente não agenda, o barbeiro controla a própria agenda (fechar, remarcar, aceitar diárias) e vê, no painel, o que gerou e o que ganhou. Sabemos que funcionou quando a demo da apresentação mostra, em produção: cliente agenda e paga → barbeiro conclui → outro cliente cancela tarde e recebe reembolso parcial (ou fica com cobrança em aberto e não consegue agendar) → painel do barbeiro e do gerente com os números do período.

## Conceitos do domínio
Cancelamento, Política de cancelamento, Antecedência, Não comparecimento, Cobrança em aberto, Restrição por inadimplência, Bloqueio, Contestação, Remarcação, Proposta de remarcação, Fechamento de agenda, Diária, Aviso, Avaliação, Painel, Faturamento, Comissão do barbeiro, Resultado da barbearia, Margem, Ticket médio (`docs/CONTEXT.md`; ADR-0007, ADR-0012, ADR-0013, ADR-0014, ADR-0019, ADR-0023).

## Regras de negócio
**Cancelamento e política (ADR-0012)**
- R1. Cancela um agendamento `pendente` ou `confirmado`, **só antes do horário marcado** (depois dele: concluir ou "não compareceu"): o cliente (o próprio), o barbeiro do agendamento ou um gerente da barbearia. Registra quem cancelou, o papel (cliente, barbeiro, gerente, sistema) e quando.
- R2. Percentual recuperável (`refundablePercentage`, função pura com testes de tabela):
  - agendamento `pendente` (online ainda não pago): 100% para qualquer um, sem cobrança em aberto;
  - barbeiro, gerente ou sistema (expiração do pagamento online): 100%;
  - cliente com antecedência ≥ 24h: 100%;
  - cliente, agendamento feito com ≥ 24h de antecedência: 24h–12h → 75%; 12h–6h → 50%; 6h–1h → 25%; ≤ 1h → 0%;
  - cliente, agendamento feito com < 24h de antecedência: mais de 1h antes → 100%; ≤ 1h → 0%;
  - limites: "≥ 24h" e "≤ 1h" inclusivos; demais faixas fechadas no limite superior.
- R3. A antecedência conta a partir do agendamento ou da última **proposta do barbeiro aceita** (R16).
- R4. Antes de confirmar, o cliente vê quanto recupera (ou quanto ficará em aberto).
- R5. Todo cancelamento gera um **aviso** para os gerentes da barbearia; quando quem cancela é o barbeiro ou um gerente, o **cliente** também é avisado. Avisos ficam dentro do sistema, com contador de não lidos na navbar; sem e-mail (ADR-0010).

**Reembolso e cobrança em aberto (ADR-0007, ADR-0012)**
- R6. Pago online e cancelado: reembolso da parte recuperável do pagamento (preço congelado; gorjeta volta integral) via porta `PaymentGateway`, idempotente.
- R7. Não pago e cancelado, ou não compareceu (`no_show`): nasce uma **cobrança em aberto** com a parte não recuperável do preço congelado (0 → não nasce cobrança).
- R8. **Restrição por inadimplência:** cliente com cobrança em aberto não agenda em nenhuma barbearia (erro claro na tela). Cai na hora da quitação.
- R9. Quitação: online (Stripe Checkout, como o pagamento online) ou no local (registrada por barbeiro ou gerente da barbearia, como o pagamento no local).

**Bloqueio e contestação (ADR-0012)**
- R10. Barbeiro (para si) ou gerente (para a barbearia) bloqueia um cliente **que tenha cobrança em aberto** com eles. O bloqueio impede o cliente de agendar com aquele barbeiro / naquela barbearia e **não cai** com a quitação; só sai com desbloqueio manual.
- R11. A lista de bloqueios mostra "cobrança quitada em <data>" quando for o caso.
- R12. **Contestação:** o cliente abre quando declara ter pago no local uma cobrança em aberto. Estados `aberta` → `aceita` (pagamento registrado, cobrança quitada) ou `recusada`. Decidida por um gerente da barbearia.

**Autonomia da agenda (ADR-0019)**
- R13. **Fechamento de agenda:** o barbeiro fecha um período (dias ou horas) numa barbearia ou em todas. Os horários livres do período somem e os agendamentos que caem nele são cancelados **pelo barbeiro** (R2: 100%), com avisos (R5).
- R14. **Remarcação pelo cliente:** até 1h antes do horário, para outro horário livre do mesmo barbeiro e serviço, mantendo preço congelado e pagamento.
- R15. **Proposta de remarcação pelo barbeiro:** o cliente aceita ou recusa. Enquanto pendente, o novo horário fica reservado e o original continua valendo. O cliente recebe um **aviso** da proposta. Recusada, ou sem resposta até o horário original ou o proposto (o que vier primeiro), a proposta cai; também cai se o barbeiro fechar a agenda no horário proposto (R13).
- R16. Aceitar a proposta do barbeiro atualiza a data usada como "agendado em" pela política (R3). A remarcação feita pelo próprio cliente **não** muda essa data: remarcar para perto do horário e cancelar não melhora a faixa (revisão do #78, 05/12).
- R17. **Diária:** o gerente convida um usuário cadastrado (e-mail) com data, período no mesmo dia e uma regra do catálogo de comissões que valha naquele dia da semana (ADR-0025, ADR-0026). Quem tem vínculo fixo na barbearia não recebe convite de diária. Expira em 7 dias ou no início do período, o que vier antes. Gera aviso ao convidado.
- R18. Ao aceitar, nasce (ou é reaproveitado) o vínculo do tipo diária: o período vira disponibilidade datada, o barbeiro faz todos os serviços ativos pelo preço da barbearia e a regra é ativada só naquele dia (ADR-0026). Se conflitar com a agenda dele em outra barbearia, abre a **tela de conflitos**: recusar o convite ou fechar a agenda nas outras barbearias **só no intervalo que conflita** (R13).

**Avaliação e painel**
- R19. **Avaliação:** o cliente dá nota de 1 a 5 e comentário opcional (até 500 caracteres) a um agendamento **concluído** dele. Uma por agendamento, sem edição e sem prazo. _(04/12)_ O cliente avalia pela Agenda: o concluído mostra "Avaliar" e, depois, a nota. A Agenda ganha **Anteriores** (os que começaram antes de hoje, até os 50 últimos), para que um atendimento de outro dia possa ser avaliado.
- R20. **Painel do barbeiro:** faturamento gerado, comissão, gorjetas, margem (comissão ÷ faturamento), ticket médio, média das avaliações e serviços mais bem avaliados; filtros por período e barbearia (cliente, se der tempo). Só dados dele.
- R21. **Painel do gerente:** por barbearia — faturamento, resultado (faturamento − comissões), margem, comissões e faturamento por barbeiro, cancelamentos e não comparecimentos; geral — os mesmos somados entre as barbearias que administra. Só barbearias em que é gerente.

**Qualidade e apresentação**
- R22. E2E (Playwright) das jornadas críticas: agendar e pagar no local, concluir, cancelamento tardio.
- R23. Toda rota de negócio checa barbearia/dono, com teste de outro usuário (skill `seguranca-authz`).
- R24. Apresentação: seed da demo com dados de semanas passadas (para o painel ter números), README final com diagrama de arquitetura, métricas DORA do período e SLO de criação de agendamento.

## Critérios de aceite
- CA1 (R1, R2) Given agendamento feito há 3 dias para amanhã às 10:00, When o cliente cancela hoje às 20:00 (14h antes), Then recupera 75%; às 09:30 de amanhã, Then 0%.
- CA2 (R2) Given agendamento feito hoje às 08:00 para hoje às 18:00, When o cliente cancela às 16:00, Then 100%; às 17:30, Then 0%.
- CA3 (R1, R2) Given qualquer antecedência, When o barbeiro ou o gerente cancela, Then 100%.
- CA4 (R5) Given cancelamento na Navalha, Then cada gerente da Navalha vê um aviso não lido.
- CA5 (R6) Given pago online R$ 50 + gorjeta R$ 5 e cancelado com 50% recuperável, Then reembolso de R$ 30 (R$ 25 + R$ 5) e o mesmo evento repetido não reembolsa de novo.
- CA6 (R7, R8) Given pago no local, cancelado com 1h antes, Then cobrança em aberto de R$ 50; When o cliente tenta agendar em outra barbearia, Then erro de inadimplência; When quita, Then agenda normalmente.
- CA7 (R10, R11) Given cliente com cobrança em aberto na Navalha bloqueado pelo gerente, When quita, Then continua sem agendar na Navalha, agenda na Capital, e a lista de bloqueios mostra "cobrança quitada em <data>".
- CA8 (R12) Given contestação aberta, When o gerente aceita, Then pagamento registrado e cobrança quitada; When recusa, Then a cobrança continua.
- CA9 (R13) Given dois agendamentos amanhã à tarde, When o barbeiro fecha a agenda das 13:00 às 18:00, Then os dois são cancelados com 100% e o período some dos horários livres.
- CA10 (R14) Given agendamento às 10:00, When o cliente remarca às 09:10, Then erro; às 08:50 para 15:00 livre, Then o agendamento passa para 15:00 com o mesmo preço.
- CA11 (R15) Given proposta do barbeiro de 10:00 para 16:00, While pendente, Then 16:00 não aparece livre e 10:00 continua valendo; When o cliente recusa ou chega 10:00, Then a proposta cai.
- CA12 (R17, R18) Given convite de diária sáb 09:00–18:00 e Léo com agendamentos sáb 10:00 em outra barbearia, When aceita, Then vê a tela de conflitos; When escolhe fechar a agenda, Then o conflito é cancelado com 100% e o sábado vira disponibilidade na nova barbearia.
- CA13 (R19) Given agendamento concluído, When o cliente avalia com 4, Then a avaliação é salva; When avalia de novo ou avalia um não concluído, Then erro.
- CA14 (R20) Given 3 atendimentos concluídos e pagos de R$ 50 no mês com 40% de comissão e R$ 5 de gorjeta em um, Then faturamento R$ 150, comissão R$ 60, gorjetas R$ 5, margem 40%, ticket médio R$ 50.
- CA15 (R21) Given a Navalha com dois barbeiros, Then o gerente vê o faturamento e as comissões de cada um, o resultado e o número de cancelamentos e não comparecimentos; outro usuário recebe 403.

## Fora de escopo
Notificação por e-mail ou push (ADR-0010), fidelidade e promoções, busca de barbeiros para diária com avaliações, avaliação exibida na página da barbearia, despesas da barbearia (resultado não é lucro), PWA instalável, mudança de nome/endereço com avisos (#32), Pix no Stripe.

## Restrições
- Política, cobrança, transições, fechamento, remarcação e métricas no core com TDD e tempo por `Clock` (skill `tdd-core`).
- Stripe só por porta + adapter; reembolso e quitação idempotentes por `(provider, provider_event_id)` (skill `pagamentos-stripe`, ADR-0017).
- Reservas (agendamento e proposta de remarcação) sem sobreposição garantida no banco (EXCLUDE).
- **Congelamento de features: quinta 04/12.** Prioridade de corte se apertar: contestação → filtro por cliente no painel → painel geral do gerente → diária.

## Divisão (sem dependência cruzada sempre que possível)
**Bruno — agenda** (6): cancelamento com política e avisos; fechamento de agenda; remarcação; diária por convite; E2E e revisão de autorização; dados e material da apresentação.
**Arthur — pagamentos, comissões e painel** (7): reembolso e cobrança em aberto; quitação e restrição por inadimplência; bloqueio manual; contestação; avaliação; painel do barbeiro; painel do gerente.

Únicos pontos de contato:
- o cancelamento (Bruno) chama uma porta `CancellationSettlement` do módulo pagamentos; até a fatia de reembolso entrar, o adapter não faz nada;
- a restrição e o bloqueio (Arthur) entram no agendamento como uma porta consultada antes de criar;
- a diária (Bruno) usa as regras de comissão da #48;
- o painel do gerente conta cancelamentos depois que o cancelamento entra.

## Perguntas em aberto
- Nenhuma. (05/12: cancelar um agendamento **pendente** não gera cobrança, ver R2.)

## Tickets
**Bruno** (agenda):
- #62 cancelamento com política e avisos aos gerentes (R1–R5) — pode começar já
- #65 barbeiro fecha a agenda num período (R13) — depende de #62
- #66 remarcação pelo cliente e proposta do barbeiro (R14–R16) — depende de #62
- #69 diária por convite com tela de conflitos (R17, R18) — depende de #65, #48
- #73 E2E das jornadas críticas e revisão de autorização (R22, R23) — depende de #62
- #74 seed com histórico, README final e métricas da apresentação (R24)

**Arthur** (pagamentos, comissões e painel):
- #63 cliente avalia atendimento concluído (R19) — pode começar já
- #64 reembolso parcial e cobrança em aberto ao cancelar ou não comparecer (R6, R7) — depende de #49, #62 (por porta)
- #67 quitar cobrança em aberto e restrição por inadimplência (R8, R9) — depende de #64
- #68 bloqueio manual de cliente por barbeiro ou gerente (R10, R11) — depende de #64
- #70 contestação de pagamento no local (R12) — depende de #67
- #71 painel do barbeiro (R20) — depende de #50, #63
- #72 painel do gerente por barbearia e geral (R21) — depende de #71
