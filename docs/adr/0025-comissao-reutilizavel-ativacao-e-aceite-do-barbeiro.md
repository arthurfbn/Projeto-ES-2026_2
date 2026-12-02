# 0025 — Comissão reutilizável: catálogo, ativação por barbeiro e aceite quando desfavorece

- **Status:** aceito (altera o ADR-0023 na parte de regras de comissão)
- **Data:** 2026-12-02

## Contexto
Na primeira versão da #48, cada regra de comissão era cadastrada no vínculo de um barbeiro, com início e fim, e duas regras do mesmo escopo não podiam ter vigências cruzadas. Isso obriga o gerente a repetir a mesma regra para cada barbeiro e a "quebrar" a regra normal em pedaços para uma comissão temporária (ex.: fim de ano), refazendo tudo no ano seguinte. Além disso, nada impedia o gerente de piorar a comissão de um barbeiro sem que ele concordasse, o que vai contra a formalização da relação de trabalho (ODS 8) e contra o princípio do convite (ADR-0018).

## Decisão
- **Catálogo da barbearia:** a regra de comissão é cadastrada uma vez na barbearia, com nome, tipo (percentual com até duas casas, fixa ou escalonada — ADR-0014), escopo (geral ou por serviço), **duração** em dias ou **sem fim**, e **dias da semana** opcionais. Não é editada; para mudar, cria-se outra.
- **Ativação por barbeiro:** o gerente ativa uma regra para um ou vários barbeiros, com data de início (hoje ou depois). A ativação termina em início + duração; pode ser encerrada antes; e a mesma regra pode ser **ativada de novo** depois. O histórico de ativações fica no vínculo.
- **Precedência (substitui o "sem sobreposição" do ADR-0023):** para um atendimento, (1) o escopo do serviço vence o geral; (2) só valem ativações daquele dia da semana; (3) no mesmo escopo, vence a ativação que **começou por último**. Quando ela termina, volta a valer a anterior, sem novo aceite: a duração era conhecida.
- **Aceite do barbeiro:** ativação que **desfavorece** o barbeiro vira **proposta de comissão** e só vale com o aceite dele; sem resposta até o início, cai e ele segue na comissão atual. É **favorável** — vale direto, com aviso — só quando, para cada serviço que ele realiza e pelos preços atuais, a nova regra paga sempre igual ou mais que a que valeria naquele período; na dúvida (tipos diferentes, escalonada, dias da semana diferentes), é proposta. Barbeiro sem nenhuma comissão recebe a primeira regra direto (qualquer valor é melhor que nada).
- **Onde o barbeiro responde:** propostas pendentes no Início (como os convites) e na seção Comissão da página do vínculo; comissão favorável e respostas viram **aviso** (ADR-0019).
- Os **tipos de regra** e o **cálculo** (percentual arredondado ao centavo; escalonada marginal e incremental, ADR-0014) não mudam.

## Alternativas
- Regra por vínculo com botão "copiar para outros barbeiros": resolve a repetição, mas não a reutilização no tempo nem o histórico por regra.
- Toda troca pede aceite: mais simples, mas incomoda o barbeiro com aumentos.
- O gerente declara se a troca favorece: não protege o barbeiro de engano ou abuso.
- Proposta expira em 7 dias, como o convite: pode cair antes do início mesmo com tempo para responder.

## Consequências
- O modelo de dados da #48 muda (catálogo + ativações + propostas) antes de qualquer lançamento existir; a #50 resolve a regra aplicável pela precedência acima e guarda regra e ativação no lançamento.
- O contrato dos **tipos** de regra (percentual, fixa, escalonada) fica estável: a diária (#69) continua usando-o.
- Mais fluxo de tela (catálogo, ativar para vários, propostas) e mais uma dependência de avisos (#76).
