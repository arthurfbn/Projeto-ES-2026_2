# Context — Shavey

> Linguagem ubíqua do sistema. Formato: **Termo PT** (identificador no código) — definição. _Evitar_: sinônimos proibidos.
> Termos marcados **(a confirmar)** não devem virar código antes de confirmados.

## Language

### Pessoas e perfis

**Usuário** (User)
Conta única de uma pessoa, com nome, e-mail (único) e telefone (Brasil, DDD + 10 ou 11 dígitos; pode se repetir entre usuários), todos obrigatórios. Um mesmo usuário pode atuar em vários perfis, em barbearias diferentes, ao mesmo tempo: não há troca de modo; o **Início** mostra tudo o que é dele (ADR-0022).
_Evitar_: conta (como sinônimo de pessoa), login

**Perfil** (Role)
Papel que o usuário exerce: **Cliente**, **Barbeiro** ou **Gerente**. Barbeiro e Gerente são sempre perfis *em uma barbearia*; Cliente é global.
_Evitar_: tipo de usuário, permissão

**Início** (Home)
Feed que todo usuário vê ao entrar, igual para todos os perfis (ADR-0022). Mostra o que existe para ele: convites pendentes, **Minhas barbearias** e **Meus vínculos** (e, quando existirem, busca, serviços da plataforma, recentes e favoritos, meus agendamentos).
_Evitar_: visão, modo, dashboard

**Minhas barbearias** (Managed barbershops)
Carrossel no Início com as barbearias em que o usuário é gerente. Tocar abre a **Gestão da barbearia**.

**Meus vínculos** (My memberships)
Carrossel no Início com os vínculos de barbeiro do usuário. Tocar abre a página do vínculo (somente leitura para o barbeiro). Quem é gerente e barbeiro da mesma barbearia aparece nos dois carrosséis.

**Gestão da barbearia** (Barbershop management)
Tela do gerente para uma barbearia: dados, serviços, equipe, convites (e, depois, regras de comissão e o **Painel**).
_Evitar_: painel de admin, admin, visão de gerente

**Busca** (Search)
Campo no Início, para quem entrou, que acha barbearias **agendáveis** por nome, bairro ou cidade (sem diferenciar maiúsculas nem acentos). Abaixo dela ficam os **serviços da plataforma**: chips com os nomes dos serviços ativos e agendáveis, agrupados pelo nome normalizado ("Corte", "Barba"); tocar num chip lista as barbearias que o oferecem (spec 003).

**Barbearia agendável** (Bookable barbershop)
Barbearia com ao menos um barbeiro de vínculo ativo, aceitando agendamentos, que realiza ao menos um serviço ativo. Só ela aparece na busca e nos chips.

**Página da barbearia** (Barbershop page)
O que o cliente vê de uma barbearia: endereço, serviços agendáveis e os barbeiros que os realizam, com preço e duração de cada um. É de onde se agenda. Diferente da **Gestão da barbearia**, que é do gerente.
_Evitar_: vitrine, perfil da barbearia

**Recentes** (Recent barbershops)
Carrossel no Início com as barbearias onde o cliente já agendou, da mais recente para a mais antiga. Favoritar barbearia fica para depois.

**Agenda** (Schedule)
Item da navbar com os agendamentos do usuário: os que ele marcou **como cliente** e os que ele atende **como barbeiro**, sempre com diferença visual nítida entre os dois. "Meus agendamentos", no Início, abre a Agenda só com os de cliente. Mostra **Próximos** (de hoje em diante) e **Anteriores** (os que começaram antes de hoje, do mais recente ao mais antigo, até os 50 últimos); é pelos anteriores que o cliente avalia um atendimento de outro dia (04/12).

**Cliente** (Client)
Perfil de quem agenda e recebe serviços em qualquer barbearia.
_Evitar_: customer, consumidor

**Barbeiro** (Barber)
Perfil de quem presta serviços numa barbearia, por **vínculo** (fixo) ou por **diária** (avulso, num vínculo do tipo diária; ADR-0026). Quem trabalha sozinho cria a própria barbearia e é gerente e barbeiro dela.
_Evitar_: profissional, funcionário, cabeleireiro, autônomo

