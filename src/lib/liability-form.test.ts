import { describe, expect, test, vi } from 'vitest'

import {
  type LiabilityTiming,
  liabilityTimingValid,
  payOffBeforeStart,
  payOffWithinPlan,
  storedLiabilityStart,
} from '$lib/liability-form'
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

  test('rejects a pay-off before the month of a start on a date', () => {
    const fromJuly = { start: 'at_specific_date' as const, start_year: 2027, start_month: 7 }
    expect(liabilityTimingValid(range, { ...payOff(2027, 3), ...fromJuly })).toBe(false)
    expect(liabilityTimingValid(range, { ...payOff(2027, 6), ...fromJuly })).toBe(false)
    expect(liabilityTimingValid(range, { ...payOff(2027, 8), ...fromJuly })).toBe(true)
    expect(liabilityTimingValid(range, { ...payOff(2028, 1), ...fromJuly })).toBe(true)
  })

  test('rejects a pay-off before the birthday month of a start at an age', () => {
    // Born in March 1980: 50 in March 2030.
    const atFifty = { start: 'when_age_is' as const, start_age: 50 }
    expect(liabilityTimingValid(range, { ...payOff(2029, 12), ...atFifty })).toBe(false)
    expect(liabilityTimingValid(range, { ...payOff(2030, 2), ...atFifty })).toBe(false)
    expect(liabilityTimingValid(range, { ...payOff(2030, 4), ...atFifty })).toBe(true)
  })

  test("rejects a pay-off before the current month of a start 'now'", () => {
    vi.setSystemTime(new Date('2027-04-15'))
    try {
      const fromNow = { start: 'now' as const }
      expect(liabilityTimingValid(range, { ...payOff(2027, 3), ...fromNow })).toBe(false)
      expect(liabilityTimingValid(range, { ...payOff(2027, 4), ...fromNow })).toBe(true)
      expect(liabilityTimingValid(range, { ...payOff(2027, 5), ...fromNow })).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  test('accepts a pay-off in the month the loan starts', () => {
    const fromJuly = { start: 'at_specific_date' as const, start_year: 2027, start_month: 7 }
    expect(liabilityTimingValid(range, { ...payOff(2027, 7), ...fromJuly })).toBe(true)
    const atFifty = { start: 'when_age_is' as const, start_age: 50 }
    expect(liabilityTimingValid(range, { ...payOff(2030, 3), ...atFifty })).toBe(true)
  })

  test('accepts a pay-off at term whenever the loan starts', () => {
    const fromJuly = timing({ start: 'at_specific_date', start_year: 2027, start_month: 7 })
    expect(liabilityTimingValid(range, fromJuly)).toBe(true)
    expect(liabilityTimingValid(range, timing({ start: 'when_age_is', start_age: 50 }))).toBe(true)
  })
})

describe('payOffBeforeStart', () => {
  const fromJuly = { start: 'at_specific_date' as const, start_year: 2027, start_month: 7 }

  test("is true only for a date before the loan's start month", () => {
    expect(payOffBeforeStart(range, { ...payOff(2027, 3), ...fromJuly })).toBe(true)
    expect(payOffBeforeStart(range, { ...payOff(2026, 12), ...fromJuly })).toBe(true)
    expect(payOffBeforeStart(range, { ...payOff(2027, 7), ...fromJuly })).toBe(false)
    expect(payOffBeforeStart(range, { ...payOff(2027, 8), ...fromJuly })).toBe(false)
  })

  test('is false while the pay-off or the start has no date', () => {
    expect(payOffBeforeStart(range, timing(fromJuly))).toBe(false)
    expect(payOffBeforeStart(range, { ...payOff(2027, undefined), ...fromJuly })).toBe(false)
    expect(payOffBeforeStart(range, payOff(2026, 9))).toBe(false)
    const noAge = { start: 'when_age_is' as const }
    expect(payOffBeforeStart(range, { ...payOff(2027, 3), ...noAge })).toBe(false)
  })
})

describe('existing debt has no start', () => {
  // A start stored on existing debt, after the plan's last year.
  const staleStart = { start: 'at_specific_date' as const, start_year: 2090, start_month: 1 }
  const stale = timing(staleStart)

  test('a start left on existing debt does not block saving', () => {
    expect(liabilityTimingValid(range, stale)).toBe(false)
    expect(liabilityTimingValid(range, stale, true)).toBe(true)
    expect(liabilityTimingValid(range, timing({ start: 'when_age_is' }), true)).toBe(true)
  })

  test("its pay-off is checked against the plan's first month", () => {
    expect(liabilityTimingValid(range, { ...payOff(2026, 8), ...staleStart }, true)).toBe(false)
    expect(liabilityTimingValid(range, { ...payOff(2026, 9), ...staleStart }, true)).toBe(true)
  })

  test('its pay-off is not checked against a start left on it', () => {
    const fromJuly = { start: 'at_specific_date' as const, start_year: 2027, start_month: 7 }
    const paidOffInMarch = { ...payOff(2027, 3), ...fromJuly }
    expect(payOffBeforeStart(range, paidOffInMarch)).toBe(true)
    expect(payOffBeforeStart(range, paidOffInMarch, true)).toBe(false)
    expect(liabilityTimingValid(range, paidOffInMarch)).toBe(false)
    expect(liabilityTimingValid(range, paidOffInMarch, true)).toBe(true)
  })

  test('saving existing debt drops a start it still carries', () => {
    expect(storedLiabilityStart(stale, true)).toEqual({})
    expect(storedLiabilityStart(timing({ start: 'now' }), true)).toEqual({})
  })

  test('a loan the plan takes on stores its start', () => {
    expect(storedLiabilityStart(stale, false)).toEqual({
      start: 'at_specific_date',
      start_year: 2090,
      start_month: 1,
      start_age: undefined,
    })
    expect(storedLiabilityStart(timing({ start: 'when_age_is', start_age: 50 }), false)).toEqual({
      start: 'when_age_is',
      start_year: undefined,
      start_month: undefined,
      start_age: 50,
    })
    expect(storedLiabilityStart(timing({ start: 'now' }), false)).toEqual({
      start: 'now',
      start_year: undefined,
      start_month: undefined,
      start_age: undefined,
    })
    expect(storedLiabilityStart(timing(), false)).toEqual({})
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
