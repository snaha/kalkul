import { describe, expect, test } from 'vitest'

import {
  canSaveOpening,
  openingTooLate,
  withSavedOpening,
  withoutOpening,
} from './investment-openings'
import type { InvestmentOpening } from './schemas'

const etf: InvestmentOpening = { id: 'etf', date: '2019-03-01', balance: 0 }
const bonds: InvestmentOpening = { id: 'bonds', date: '2021-01-01', balance: 30_000 }

describe('withSavedOpening', () => {
  test('adds the opening of an investment that had none', () => {
    expect(withSavedOpening(undefined, etf)).toEqual([etf])
    expect(withSavedOpening([etf], bonds)).toEqual([etf, bonds])
  })

  test('replaces the opening an investment already has', () => {
    const restated = { ...etf, date: '2018-06-01', balance: 1_000 }
    expect(withSavedOpening([etf, bonds], restated)).toEqual([bonds, restated])
  })
})

describe('withoutOpening', () => {
  test('drops the opening of the investment and leaves the rest', () => {
    expect(withoutOpening([etf, bonds], 'etf')).toEqual([bonds])
    expect(withoutOpening([bonds], 'etf')).toEqual([bonds])
    expect(withoutOpening(undefined, 'etf')).toEqual([])
  })
})

describe('openingTooLate', () => {
  test('is true from the first snapshot that holds the investment on', () => {
    expect(openingTooLate('2026-08-31', '2026-09-01')).toBe(false)
    expect(openingTooLate('2026-09-01', '2026-09-01')).toBe(true)
    expect(openingTooLate('2026-10-01', '2026-09-01')).toBe(true)
  })

  test('is false while there is no date or no snapshot to be before', () => {
    expect(openingTooLate('', '2026-09-01')).toBe(false)
    expect(openingTooLate('2026-10-01', undefined)).toBe(false)
  })
})

describe('canSaveOpening', () => {
  const today = '2026-11-26'

  test('accepts a date before the first snapshot with a balance of zero or more', () => {
    expect(canSaveOpening({ date: '2019-03-01', balance: 0 }, '2026-09-01', today)).toBe(true)
    expect(canSaveOpening({ date: '2019-03-01', balance: 30_000 }, '2026-09-01', today)).toBe(true)
    // An empty balance means zero.
    expect(canSaveOpening({ date: '2019-03-01', balance: undefined }, '2026-09-01', today)).toBe(
      true,
    )
  })

  test('rejects a missing date, one in the future, or one not before the first snapshot', () => {
    expect(canSaveOpening({ date: '', balance: 0 }, '2026-09-01', today)).toBe(false)
    expect(canSaveOpening({ date: '2026-11-27', balance: 0 }, undefined, today)).toBe(false)
    expect(canSaveOpening({ date: '2026-09-01', balance: 0 }, '2026-09-01', today)).toBe(false)
  })

  test('rejects a negative balance', () => {
    expect(canSaveOpening({ date: '2019-03-01', balance: -1 }, '2026-09-01', today)).toBe(false)
  })
})
