import { type PlanRange, timingWithinPlan } from '$lib/plan-range'
import { type CashFlowStart, type ProfileInvestment, timingComplete } from '$lib/schemas'

/** When an investment is bought, as the plan's investment dialog holds it. */
export interface InvestmentStart {
  start: CashFlowStart
  start_year: number | undefined
  start_month: number | undefined
  start_age: number | undefined
}

/**
 * Whether the plan dialog may save the investment's start: a date needs its
 * year and month, and it has to fall by the plan's last year. An imported
 * investment is already held: a start left on it is not checked.
 */
export function investmentStartValid(
  range: PlanRange,
  f: InvestmentStart,
  imported = false,
): boolean {
  return (
    imported ||
    (timingComplete(f.start, f.start_year, f.start_month, f.start_age) &&
      timingWithinPlan(range, 'start', f.start, f.start_year, f.start_age))
  )
}

/**
 * The start fields a saved investment stores: none for an imported investment
 * or for 'immediately', which the engine reads from an absent start.
 */
export function storedInvestmentStart(
  f: InvestmentStart,
  imported: boolean,
): Partial<Pick<ProfileInvestment, keyof InvestmentStart>> {
  if (imported || f.start === 'immediately') return {}
  return {
    start: f.start,
    start_year: f.start === 'at_specific_date' ? f.start_year : undefined,
    start_month: f.start === 'at_specific_date' ? f.start_month : undefined,
    start_age: f.start === 'when_age_is' ? f.start_age : undefined,
  }
}
