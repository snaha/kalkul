import Decimal from 'decimal.js'

import { DECIMAL_0, daysBetween } from '$lib/@snaha/kalkul-maths'
import type { ExplicitBalances } from '$lib/current-values'
import { type LoanItem, loanOn } from '$lib/loan-balance'
import {
  type Expense,
  type Income,
  type Profile,
  type ProfileInvestment,
  type ProfileLiability,
  type ProfileTangibleAsset,
  type Snapshot,
  normalizeSnapshots,
} from '$lib/schemas'
import { toDateOnlyString } from '$lib/utils'

/**
 * The figures a snapshot records, without the date it was recorded on. Net
 * worth, "did anything move?" and "is there anything to record?" are all
 * questions about the figures alone.
 */
export type SnapshotBalances = Omit<Snapshot, 'date'>

/** The items indexed by id, for looking one up without a linear scan. */
export const byId = <T extends { id: string }>(items: T[] | undefined) =>
  new Map((items ?? []).map((item) => [item.id, item]))

/** Every balance the profile records: what makes up its net worth today. */
export function snapshotBalances(profile: Profile): SnapshotBalances {
  return {
    cash_amount: profile.cash_amount ?? 0,
    investments: (profile.investments ?? []).map((i) => ({ id: i.id, balance: i.balance })),
    tangible_assets: (profile.tangible_assets ?? []).map((a) => ({
      id: a.id,
      value: a.value,
      // Only financed assets carry debt; `status` can flip back to fully owned
      // while a stale balance lingers on the item, so gate on the status.
      outstanding_balance: a.status === 'financed' ? a.outstanding_balance : undefined,
      remaining_term: a.status === 'financed' ? a.remaining_term : undefined,
      remaining_term_unit: a.status === 'financed' ? a.remaining_term_unit : undefined,
    })),
    liabilities: (profile.liabilities ?? []).map((l) => ({
      id: l.id,
      outstanding_balance: l.outstanding_balance,
      // The term left on the date, for estimating the loan on a later one.
      remaining_term: l.remaining_term,
      remaining_term_unit: l.remaining_term_unit,
    })),
  }
}

/**
 * Point-in-time record of a user's finances: every balance that makes up net
 * worth, as `profile` holds it, plus the recurring cash
 * flows that were running on it.
 */
export function captureSnapshot(profile: Profile, date: string): Snapshot {
  return {
    date,
    ...snapshotBalances(profile),
    incomes: recordedFlows(profile.incomes),
    expenses: recordedFlows(profile.expenses),
  }
}

/**
 * The cash flows the profile's own figures run on: the recurring ones it
 * carries itself. A one-time income or expense is an event rather than a rate,
 * and one a plan owns is not the user's current data. The savings rate, FI %
 * and runway leave both out, and a snapshot records exactly what they count.
 */
export function countedCashFlows<T extends CashFlow>(flows: T[] | undefined): T[] {
  return (flows ?? []).filter((flow) => flow.schedule !== 'one_time')
}

/** The figures a cash flow contributes to a snapshot; the rest stays on the profile. */
function recordedFlows(flows: CashFlow[] | undefined): SnapshotCashFlow[] {
  // A recurring flow always has a frequency; the check only satisfies the type.
  return countedCashFlows(flows).flatMap(({ id, amount, frequency, repeat_every }) =>
    frequency === undefined ? [] : [{ id, amount, frequency, repeat_every }],
  )
}

/** The parts net worth is made of. */
export type BalanceCategory = 'cash' | 'investments' | 'tangibleAssets' | 'liabilities'

/** The categories in which the snapshot holds a figure as unknown. A debt is always a number. */
export function unknownCategories(snapshot: SnapshotBalances): BalanceCategory[] {
  const unknown: BalanceCategory[] = []
  if (snapshot.cash_amount === undefined) unknown.push('cash')
  if (snapshot.investments?.some((entry) => entry.balance === undefined))
    unknown.push('investments')
  if (snapshot.tangible_assets?.some((entry) => entry.value === undefined))
    unknown.push('tangibleAssets')
  return unknown
}

