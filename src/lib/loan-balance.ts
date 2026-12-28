import Decimal from 'decimal.js'

import {
  DECIMAL_0,
  addDays,
  addMonths,
  daysBetween,
  wholeMonthsBetween,
} from '$lib/@snaha/kalkul-maths'
import {
  INSTALLMENT_PERIODS_PER_YEAR,
  financingToLiability,
  installmentPeriodRate,
  partPeriodInterest,
  remainingInstallmentPeriods,
} from '$lib/plan-projection'
import type {
  Frequency,
  ProfileLiability,
  ProfileTangibleAsset,
  RemainingTermUnit,
} from '$lib/schemas'

/** A liability, or a tangible asset with the loan it is financed by. */
export type LoanItem = ProfileLiability | ProfileTangibleAsset

const isAsset = (loan: LoanItem): loan is ProfileTangibleAsset => 'status' in loan

/** The loan of the item, or undefined for an asset without a complete one. */
const loanTerms = (loan: LoanItem): ProfileLiability | undefined =>
  isAsset(loan) ? financingToLiability(loan) : loan

/** Balances worked out for a date are whole currency units. */
const MONEY_DECIMALS = 0

/** Two decimals of a term still give back its whole number of installments. */
const TERM_DECIMALS = 2

const MONTHS_PER_YEAR = 12

const MONTHS_PER_INSTALLMENT = { monthly: 1, yearly: 12 } as const

/** How many installments fall due after `from`, up to and including `to`. */
function installmentsDue(frequency: Frequency, from: string, to: string): number {
  const due =
    frequency === 'weekly'
      ? daysBetween(from, to) / 7
      : wholeMonthsBetween(from, to) / MONTHS_PER_INSTALLMENT[frequency]
  return Math.max(Math.floor(due), 0)
}

/** The day the `count`th installment after `from` falls due. */
function installmentDate(frequency: Frequency, from: string, count: number): string {
  return frequency === 'weekly'
    ? addDays(from, count * 7)
    : addMonths(from, count * MONTHS_PER_INSTALLMENT[frequency])
}

type LoanStart = Pick<
  ProfileLiability,
  'installment_frequency' | 'taken_out_year' | 'taken_out_month'
>

/**
 * The day the installments of a loan whose balance is from `from` count from:
 * the last anniversary of a yearly loan's Loan start, or `from` itself.
 */
function countsFrom(loan: LoanStart, from: string): string {
  const { installment_frequency: frequency, taken_out_year: year, taken_out_month: month } = loan
  if (frequency !== 'yearly' || year === undefined || month === undefined) return from
  const day = `-${String(month).padStart(2, '0')}-01`
  const start = `${year}${day}`
  if (start >= from) return start
  const anniversary = `${from.slice(0, 4)}${day}`
  return anniversary <= from ? anniversary : addMonths(anniversary, -MONTHS_PER_YEAR)
}

/** The term `periods` installments make; none when no installment is left, or no last one is set. */
function periodsToTerm(
  periods: number,
  periodsPerYear: number,
  unit: RemainingTermUnit | undefined,
): number | undefined {
  if (periods <= 0 || !Number.isFinite(periods)) return undefined
  const years = new Decimal(periods).div(periodsPerYear)
  return (unit === 'months' ? years.mul(12) : years).toDecimalPlaces(TERM_DECIMALS).toNumber()
}

/**
 * The installments the loan's term holds. A yearly loan whose term is not a
 * whole number of years has a part one at the end: 1.5 for 18 months. A monthly
 * or weekly loan with any term left has at least one, a yearly one at least a
 * month. A loan without a term has no last one.
 */
function termPeriods(loan: ProfileLiability): number {
  if (loan.remaining_term === undefined) return Infinity
  if (loan.installment_frequency !== 'yearly') return Math.max(remainingInstallmentPeriods(loan), 1)
  const months = loan.remaining_term_unit === 'months' ? 1 : MONTHS_PER_YEAR
  return Math.max(Math.round(loan.remaining_term * months), 1) / MONTHS_PER_YEAR
}

/** A loan's schedule up to a day. */
interface Progress {
  balance: Decimal
  /** What has been paid, interest included. */
  paid: Decimal
  /** The installments left, the last one possibly a part of one. */
  periodsLeft: number
  /** The day of the last payment; undefined before the first. */
  paidOn: string | undefined
}

/**
 * The loan's payments due after its balance of `balanceDate`, up to and
 * including `to`. Each installment adds the period's interest and comes off the
 * balance; the one the term ends with clears the rest. A loan without a term is
 * paid until nothing is owed, and grows when its installment does not cover the
 * interest.
 */