**Gerente** (Manager)
Perfil que administra uma barbearia: dados, serviços, vínculos, regras de comissão, pagamentos presenciais, bloqueios e contestações. Quem cria a barbearia torna-se gerente; uma barbearia pode ter vários gerentes. Outros gerentes entram por **convite** aceito.
_Evitar_: dono, admin, proprietário, recepcionista (não existe)

### Barbearia e equipe

**Barbearia** (Barbershop)
Estabelecimento onde barbeiros atendem. Toda informação de negócio pertence a uma barbearia. Tem nome e **endereço estruturado** (CEP, logradouro, número, complemento opcional, bairro, cidade, UF). Ao criá-la, o criador pode marcar **"eu também atendo"**, o que cria também o vínculo de barbeiro dele. O nome não é único: se já existir outra barbearia com o **mesmo nome** (ignorando maiúsculas, acentos e espaços), o sistema avisa e pede confirmação, sem impedir.
_Evitar_: loja, salão, estabelecimento

**Logradouro** (addressLine)
Rua, avenida, travessa etc. do endereço da barbearia, sem o número. Pode ser sugerido pelo ViaCEP depois de escolhidas UF e cidade (ADR-0021).
_Evitar_: rua (no código, `street` está em remoção)

**Cidade e UF** (city, state)
UF é uma das 27 siglas; cidade é um município do IBGE **daquela UF**, gravado com o nome oficial. Texto fora da lista não é aceito (ADR-0021).

**Convite** (Invitation)
Proposta feita por um gerente para que um usuário **já cadastrado** (identificado pelo e-mail) entre na barbearia como **barbeiro** (vínculo), **gerente** ou para uma **diária**. Estados: `pendente` → `aceito` (cria o vínculo, a gerência ou a diária), `recusado`, `cancelado` (pelo gerente) ou `expirado` (7 dias sem resposta; convite de diária expira também no início do período, o que vier antes). Nada existe antes do aceite: o barbeiro concorda com a relação de trabalho (ODS 8). O convidado recebe um **aviso** no sistema (sem e-mail no MVP).
_Evitar_: solicitação, pedido

**Vínculo** (BarberMembership)
Relação formal entre barbeiro e barbearia, criada quando o barbeiro **aceita o convite**. Tem um **tipo**: **fixo** (o vínculo de sempre) ou **diária** (criado pelo aceite de uma diária, ADR-0026). O fixo traz data de contratação, aprovado por quem (gerente que convidou), **exclusividade**, **turno permitido**, se aceita agendamentos, se está ativo, e os **serviços do barbeiro**. Base da formalização do trabalho (ODS 8, meta 8.3). Desativar o vínculo cancela todos os agendamentos futuros dele naquela barbearia (cancelamento pela barbearia: reembolso integral).

**Exclusividade** (Exclusivity)
Compromisso do barbeiro de atender só naquela barbearia. Vem proposta no convite de vínculo e só vale se o barbeiro aceitar. Se ele já tiver vínculos em outras barbearias, para aceitar precisa sair delas (desativando esses vínculos, com os cancelamentos de agenda que isso traz). Enquanto o vínculo exclusivo estiver ativo, ele não pode ter outro vínculo, disponibilidade, turno ou diária em outra barbearia, nem fechar a agenda para aceitar uma diária. Gerente e barbeiro podem, de comum acordo, retirar a exclusividade depois. Futuro: o gerente poderá permitir diárias num vínculo exclusivo. Diária nunca é exclusiva.
_Evitar_: contrato, contratação

**Turno permitido** (AllowedShift)
Janelas semanais (dia da semana, início, fim) que o gerente **pode** definir no vínculo. Opcional: com turno, toda **disponibilidade** do barbeiro naquela barbearia precisa caber numa janela dele; sem turno, o barbeiro abre a agenda como quiser. Mudar um turno que deixaria disponibilidade de fora não é imposto: vira uma **proposta de mudança de turno** que o barbeiro aceita ou recusa (como um convite); enquanto pendente, vale o turno atual.
_Evitar_: expediente, jornada

