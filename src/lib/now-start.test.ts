import { describe, expect, it } from 'vitest'

import { isNowStart, nowStart } from '$lib/now-start'

describe('nowStart', () => {
  it('is the month it is picked in, as a date', () => {
    expect(nowStart(new Date(2027, 2, 15))).toEqual({
      start: 'at_specific_date',
      year: 2027,
      month: 3,
    })
  })
})

describe('isNowStart', () => {
  const today = new Date(2027, 2, 15)

  it('reads a date in the current month as now', () => {
    expect(isNowStart('at_specific_date', 2027, 3, today)).toBe(true)
  })

  it('reads a date in another month as that date', () => {
    expect(isNowStart('at_specific_date', 2027, 2, today)).toBe(false)
    expect(isNowStart('at_specific_date', 2026, 3, today)).toBe(false)
    expect(isNowStart('at_specific_date', 2027, undefined, today)).toBe(false)
  })

  it('reads any other start as itself', () => {
    expect(isNowStart('immediately', undefined, undefined, today)).toBe(false)
    expect(isNowStart('when_age_is', 2027, 3, today)).toBe(false)
  })
})
