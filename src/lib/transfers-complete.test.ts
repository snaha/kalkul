import { describe, expect, test } from 'vitest'

import type { TransfersCompleteTo } from './schemas'
import { canSaveCompleteTo, withCompleteTo, withoutCompleteTo } from './transfers-complete'

const etf: TransfersCompleteTo = { id: 'etf', date: '2026-07-30' }
const bonds: TransfersCompleteTo = { id: 'bonds', date: '2026-01-31' }

describe('withCompleteTo', () => {
  test('states the date for an investment, replacing the one it had', () => {
    expect(withCompleteTo(undefined, etf)).toEqual([etf])
    expect(withCompleteTo([etf], bonds)).toEqual([etf, bonds])
    const later = { ...etf, date: '2026-11-06' }
    expect(withCompleteTo([etf, bonds], later)).toEqual([bonds, later])
  })
})

describe('withoutCompleteTo', () => {
  test('drops the date of the investment and leaves the rest', () => {
    expect(withoutCompleteTo([etf, bonds], 'etf')).toEqual([bonds])
    expect(withoutCompleteTo(undefined, 'etf')).toEqual([])
  })
})

describe('canSaveCompleteTo', () => {
  test('accepts a date up to today and rejects a missing or future one', () => {
    expect(canSaveCompleteTo('2026-07-30', '2026-11-26')).toBe(true)
    expect(canSaveCompleteTo('2026-11-26', '2026-11-26')).toBe(true)
    expect(canSaveCompleteTo('', '2026-11-26')).toBe(false)
    expect(canSaveCompleteTo('2026-11-27', '2026-11-26')).toBe(false)
  })
})
