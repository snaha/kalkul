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
  /** Net worth in the plan's last year, in today's money; none for a run that failed. */
  netWorth: number | undefined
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
      netWorth: error ? undefined : (years.at(-1)?.netWorth ?? 0),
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
