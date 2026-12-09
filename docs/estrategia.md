# Estratégia e visão de futuro — Shavey

> Análise feita em 08/12/2026 sobre a release **v0.3.0** (a da `main`), o escopo das specs 001–004 e plataformas do mercado (Booksy, Trinks e similares). Orienta o que vem depois do MVP e a parte "Próximos passos" da apresentação ([roteiro](plano-mvp.md)). Preços e modelos de cobrança aqui são **hipóteses a validar** com barbearias reais, não decisões; ao virar decisão, cada item ganha grill e ADR.

## Pontos para citar na apresentação
1. **Não é só agenda: é a relação de trabalho do barbeiro.** As plataformas do mercado são feitas para o dono do salão. O Shavey trata o barbeiro como parte da relação: vínculo registrado, comissão que só piora com o aceite dele, diária formalizada por convite e renda protegida contra cancelamento tardio e falta (ODS 8, metas 8.3, 8.5 e 8.8).
2. **Uma agenda para quem trabalha em várias barbearias.** O barbeiro tem uma agenda única entre barbearias, sem conflito garantido pelo banco (constraint `EXCLUDE`). Nenhuma das plataformas analisadas trata o barbeiro multi-barbearia como caso central.
3. **Crescimento puxado pelo barbeiro.** O barbeiro usa de graça e leva o Shavey para cada barbearia em que trabalha; a barbearia paga. É um efeito de rede que o modelo "assinatura por salão" não tem.
4. **Monetização ligada ao impacto.** O histórico de renda registrado no Shavey pode virar, com o consentimento do barbeiro, comprovante de renda para crédito, MEI ou antecipação de recebíveis.
5. **Qualidade para evoluir rápido.** O núcleo de regras foi feito com TDD, há testes de integração contra Postgres real, E2E nas jornadas críticas e uma matriz de autorização. Na v0.3.0 passam 679 testes de unidade, 221 de integração e 3 E2E.

## Onde estamos (v0.3.0)
**Pontos fortes**
- **Regras de domínio mais ricas que as do mercado:**
  - cancelamento por faixas de antecedência, com reembolso parcial;
  - cobrança em aberto que impede agendar em qualquer barbearia;
  - bloqueio manual e contestação de pagamento no local;
  - remarcação e proposta de novo horário pelo barbeiro;
  - fechamento de agenda e diária por convite com tela de conflitos;
  - comissão percentual, fixa ou escalonada, com proposta e aceite.
- **Agendamento em uma tela:** com quem (ou "qualquer barbeiro · a partir de"), dia, horário, forma de pagamento e um resumo com o valor exato antes de confirmar.
- **Marca consistente e acessível:** tokens do [design system](design-system.md), contraste verificado (WCAG 2.1) e tema escuro.
- **Navegação adaptada ao perfil:** barra inferior no celular e lateral no desktop. A aba "Painel" só aparece para quem é barbeiro ou gerente.

