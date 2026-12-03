import { daysBetween } from '$lib/@snaha/kalkul-maths'
import { investmentPerformance } from '$lib/investment-performance'
import { atNetReturn } from '$lib/plan-projection'
import type { Portfolio, Profile } from '$lib/schemas'

/** Three years: a return measured over less is not carried into a projection. */
const MIN_PROJECTED_DAYS = 3 * 365

/** What an investment's recorded balances say it returned. */
export interface ActualReturn {
  id: string
  /** Date-only ISO strings of the two recorded balances measured between. */
  from: string
  to: string
  /** Money-weighted return in percent, after the fees taken from the balance. */
  percent: number
  /** A yearly rate. False under a year of recorded balances: the return of that stretch. */
  annualized: boolean
  /** Measured over three years or more: a projection can grow the investment at it. */
  projectable: boolean
}

/** The actual return of each investment the profile holds that has one, by id. */
export function actualReturns(profile: Profile): Map<string, ActualReturn> {
  const returns = new Map<string, ActualReturn>()
  for (const measured of investmentPerformance(profile)) {
    if (measured.closed || measured.returnPercent === undefined) continue
    returns.set(measured.id, {
      id: measured.id,
      from: measured.from,
      to: measured.to,
      percent: measured.returnPercent,
      annualized: measured.annualized,
      projectable: daysBetween(measured.from, measured.to) >= MIN_PROJECTED_DAYS,
    })
  }
  return returns
}

/**
 * `plan` with each investment that has a projectable actual return growing at
 * it, the fees taken from the balance being inside it already. The rest of
 * the plan, and its base, are as they were.
 */
export function withActualReturns(
  plan: Portfolio,
  returns: ReadonlyMap<string, ActualReturn>,
): Portfolio {
  return {
    ...plan,
    investments: plan.investments.map((investment) => {
      const actual = returns.get(investment.id)
      return actual?.projectable ? atNetReturn(investment, actual.percent) : investment
    }),
  }
}
