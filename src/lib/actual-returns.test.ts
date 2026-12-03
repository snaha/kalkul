import { describe, expect, test } from 'vitest'

import { actualReturns, withActualReturns } from './actual-returns'
import { snapshotFinancialData } from './plan-base'
import { getYearlyPlanProjection } from './plan-projection'
import type { Portfolio, Profile, ProfileInvestment, Snapshot } from './schemas'

/** A snapshot recording each investment at its balance, with no recurring transfers. */
const recorded = (date: string, balances: Record<string, number>): Snapshot => ({
  date,
  investments: Object.entries(balances).map(([id, balance]) => ({ id, balance })),
  transfers: [],
})

const ETF: ProfileInvestment = { id: 'etf', name: 'ETF', balance: 121_000, apy: 7, ter: 1 }
const BONDS: ProfileInvestment = { id: 'bonds', name: 'Bonds', balance: 431_000, apy: 3 }

const profileWith = (overrides: Partial<Profile>): Profile => ({
  name: 'Claire',
  email: '',
  ...overrides,
})

/** A plan created from `profile` on 1 January 2026, with no inflation. */
function planFrom(profile: Profile): Portfolio {
  const data = snapshotFinancialData(profile)
  return {
    id: 'plan',
    name: 'Plan',
    start_date: '2026-01-01',
    end_date: '2028-01-01',
    inflation_rate: 0,
    ...data,
    base: data,
  }
}

describe('actualReturns', () => {
  test('gives the yearly return of an investment recorded for a year or more', () => {
    const profile = profileWith({
      investments: [ETF],
      snapshots: [
        recorded('2024-01-01', { etf: 100_000 }),
        recorded('2026-01-01', { etf: 121_000 }),
      ],
    })
    expect([...actualReturns(profile)]).toEqual([
      [
        'etf',
        {
          id: 'etf',
          from: '2024-01-01',
          to: '2026-01-01',
          percent: 9.99,
          annualized: true,
          projectable: false,
        },
      ],
    ])
  })

  test('says a return recorded for three years or more can be projected', () => {
    const profile = profileWith({
      investments: [ETF],
      snapshots: [
        recorded('2023-01-01', { etf: 100_000 }),
        recorded('2026-01-01', { etf: 133_100 }),
      ],
    })
    expect(actualReturns(profile).get('etf')).toEqual({
      id: 'etf',
      from: '2023-01-01',
      to: '2026-01-01',
      percent: 10,
      annualized: true,
      projectable: true,
    })
  })

  test('counts three years as 1,095 days', () => {
    const until = (from: string) =>
      actualReturns(
        profileWith({
          investments: [ETF],
          snapshots: [recorded(from, { etf: 100_000 }), recorded('2025-12-31', { etf: 133_100 })],
        }),
      ).get('etf')?.projectable
    expect(until('2023-01-01')).toBe(true)
    expect(until('2023-01-02')).toBe(false)
  })

  test('takes the money paid in off the return', () => {
    const profile = profileWith({
      investments: [{ ...ETF, balance: 110_000 }],
      snapshots: [
        recorded('2025-01-01', { etf: 100_000 }),
        recorded('2026-01-01', { etf: 110_000 }),
      ],
      past_transfers: [
        { id: 't1', date: '2025-07-02', from_asset_id: 'cash', to_asset_id: 'etf', amount: 6_000 },
      ],
    })
    expect(actualReturns(profile).get('etf')?.percent).toBe(3.89)
  })

  test('states a return recorded for under a year as not a yearly rate', () => {
    const profile = profileWith({
      investments: [BONDS],
      snapshots: [
        recorded('2025-01-01', { bonds: 400_000 }),
        recorded('2025-07-01', { bonds: 431_000 }),
      ],
    })
    expect(actualReturns(profile).get('bonds')).toEqual({
      id: 'bonds',
      from: '2025-01-01',
      to: '2025-07-01',
      percent: 7.75,
      annualized: false,
      projectable: false,
    })
  })

  test('has nothing for an investment with a single recorded balance', () => {
    const profile = profileWith({
      investments: [ETF],
      snapshots: [recorded('2026-01-01', { etf: 121_000 })],
    })
    expect(actualReturns(profile).size).toBe(0)
  })

  test('has nothing for an investment no rate explains', () => {
    const profile = profileWith({
      investments: [{ ...ETF, balance: 60_000 }],
      snapshots: [recorded('2026-01-01', { etf: 60_000 })],
      investment_openings: [{ id: 'etf', date: '2022-01-01', balance: 0 }],
    })
    expect(actualReturns(profile).size).toBe(0)
  })

  test('has nothing for a past investment', () => {
    const profile = profileWith({
      past_investments: [
        { id: 'broker', name: 'Broker', closed_on: '2023-01-01', closing_balance: 0 },
      ],
      investment_openings: [{ id: 'broker', date: '2020-01-01', balance: 0 }],
      past_transfers: [
        {
          id: 'in',
          date: '2020-01-01',
          from_asset_id: 'cash',
          to_asset_id: 'broker',
          amount: 100_000,
        },
        {
          id: 'out',
          date: '2023-01-01',
          from_asset_id: 'broker',
          to_asset_id: 'cash',
          amount: 150_000,
        },
      ],
    })
    expect(actualReturns(profile).size).toBe(0)
  })
})