/**
 * Net worth as recorded: assets less every debt, including the debt secured
 * against a financed asset.
 *
 * The single definition of net worth in the app — `getNetWorth` in
 * `financial-totals.ts` runs a profile's balances through this same sum, so the
 * History chart's recorded points and the dashboard's headline figure cannot
 * drift apart.
 */
export function snapshotNetWorth(snapshot: SnapshotBalances): number {
  const total = (figures: (number | undefined)[]) =>
    figures.reduce<Decimal>((sum, figure) => sum.plus(figure ?? 0), DECIMAL_0)
  const assets = total([
    snapshot.cash_amount,
    ...(snapshot.investments ?? []).map((i) => i.balance),
    ...(snapshot.tangible_assets ?? []).map((a) => a.value),
  ])
  const liabilities = total([
    ...(snapshot.liabilities ?? []).map((l) => l.outstanding_balance),
    ...(snapshot.tangible_assets ?? []).map((a) => a.outstanding_balance),
  ])
  return assets.minus(liabilities).toNumber()
}

/**
 * Whether any recorded balance is non-zero. Asset debt does not count on its
 * own: it is the counterpart of a value that already does.
 */
export function hasAnyBalance(snapshot: SnapshotBalances): boolean {
  if ((snapshot.cash_amount ?? 0) > 0) return true
  if ((snapshot.investments ?? []).some((i) => (i.balance ?? 0) > 0)) return true
  if ((snapshot.tangible_assets ?? []).some((a) => (a.value ?? 0) > 0)) return true
  if ((snapshot.liabilities ?? []).some((l) => l.outstanding_balance > 0)) return true
  return false
}

/** An investment or asset with no entry on a date. */
const NOT_HELD = 'not held'

/** What an unknown figure reads with no number before it: `unanchored`, or the next known value. */
type Leading = 'unanchored' | 'next'

/**
 * A figure's value on every date, in date order, with each unknown calculated:
 * linearly by date between the nearest known values. With no number after it
 * the earlier value holds. With none before it, `leading` decides: the next
 * known value, or `unanchored`, which also stands when there is no next one.
 */
function withUnknownsCalculated(
  dates: string[],
  figures: (number | undefined | typeof NOT_HELD)[],
  unanchored: number | undefined,
  leading: Leading = 'unanchored',
): (number | undefined)[] {
  return figures.map((figure, index) => {
    if (figure === NOT_HELD) return undefined
    if (figure !== undefined) return figure
    const before = figures.findLastIndex((f, i) => i < index && f !== undefined)
    const after = figures.findIndex((f, i) => i > index && f !== undefined)
    const from = figures[before]
    const to = figures[after]
    if (typeof from !== 'number') {
      return leading === 'next' && typeof to === 'number' ? to : unanchored
    }
    if (typeof to !== 'number') return from
    return new Decimal(from)
      .plus(
        new Decimal(to)
          .minus(from)
          .times(daysBetween(dates[before], dates[index]))
          .dividedBy(daysBetween(dates[before], dates[after])),
      )
      .toDecimalPlaces(0)
      .toNumber()
  })
}

/**
 * The figure on every date of each item that is unknown on some date, by item
 * id. `sections` lists one date's entries each, in date order; `stated` reads
 * the figure the profile holds for an item, which stands on the newest date.
 */
function calculatedByItem<E extends { id: string }>(
  dates: string[],
  sections: (E[] | undefined)[],
  figureOf: (entry: E) => number | undefined,
  stated: (id: string) => number | undefined,
  unanchored: number | undefined,
  leading: Leading,
): Map<string, (number | undefined)[]> {
  const newest = sections.length - 1
  const entries = sections.map((section) => byId(section))
  const unknownIds = new Set(
    sections.flatMap((section) =>
      (section ?? []).filter((entry) => figureOf(entry) === undefined).map((entry) => entry.id),
    ),
  )
  return new Map(
    [...unknownIds].map((id) => [
      id,
      withUnknownsCalculated(
        dates,
        entries.map((byItem, index) => {
          const entry = byItem.get(id)
          if (!entry) return NOT_HELD
          const figure = figureOf(entry)
          return index === newest ? (figure ?? stated(id)) : figure
        }),
        unanchored,
        leading,
      ),
    ]),
  )
}

