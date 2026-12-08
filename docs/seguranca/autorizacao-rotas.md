# Autorização por rota

Revisão da spec 004 (R23) e da skill `seguranca-authz`, feita em 01/12/2026 e estendida em 05/12/2026 com as rotas da semana 3 do Arthur (comissões, avaliação, cobrança em aberto, bloqueio, contestação e painéis). Toda rota de negócio exige sessão (cookie httpOnly) e confere a relação do usuário com o dado. A resposta para quem não tem relação é **404**, que não revela que o recurso existe, ou **403** quando o recurso já é conhecido (barbearia em que a pessoa é cliente, mas não gerente).

A garantia automática é o teste `apps/api/src/authz-matrix.int.test.ts`. Ele chama cada rota desta tabela como visitante (espera 401) e como um usuário sem relação nenhuma com os dados (espera 403 ou 404), e confere que nada mudou no banco. **Rota nova entra na tabela e na matriz.**

## Públicas
| Rota | Quem |
|---|---|
| `GET /health` | qualquer um |
| `POST /auth/signup`, `POST /auth/login` | visitante (limite de tentativas por IP) |
| `POST /auth/logout` | quem tem sessão (sem sessão, não faz nada) |

## Só sessão (a resposta é sempre sobre o próprio usuário)
| Rota | Quem |
|---|---|
| `GET /me` | quem entrou |
| `GET /me/appointments` | quem entrou: só os que marcou ou atende |
| `GET /me/recent-barbershops` | quem entrou: só onde ele agendou |
| `GET /me/notices`, `POST /me/notices/read` | quem entrou: só os avisos dele |
| `GET /me/schedule-closures` | quem entrou: só os fechamentos dele |
| `GET /me/dashboard`, `GET /me/manager-dashboard` | quem entrou: só os números dos vínculos dele / das barbearias que gerencia |
| `GET /me/outstanding-charges` | quem entrou: só as cobranças em aberto dele |
| `GET /invitations` | quem entrou: só os convites recebidos |
| `GET /barbershops/search`, `GET /platform-services` | quem entrou (ADR-0022) |
| `GET /barbershops/:id/page`, `GET /barbershops/:id/services/:sid/slots` | quem entrou (página e horários são públicos para quem tem conta) |
| `POST /barbershops` | quem entrou (vira gerente da barbearia criada) |
| `POST /barbershops/:id/appointments` | quem entrou (agenda para si) |

## Gestão da barbearia (gerente da barbearia)
| Rota | Sem relação |
|---|---|
| `GET /barbershops/:id` | 404 (gerente ou barbeiro com vínculo ativo veem) |
| `GET/POST /barbershops/:id/services`, `PATCH …/services/:sid` | 403 |
| `GET /barbershops/:id/memberships`, `PATCH …/memberships/:mid`, `PUT …/memberships/:mid/shift` | 403 |
| `GET …/memberships/:mid/services`, `PUT/DELETE …/memberships/:mid/services/:sid` | 403 |
| `GET/POST /barbershops/:id/invitations`, `POST …/invitations/:iid/cancel` | 403 |
| `GET /barbershops/:id/appointments` | 403 |
| `GET/POST /barbershops/:id/commission-rules`, `POST …/commission-rules/:rid/activations`, `POST …/commission-activations/:cid/end` | 403 |
| `GET /barbershops/:id/memberships/:mid/commission-activations`, `…/commission-entries` | 403 |
| `GET /barbershops/:id/disputes` | 403 |
| `POST /barbershops/:id/disputes/:did/accept`, `…/reject` | 404 |

## Do próprio barbeiro
| Rota | Sem relação |
|---|---|
| `GET /memberships/:mid` | 404 (inclusive para o gerente) |
| `GET/POST /memberships/:mid/availability`, `DELETE …/availability/:aid` | 404 |
| `POST /me/schedule-closures` | 404 se não tem vínculo ativo na barbearia |
| `DELETE /me/schedule-closures/:cid` | 404 se o fechamento não é dele |
| `GET /memberships/:mid/commission-activations`, `…/commission-entries` | 404 |

## Convite (só o convidado)
| Rota | Sem relação |
|---|---|
| `POST /invitations/:iid/accept`, `POST /invitations/:iid/decline` | 404 |

## Agendamento
| Rota | Quem pode | Sem relação |
|---|---|---|
| `GET /appointments/:aid/cancellation`, `POST …/cancel` | cliente, barbeiro do agendamento ou gerente da barbearia | 404 |
| `POST …/start`, `…/no-show`, `…/complete` | barbeiro do agendamento ou gerente da barbearia | 404 |
| `POST …/reschedule`, `…/reschedule-proposal/accept`, `…/decline` | cliente | 404 |
| `POST …/reschedule-proposal` | barbeiro do agendamento | 404 |
| `POST …/review` | cliente | 404 |

## Cobrança em aberto e bloqueio
| Rota | Quem pode | Sem relação |
|---|---|---|
| `POST /outstanding-charges/:cid/checkout`, `…/disputes` | cliente da cobrança | 404 |
| `POST /barbershops/:id/outstanding-charges/:cid/settle` | barbeiro do agendamento ou gerente | 404 |
| `POST /barbershops/:id/blocks`, `DELETE …/blocks/:bid` | barbeiro do agendamento (bloqueio dele) ou gerente | 404 |
| `GET /barbershops/:id/outstanding-charges`, `GET …/blocks` | gerente: todas; barbeiro: as dele | **200 com lista vazia** (ver abaixo) |

As duas listas filtradas pelo papel respondem lista vazia a quem não é da barbearia, em vez de 403/404. Não revelam nada, mas fogem da regra acima; a matriz as cobre num teste à parte até a dupla decidir se passam a responder 403.

## Outras garantias da revisão
- Requisições que mudam estado checam a origem (`Origin` igual ao host ou em `WEB_ORIGINS`; ADR-0006).
- Toda entrada é validada com o contrato Zod na borda; id malformado responde 404, não 500.
- Logs não registram senha, cookie nem `authorization` (redação no pino, `server.ts`).
- Segredos só em variáveis de ambiente; a senha das contas de demo vem de `SEED_DEMO_PASSWORD`.
