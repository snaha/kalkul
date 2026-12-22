import { projectPlan, yearOf } from './plan-projection'
import type { Portfolio, Profile } from './schemas'

// Experimental (the /dev/monte-carlo page): the plan projected many times, each
// with randomly drawn yearly investment returns and inflation. Returns are
// lognormal, with a volatility per investment and one shared market factor
// behind their correlation; inflation is mean-reverting around a level that
// spikes can move for a few years.

export interface SimulationParams {
  runs: number
  /**
   * Makes the draws repeatable: run number n of a seed always gets the same
   * ones, whatever the other parameters. Without it every run is new.
   */
  seed?: number
  /** With a seed, the number of the first of these runs; 0 when left out. */
  firstRun?: number
  /**
   * How much an investment's yearly growth swings: the standard deviation of
   * its log growth, in percent. The growth is lognormal around the investment's
   * own APY, which stays the median year.
   */
  volatilityPercent: number
  /** A volatility of its own for an investment, by id, in place of `volatilityPercent`. */
  volatilityById?: Record<string, number>
  /**
   * How much the investments move together, 0 to 1: the correlation between
   * the yearly moves of any two. Each move is part a market draw shared by all
   * and part the investment's own; at 1 they all get the same draw.
   */
  correlation: number
  /** The size of a year's new inflation shock: its standard deviation, in percentage points. */
  inflationVolatilityPercent: number
  /**
   * How much of last year's gap between inflation and its level carries into
   * this year, 0 to 1. At 0 every year is drawn afresh.
   */
  inflationPersistence: number
  /**
   * Inflation spikes: in a calm year one starts with this chance, lasts
   * `spikeYears` on average and moves the level inflation hovers around from
   * the plan's rate to `spikeRatePercent`. 0 for none.
   */
  spikeChancePercent: number
  spikeYears: number
  spikeRatePercent: number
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

/** A small seeded generator (mulberry32) of numbers in [0, 1). */
function seeded(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** What one run draws for one year. */
interface YearDraws {
  /** The market's move, shared by every investment. */
  market: number
  /** Each investment's own move, by id. */
  own: Map<string, number>
  inflationShock: number
  /** Decides whether an inflation spike starts or ends this year. */
  spike: number
}

/**
 * Everything a run draws, taken up front in a fixed order (every normal draw,
 * year by year, then the spike draws), so a seeded run keeps its draws
 * whatever the parameters make of them.
 */
function drawYears(plan: Portfolio, rng: () => number): Map<number, YearDraws> {
  const draws = new Map<number, YearDraws>()
  for (let year = yearOf(plan.start_date); year <= yearOf(plan.end_date); year++) {
    draws.set(year, {
      market: normal(rng),
      inflationShock: normal(rng),
      own: new Map(plan.investments.map((i) => [i.id, normal(rng)])),
      spike: 0,
    })
  }
  for (const year of draws.values()) year.spike = rng()
  return draws
}

/** The inflation rate of each year of a run, as a fraction. */
function inflationPath(
  plan: Portfolio,
  draws: Map<number, YearDraws>,
  params: SimulationParams,
): Map<number, number> {
  const rates = new Map<number, number>()
  let spiking = false
  // How far inflation is from the level it hovers around.
  let gap = 0
  for (const [year, draw] of draws) {
    spiking = spiking
      ? draw.spike >= 1 / Math.max(1, params.spikeYears)
      : draw.spike < params.spikeChancePercent / 100
    const level = spiking ? params.spikeRatePercent / 100 : plan.inflation_rate
    gap =
      params.inflationPersistence * gap +
      (params.inflationVolatilityPercent / 100) * draw.inflationShock
    // Floored at -50% a year: the price level has to stay above zero.
    rates.set(year, Math.max(-0.5, level + gap))
  }
  return rates
}

export function simulatePlan(
  plan: Portfolio,
  profile: Profile,
  params: SimulationParams,
  rng?: () => number,
): SimulationRun[] {
  const shared = Math.sqrt(Math.min(1, Math.max(0, params.correlation)))
  const apart = Math.sqrt(1 - shared * shared)
  return Array.from({ length: params.runs }, (_, k) => {
    const run = (params.firstRun ?? 0) + k
    const draws = drawYears(
      plan,
      rng ??
        (params.seed === undefined
          ? Math.random
          : seeded(Math.imul(params.seed, 0x9e3779b1) ^ Math.imul(run + 1, 0x85ebca6b))),
    )
    const inflation = inflationPath(plan, draws, params)
    // Stops at the first thing it cannot pay for, as the app does: what would
    // come after is not an outcome of the plan.
    const { years, error } = projectPlan(plan, profile, {
      investmentApy: (investment, year) => {
        const draw = draws.get(year)
        if (!draw) return investment.apy
        const move = shared * draw.market + apart * (draw.own.get(investment.id) ?? 0)
        const volatility = params.volatilityById?.[investment.id] ?? params.volatilityPercent
        return ((1 + investment.apy / 100) * Math.exp((volatility / 100) * move) - 1) * 100
      },
      inflationRate: (year) => inflation.get(year) ?? plan.inflation_rate,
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
