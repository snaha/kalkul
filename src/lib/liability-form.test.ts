import { describe, expect, test } from 'vitest'

import { type LiabilityTiming, liabilityTimingValid, payOffWithinPlan } from '$lib/liability-form'
import { planRangeOf } from '$lib/plan-range'

// A plan from September 2026 to 2040, for someone born in March 1980.
const range = planRangeOf(
  { start_date: '2026-09-01', end_date: '2040-01-01' },
  new Date(1980, 2, 15),
)

const timing = (overrides: Partial<LiabilityTiming> = {}): LiabilityTiming => ({
  start: 'immediately',
  start_year: undefined,
  start_month: undefined,
  start_age: undefined,
  pay_off: 'at_term',
  pay_off_year: undefined,
  pay_off_month: undefined,
  ...overrides,
})

const payOff = (year: number | undefined, month: number | undefined) =>
  timing({ pay_off: 'at_specific_date', pay_off_year: year, pay_off_month: month })

describe('liabilityTimingValid', () => {
  test('accepts a loan with no planned start or pay-off', () => {
    expect(liabilityTimingValid(range, timing())).toBe(true)
    expect(liabilityTimingValid(range, timing({ start: 'now' }))).toBe(true)
  })

  test('needs a year and a month for a start on a date, and an age for one at an age', () => {
    const dated = timing({ start: 'at_specific_date', start_year: 2030 })
    expect(liabilityTimingValid(range, dated)).toBe(false)
    expect(liabilityTimingValid(range, { ...dated, start_month: 4 })).toBe(true)
    expect(liabilityTimingValid(range, timing({ start: 'when_age_is' }))).toBe(false)
    expect(liabilityTimingValid(range, timing({ start: 'when_age_is', start_age: 50 }))).toBe(true)
  })

  test("rejects a start after the plan's last year", () => {
    const late = timing({ start: 'at_specific_date', start_year: 2041, start_month: 1 })
    expect(liabilityTimingValid(range, late)).toBe(false)
    expect(liabilityTimingValid(range, timing({ start: 'when_age_is', start_age: 61 }))).toBe(false)
  })

  test('needs a year and a month for a pay-off on a date', () => {
    expect(liabilityTimingValid(range, payOff(undefined, undefined))).toBe(false)
    expect(liabilityTimingValid(range, payOff(2030, undefined))).toBe(false)
    expect(liabilityTimingValid(range, payOff(2030, 6))).toBe(true)
  })

  test("rejects a pay-off before the plan's first month", () => {
    // The plan starts in September 2026: nothing can be paid off before it.
    expect(liabilityTimingValid(range, payOff(2025, 12))).toBe(false)
    expect(liabilityTimingValid(range, payOff(2026, 6))).toBe(false)
    expect(liabilityTimingValid(range, payOff(2026, 8))).toBe(false)
    expect(liabilityTimingValid(range, payOff(2026, 9))).toBe(true)
    expect(liabilityTimingValid(range, payOff(2027, 1))).toBe(true)
  })

  test('accepts a pay-off after the plan: the loan just runs to its last year', () => {
    expect(liabilityTimingValid(range, payOff(2055, 1))).toBe(true)
  })
})

describe('payOffWithinPlan', () => {
  test("is false only for a date before the plan's first month", () => {
    expect(payOffWithinPlan(range, timing())).toBe(true)
    expect(payOffWithinPlan(range, payOff(undefined, undefined))).toBe(true)
    expect(payOffWithinPlan(range, payOff(2026, undefined))).toBe(true)
    expect(payOffWithinPlan(range, payOff(2026, 8))).toBe(false)
    expect(payOffWithinPlan(range, payOff(2025, undefined))).toBe(false)
    expect(payOffWithinPlan(range, payOff(2026, 9))).toBe(true)
  })
})
