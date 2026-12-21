import { describe, expect, it } from 'vitest'

import { histogram, percentile, simulatePlan } from './monte-carlo'
import { snapshotFinancialData } from './plan-base'
import type { Portfolio, Profile } from './schemas'

const profile: Profile = {
  name: 'Test',
  email: 'test@example.com',
  investments: [{ id: 'i1', name: 'Stocks', balance: 1000, apy: 10 }],
}
const data = snapshotFinancialData(profile)
const plan = {
  id: 'plan-1',
  name: 'Test plan',
  start_date: '2025-01-01',
  end_date: '2026-12-31',
  inflation_rate: 0,
  ...data,
  base: data,
} as Portfolio

/** An rng that makes every Box-Muller draw the same: u1 = 1 - e^-0.5 gives radius 1, u2 = 0 gives z = 1. */
const zIsOne = () => {
  let i = 0
  return () => (i++ % 2 === 0 ? 1 - Math.exp(-0.5) : 0)
}

const STILL = { runs: 1, volatilityPercent: 0, inflationVolatilityPercent: 0 }

describe('simulatePlan', () => {
  it('is the plain projection at zero volatility', () => {
    const runs = simulatePlan(plan, profile, { ...STILL, runs: 3 })
    expect(runs.map((r) => r.failedYear)).toEqual([undefined, undefined, undefined])
    for (const r of runs) expect(r.netWorth).toBeCloseTo(1210, 6)
  })

  it('moves each year by volatility times a standard normal draw', () => {
    // z = 1 both years: 10% + 20% = 30% a year.
    const params = { ...STILL, runs: 1, volatilityPercent: 20 }
    const [run] = simulatePlan(plan, profile, params, zIsOne())
    expect(run.netWorth).toBeCloseTo(1690, 6)
  })

  it('moves each year of inflation the same way', () => {
    // z = 1 both years: 0% + 10 points of inflation a year under 10% growth.
    const params = { ...STILL, runs: 1, inflationVolatilityPercent: 10 }
    const [run] = simulatePlan(plan, profile, params, zIsOne())
    expect(run.netWorth).toBeCloseTo(1000, 6)
  })

  it('stops a run at the first thing it could not pay for, with no net worth', () => {
    const broke: Profile = {
      ...profile,
      expenses: [
        { id: 'e1', name: 'Rent', amount: 100, schedule: 'recurring', frequency: 'monthly' },
      ],
    }
    const brokeData = snapshotFinancialData(broke)
    const [run] = simulatePlan({ ...plan, ...brokeData, base: brokeData }, broke, STILL)
    expect(run).toEqual({ netWorth: undefined, failedYear: 2025 })
  })
})

describe('percentile', () => {
  it('is the nearest rank of a sorted list', () => {
    const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    expect(percentile(sorted, 5)).toBe(1)
    expect(percentile(sorted, 50)).toBe(5)
    expect(percentile(sorted, 95)).toBe(10)
  })
})

describe('histogram', () => {
  it('counts values into equal bins, the highest in the last', () => {
    expect(histogram([0, 1, 2, 9, 10], 5)).toEqual({ lo: 0, width: 2, counts: [2, 1, 0, 0, 2] })
  })

  it('puts identical values in the first bin', () => {
    expect(histogram([7, 7], 2)).toEqual({ lo: 7, width: 1, counts: [2, 0] })
  })
})
