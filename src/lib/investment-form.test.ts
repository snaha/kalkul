import { describe, expect, it } from 'vitest'

import { planRangeOf } from '$lib/plan-range'

import {
  type InvestmentStart,
  investmentStartValid,
  storedInvestmentStart,
} from './investment-form'

describe('an imported investment has no start', () => {
  // A plan from September 2026 to 2040, for someone born in March 1980.
  const range = planRangeOf(
    { start_date: '2026-09-01', end_date: '2040-01-01' },
    new Date(1980, 2, 15),
  )
  const start = (overrides: Partial<InvestmentStart> = {}): InvestmentStart => ({
    start: 'immediately',
    start_year: undefined,
    start_month: undefined,
    start_age: undefined,
    ...overrides,
  })
  // A start stored on an imported investment, after the plan's last year.
  const stale = start({ start: 'at_specific_date', start_year: 2090, start_month: 1 })

  it('a start left on an imported investment does not block saving', () => {
    expect(investmentStartValid(range, stale)).toBe(false)
    expect(investmentStartValid(range, stale, true)).toBe(true)
    expect(investmentStartValid(range, start({ start: 'when_age_is' }), true)).toBe(true)
  })

  it('an investment added in the plan needs a complete start within the plan', () => {
    expect(investmentStartValid(range, start())).toBe(true)
    expect(investmentStartValid(range, start({ start: 'at_specific_date' }))).toBe(false)
    const in2030 = start({ start: 'at_specific_date', start_year: 2030, start_month: 6 })
    expect(investmentStartValid(range, in2030)).toBe(true)
  })

  it('saving an imported investment drops a start it still carries', () => {
    expect(storedInvestmentStart(stale, true)).toEqual({})
    expect(storedInvestmentStart(start({ start: 'now' }), true)).toEqual({})
  })

  it('an investment added in the plan stores its start', () => {
    expect(storedInvestmentStart(stale, false)).toEqual({
      start: 'at_specific_date',
      start_year: 2090,
      start_month: 1,
      start_age: undefined,
    })
    expect(storedInvestmentStart(start({ start: 'when_age_is', start_age: 50 }), false)).toEqual({
      start: 'when_age_is',
      start_year: undefined,
      start_month: undefined,
      start_age: 50,
    })
    expect(storedInvestmentStart(start(), false)).toEqual({})
  })
})
