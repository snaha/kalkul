import { describe, expect, test } from 'vitest'

import type { RecordedBalance } from './investment-performance'
import {
  type PastBalanceContext,
  canSavePastBalance,
  pastBalanceContext,
  pastBalanceDateError,
  uncountedPastBalances,
  withSavedPastBalance,
  withoutPastBalance,
} from './past-balances'
import type { PastBalance } from './schemas'

const stated = (date: string, balance: number, investment_id = 'etf'): PastBalance => ({
  id: `${investment_id}:${date}`,
  investment_id,
  date,
  balance,
})

const context: PastBalanceContext = {
  today: '2026-11-26',
  taken: ['2024-01-01'],
  snapshots: ['2026-01-01'],
  opening: '2022-01-01',
  closedOn: undefined,
}

describe('pastBalanceDateError', () => {
  test('accepts a free date between the opening and today', () => {
    expect(pastBalanceDateError('2023-01-01', context)).toBeUndefined()
    expect(pastBalanceDateError('2026-11-26', context)).toBeUndefined()
    expect(pastBalanceDateError('', context)).toBeUndefined()
  })

  test('refuses a date after today', () => {
    expect(pastBalanceDateError('2026-11-27', context)).toBe('future')
  })

  test('refuses a date another past balance of the investment has', () => {
    expect(pastBalanceDateError('2024-01-01', context)).toBe('taken')
  })

  test('refuses the date of a snapshot that records the investment', () => {
    expect(pastBalanceDateError('2026-01-01', context)).toBe('snapshot')
  })

  test('refuses a date on or before the opening', () => {
    expect(pastBalanceDateError('2022-01-01', context)).toBe('beforeOpening')
    expect(pastBalanceDateError('2021-06-01', context)).toBe('beforeOpening')
    expect(pastBalanceDateError('2021-06-01', { ...context, opening: undefined })).toBeUndefined()
  })

  test('refuses a date on or after the closing of a past investment', () => {
    const closed = { ...context, closedOn: '2025-01-01' }
    expect(pastBalanceDateError('2025-01-01', closed)).toBe('afterClosing')
    expect(pastBalanceDateError('2025-06-01', closed)).toBe('afterClosing')
    expect(pastBalanceDateError('2024-12-31', closed)).toBeUndefined()
  })
})

describe('canSavePastBalance', () => {
  test('needs a date the investment can take and a balance', () => {
    expect(canSavePastBalance({ date: '2023-01-01', balance: 22_000 }, context)).toBe(true)
    expect(canSavePastBalance({ date: '2023-01-01', balance: 0 }, context)).toBe(true)
    expect(canSavePastBalance({ date: '', balance: 22_000 }, context)).toBe(false)
    expect(canSavePastBalance({ date: '2023-01-01', balance: undefined }, context)).toBe(false)
    expect(canSavePastBalance({ date: '2023-01-01', balance: -1 }, context)).toBe(false)
    expect(canSavePastBalance({ date: '2024-01-01', balance: 22_000 }, context)).toBe(false)
  })
})

describe('pastBalanceContext', () => {
  const point = (date: string, source: RecordedBalance['source'], balanceId?: string) => ({
    date,
    balance: 0,
    source,
    balanceId,
    invested: 0,
    costBasis: 0,
    since: undefined,
  })
  const recorded: RecordedBalance[] = [
    point('2022-01-01', 'opening'),
    point('2023-01-01', 'balance', 'etf:2023-01-01'),
    point('2026-01-01', 'snapshot'),
    point('2026-06-01', 'closing'),
  ]
  const own = [stated('2023-01-01', 22_000), stated('2026-01-01', 5)]

  test('reads what a new past balance has to fit around', () => {
    expect(pastBalanceContext(recorded, own, undefined, '2026-11-26')).toEqual({
      today: '2026-11-26',
      // One a snapshot overrides still holds its date.
      taken: ['2023-01-01', '2026-01-01'],
      snapshots: ['2026-01-01'],
      opening: '2022-01-01',
      closedOn: '2026-06-01',
    })
  })

  test('frees the date of the past balance being edited', () => {
    expect(pastBalanceContext(recorded, own, 'etf:2023-01-01', '2026-11-26').taken).toEqual([
      '2026-01-01',
    ])
  })

  test('has no opening or closing for an investment without them', () => {
    expect(
      pastBalanceContext([point('2026-01-01', 'snapshot')], [], undefined, '2026-11-26'),
    ).toEqual({
      today: '2026-11-26',
      taken: [],
      snapshots: ['2026-01-01'],
      opening: undefined,
      closedOn: undefined,
    })
  })
})

describe('uncountedPastBalances', () => {
  test('lists the past balances of the investment no recorded balance comes from', () => {
    const recorded = [{ balanceId: 'etf:2023-01-01' }, { balanceId: undefined }]
    const all = [
      stated('2026-01-01', 5),
      stated('2023-01-01', 22_000),
      stated('2020-01-01', 1_000, 'bonds'),
    ]
    expect(uncountedPastBalances(all, 'etf', recorded)).toEqual([stated('2026-01-01', 5)])
    expect(uncountedPastBalances(undefined, 'etf', recorded)).toEqual([])
  })
})

describe('withSavedPastBalance', () => {
  test('adds a past balance, keeping the list oldest first', () => {
    const list = [stated('2023-01-01', 22_000), stated('2025-01-01', 50_000)]
    expect(withSavedPastBalance(list, stated('2024-01-01', 45_000))).toEqual([
      stated('2023-01-01', 22_000),
      stated('2024-01-01', 45_000),
      stated('2025-01-01', 50_000),
    ])
    expect(withSavedPastBalance(undefined, stated('2024-01-01', 45_000))).toEqual([
      stated('2024-01-01', 45_000),
    ])
  })

  test('replaces the one with its id', () => {
    const list = [stated('2023-01-01', 22_000), stated('2025-01-01', 50_000)]
    const moved = { ...stated('2026-02-01', 23_000), id: 'etf:2023-01-01' }
    expect(withSavedPastBalance(list, moved)).toEqual([stated('2025-01-01', 50_000), moved])
  })
})

describe('withoutPastBalance', () => {
  test('drops the one with the id', () => {
    const list = [stated('2023-01-01', 22_000), stated('2025-01-01', 50_000)]
    expect(withoutPastBalance(list, 'etf:2023-01-01')).toEqual([stated('2025-01-01', 50_000)])
    expect(withoutPastBalance(undefined, 'etf:2023-01-01')).toEqual([])
  })
})
