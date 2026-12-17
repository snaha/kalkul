import { projectPlan } from './plan-projection'
import type { Portfolio, Profile } from './schemas'

// Experimental (the /dev/monte-carlo page): the plan projected many times, each
// with randomly drawn yearly investment returns and inflation.

export interface SimulationParams {
  runs: number
  /** Standard deviation of an investment's yearly return, in percentage points. */
  volatilityPercent: number
  /** Standard deviation of the yearly inflation rate, in percentage points. */
  inflationVolatilityPercent: number
}

export interface SimulationRun {
  /**
   * Net worth at the end of each year the run reached, from the plan's first
   * year on, in today's money. A run that failed has the years before the one
   * it stopped in.
   */
  netWorths: number[]
  /**
   * Years of spending left in the plan's last year: its portfolio value (cash
   * and investments less the loans not secured by an asset) over that year's
   * expenses and installments. Infinity when the year has none; none for a run
   * that failed.
   */
  endRunwayYears: number | undefined
  /** The year the run stopped in, at the first thing the plan could not pay for. */
  failedYear: number | undefined
}

/** Standard normal via Box-Muller. */
const normal = (rng: () => number) =>
  Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng())

/** One normal draw per year, scaled by `volatility` and kept for the run. */
function yearlyDraws(volatility: number, rng: () => number): (year: number) => number {
  const draws = new Map<number, number>()
  return (year) => {
    let draw = draws.get(year)
    if (draw === undefined) {
      draw = volatility * normal(rng)
      draws.set(year, draw)
    }
    return draw
  }
}

export function simulatePlan(
  plan: Portfolio,
  profile: Profile,
  { runs, volatilityPercent, inflationVolatilityPercent }: SimulationParams,
  rng: () => number = Math.random,
): SimulationRun[] {
  return Array.from({ length: runs }, () => {
    // shortcut: one draw a year moves every investment by the same points (a
    // market year, fully correlated), whatever the asset; upgrade to a
    // volatility per investment when a savings account and a stock fund need
    // telling apart.
    const moveIn = yearlyDraws(volatilityPercent, rng)
    // Its own draw, independent of the year's returns.
    const inflationMoveIn = yearlyDraws(inflationVolatilityPercent, rng)
    // Stops at the first thing it cannot pay for, as the app does: what would
    // come after is not an outcome of the plan.
    const { years, error } = projectPlan(plan, profile, {
      investmentApy: (investment, year) => investment.apy + moveIn(year),
      // Floored at -50% a year: the price level has to stay above zero.
      inflationRate: (year) => Math.max(-0.5, plan.inflation_rate + inflationMoveIn(year) / 100),
    })
    return {
      netWorths: years.map((y) => y.netWorth),
      endRunwayYears: error ? undefined : (years.at(-1)?.runwayYears ?? Infinity),
      failedYear: error?.year,
    }
  })
}

/** Nearest-rank percentile of a sorted array, p in [0, 100]. */
export const percentile = (sorted: number[], p: number) =>
  sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))]

/** `values` counted into `bins` equal-width bins from the lowest value up. */
export function histogram(values: number[], bins: number) {
  const lo = Math.min(...values)
  const width = (Math.max(...values) - lo) / bins || 1
  const counts = Array<number>(bins).fill(0)
  for (const v of values) counts[Math.min(bins - 1, Math.floor((v - lo) / width))]++
  return { lo, width, counts }
}

/** The spread of net worth in one year, over the runs that reached it. */
export interface FanYear {
  p5: number
  p25: number
  p50: number
  p75: number
  p95: number
  /** How many runs reached the year. */
  reached: number
}

/** Net worth in year `index` of the plan (0 is its first), sorted, of the runs that reached it. */
export function netWorthsIn(runs: SimulationRun[], index: number): number[] {
  return runs.flatMap((r) => r.netWorths[index] ?? []).sort((a, b) => a - b)
}

/**
 * The fan of a net worth chart: for each of the plan's `years`, the
 * percentiles over the runs that reached it. It ends at the last year any run
 * reached.
 */
export function netWorthFan(runs: SimulationRun[], years: number): FanYear[] {
  const fan: FanYear[] = []
  for (let index = 0; index < years; index++) {
    const sorted = netWorthsIn(runs, index)
    if (sorted.length === 0) break
    const at = (p: number) => percentile(sorted, p)
    fan.push({
      p5: at(5),
      p25: at(25),
      p50: at(50),
      p75: at(75),
      p95: at(95),
      reached: sorted.length,
    })
  }
  return fan
}

/**
 * How a run ended: with ten or more years of spending left, five or more, two
 * or more, less than that, or failed before the last year. It is graded on what
 * is left to spend and not against the plan's own projection, which about half
 * of the runs fall short of however safe the plan is.
 */
export const OUTCOMES = ['tenYears', 'fiveYears', 'twoYears', 'underTwoYears', 'failed'] as const
export type Outcome = (typeof OUTCOMES)[number]

export function outcomeOf(run: SimulationRun): Outcome {
  if (run.failedYear !== undefined) return 'failed'
  const left = run.endRunwayYears ?? 0
  if (left >= 10) return 'tenYears'
  if (left >= 5) return 'fiveYears'
  if (left >= 2) return 'twoYears'
  return 'underTwoYears'
}

/** The word for a success rate (the share of runs that did not fail, 0 to 1). */
export function successGrade(rate: number) {
  if (rate >= 0.9) return 'excellent'
  if (rate >= 0.8) return 'good'
  if (rate >= 0.6) return 'fair'
  if (rate >= 0.4) return 'risky'
  if (rate >= 0.25) return 'concerning'
  return 'non-viable'
}