/**
 * The history in date order with every unknown figure calculated. The profile
 * holds the figures as of the newest date, so it states any unknown there.
 *
 * Cash and an investment build up from nothing, so with no earlier number they
 * are `unanchored`. An asset is bought whole, so its value reads the next known
 * one, and is `unanchored` only when there is none.
 */
function calculatedSnapshots(profile: Profile, unanchored: number | undefined): Snapshot[] {
  const snapshots = normalizeSnapshots(profile.snapshots ?? [])
  const hasUnknown = snapshots.some((snapshot) => unknownCategories(snapshot).length > 0)
  if (!hasUnknown) return snapshots

  const dates = snapshots.map((snapshot) => snapshot.date)
  const newest = snapshots.length - 1

  const cash = withUnknownsCalculated(
    dates,
    snapshots.map((snapshot, index) =>
      index === newest ? (snapshot.cash_amount ?? profile.cash_amount ?? 0) : snapshot.cash_amount,
    ),
    unanchored,
  )

  const held = byId(profile.investments)
  const balances = calculatedByItem(
    dates,
    snapshots.map((snapshot) => snapshot.investments),
    (entry) => entry.balance,
    (id) => held.get(id)?.balance,
    unanchored,
    'unanchored',
  )

  const owned = byId(profile.tangible_assets)
  const values = calculatedByItem(
    dates,
    snapshots.map((snapshot) => snapshot.tangible_assets),
    (entry) => entry.value,
    (id) => owned.get(id)?.value,
    unanchored,
    'next',
  )

  return snapshots.map((snapshot, index) => ({
    ...snapshot,
    cash_amount: cash[index],
    investments: snapshot.investments?.map((entry) => ({
      ...entry,
      balance: entry.balance ?? balances.get(entry.id)?.[index],
    })),
    tangible_assets: snapshot.tangible_assets?.map((entry) => ({
      ...entry,
      value: entry.value ?? values.get(entry.id)?.[index],
    })),
  }))
}

/** The history in date order, an unknown figure with no number before it as 0. */
export function resolveSnapshots(profile: Profile): Snapshot[] {
  return calculatedSnapshots(profile, 0)
}

/**
 * `snapshot` with every cash and investment figure unknown, except those in
 * `entered`.
 */
export function withUnknownBalances(snapshot: Snapshot, entered: ExplicitBalances): Snapshot {
  return {
    ...snapshot,
    cash_amount: entered.cash ? snapshot.cash_amount : undefined,
    investments: snapshot.investments?.map((entry) =>
      entered.investmentIds?.has(entry.id) ? entry : { id: entry.id },
    ),
  }
}

/**
 * Adds `snapshot` to the list, replacing any existing entry with the same date
 * so a day's figures are recorded once. Returns a new, date-ascending list.
 */
export function upsertSnapshot(snapshots: Snapshot[] | undefined, snapshot: Snapshot): Snapshot[] {
  // Last entry wins on a shared date, so appending is what replaces.
  return normalizeSnapshots([...(snapshots ?? []), snapshot])
}

/** Drops the snapshot dated `date`, if there is one. Returns a new list. */
export function removeSnapshot(snapshots: Snapshot[] | undefined, date: string): Snapshot[] {
  return (snapshots ?? []).filter((s) => s.date !== date)
}

export function latestSnapshot(snapshots: Snapshot[] | undefined): Snapshot | undefined {
  if (!snapshots || snapshots.length === 0) return undefined
  return snapshots.reduce((latest, s) => (s.date > latest.date ? s : latest))
}

