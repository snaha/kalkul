import { describe, expect, it } from 'vitest'

import {
  type SimulationRun,
  histogram,
  netWorthFan,
  netWorthsIn,
  outcomeOf,
  percentile,
  simulatePlan,
  successGrade,
} from './monte-carlo'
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
    for (const r of runs) {
      expect(r.netWorths[0]).toBeCloseTo(1100, 6)
      expect(r.netWorths[1]).toBeCloseTo(1210, 6)
      // Nothing is spent in the last year, so what is left lasts for ever.
      expect(r.endRunwayYears).toBe(Infinity)
    }
  })

  it('moves each year by volatility times a standard normal draw', () => {
    // z = 1 both years: 10% + 20% = 30% a year.
    const params = { ...STILL, runs: 1, volatilityPercent: 20 }
    const [run] = simulatePlan(plan, profile, params, zIsOne())
    expect(run.netWorths[1]).toBeCloseTo(1690, 6)
  })

  it('moves each year of inflation the same way', () => {
    // z = 1 both years: 0% + 10 points of inflation a year under 10% growth.
    const params = { ...STILL, runs: 1, inflationVolatilityPercent: 10 }
    const [run] = simulatePlan(plan, profile, params, zIsOne())
    expect(run.netWorths[1]).toBeCloseTo(1000, 6)
  })

  it('stops a run at the first thing it could not pay for, with no year from there on', () => {
    const broke: Profile = {
      ...profile,
      expenses: [
        { id: 'e1', name: 'Rent', amount: 100, schedule: 'recurring', frequency: 'monthly' },
      ],
    }
    const brokeData = snapshotFinancialData(broke)
    const [run] = simulatePlan({ ...plan, ...brokeData, base: brokeData }, broke, STILL)
    expect(run).toEqual({ netWorths: [], endRunwayYears: undefined, failedYear: 2025 })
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

const run = (netWorths: number[], failedYear?: number, endRunwayYears = 0): SimulationRun => ({
  netWorths,
  endRunwayYears: failedYear === undefined ? endRunwayYears : undefined,
  failedYear,
})

describe('netWorthFan', () => {
  // Ten runs reach the first year, and the five richest the second.
  const runs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) =>
    n > 5 ? run([n, n * 10]) : run([n], 2026),
  )

  it('has the percentiles of each year over the runs that reached it', () => {
    expect(netWorthFan(runs, 2)).toEqual([
      { p5: 1, p25: 3, p50: 5, p75: 8, p95: 10, reached: 10 },
      { p5: 60, p25: 70, p50: 80, p75: 90, p95: 100, reached: 5 },
    ])
  })

  it('ends at the last year any run reached', () => {
    expect(netWorthFan(runs, 3).length).toBe(2)
  })

  it('reads one year sorted', () => {
    expect(netWorthsIn([run([3, 30]), run([1]), run([2, 20])], 1)).toEqual([20, 30])
  })
})

describe('outcomeOf', () => {
  const left = (years: number) => outcomeOf(run([0, 100], undefined, years))

  it('grades a run by the years of spending it ends with', () => {
    expect(left(Infinity)).toBe('tenYears')
    expect(left(10)).toBe('tenYears')
    expect(left(9.9)).toBe('fiveYears')
    expect(left(5)).toBe('fiveYears')
    expect(left(4.9)).toBe('twoYears')
    expect(left(2)).toBe('twoYears')
    expect(left(1.9)).toBe('underTwoYears')
    expect(left(0)).toBe('underTwoYears')
  })

  it('is failed for a run that stopped, whatever it held', () => {
    expect(outcomeOf(run([500], 2026))).toBe('failed')
  })
})

describe('successGrade', () => {
  it('names the rate', () => {
    expect(successGrade(1)).toBe('excellent')
    expect(successGrade(0.9)).toBe('excellent')
    expect(successGrade(0.89)).toBe('good')
    expect(successGrade(0.79)).toBe('fair')
    expect(successGrade(0.59)).toBe('risky')
    expect(successGrade(0.39)).toBe('concerning')
    expect(successGrade(0.24)).toBe('non-viable')
  })
})
