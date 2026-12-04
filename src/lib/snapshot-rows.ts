import { getFiPercent, getLiabilitiesTotal, getTotalAssets } from '$lib/financial-totals'
import { RESTS_ON, isGiven } from '$lib/history-series'
import type { Profile } from '$lib/schemas'
import {
  canDeleteSnapshot,
  profileAtSnapshot,
  resolveSnapshots,
  snapshotNetWorth,
  unknownCategories,
} from '$lib/snapshots'

/** One row of the History page's Snapshots table. */
export interface SnapshotRow {
  /** Date-only ISO string (`YYYY-MM-DD`) — the row's identity. */
  date: string
  totalAssets: number
  liabilities: number
  netWorth: number
  /** Undefined when the day's expenses went unrecorded or nothing flowed out. */
  fiPercent: number | undefined
  /** Whether the row may be deleted; see `canDeleteSnapshot`. */
  deletable: boolean
  /**
   * Whether each figure rests only on figures the snapshot gave. False when
   * one behind it was unknown and calculated. Liabilities are always given.
   */
  given: { totalAssets: boolean; netWorth: boolean; fiPercent: boolean }
}

/**
 * Every recorded snapshot as a table row, newest first.
 *
 * Each row is derived from the profile *as it stood on that date* rather than
 * from today's figures, so a row reports the day it was taken: the assets owned
 * then, the debt outstanding then, and financial independence measured against
 * the outflows that were running then. The one exception is the FI withdrawal
 * rate: it is a setting, not financial data, so every row uses today's rate.
 *
 * Net worth is taken from the snapshot itself, the same figure the chart plots
 * for the date.
 */
export function buildSnapshotRows(profile: Profile): SnapshotRow[] {
  const stored = new Map((profile.snapshots ?? []).map((snapshot) => [snapshot.date, snapshot]))
  return resolveSnapshots(profile)
    .map((snapshot) => {
      const at = profileAtSnapshot(profile, snapshot)
      const calculated = unknownCategories(stored.get(snapshot.date) ?? snapshot)
      return {
        date: snapshot.date,
        totalAssets: getTotalAssets(at),
        liabilities: getLiabilitiesTotal(at),
        netWorth: snapshotNetWorth(snapshot),
        fiPercent: snapshot.expenses ? getFiPercent(at) : undefined,
        deletable: canDeleteSnapshot(profile, snapshot.date),
        given: {
          totalAssets: isGiven({ calculated }, RESTS_ON.totalAssets),
          netWorth: isGiven({ calculated }, RESTS_ON.netWorth),
          fiPercent: isGiven({ calculated }, RESTS_ON.portfolio),
        },
      }
    })
    .sort((a, b) => b.date.localeCompare(a.date))
}