function progress(loan: ProfileLiability, balanceDate: string, to: string): Progress {
  const from = countsFrom(loan, balanceDate)
  const frequency = loan.installment_frequency
  const rate = installmentPeriodRate(loan)
  const total = termPeriods(loan)
  const whole = Math.floor(total)
  const part = Number.isFinite(total) ? total - whole : 0
  let balance = new Decimal(loan.outstanding_balance)
  let paid = DECIMAL_0

  const count = Math.min(installmentsDue(frequency, from, to), whole)
  for (let n = 1; n <= count && balance.greaterThan(0); n++) {
    const due = balance.plus(balance.mul(rate))
    const payment = n === total ? due : Decimal.min(loan.installment_amount, due)
    balance = Decimal.max(due.minus(payment), DECIMAL_0)
    paid = paid.plus(payment)
  }

  const termEnd = part > 0 ? addMonths(from, Math.round(total * MONTHS_PER_YEAR)) : undefined
  // A term that ran out before the balance is settled the day after it.
  const endsOn = termEnd && termEnd <= balanceDate ? addDays(balanceDate, 1) : termEnd
  if (endsOn && endsOn <= to) {
    paid = paid.plus(balance).plus(partPeriodInterest(balance, rate, part, loan))
    return { balance: DECIMAL_0, paid, periodsLeft: 0, paidOn: endsOn }
  }
  return {
    balance,
    paid,
    periodsLeft: balance.greaterThan(0) ? total - count : 0,
    paidOn: count > 0 ? installmentDate(frequency, from, count) : undefined,
  }
}

/**
 * The loan as it stands on `date`: its balance and term after every installment
 * due since `balance_date`, dated the day the last of them fell due, so bringing
 * the result further forward counts each installment once. A loan without a
 * `balance_date` counts from `undatedFrom`. Unchanged when no installment has
 * fallen due, and for an asset without a complete loan.
 */
export function loanOn<L extends LoanItem>(loan: L, date: string, undatedFrom?: string): L {
  const terms = loanTerms(loan)
  const from = loan.balance_date ?? undatedFrom
  if (!terms || !from) return loan
  const { balance, periodsLeft, paidOn } = progress(terms, from, date)
  if (!paidOn) return loan.balance_date ? loan : { ...loan, balance_date: from }
  return {
    ...loan,
    outstanding_balance: balance.toDecimalPlaces(MONEY_DECIMALS).toNumber(),
    remaining_term: periodsToTerm(
      periodsLeft,
      INSTALLMENT_PERIODS_PER_YEAR[terms.installment_frequency],
      terms.remaining_term_unit,
    ),
    balance_date: paidOn,
  }
}

/**
 * What the loan's schedule pays after `after`, up to and including `until`.
 * Negative for the payments between them when `until` is the earlier day.
 */
export function loanPaid(
  loan: LoanItem,
  after: string,
  until: string,
  undatedFrom?: string,
): Decimal {
  const terms = loanTerms(loan)
  const from = loan.balance_date ?? undatedFrom
  if (!terms || !from) return DECIMAL_0
  return progress(terms, from, until).paid.minus(progress(terms, from, after).paid)
}

/** What decides a loan's schedule, with absent fields read as the engine does. */
const scheduleOf = (loan: LoanItem): string =>
  JSON.stringify([
    loan.outstanding_balance ?? 0,
    loan.balance_date,
    loan.installment_frequency,
    loan.annual_rate ?? 0,
    loan.installment_amount ?? 0,
    loan.remaining_term ?? 0,
    loan.remaining_term_unit ?? 'years',
    loan.interest_type ?? (loan.compounding_frequency ? 'compound' : 'simple'),
    loan.compounding_frequency,
    loan.installment_frequency === 'yearly' ? [loan.taken_out_year, loan.taken_out_month] : [],
  ])

/**
 * `next`, the loans of a form that showed `stored` as of `shownOn`, with every
 * loan saved as it was shown back at its stored balance, term and date.
 */
export function keepUntouchedLoans<L extends LoanItem>(
  stored: readonly L[] | undefined,
  next: readonly L[],
  shownOn: string | undefined,
): L[] {
  const storedById = new Map((stored ?? []).map((loan) => [loan.id, loan]))
  return next.map((loan) => {
    const before = storedById.get(loan.id)
    if (!before || !shownOn) return loan
    if (scheduleOf(loanOn(before, shownOn, shownOn)) !== scheduleOf(loan)) return loan
    return {
      ...loan,
      outstanding_balance: before.outstanding_balance,
      remaining_term: before.remaining_term,
      balance_date: before.balance_date,
    }
  })
}

/** The loan fields a financial data card edits. */
interface LoanFields {
  outstanding_balance: number | undefined
  balance_date?: string
  installment_frequency: Frequency
  remaining_term?: number
  remaining_term_unit?: RemainingTermUnit
  taken_out_year?: number
  taken_out_month?: number
}

/**
 * Writes a balance typed today into a form's loan: it is from today, and the
 * installments due since the date it replaces come off the term.
 */
export function enterBalance(loan: LoanFields, balance: number | undefined, today: string): void {
  if (loan.balance_date && loan.balance_date < today && loan.remaining_term) {
    const perYear = INSTALLMENT_PERIODS_PER_YEAR[loan.installment_frequency]
    const unitsPerYear = loan.remaining_term_unit === 'months' ? 12 : 1
    const term = (loan.remaining_term / unitsPerYear) * perYear
    // A yearly loan's term can end between two installments.
    const periods = loan.installment_frequency === 'yearly' ? term : Math.max(Math.round(term), 1)
    const from = countsFrom(loan, loan.balance_date)
    const left = periods - installmentsDue(loan.installment_frequency, from, today)
    loan.remaining_term = periodsToTerm(left, perYear, loan.remaining_term_unit)
  }
  loan.outstanding_balance = balance
  loan.balance_date = today
}