**Diária** (Gig)
Trabalho avulso de um barbeiro numa barbearia: **uma data** e um período no mesmo dia (ex.: sáb 09:00–18:00), com uma **regra de comissão do catálogo** escolhida pelo gerente no convite. Nasce de um convite de diária aceito pelo barbeiro e vive num **vínculo do tipo diária**, não exclusivo, reaproveitado nas diárias seguintes na mesma barbearia (ADR-0026). Ao aceitar: o período vira disponibilidade dele naquela data, ele passa a fazer todos os serviços ativos da barbearia pelo preço dela, e a regra é ativada só naquele dia. Quem tem vínculo fixo na barbearia (ativo ou inativo) não recebe convite de diária. Se o período conflitar com a agenda dele em outra barbearia — disponibilidade que cruza o período ou agendamento dentro dele —, o aceite leva à **tela de conflitos**: ele recusa o convite ou **fecha a agenda** nas outras barbearias só no intervalo que conflita (cancelando os agendamentos desse intervalo com 100%).
_Evitar_: freela, bico, plantão

**Disponibilidade** (BarberAvailability)
Janelas em que um barbeiro atende numa barbearia: semanais (dia, início, fim, vigência), definidas pelo próprio barbeiro (dentro do turno, se houver), ou datadas, criadas por uma diária. Disponibilidades do mesmo barbeiro não podem se sobrepor, nem na mesma barbearia nem em barbearias diferentes.
_Evitar_: horário (ambíguo), expediente

**Fechamento de agenda** (ScheduleClosure)
Período (dias ou horas) em que o barbeiro deixa de atender, numa barbearia ou em todas. Remove os horários livres do período e **cancela** os agendamentos que caem nele, como cancelamento pelo barbeiro (reembolso integral).
_Evitar_: bloqueio (é sobre cliente), folga

### Catálogo e agenda

**Serviço** (Service)
Oferecido por uma barbearia, com **preço padrão** e **duração padrão** definidos pelo gerente. Duração mínima de 15 minutos, sempre em múltiplos de 15. O gerente cria o serviço e altera nome, preço e duração quando quiser (agendamentos já feitos mantêm o **preço congelado**). Também pode **desativar** um serviço: ele some para novos agendamentos, mas continua no histórico (nunca é excluído).
_Evitar_: procedimento, produto

**Serviço do barbeiro** (BarberService)
Indica que um barbeiro realiza um serviço naquela barbearia, com **preço e duração próprios** opcionais, definidos pelo gerente no vínculo. Sem valor próprio, vale o padrão do serviço.

**Horário livre** (Slot)
Início possível de um agendamento: múltiplo de 15 minutos, dentro da disponibilidade, ocupando a duração do serviço do barbeiro, sem sobrepor outro agendamento ativo do barbeiro em qualquer barbearia. Só entre **30 minutos a partir de agora** e **30 dias à frente** (spec 003). Só existe para barbeiro com vínculo ativo, aceitando agendamentos, que realiza aquele serviço (ativo).

**Qualquer barbeiro** (Any barber)
Opção de agendar sem escolher o barbeiro: o cliente vê os horários livres de todos os barbeiros da barbearia que realizam o serviço. Ao escolher um horário, o sistema atribui o barbeiro livre com **menos agendamentos naquele dia, naquela barbearia**; empate → o de menor preço; depois, ordem alfabética. O cliente vê quem foi atribuído e o preço antes de confirmar (ADR-0023).

**Agendamento** (Appointment)
Reserva de um serviço com um barbeiro, numa barbearia, num intervalo de tempo. Congela preço e duração no momento da reserva (**preço congelado**, `priceSnapshot`). Registra a **forma de pagamento escolhida**: online ou no local. O cliente nunca é o próprio barbeiro: quem tem vínculo pode agendar com outros barbeiros, mas não consigo mesmo (spec 003, R7a).
_Evitar_: reserva, booking, marcação, horário

**Antecedência** (Lead time)
Tempo entre o momento em que o agendamento foi feito (ou em que o cliente aceitou a última proposta de remarcação do barbeiro) e o horário marcado. A remarcação feita pelo próprio cliente não muda esse momento. Determina se a política de cancelamento por faixas se aplica.

**Status do agendamento** (AppointmentStatus)
- `pendente` (pending): escolheu pagar online e ainda não pagou; o horário fica reservado até a sessão de pagamento expirar (30 min).
- `confirmado` (confirmed): pago online, ou escolhido pagar no local.
- `em atendimento` (in_progress) → `concluído` (completed).
- `cancelado` (cancelled): por cliente, barbeiro, gerente ou expiração do pagamento online.
- `não compareceu` (no_show): só a partir de `confirmado`, marcado por barbeiro/gerente após o horário.