/**
 * The profile with every loan as it stands on `date`. A loan without a date of
 * its own counts from the newest snapshot's. `date` may differ by loan.
 */
export function withLoansOn(
  profile: Profile,
  date: string | ((loan: LoanItem) => string),
): Profile {
  const dateOf = (loan: LoanItem) => (typeof date === 'string' ? date : date(loan))
  const recordedOn = latestSnapshot(profile.snapshots)?.date
  return {
    ...profile,
    liabilities: profile.liabilities?.map((loan) => loanOn(loan, dateOf(loan), recordedOn)),
    tangible_assets: profile.tangible_assets?.map((asset) =>
      loanOn(asset, dateOf(asset), recordedOn),
    ),
  }
}

/**
 * The profile with its loans as of the newest snapshot's date, the date the
 * rest of its balances are from. The profile as it is when it has no snapshot.
 */
export function asLastRecorded(profile: Profile): Profile {
  const recordedOn = latestSnapshot(profile.snapshots)?.date
  return recordedOn ? withLoansOn(profile, recordedOn) : profile
}

/**
 * `next` with a date on every loan. A loan that states none keeps the stored
 * one's while its balance is the stored one, and otherwise takes `enteredOn`.
 */
export function withLoansDated(stored: Profile, next: Profile, enteredOn: string): Profile {
  const recordedOn = latestSnapshot(stored.snapshots)?.date
  const dated = <L extends LoanItem>(before: L[] | undefined, loans: L[] | undefined) => {
    const storedById = byId(before)
    return loans?.map((loan) => {
      if (loan.balance_date || loan.outstanding_balance === undefined) return loan
      const old = storedById.get(loan.id)
      const kept =
        old?.outstanding_balance === loan.outstanding_balance
          ? (old.balance_date ?? recordedOn)
          : undefined
      return { ...loan, balance_date: kept ?? enteredOn }
    })
  }
  return {
    ...next,
    liabilities: dated(stored.liabilities, next.liabilities),
    tangible_assets: dated(stored.tangible_assets, next.tangible_assets),
  }
}

/**
 * `baseline`, the newest snapshot, with the debt of every loan the profile
 * still holds at the loan's own balance, for telling an edit of a loan from a
 * debt that History records differently.
 */
export function withOwnDebts(baseline: Snapshot, stored: Profile): Snapshot {
  const own = snapshotBalances(stored)
  const assets = byId(own.tangible_assets)
  return {
    ...baseline,
    tangible_assets: baseline.tangible_assets?.map((entry) => {
      const held = assets.get(entry.id)
      return held ? { ...entry, outstanding_balance: held.outstanding_balance } : entry
    }),
    liabilities: withMissingEntries(own.liabilities, baseline.liabilities),
  }
}

/**
 * Whether two recorded sections hold the same entries. Matched by id rather
 * than by position: reordering a profile's list — a drag, an import, a future
 * refactor — moves no money, so it must not read as a change and re-date the
 * projection baseline.
 */
function sameEntries<T extends { id: string }>(
  a: T[] | undefined,
  b: T[] | undefined,
  same: (x: T, y: T) => boolean,
): boolean {
  const left = a ?? []
  const right = byId(b)
  if (left.length !== right.size) return false
  return left.every((item) => {
    const other = right.get(item.id)
    return other !== undefined && same(item, other)
  })
}

/**
 * Whether `next` holds the same *balances* `previous` recorded, ignoring their
 * dates. Used to skip recording a snapshot when an edit left every balance
 * untouched.
 *
 * Cash flows are deliberately not compared. Recording a snapshot re-dates the
 * baseline the dashboard projects from, which replaces every untouched balance
 * with its projection and clears the staleness banner — far too much to happen
 * because the user added a gym membership. A snapshot recorded for another
 * reason still captures the flows as they stand; what they must not do is
 * trigger one. The corollary is that the newest snapshot's flows can lag the
 * profile's, which is why re-baselining (`withSnapshotValues`) leaves the
 * profile's flows alone. Loan terms are left out for the same reason.
 *
 * Compared field by field rather than by serialized shape: only
 * `captureSnapshot` emits the canonical form, while the schema makes every
 * field optional, so a snapshot restored from a backup can legitimately omit an
 * empty list. Reading those omissions as "changed" made a rename record a
 * snapshot and re-date the projection baseline.
 *
 * Reads a missing cash or investment figure as 0 and compares a missing asset
 * value as it is, so an unknown has to be calculated first (`resolveSnapshots`).
 */
