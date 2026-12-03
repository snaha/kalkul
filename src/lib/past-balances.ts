import type { RecordedBalance } from '$lib/investment-performance'
import type { PastBalance } from '$lib/schemas'

/** What the past balance dialog edits. */
export interface PastBalanceFields {
  /** Date-only ISO string; empty while unset. */
  date: string
  balance: number | undefined
}

/** What a past balance of one investment has to fit around. */
export interface PastBalanceContext {
  /** Today as a date-only ISO string. */
  today: string
  /** Dates of the investment's other past balances. */
  taken: string[]
  /** Dates of the snapshots that record the investment. */
  snapshots: string[]
  /** Date of its opening balance, when one counts. */
  opening: string | undefined
  /** Date it closed, for a past investment. */
  closedOn: string | undefined
}

/** Why a date cannot take a past balance. */
export type PastBalanceDateError =
  'future' | 'taken' | 'snapshot' | 'beforeOpening' | 'afterClosing'

export function pastBalanceDateError(
  date: string,
  context: PastBalanceContext,
): PastBalanceDateError | undefined {
  if (date === '') return undefined
  if (date > context.today) return 'future'
  if (context.closedOn !== undefined && date >= context.closedOn) return 'afterClosing'
  if (context.opening !== undefined && date <= context.opening) return 'beforeOpening'
  if (context.snapshots.includes(date)) return 'snapshot'
  if (context.taken.includes(date)) return 'taken'
  return undefined
}

/** Whether the fields make a past balance: a date the investment can take, and a balance. */
export function canSavePastBalance(
  fields: PastBalanceFields,
  context: PastBalanceContext,
): boolean {
  return (
    fields.date !== '' &&
    pastBalanceDateError(fields.date, context) === undefined &&
    fields.balance !== undefined &&
    fields.balance >= 0
  )
}

/**
 * What a past balance of an investment has to fit around, from its recorded
 * balances and `own`, all its past balances. The one being edited keeps its
 * date free.
 */
export function pastBalanceContext(
  recorded: RecordedBalance[],
  own: PastBalance[],
  editingId: string | undefined,
  today: string,
): PastBalanceContext {
  const dateOf = (source: RecordedBalance['source']) =>
    recorded.find((point) => point.source === source)?.date
  return {
    today,
    taken: own.filter((entry) => entry.id !== editingId).map((entry) => entry.date),
    snapshots: recorded.filter((point) => point.source === 'snapshot').map((point) => point.date),
    opening: dateOf('opening'),
    closedOn: dateOf('closing'),
  }
}

/**
 * The past balances of the investment that none of its recorded balances
 * comes from: a snapshot records the same date, or it is not before the
 * closing.
 */
export function uncountedPastBalances(
  balances: PastBalance[] | undefined,
  investmentId: string,
  recorded: Pick<RecordedBalance, 'balanceId'>[],
): PastBalance[] {
  const counted = new Set(recorded.map((point) => point.balanceId))
  return (balances ?? []).filter(
    (entry) => entry.investment_id === investmentId && !counted.has(entry.id),
  )
}

/** The list with `balance` added, or replacing the one with its id; oldest first. */
export function withSavedPastBalance(
  balances: PastBalance[] | undefined,
  balance: PastBalance,
): PastBalance[] {
  return [...withoutPastBalance(balances, balance.id), balance].sort((a, b) =>
    a.date.localeCompare(b.date),
  )
}

export function withoutPastBalance(balances: PastBalance[] | undefined, id: string): PastBalance[] {
  return (balances ?? []).filter((balance) => balance.id !== id)
}