**Remarcação** (Reschedule)
Troca do horário de um agendamento, mantendo serviço, preço congelado e pagamento, sempre sem conflito de agenda. **Pelo cliente**: livre até 1h antes do horário. **Pelo barbeiro**: vira uma **proposta de remarcação** que o cliente aceita ou recusa; o cliente recebe um aviso; enquanto pendente, o novo horário fica reservado e o original continua valendo; recusada, sem resposta até o horário original ou o proposto (o que vier primeiro), ou com o horário proposto dentro de um fechamento de agenda, a proposta cai.
_Evitar_: reagendamento, troca

**Não comparecimento** (NoShow)
Cliente não apareceu. Financeiramente equivale a cancelar com 1h ou menos (nada recuperável), mas é um status próprio para métricas.
_Evitar_: falta, bolo

### Dinheiro

**Pagamento** (Payment)
Registro de valor pago. Todo pagamento é registrado, inclusive em dinheiro. **Online**: Stripe, antecipado. **No local** (presencial): dinheiro, cartão ou Pix na barbearia, registrado pelo barbeiro ou gerente.
_Evitar_: transação, cobrança

**Gorjeta** (Tip)
Valor extra pago ao barbeiro, separado do preço do serviço; não entra na base de comissão. Opcional: no **online**, o cliente informa antes de ir ao pagamento e o Stripe cobra preço + gorjeta; **no local**, é registrada ao concluir (ADR-0023).

**Cancelamento** (Cancellation)
Encerramento de um agendamento antes do horário marcado, registrando quem cancelou e quando. Todo cancelamento gera um **aviso** aos gerentes da barbearia e, se quem cancelou foi o barbeiro ou um gerente, também ao cliente.

**Política de cancelamento** (CancellationPolicy)
Percentual **recuperável** pelo cliente:
| Cancelado por | Quando | Recuperável |
|---|---|---|
| Qualquer um, agendamento `pendente` (online não pago) | antes do horário | 100% (sem cobrança) |
| Barbeiro, gerente ou expiração | antes do horário | 100% |
| Cliente | ≥ 24h antes | 100% |
| Cliente (agendamento feito com ≥ 24h de antecedência) | 24h–12h antes | 75% |
| Cliente (idem) | 12h–6h antes | 50% |
| Cliente (idem) | 6h–1h antes | 25% |
| Cliente (idem) | ≤ 1h antes | 0% |
| Cliente (agendamento feito com < 24h de antecedência) | mais de 1h antes | 100% |
| Cliente (idem) | ≤ 1h antes | 0% |
| Não comparecimento | — | 0% |

**Reembolso** (Refund)
Devolução, via Stripe, da parte recuperável de um pagamento online.

**Cobrança em aberto** (OutstandingCharge)
Valor devido quando o cliente cancela ou não comparece **sem ter pago**: a parte não recuperável do preço congelado. Enquanto existir, o cliente não agenda em nenhuma barbearia (**restrição por inadimplência**). Quitada online ou no local; a restrição cai **imediatamente** na quitação.
_Evitar_: dívida, multa, débito

**Bloqueio** (Block)
Decisão manual do barbeiro (para si) ou do gerente (para a barbearia) de impedir um cliente de agendar com eles. Só pode ser criado para cliente com cobrança em aberto, mas **não cai com a quitação**: permanece até o barbeiro ou gerente desbloquear. Na lista de bloqueios, o sistema indica quando o cliente já quitou a cobrança que motivou o bloqueio.
_Evitar_: banimento; não confundir com a restrição por inadimplência, que é automática e global

**Contestação** (Dispute)
Aberta pelo cliente quando declara ter pago no local e o pagamento não foi reconhecido. Estados: `aberta` → `aceita` (pagamento registrado, cobrança quitada) ou `recusada`. Decidida por um gerente da barbearia.

### Remuneração e métricas (ODS 8, meta 8.5)

**Regra de comissão** (CommissionRule)
Modelo de comissão cadastrado pelo gerente no **catálogo da barbearia**, reutilizável (ADR-0025): nome, tipo — **percentual** (até duas casas), **fixa** (valor por atendimento) ou **escalonada** —, escopo **geral** (todos os serviços) ou **por serviço**, **duração** (em dias, ou **sem fim**) e, opcionalmente, **dias da semana** em que vale. Não é editada: para mudar, cria-se outra. A regra em si não paga ninguém: vale quando é **ativada** para um barbeiro.
_Evitar_: modelo, template, tabela de comissão