export function hasSameBalances(
  previous: SnapshotBalances | undefined,
  next: SnapshotBalances | undefined,
): boolean {
  if (!previous || !next) return false
  if ((previous.cash_amount ?? 0) !== (next.cash_amount ?? 0)) return false
  if (!sameEntries(previous.investments, next.investments, (x, y) => x.balance === y.balance))
    return false
  if (
    !sameEntries(
      previous.tangible_assets,
      next.tangible_assets,
      (x, y) =>
        x.value === y.value && (x.outstanding_balance ?? 0) === (y.outstanding_balance ?? 0),
    )
  )
    return false
  if (
    !sameEntries(
      previous.liabilities,
      next.liabilities,
      (x, y) => x.outstanding_balance === y.outstanding_balance,
    )
  )
    return false

  return true
}

/**
 * The date the profile's figures were last recorded, when that is earlier than
 * `todayDate`: what the staleness banner names, and what the dashboard's
 * projected figures are projected from. Undefined when the newest snapshot is
 * today's — nothing to project and nothing to nudge about — or when there is
 * no snapshot at all.
 */
export function staleSince(
  snapshots: Snapshot[] | undefined,
  todayDate: string,
): string | undefined {
  const recorded = latestSnapshot(snapshots)?.date
  return recorded && recorded < todayDate ? recorded : undefined
}

// Incomes and expenses share one shape (`cashFlowSchema`), so one type and one
// helper cover both sections everywhere below.
type CashFlow = Income | Expense
type SnapshotInvestment = NonNullable<Snapshot['investments']>[number]
type SnapshotTangibleAsset = NonNullable<Snapshot['tangible_assets']>[number]
type SnapshotLiability = NonNullable<Snapshot['liabilities']>[number]
type SnapshotCashFlow = NonNullable<Snapshot['incomes']>[number]

/** One profile item wearing the figures a snapshot recorded for it. */
const withRecordedBalance = (
  item: ProfileInvestment,
  entry: SnapshotInvestment,
): ProfileInvestment => ({ ...item, balance: entry.balance ?? item.balance })

/**
 * Whether a recorded asset entry carries a debt — the one fact that decides
 * whether the asset was financed on the date.
 */
export const recordsDebt = (entry: { outstanding_balance?: number }): boolean =>
  entry.outstanding_balance !== undefined

/** A loan's remaining term and the unit it is stated in. */
type LoanTerm = Pick<ProfileTangibleAsset, 'remaining_term' | 'remaining_term_unit'>

/**
 * The term a recorded debt restores, to spread over the loan. The unit comes
 * with it — 25 read in months is not 25 years, and a loan restated in the other
 * unit since would otherwise reinterpret the recorded number. A term is not a
 * balance, so there is no "none" for an omission to mean: a snapshot that
 * recorded no term restores nothing, and the loan's own term stands.
 */
const recordedTerm = (entry: LoanTerm) =>
  entry.remaining_term === undefined
    ? {}
    : { remaining_term: entry.remaining_term, remaining_term_unit: entry.remaining_term_unit }

