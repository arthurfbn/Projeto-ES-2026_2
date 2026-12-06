import { describe, expect, it } from 'vitest'
import { planClientReschedule, planProposal, planProposalAnswer, proposalExpired } from './reschedule'

const at = (time: string) => new Date(`2026-12-07T${time}:00-03:00`)
const base = { status: 'confirmed' as const, startsAt: at('10:00'), durationMinutes: 30 }
const free = [at('15:00'), at('16:00')]

describe('planClientReschedule (R14)', () => {
  it('CA10: às 09:10 (menos de 1h antes) dá erro; às 08:50 passa para 15:00 com a mesma duração', () => {
    expect(planClientReschedule({ ...base, now: at('09:10'), newStart: at('15:00'), freeStarts: free })).toEqual({
      ok: false,
      error: 'TOO_LATE_TO_RESCHEDULE',
    })
    expect(planClientReschedule({ ...base, now: at('08:50'), newStart: at('15:00'), freeStarts: free })).toEqual({
      ok: true,
      value: { startsAt: at('15:00'), endsAt: at('15:30') },
    })
  })

  it('exatamente 1h antes ainda pode', () => {
    expect(planClientReschedule({ ...base, now: at('09:00'), newStart: at('15:00'), freeStarts: free }).ok).toBe(true)
  })

  it('só para um horário livre do mesmo barbeiro, e diferente do atual', () => {
    expect(planClientReschedule({ ...base, now: at('08:00'), newStart: at('15:15'), freeStarts: free })).toEqual({
      ok: false,
      error: 'SLOT_NOT_AVAILABLE',
    })
    expect(planClientReschedule({ ...base, now: at('08:00'), newStart: at('10:00'), freeStarts: [...free, at('10:00')] })).toEqual({
      ok: false,
      error: 'SAME_SLOT',
    })
  })

  it.each(['in_progress', 'completed', 'cancelled', 'no_show'] as const)('não remarca %s', (status) => {
    expect(planClientReschedule({ ...base, status, now: at('08:00'), newStart: at('15:00'), freeStarts: free })).toEqual({
      ok: false,
      error: 'INVALID_STATUS',
    })
  })
})

describe('planProposal (R15)', () => {
  it('o barbeiro propõe um horário livre antes do horário original', () => {
    expect(planProposal({ ...base, now: at('08:00'), newStart: at('16:00'), freeStarts: free })).toEqual({
      ok: true,
      value: { startsAt: at('16:00'), endsAt: at('16:30') },
    })
  })

  it('depois do horário original já não dá para propor', () => {
    expect(planProposal({ ...base, now: at('10:00'), newStart: at('16:00'), freeStarts: free })).toEqual({
      ok: false,
      error: 'ORIGINAL_TIME_PASSED',
    })
  })

  it('horário ocupado ou igual ao atual dá erro', () => {
    expect(planProposal({ ...base, now: at('08:00'), newStart: at('11:00'), freeStarts: free }).ok).toBe(false)
    expect(planProposal({ ...base, now: at('08:00'), newStart: at('10:00'), freeStarts: [at('10:00')] })).toEqual({
      ok: false,
      error: 'SAME_SLOT',
    })
  })
})

describe('proposta pendente (R15)', () => {
  const proposal = { startsAt: at('16:00'), endsAt: at('16:30') }

  it('CA11: cai sozinha quando chega o horário original', () => {
    expect(proposalExpired({ startsAt: at('10:00'), proposal, now: at('09:59') })).toBe(false)
    expect(proposalExpired({ startsAt: at('10:00'), proposal, now: at('10:00') })).toBe(true)
  })

  it('proposta para antes do original cai quando chega o horário proposto: não dá para aceitar um horário que já passou', () => {
    const earlier = { startsAt: at('09:00'), endsAt: at('09:30') }
    expect(proposalExpired({ startsAt: at('10:00'), proposal: earlier, now: at('08:59') })).toBe(false)
    expect(proposalExpired({ startsAt: at('10:00'), proposal: earlier, now: at('09:00') })).toBe(true)
    expect(planProposalAnswer({ ...base, now: at('09:30'), proposal: earlier, accept: true })).toEqual({
      ok: false,
      error: 'NO_PENDING_PROPOSAL',
    })
  })

  it('CA11: aceitar move o agendamento para o horário proposto', () => {
    expect(planProposalAnswer({ ...base, now: at('09:00'), proposal, accept: true })).toEqual({
      ok: true,
      value: { accepted: true, startsAt: at('16:00'), endsAt: at('16:30') },
    })
  })

  it('CA11: recusar mantém o horário original', () => {
    expect(planProposalAnswer({ ...base, now: at('09:00'), proposal, accept: false })).toEqual({
      ok: true,
      value: { accepted: false, startsAt: at('10:00'), endsAt: at('10:30') },
    })
  })

  it('sem proposta, ou com ela vencida, dá erro', () => {
    expect(planProposalAnswer({ ...base, now: at('09:00'), proposal: null, accept: true })).toEqual({
      ok: false,
      error: 'NO_PENDING_PROPOSAL',
    })
    expect(planProposalAnswer({ ...base, now: at('10:00'), proposal, accept: true })).toEqual({
      ok: false,
      error: 'NO_PENDING_PROPOSAL',
    })
  })
})