describe('withActualReturns', () => {
  const HELD: ProfileInvestment = { ...ETF, balance: 133_100 }
  const FUND: ProfileInvestment = { id: 'fund', name: 'Fund', balance: 121_000, apy: 5 }
  const profile = profileWith({
    investments: [HELD, BONDS, FUND],
    snapshots: [
      recorded('2023-01-01', { etf: 100_000 }),
      recorded('2024-01-01', { etf: 110_000, fund: 100_000 }),
      recorded('2025-07-01', { etf: 127_000, bonds: 400_000, fund: 115_000 }),
      recorded('2026-01-01', { etf: 133_100, bonds: 431_000, fund: 121_000 }),
    ],
  })
  const plan = planFrom(profile)
  const actual = withActualReturns(plan, actualReturns(profile))

  test('grows an investment at its actual yearly return, with no TER taken off', () => {
    expect(actual.investments[0]).toEqual({ id: 'etf', name: 'ETF', balance: 133_100, apy: 10 })
    // 7 − 1 = 6 % as entered, 10 % as recorded.
    expect(getYearlyPlanProjection(plan, profile)[0].investmentsByItem[0].value).toBeCloseTo(
      141_086,
      6,
    )
    const projected = getYearlyPlanProjection(actual, profile)
    expect(projected[0].investmentsByItem[0].value).toBeCloseTo(146_410, 6)
    expect(projected[0].investmentFeesByItem).toEqual([])
  })

  test('keeps the Annual return of an investment recorded for under a year', () => {
    expect(actual.investments[1]).toEqual(BONDS)
  })

  test('keeps the Annual return of an investment recorded for under three years', () => {
    expect(actualReturns(profile).get('fund')).toMatchObject({ percent: 9.99, annualized: true })
    expect(actual.investments[2]).toEqual(FUND)
  })

  test('keeps the Annual return of an investment without recorded balances', () => {
    const added: ProfileInvestment = { id: 'new', name: 'New fund', balance: 0, apy: 5 }
    const withAdded = { ...plan, investments: [...plan.investments, added] }
    expect(withActualReturns(withAdded, actualReturns(profile)).investments[3]).toEqual(added)
  })

  test('leaves the plan it was given, and its base, as they were', () => {
    expect(plan.investments[0]).toEqual(HELD)
    expect(actual.base).toBe(plan.base)
    expect(actual.cash_amount).toBe(plan.cash_amount)
  })
})