const withRecordedValue = (
  item: ProfileTangibleAsset,
  entry: SnapshotTangibleAsset,
  date: string,
): ProfileTangibleAsset => {
  // The recorded debt decides the status. An asset paid off since has to keep
  // counting its debt on a date it still owed; one financed since must not
  // carry today's mortgage back onto a date it was owned outright. Financing
  // fields left over from the other state are harmless — the schema only
  // requires them while the status is 'financed'.
  const value = entry.value ?? item.value
  if (!recordsDebt(entry)) {
    return { ...item, value, status: 'fully_owned', outstanding_balance: undefined }
  }
  return {
    ...item,
    ...recordedTerm(entry),
    value,
    status: 'financed',
    outstanding_balance: entry.outstanding_balance,
    balance_date: date,
    // The terms are descriptive and stay on the profile — unless the asset has
    // been paid off since, which the financial-data form records by clearing
    // them. The schema requires terms on a financed asset, so the blanks are
    // filled with the least that can be said: no interest, no installment.
    installment_frequency: item.installment_frequency ?? 'monthly',
    annual_rate: item.annual_rate ?? 0,
    installment_amount: item.installment_amount ?? 0,
    remaining_term: entry.remaining_term ?? item.remaining_term ?? 0,
  }
}

const withRecordedDebt = (
  item: ProfileLiability,
  entry: SnapshotLiability,
  date: string,
): ProfileLiability => ({
  ...item,
  ...recordedTerm(entry),
  outstanding_balance: entry.outstanding_balance,
  balance_date: date,
})

const withRecordedAmount = (item: CashFlow, entry: SnapshotCashFlow): CashFlow => ({
  ...item,
  amount: entry.amount,
  frequency: entry.frequency,
  repeat_every: entry.repeat_every,
})

/**
 * Stands in for an item the profile no longer has: the snapshot recorded its
 * figures, not its name or its timing, so a total taken for that date still
 * counts it.
 */
const MISSING_INVESTMENT = { name: '', balance: 0, apy: 0 } as const
const MISSING_ASSET = { name: '', value: 0, status: 'fully_owned' } as const
const MISSING_LIABILITY = {
  name: '',
  outstanding_balance: 0,
  installment_frequency: 'monthly',
  annual_rate: 0,
  installment_amount: 0,
  remaining_term: 0,
} as const
const MISSING_CASH_FLOW = {
  name: '',
  amount: 0,
  schedule: 'recurring',
  frequency: 'monthly',
  start: 'immediately',
  end: 'never',
  change_over_time: 'none',
} as const

/**
 * The profile as it stood on a snapshot's date: the snapshot's figures wearing
 * the profile's descriptive fields (names, APYs, tax rates, loan terms).
 *
 * The snapshot decides which items exist — one the profile has since gained is
 * dropped, one it has since lost is kept with a placeholder name — which makes
 * every profile-level total in `financial-totals.ts` (total assets, liabilities,
 * FI %) available per snapshot without a second implementation.
 *
 * `getNetWorth` is the exception: it counts only what the profile holds *on a
 * date*, which is a question about today's timing fields rather than about what
 * the snapshot recorded. Net worth for a recorded date comes from
 * `snapshotNetWorth` instead, so it always equals the row's own assets less its
 * own debt.
 *
 * Every section reads an omission the same way: nothing was recorded, so
 * nothing counts.
 *
 * Takes a snapshot from `resolveSnapshots`. On a raw one, unknown cash reads as
 * 0 and an unknown investment keeps the profile's balance.
 */
export function profileAtSnapshot(profile: Profile, snapshot: Snapshot): Profile {
  const investments = byId(profile.investments)
  const assets = byId(profile.tangible_assets)
  const liabilities = byId(profile.liabilities)

  const flowsOf = (section: 'incomes' | 'expenses'): CashFlow[] => {
    const items = byId(profile[section])
    return (snapshot[section] ?? []).map((entry) =>
      withRecordedAmount(items.get(entry.id) ?? { id: entry.id, ...MISSING_CASH_FLOW }, entry),
    )
  }

  return {
    ...profile,
    cash_amount: snapshot.cash_amount ?? 0,
    investments: (snapshot.investments ?? []).map((entry) =>
      withRecordedBalance(
        investments.get(entry.id) ?? { id: entry.id, ...MISSING_INVESTMENT },
        entry,
      ),
    ),
    tangible_assets: (snapshot.tangible_assets ?? []).map((entry) =>
      withRecordedValue(
        assets.get(entry.id) ?? { id: entry.id, ...MISSING_ASSET },
        entry,
        snapshot.date,
      ),
    ),
    liabilities: (snapshot.liabilities ?? []).map((entry) =>
      withRecordedDebt(
        liabilities.get(entry.id) ?? { id: entry.id, ...MISSING_LIABILITY },
        entry,
        snapshot.date,
      ),
    ),
    incomes: flowsOf('incomes'),
    expenses: flowsOf('expenses'),
  }
}

