import { describe, expect, it } from 'vitest'
import { barberDashboard, checkPeriod, managerDashboard, type DashboardEntry } from './dashboard'

const corte = 'corte'
const barba = 'barba'

const entry = (appointmentId: string, overrides: Partial<DashboardEntry> = {}): DashboardEntry => ({
  appointmentId,
  membershipId: 'leo',
  barbershopId: 'navalha',
  serviceId: corte,
  baseCents: 5000,
  commissionCents: 2000,
  ...overrides,
})

const noTips = new Map<string, number>()
const noRatings = new Map<string, number>()

describe('barberDashboard (spec 004, R20)', () => {
  it('CA14: 3 de R$ 50 a 40%, gorjeta de R$ 5 em um → R$ 150, R$ 60, R$ 5, margem 40%, ticket R$ 50', () => {
    const entries = [entry('a1'), entry('a2'), entry('a3')]

    expect(barberDashboard({ entries, tips: new Map([['a2', 500]]), ratings: noRatings }).totals).toEqual({
      revenueCents: 15000,
      commissionCents: 6000,
      tipCents: 500,
      completedCount: 3,
      marginBp: 4000,
      averageTicketCents: 5000,
      averageRating: null,
      reviewCount: 0,
    })
  })

  it('sem atendimento no período: zeros, e margem e ticket médio sem valor (não dá para dividir)', () => {
    expect(barberDashboard({ entries: [], tips: noTips, ratings: noRatings })).toEqual({
      totals: {
        revenueCents: 0,
        commissionCents: 0,
        tipCents: 0,
        completedCount: 0,
        marginBp: null,
        averageTicketCents: null,
        averageRating: null,
        reviewCount: 0,
      },
      topServices: [],
    })
  })

  it('margem e ticket médio arredondam (meio para cima)', () => {
    const entries = [entry('a1', { baseCents: 5000, commissionCents: 1667 }), entry('a2', { baseCents: 4500, commissionCents: 1500 })]

    const { totals } = barberDashboard({ entries, tips: noTips, ratings: noRatings })

    // 3167 / 9500 = 33,336% → 3334 pontos-base; 9500 / 2 = R$ 47,50.
    expect(totals.marginBp).toBe(3334)
    expect(totals.averageTicketCents).toBe(4750)
  })

  it('média das avaliações dos atendimentos do período, com uma casa', () => {
    const entries = [entry('a1'), entry('a2'), entry('a3')]
    const ratings = new Map([
      ['a1', 5],
      ['a2', 4],
      ['a3', 4],
    ])

    const { totals } = barberDashboard({ entries, tips: noTips, ratings })

    expect(totals.averageRating).toBe(4.3)
    expect(totals.reviewCount).toBe(3)
  })

  it('serviços mais bem avaliados: maior média primeiro; empate, mais avaliações; até 3', () => {
    const entries = [
      entry('c1'),
      entry('c2'),
      entry('b1', { serviceId: barba }),
      entry('s1', { serviceId: 'sobrancelha' }),
      entry('l1', { serviceId: 'luzes' }),
      entry('x1', { serviceId: 'sem-nota' }),
    ]
    const ratings = new Map([
      ['c1', 5],
      ['c2', 5],
      ['b1', 5],
      ['s1', 3],
      ['l1', 4],
    ])

    const { topServices } = barberDashboard({ entries, tips: noTips, ratings })

    expect(topServices).toEqual([
      { barbershopId: 'navalha', serviceId: corte, averageRating: 5, reviewCount: 2 },
      { barbershopId: 'navalha', serviceId: barba, averageRating: 5, reviewCount: 1 },
      { barbershopId: 'navalha', serviceId: 'luzes', averageRating: 4, reviewCount: 1 },
    ])
  })
})

describe('checkPeriod (filtro do painel)', () => {
  it('início até o fim, inclusive; fim antes do início não vale', () => {
    expect(checkPeriod({ from: '2026-12-01', to: '2026-12-31' })).toEqual({
      ok: true,
      value: { fromDay: '2026-12-01', toDay: '2027-01-01' },
    })
    expect(checkPeriod({ from: '2026-12-05', to: '2026-12-05' }).ok).toBe(true)
    expect(checkPeriod({ from: '2026-12-10', to: '2026-12-01' })).toEqual({ ok: false, error: 'INVALID_PERIOD' })
  })
})

describe('managerDashboard (spec 004, R21)', () => {
  const memberships = [
    { id: 'leo', barbershopId: 'navalha' },
    { id: 'bia', barbershopId: 'navalha' },
  ]

  it('CA15: faturamento e comissão de cada barbeiro, resultado, margem, cancelamentos e não comparecimentos', () => {
    const entries = [
      entry('l1'),
      entry('l2'),
      entry('b1', { membershipId: 'bia', baseCents: 3000, commissionCents: 1500 }),
    ]

    const dashboard = managerDashboard({ entries, memberships, attendance: { cancelledCount: 2, noShowCount: 1 } })

    expect(dashboard.totals).toEqual({
      revenueCents: 13000,
      commissionCents: 5500,
      resultCents: 7500,
      // 7500 / 13000 = 57,69% → 5769 pontos-base.
      marginBp: 5769,
      completedCount: 3,
      cancelledCount: 2,
      noShowCount: 1,
    })
    expect(dashboard.barbers).toEqual([
      { membershipId: 'leo', barbershopId: 'navalha', revenueCents: 10000, commissionCents: 4000, completedCount: 2 },
      { membershipId: 'bia', barbershopId: 'navalha', revenueCents: 3000, commissionCents: 1500, completedCount: 1 },
    ])
  })

  it('barbeiro sem atendimento no período aparece com zeros; ordem: maior faturamento primeiro', () => {
    const dashboard = managerDashboard({
      entries: [entry('b1', { membershipId: 'bia' })],
      memberships,
      attendance: { cancelledCount: 0, noShowCount: 0 },
    })

    expect(dashboard.barbers.map((barber) => [barber.membershipId, barber.revenueCents])).toEqual([
      ['bia', 5000],
      ['leo', 0],
    ])
  })

  it('comissão acima do faturamento dá resultado e margem negativos', () => {
    const dashboard = managerDashboard({
      entries: [entry('l1', { baseCents: 3000, commissionCents: 4000 })],
      memberships,
      attendance: { cancelledCount: 0, noShowCount: 0 },
    })

    expect(dashboard.totals).toMatchObject({ resultCents: -1000, marginBp: -3333 })
  })

  it('sem faturamento, margem sem valor', () => {
    expect(managerDashboard({ entries: [], memberships, attendance: { cancelledCount: 1, noShowCount: 0 } }).totals).toEqual({
      revenueCents: 0,
      commissionCents: 0,
      resultCents: 0,
      marginBp: null,
      completedCount: 0,
      cancelledCount: 1,
      noShowCount: 0,
    })
  })
})