**Lacunas de usabilidade encontradas** (viram issues; as três primeiras entram antes da apresentação)
| # | Lacuna | Onde | Proposta |
|---|---|---|---|
| 1 | A página inicial pública mostra "Status do sistema" e "Versão dev", sem proposta de valor | `/` sem login | Proposta de valor por perfil, mantendo o status discreto |
| 2 | A política de cancelamento só aparece na hora de cancelar | Agendamento | Mostrar as faixas antes de confirmar |
| 3 | O painel aparece zerado na demo, porque a seed não tem histórico | Seed (#74) | Seed com semanas de atendimentos, comissões, cancelamentos e avaliações |
| 4 | O dia selecionado é hoje mesmo quando não há horário livre; até 40 horários sem agrupamento | Agendamento | Abrir no primeiro dia com horário; agrupar em Manhã, Tarde e Noite |
| 5 | A Início do cliente fica vazia; "Buscar" sem texto não dá retorno | Início | Barbearias recentes, "agendar de novo", lista ao buscar vazio |
| 6 | "Criar" (barbearia) aparece para o cliente; "Sair" ocupa uma aba da barra inferior | Navegação | "Sair" e "Criar barbearia" num menu de conta |
| 7 | A gestão da barbearia é uma página longa com cerca de 10 blocos | `/barbearias/:id` | Abas ou âncoras: Agenda · Equipe · Serviços · Comissões · Financeiro |
| 8 | A lista de preços por barbeiro aparece de novo abaixo do formulário aberto | Página da barbearia | Esconder enquanto o formulário está aberto |
| 9 | Checkbox e radio usam o azul nativo do navegador | Formulários | Tokens da marca (#33) |
| 10 | A página da barbearia não tem foto, horário de funcionamento nem mapa | Página da barbearia | Foto de capa e horário (mapa depois) |

## Mercado
| | Booksy | Trinks | Shavey hoje |
|---|---|---|---|
| Foco | Marketplace e gestão do salão | Gestão do salão (Brasil) | Relação de trabalho do barbeiro e gestão |
| Preço de referência | R$ 99,99/mês no Brasil; US$ 29,99 mais US$ 20 por profissional nos EUA | cerca de R$ 110/mês para 1 a 2 profissionais¹ | grátis (MVP) |
| Aquisição paga | Boost: 30% da primeira visita de cada cliente novo vindo do marketplace | — | — |
| Lembretes (push, SMS, WhatsApp) | sim | sim | não: avisos só dentro do sistema (ADR-0010) |
| Avaliações públicas e fotos | sim | sim | avaliações só no painel |
| Clube de assinatura | — | adicional pago | não |
| Barbeiro em várias barbearias, sem conflito | não é o caso central | não é o caso central | **sim** |
| Comissão com aceite do barbeiro, diária formal, contestação | não | não | **sim** |

¹ Dado de blog comparativo, não do site oficial. Não encontramos fonte confiável sobre o CortApp; confirmar antes de citar.

## Visão de produto
**Curto prazo: tornar o uso diário sem atrito** (0–3 meses)
- Lacunas 4 a 10 da tabela acima.
- **Lembretes fora do sistema:** e-mail primeiro, depois WhatsApp. É o recurso que mais reduz falta, e falta é renda perdida do barbeiro.
- **Pix** no pagamento online e na quitação da cobrança em aberto.
- **PWA instalável**, que já estava no "Could" do plano.
- Exportar o agendamento para a agenda do celular (`.ics`).

**Médio prazo: descoberta e retenção** (3–9 meses)
- Avaliações e fotos na página da barbearia; busca por localização.
- "Agendar de novo", favoritos e lista de espera para horários que vagarem.
- **Marketplace de diárias:** o gerente encontra barbeiros disponíveis para uma diária, com avaliações. Era o "Could" da spec 004.
- **Clube de assinatura** (ex.: 4 cortes por mês) com cobrança recorrente.
- Fidelidade e promoções.

**Longo prazo: plataforma de renda do barbeiro** (9 meses ou mais)
- **Comprovante de renda:** extrato de faturamento, comissões e gorjetas por período, exportável e assinado. Serve para aluguel, crédito e formalização como MEI.
- Parcerias com fintechs para crédito e antecipação de recebíveis, com base nesse histórico.
- App nativo.

## Monetização (hipóteses)
| Fonte | Como | Referência | Quando |
|---|---|---|---|
| **Assinatura da barbearia** | O barbeiro usa de graça (agenda única, painel de renda). A barbearia paga por cadeira, ex.: R$ 59/mês mais R$ 15 por barbeiro | Booksy Brasil R$ 99,99; Trinks cerca de R$ 110 | Primeiro, para validar a disposição de pagar |
| **Taxa sobre pagamento online** | 1% a 2% além do custo do processador, com repasse automático entre barbearia e barbeiro (comissão já calculada) | Prática de plataformas com pagamento embutido | Com Pix e repasse |
| **Diária preenchida** | Taxa fixa por diária fechada pelo marketplace de diárias | — | Médio prazo |
| **Destaque na busca** | Comissão só sobre a primeira visita de cliente novo; abaixo dos 30% do Booksy como argumento de troca | Booksy Boost | Quando houver volume de clientes |
| **Clube de assinatura** | Parte da mensalidade recorrente do cliente | Trinks (adicional) | Médio prazo |
| **Serviços financeiros** | Indicação de crédito e antecipação de recebíveis a partir do histórico de renda, com consentimento do barbeiro | — | Longo prazo; exige LGPD e parceiro regulado |

**Princípios:**
- Nunca cobrar do barbeiro pelo que protege a renda dele.
- O cliente final não paga taxa de uso.
- Toda cobrança é exata e visível, no mesmo tom sóbrio das mensagens de dinheiro ([design system](design-system.md#voz)).

## Como saber se está funcionando
- **Ativação:** barbearia com pelo menos um barbeiro e um agendamento na primeira semana.
- **Proteção da renda:** taxa de falta e de cancelamento tardio por barbearia, que deve cair com lembretes; valor recuperado (reembolsos parciais e cobranças quitadas).
- **Efeito de rede:** barbeiros em mais de uma barbearia; barbearias que entraram por indicação de um barbeiro.
- **Receita:** conversão de barbearia gratuita para paga; receita por barbearia; volume pago online.

## Riscos
- **O mercado já tem nomes estabelecidos:** competir em diferenciais (barbeiro multi-barbearia, transparência), não em preço.
- **Política de cancelamento e bloqueio podem afastar clientes:** medir e deixar a barbearia ajustar as faixas, sem abrir mão do piso que protege o barbeiro.
- **Dados de renda são sensíveis:** consentimento explícito e LGPD antes de qualquer serviço financeiro.
- **Infra gratuita (ADR-0015, ADR-0016) não aguenta cliente pagante:** migrar para plano pago e domínio próprio junto com a primeira barbearia que pagar.

## Fontes
- [Booksy: preços no Brasil](https://biz.booksy.com/pt-br/precos)
- [Booksy: preços nos EUA](https://biz.booksy.com/en-us/pricing)
- [Booksy: como funciona o Boost](https://support.booksy.com/hc/en-us/articles/16486248108946-How-does-Boost-pricing-work)
- [Comparativo de sistemas para barbearia 2026 (Trinks)](https://hackceleration.com/pt/labs/melhor/sistema-para-barbearia)