/**
 * The profile re-baselined onto a snapshot: cash, every investment balance and
 * every asset value the snapshot records replaces the profile's, and every item
 * it does not record is left alone. Loans are left alone too: they follow their
 * own schedule from their own date.
 *
 * Deliberately not `profileAtSnapshot`, which drops items the snapshot has no
 * entry for. That is right for reporting a past date, but wrong here: an
 * investment opened after the snapshot was taken is still owned today, and
 * re-baselining must not delete it from the profile — `withHistory` records it
 * in the snapshot instead, so the two agree again. An unknown figure is left
 * alone the same way.
 *
 * Cash flows are not re-baselined at all. A snapshot's recorded flows are what
 * ran on its date; the profile's are what runs now, and the two part ways the
 * moment a raise is entered — which records no snapshot, because no balance
 * moved. Only a save of the latest snapshot writes flows onto the profile
 * (`withSavedSnapshot`), and the dialog opens those at the profile's figures.
 */
function withSnapshotValues(profile: Profile, snapshot: Snapshot): Profile {
  const overlay = <P extends { id: string }, S extends { id: string }>(
    items: P[] | undefined,
    recorded: S[] | undefined,
    merge: (item: P, entry: S) => P,
  ): P[] | undefined => {
    if (!items) return items
    const entries = byId(recorded)
    return items.map((item) => {
      const entry = entries.get(item.id)
      return entry ? merge(item, entry) : item
    })
  }

  return {
    ...profile,
    cash_amount: snapshot.cash_amount ?? profile.cash_amount,
    investments: overlay(profile.investments, snapshot.investments, withRecordedBalance),
    tangible_assets: overlay(profile.tangible_assets, snapshot.tangible_assets, (item, entry) => ({
      ...item,
      value: entry.value ?? item.value,
    })),
  }
}

/**
 * `entries`, followed by every entry of `others` whose id they do not cover.
 * Hands back `entries` itself when there is nothing to add, so a section that
 * was never recorded stays unrecorded.
 */
export function withMissingEntries<T extends { id: string }>(
  entries: T[] | undefined,
  others: T[] | undefined,
): T[] | undefined {
  const covered = new Set((entries ?? []).map((entry) => entry.id))
  const missing = (others ?? []).filter((entry) => !covered.has(entry.id))
  return missing.length > 0 ? [...(entries ?? []), ...missing] : entries
}

/**
 * `snapshot` recording every holding the profile has on its date, each one it
 * has no entry for at the profile's figure.
 */
function withUnrecordedHoldings(snapshot: Snapshot, profile: Profile): Snapshot {
  const held = snapshotBalances(profile)
  return {
    ...snapshot,
    investments: withMissingEntries(snapshot.investments, held.investments),
    tangible_assets: withMissingEntries(snapshot.tangible_assets, held.tangible_assets),
    liabilities: withMissingEntries(snapshot.liabilities, held.liabilities),
  }
}

/**
 * Attaches a new history to the profile, keeping the invariant the rest of the
 * app relies on: the profile holds every balance but its loans' as it stood on
 * its most recent snapshot's date. `getCurrentProfile` projects forward from exactly
 * that pair, so a history whose newest entry disagrees with the profile would
 * show the dashboard compounding a value the user has already replaced.
 *
 * Both sides move to meet. The profile takes every figure the newest snapshot
 * records, and the snapshot records every holding it had no entry for — one
 * opened after it was taken, which a rewind onto it keeps. Left unrecorded, the
 * dashboard would count that holding and the History chart's last recorded
 * point would not, and the next rename would read as a balance moving and
 * re-date the baseline.
 *
 * An unknown figure takes its calculated value from the history as it stood,
 * which is what a rewind onto that date restores. One with no number before it
 * leaves the profile's figure as it is.
 */
