import { addDays, daysBetween } from '$lib/@snaha/kalkul-maths'
import { getCurrentProfile } from '$lib/current-values'
import { getFiPercent, hasAnyFinancialData } from '$lib/financial-totals'
import { getRunwayYears } from '$lib/runway'
import type { Profile, Snapshot } from '$lib/schemas'
import {
  type CategoryTotals,
  captureSnapshot,
  profileAtSnapshot,
  resolveSnapshots,
  snapshotCategoryTotals,
  snapshotNetWorth,
  unknownCategories,
} from '$lib/snapshots'
import { parseDateOnly, toDateOnlyString } from '$lib/utils'

/** The figures the History chart reports for one date. */
export interface HistoryMetrics extends CategoryTotals {
  netWorth: number
  /**
   * Undefined with nothing to pay, or when the day's expenses went unrecorded;
   * `Infinity` past the runway cap.
   */
  runwayYears?: number
  /** Undefined with nothing to pay, or when the day's expenses went unrecorded. */
  fiPercent?: number
  /**
   * The categories holding a figure the snapshot left unknown, so their totals
   * are calculated. Missing when every figure was given.
   */
  calculated?: HistoryCategory[]
}

export interface HistoryPoint extends HistoryMetrics {
  /** Date-only ISO string (`YYYY-MM-DD`). */
  date: string
  /**
   * True for points carried forward from the most recent snapshot rather than
   * recorded by the user. The History chart draws them as a dashed tail.
   */
  projected: boolean
}

export type HistoryCategory = keyof CategoryTotals

/** The stretch of the value axis a category covers on one date. */
export interface CategoryBand {
  key: HistoryCategory
  from: number
  to: number
}

/** The asset categories from the bottom of the stack up, as the projection chart orders them. */
const ASSET_STACK: HistoryCategory[] = ['tangibleAssets', 'investments', 'cash']

/**
 * Where each of `shown` runs on one date: the assets stacked up from zero,
 * liabilities from zero down. A category left out takes no room, so the ones
 * above it sit lower.
 */
export function stackCategories(totals: CategoryTotals, shown: HistoryCategory[]): CategoryBand[] {
  const bands: CategoryBand[] = []
  let top = 0
  for (const key of ASSET_STACK) {
    if (!shown.includes(key)) continue
    bands.push({ key, from: top, to: top + totals[key] })
    top += totals[key]
  }
  if (shown.includes('liabilities')) {
    bands.push({
      key: 'liabilities',
      from: 0,
      to: totals.liabilities === 0 ? 0 : -totals.liabilities,
    })
  }
  return bands
}

/**
 * The categories a History figure rests on. Runway and FI are measured on cash
 * and investments alone.
 */
export const RESTS_ON = {
  totalAssets: ['cash', 'investments', 'tangibleAssets'],
  netWorth: ['cash', 'investments', 'tangibleAssets', 'liabilities'],
  portfolio: ['cash', 'investments'],
} satisfies Record<string, HistoryCategory[]>

/**
 * Whether a figure resting on `categories` was given: the date is recorded and
 * none of those categories holds a calculated figure.
 */
export function isGiven(
  point: Pick<Partial<HistoryPoint>, 'projected' | 'calculated'>,
  categories: HistoryCategory[],
): boolean {
  return !point.projected && !categories.some((key) => point.calculated?.includes(key))
}

/**
 * How many samples the projected tail is drawn with. Investments compound and
 * cash accrues, so the tail is a curve; a single segment to today would draw it
 * as a straight line and read as though nothing happened in between. Eight is
 * enough for the curve to be legible in a panel-width chart without running the
 * projection more times than it is worth.
 */
const PROJECTED_SAMPLES = 8

/** Net worth and the categories it is made of. */
function balancesOf(snapshot: Snapshot): HistoryMetrics {
  return { netWorth: snapshotNetWorth(snapshot), ...snapshotCategoryTotals(snapshot) }
}

/**
 * The figures as the balances stand on `date`, projected from the last
 * snapshot. Only the last sample of the tail is ever shown, so the others
 * carry the balances alone, which is all the lines need.
 */
function metricsOn(profile: Profile, date: string, balancesOnly = false): HistoryMetrics {
  const current = getCurrentProfile(profile, parseDateOnly(date))
  const balances = balancesOf(captureSnapshot(current, date))
  if (balancesOnly) return balances
  return { ...balances, runwayYears: getRunwayYears(current), fiPercent: getFiPercent(current) }
}

/**
 * The figures as a snapshot recorded them. `stored` is the snapshot before its
 * unknown figures were calculated.
 */
function metricsOf(profile: Profile, snapshot: Snapshot, stored: Snapshot): HistoryMetrics {
  const calculated = unknownCategories(stored)
  const balances = { ...balancesOf(snapshot), ...(calculated.length > 0 && { calculated }) }
  if (!snapshot.expenses) return balances
  const then = profileAtSnapshot(profile, snapshot)
  return { ...balances, runwayYears: getRunwayYears(then), fiPercent: getFiPercent(then) }
}

/**
 * Whether there is a History to show at all: figures on the profile, or dates
 * recorded for figures it no longer has.
 *
 * A profile that spent its way to zero has no balances left but a history worth
 * reading — the drop to zero is recorded deliberately — so gating on balances
 * alone would make it unreachable at exactly the moment it became interesting.
 */
export function hasHistoryToShow(profile: Profile): boolean {
  return hasAnyFinancialData(profile) || (profile.snapshots ?? []).length > 0
}

/**
 * Net worth, its categories, runway and FI over time for the History chart:
 * one point per recorded snapshot, then a sampled projection running from the
 * last of them to today.
 *
 * Pass the *stored* profile — the one holding balances as of its latest
 * snapshot. Each projected sample is computed by carrying those balances
 * forward to that sample's date, so the tail follows the same model the
 * dashboard's headline figures come from.
 *
 * The history is normalized here rather than assumed sorted: the last recorded
 * point is the baseline the projected tail runs from, so a hand-edited backup
 * or a file from another tool listing its snapshots out of order would
 * otherwise project from the wrong one and draw the area path zig-zagging back
 * through time.
 */
export function buildHistorySeries(profile: Profile, today: Date): HistoryPoint[] {
  if (!hasHistoryToShow(profile)) return []
  const snapshots = resolveSnapshots(profile)
  const stored = new Map((profile.snapshots ?? []).map((snapshot) => [snapshot.date, snapshot]))

  const todayDate = toDateOnlyString(today)
  const points: HistoryPoint[] = []
  const push = (date: string, metrics: HistoryMetrics, projected: boolean) => {
    points.push({ date, ...metrics, projected })
  }

  for (const snapshot of snapshots) {
    if (snapshot.date > todayDate) continue
    const metrics = metricsOf(profile, snapshot, stored.get(snapshot.date) ?? snapshot)
    push(snapshot.date, metrics, false)
  }

  const lastRecorded = points.at(-1)?.date
  if (lastRecorded === todayDate) return points

  // No history to project from: today's balances are simply what they are.
  if (lastRecorded === undefined) {
    push(todayDate, metricsOn(profile, todayDate), false)
    return points
  }

  // At most one sample a day, so a tail spanning a couple of days doesn't
  // repeat the same date.
  const elapsed = daysBetween(lastRecorded, todayDate)
  const samples = Math.min(PROJECTED_SAMPLES, elapsed)
  for (let sample = 1; sample <= samples; sample++) {
    const date = addDays(lastRecorded, Math.round((elapsed * sample) / samples))
    push(date, metricsOn(profile, date, sample < samples), true)
  }
  return points
}
