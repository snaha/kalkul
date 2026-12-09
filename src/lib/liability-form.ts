import { liabilityStartsAt, monthIndex } from '$lib/plan-projection'
import { type PlanRange, timingWithinPlan } from '$lib/plan-range'
import {
  type CashFlowStart,
  type LiabilityPayOff,
  type ProfileLiability,
  timingComplete,
} from '$lib/schemas'

/** When a loan starts and is paid off, as the plan's liability dialog holds it. */
export interface LiabilityTiming {
  start: CashFlowStart
  start_year: number | undefined
  start_month: number | undefined
  start_age: number | undefined
  pay_off: LiabilityPayOff
  pay_off_year: number | undefined
  pay_off_month: number | undefined
}

type PayOffTiming = Pick<LiabilityTiming, 'pay_off' | 'pay_off_year' | 'pay_off_month'>

/**
 * Whether a pay-off date falls in or after the plan's first month. Nothing is
 * paid off before the plan begins; a pay-off after the plan is fine, the loan
 * then runs to the plan's end. True while no date is picked.
 */
export function payOffWithinPlan(range: PlanRange, f: PayOffTiming): boolean {
  if (f.pay_off !== 'at_specific_date') return true
  return timingWithinPlan(
    range,
    'end',
    'at_specific_date',
    f.pay_off_year,
    undefined,
    f.pay_off_month,
  )
}

/**
 * Whether a pay-off date falls before the month the loan starts in: the month
 * of a start date, the birthday month of a start age, the current month for
 * 'now'. False while the pay-off or the start has no date, and for existing
 * debt, which has no start.
 */
export function payOffBeforeStart(
  range: PlanRange,
  f: LiabilityTiming,
  existingDebt = false,
): boolean {
  if (existingDebt || f.pay_off !== 'at_specific_date') return false
  if (f.pay_off_year === undefined || f.pay_off_month === undefined) return false
  const birth =
    range.birthYear === undefined
      ? undefined
      : { year: range.birthYear, month: range.birthMonth ?? 1 }
  const startsAt = liabilityStartsAt(f, birth)
  return startsAt !== undefined && monthIndex(f.pay_off_year, f.pay_off_month) < startsAt
}

/**
 * Whether a loan's start and pay-off are filled in and can take effect in the
 * plan (docs/product/projections.md, "A loan follows its start and pay-off
 * month"). A start has to fall by the plan's last year, and a pay-off on a
 * date needs its year and month, has to pass `payOffWithinPlan` and cannot be
 * before the loan's start month. Existing debt has no start: one left on it
 * is not checked.
 */
export function liabilityTimingValid(
  range: PlanRange,
  f: LiabilityTiming,
  existingDebt = false,
): boolean {
  const startValid =
    existingDebt ||
    (timingComplete(f.start, f.start_year, f.start_month, f.start_age) &&
      timingWithinPlan(range, 'start', f.start, f.start_year, f.start_age))
  const payOffComplete =
    f.pay_off !== 'at_specific_date' ||
    (f.pay_off_year !== undefined && f.pay_off_month !== undefined)
  return (
    startValid &&
    payOffComplete &&
    payOffWithinPlan(range, f) &&
    !payOffBeforeStart(range, f, existingDebt)
  )
}

type StartTiming = Pick<LiabilityTiming, 'start' | 'start_year' | 'start_month' | 'start_age'>

/**
 * The start fields a saved loan stores: none for existing debt or for
 * 'immediately', which the engine reads from an absent start.
 */
export function storedLiabilityStart(
  f: StartTiming,
  existingDebt: boolean,
): Partial<Pick<ProfileLiability, keyof StartTiming>> {
  if (existingDebt || f.start === 'immediately') return {}
  return {
    start: f.start,
    start_year: f.start === 'at_specific_date' ? f.start_year : undefined,
    start_month: f.start === 'at_specific_date' ? f.start_month : undefined,
    start_age: f.start === 'when_age_is' ? f.start_age : undefined,
  }
}
