# 0026 — Diária como vínculo do tipo diária

- **Status:** aceito (altera o ADR-0019 na parte de diária)
- **Data:** 2026-12-04

## Contexto
O ADR-0019 decidiu a diária como "modalidade sem vínculo". Quando chegou a vez da #69, tudo o que a diária precisa já depende do vínculo (`barber_memberships`): disponibilidade, serviços do barbeiro, horários livres, agendamento, ativação e lançamento de comissão (ADR-0025). Uma diária sem vínculo exigiria tabelas próprias e mudanças na agenda e no módulo de comissões, perto da apresentação.

## Decisão
- **Vínculo do tipo diária:** o vínculo ganha um tipo, `fixo` (o de sempre) ou `diária`. Aceitar um convite de diária cria um vínculo do tipo diária naquela barbearia, **não exclusivo** e que aceita agendamentos. Na tela continua sendo "diária", com a data; os termos do domínio não mudam.
- **Uma linha por barbeiro e barbearia:** quem já fez diária ali e recebe outra reaproveita o mesmo vínculo de diária. Quem tem vínculo fixo ali, ativo ou inativo, **não** recebe convite de diária: com vínculo ativo ele já abre a agenda; com inativo, o gerente reativa (como no convite de barbeiro).
- **Período:** uma data, com início e fim no mesmo dia, nos mesmos passos de minutos da disponibilidade, começando no futuro. O convite expira em 7 dias ou no início do período, o que vier antes (ADR-0019).
- **Disponibilidade datada:** o período vira uma disponibilidade com o dia da semana da data e vigência só naquela data. Não precisa de tipo novo de disponibilidade.
- **Serviços:** o barbeiro da diária faz todos os serviços ativos da barbearia, com o preço e a duração da barbearia.
- **Comissão:** o gerente escolhe uma regra do catálogo (ADR-0025) que valha naquele dia da semana. Ao aceitar, ela é ativada para o vínculo de diária só naquela data. Aceitar o convite é o aceite da regra.
- **Conflito:** conflita a disponibilidade dele em outra barbearia que cruza o período, com ou sem agendamento, e os agendamentos dele em outra barbearia dentro do período. A tela de conflitos mostra cada barbearia, os intervalos e os agendamentos que serão cancelados. "Fechar a agenda" cria um fechamento (R13) em cada outra barbearia só no intervalo que cruza, cancelando os agendamentos dali com 100%. Como o banco não deixa o barbeiro ter janelas sobrepostas em nenhuma barbearia (R20), a disponibilidade da outra barbearia que cruza sai daquela data: continua valendo antes e depois, e no próprio dia fica só o trecho que não cruza. Barbeiro com vínculo exclusivo ativo em outra barbearia não aceita diária (CONTEXT.md, "Exclusividade").
- **Aviso:** o convite de diária gera um aviso ao convidado (R17).

## Alternativas
- **Estruturas próprias da diária** (fiel ao "sem vínculo"): tabelas de diária, disponibilidade datada e serviços, e mudanças em horários livres, agendamento e lançamento de comissão. Bem maior e com dependência cruzada com o módulo de comissões.
- **Ex-barbeiro (vínculo fixo inativo) pode fazer diária:** mais flexível, mas mistura o histórico do vínculo fixo com a diária.
- **Só agendamentos contam como conflito:** a disponibilidade sobreposta seria fechada sem o barbeiro ver.
- **Vários dias seguidos:** cobre férias de um barbeiro, mas multiplica os conflitos; fica para depois.
- **Tipo e valor da comissão no convite:** criaria regras "Diária dd/mm" no catálogo a cada convite.

## Consequências
- Migration: tipo no vínculo (padrão `fixo`), campos da diária no convite (data, início, fim e regra) e o tipo de convite `diária`.
- Equipe e Meus vínculos mostram o vínculo de diária com a marca "Diária".
- O aceite de diária toca três módulos: barbearias (convite, vínculo, disponibilidade e serviços), agenda (fechamentos, por porta) e comissões (ativação, por porta). Não é uma transação única: primeiro os fechamentos, depois o vínculo, por último a ativação.
- Fora de escopo: diária de vários dias, busca de barbeiros para diária com avaliações, diária em vínculo exclusivo.