function withHistory(profile: Profile, snapshots: Snapshot[]): Profile {
  const latest = latestSnapshot(snapshots)
  if (!latest) return { ...profile, snapshots }
  const calculated = calculatedSnapshots(profile, undefined).find(
    (snapshot) => snapshot.date === latest.date,
  )
  const rebased = withSnapshotValues(
    calculated ? withSnapshotValues(profile, calculated) : profile,
    latest,
  )
  return {
    ...rebased,
    snapshots: upsertSnapshot(
      snapshots,
      withUnrecordedHoldings(latest, withLoansOn(rebased, latest.date)),
    ),
  }
}

/**
 * The profile's cash flows wearing the figures `snapshot` records for them.
 * Only the flows a snapshot records take one (`countedCashFlows`): an entry
 * left from when a flow now one-time was recurring is not its figure.
 */
function withRecordedFlows(profile: Profile, snapshot: Snapshot): Profile {
  const overlay = (section: 'incomes' | 'expenses') => {
    const entries = byId(snapshot[section])
    const counted = new Set(countedCashFlows(profile[section]).map((item) => item.id))
    return profile[section]?.map((item) => {
      const entry = counted.has(item.id) ? entries.get(item.id) : undefined
      return entry ? withRecordedAmount(item, entry) : item
    })
  }
  return { ...profile, incomes: overlay('incomes'), expenses: overlay('expenses') }
}

/**
 * Records an edited or newly added snapshot. Pass `originalDate` when editing
 * one whose date the user changed, so the entry does not survive at both dates.
 * A snapshot saved as the latest states the cash flows running now, so the
 * profile takes its figures for them.
 */
export function withSavedSnapshot(
  profile: Profile,
  snapshot: Snapshot,
  originalDate?: string,
): Profile {
  const kept =
    originalDate && originalDate !== snapshot.date
      ? removeSnapshot(profile.snapshots, originalDate)
      : profile.snapshots
  const snapshots = upsertSnapshot(kept, snapshot)
  const isLatest = latestSnapshot(snapshots)?.date === snapshot.date
  return withHistory(isLatest ? withRecordedFlows(profile, snapshot) : profile, snapshots)
}

/**
 * Deletes the snapshot dated `date`. Deleting the most recent one rewinds the
 * profile's baseline to the one before it — the figures the user last recorded
 * that still stand. Deleting the last one leaves the history empty and the
 * profile as it is.
 */
export function withDeletedSnapshot(profile: Profile, date: string): Profile {
  return withHistory(profile, removeSnapshot(profile.snapshots, date))
}

/** Whether the snapshot dated `date` may be deleted: not the only one while anything is held. */
export function canDeleteSnapshot(profile: Profile, date: string): boolean {
  const snapshots = profile.snapshots ?? []
  const onlyOne = snapshots.length === 1 && snapshots[0].date === date
  return !onlyOne || !hasAnyBalance(snapshotBalances(profile))
}

/**
 * Gives a profile with no history a single baseline dated `asOf` (the last time
 * its data was written). Without it, figures saved months ago would read as
 * confirmed-today: no staleness banner, no projection, and a History chart with
 * one point.
 *
 * An absent list and an empty one are the same thing — a profile holding
 * balances that nothing says a date for. A no-op when there are no balances to
 * record.
 */
export function withSeededSnapshot(profile: Profile, asOf: Date): Profile {
  if ((profile.snapshots ?? []).length > 0) return profile
  if (!hasAnyBalance(snapshotBalances(profile))) return profile
  return { ...profile, snapshots: [captureSnapshot(profile, toDateOnlyString(asOf))] }
}