**Ativação de comissão** (CommissionActivation)
Aplicação de uma regra do catálogo a um barbeiro (vínculo), com **data de início**; o fim é início + duração (ou nenhum, se a regra é sem fim). O gerente ativa uma regra para um ou vários barbeiros de uma vez e pode **ativá-la de novo** depois que terminar (ex.: "Fim de ano 50%" todo dezembro). Cada ativação fica no histórico do vínculo. Para um atendimento vale, nesta ordem: a ativação do **escopo do serviço** antes da **geral**; só as que valem **naquele dia da semana**; e, no mesmo escopo, a que **começou por último** sobrepõe as anteriores enquanto durar — ao terminar, volta a valer a anterior, sem novo aceite (ADR-0025). A ativação pode ser **encerrada** antes do fim previsto.

**Proposta de comissão** (CommissionProposal)
Ativação que **desfavorece** o barbeiro e por isso só vale com o **aceite** dele, como o convite (ADR-0018). Estados: `pendente` → `aceita` | `recusada` | `expirada`. Sem resposta até a data de início, cai, e ele segue na comissão atual. Só conta como **favorável** — e então vale direto, com um **aviso** ao barbeiro — quando, para cada serviço que ele realiza e pelos preços atuais, a nova regra paga sempre igual ou mais; na dúvida (tipos diferentes, escalonada), é proposta (ADR-0025).
_Evitar_: pedido, solicitação

**Comissão escalonada** (Tiered commission)
Faixas de percentual sobre o faturamento do mês civil (fuso de São Paulo). **Geral**: sobre o **faturamento mensal do barbeiro naquela barbearia**, todos os serviços inclusive os que têm regra própria. **Por serviço**: sobre o faturamento mensal só daquele serviço. Cálculo **marginal**: cada parte do valor recebe o percentual da faixa em que cai, como no imposto de renda — passar de faixa nunca diminui o que já foi ganho.

**Lançamento de comissão** (CommissionEntry)
Comissão apurada quando um agendamento é concluído e pago, com a regra e a ativação aplicadas e a base de cálculo. Sem ativação vigente, o lançamento sai com valor zero e a marca **sem regra**, visível para gerente e barbeiro; ativar uma regra depois não recalcula o passado.
_Evitar_: repasse

**Faturamento** (Revenue)
Soma dos preços pagos de agendamentos concluídos (sem gorjeta) num período.

**Comissão do barbeiro** (Barber earnings)
Soma dos lançamentos de comissão do barbeiro no período (+ gorjetas, exibidas separadamente).

**Resultado da barbearia** (Shop net revenue)
Faturamento − comissões no período. O MVP não registra despesas, então não é lucro contábil.
_Evitar_: lucro (até existirem despesas)

**Margem** (Margin)
Resultado da barbearia ÷ faturamento. Para o barbeiro: comissão ÷ faturamento que ele gerou.

**Ticket médio** (AverageTicket)
Faturamento ÷ número de agendamentos concluídos no período.

**Painel** (Dashboard)
Do barbeiro: faturamento gerado, comissão, gorjetas, margem, ticket médio, média de avaliações, serviços mais bem avaliados; filtros por período, cliente e barbearia. Do gerente: os mesmos indicadores por barbearia e geral (todas que administra), mais resultado, comparação entre barbeiros, cancelamentos e não comparecimentos.

### Avisos

**Aviso** (Notice)
Mensagem dentro do sistema para um usuário (convite recebido, cancelamento na barbearia que gerencia ou de um agendamento seu pela barbearia, proposta de remarcação do barbeiro, mudança de nome ou de endereço da barbearia em que tem agendamento futuro, comissão nova que o favorece ou proposta de comissão a responder), com indicação de não lidos. Sem e-mail ou push no MVP (ADR-0010).
_Evitar_: notificação, alerta

**Assinatura** (Subscription) — fora do MVP
Plano recorrente que o cliente paga à barbearia por um pacote de atendimentos (ex.: cortes ilimitados ou N por mês). "Em aberto" = assinatura ativa. Registrado só para os avisos de mudança da barbearia; não vira código no MVP.
_Evitar_: plano, mensalidade, clube

### Avaliação

**Avaliação** (Review)
Nota de 1 a 5 e comentário do cliente sobre um agendamento concluído. Uma por agendamento.
