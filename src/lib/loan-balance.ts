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

function periodsToTerm(
  periods: number,
  periodsPerYear: number,
  unit: RemainingTermUnit | undefined,
): number {
  const years = new Decimal(periods).div(periodsPerYear)
  return (unit === 'months' ? years.mul(12) : years).toDecimalPlaces(TERM_DECIMALS).toNumber()
}

/**
 * The loan after `periods` installments: each adds the period's interest and
 * takes one installment off, and the last one of the term clears the rest.
 */
function amortize(
  loan: ProfileLiability,
  periods: number,
): Pick<ProfileLiability, 'outstanding_balance' | 'remaining_term'> {
  const rate = installmentPeriodRate(loan)
  let left = remainingInstallmentPeriods(loan)
  let balance = new Decimal(loan.outstanding_balance)
  for (let paid = 0; paid < periods; paid++) {
    if (balance.lessThanOrEqualTo(0)) {
      left = 0
      break
    }
    const due = balance.plus(balance.mul(rate))
    const payment = left === 1 ? due : Decimal.min(loan.installment_amount, due)
    balance = Decimal.max(due.minus(payment), DECIMAL_0)
    left -= 1
  }
  return {
    outstanding_balance: balance.toDecimalPlaces(MONEY_DECIMALS).toNumber(),
    remaining_term: periodsToTerm(
      left,
      INSTALLMENT_PERIODS_PER_YEAR[loan.installment_frequency],
      loan.remaining_term_unit,
    ),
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
  const frequency = terms.installment_frequency
  const periods = Math.min(
    installmentsDue(frequency, from, date),
    remainingInstallmentPeriods(terms),
  )
  if (periods === 0) return loan.balance_date ? loan : { ...loan, balance_date: from }
  return {
    ...loan,
    ...amortize(terms, periods),
    balance_date: installmentDate(frequency, from, periods),
  }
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
  remaining_term: number | undefined
  remaining_term_unit?: RemainingTermUnit
}

/**
 * Writes a balance typed today into a form's loan: it is from today, and the
 * installments due since the date it replaces come off the term.
 */
export function enterBalance(loan: LoanFields, balance: number | undefined, today: string): void {
  if (loan.balance_date && loan.balance_date < today && loan.remaining_term) {
    const perYear = INSTALLMENT_PERIODS_PER_YEAR[loan.installment_frequency]
    const unitsPerYear = loan.remaining_term_unit === 'months' ? 12 : 1
    const left =
      Math.round((loan.remaining_term / unitsPerYear) * perYear) -
      installmentsDue(loan.installment_frequency, loan.balance_date, today)
    loan.remaining_term = periodsToTerm(Math.max(left, 0), perYear, loan.remaining_term_unit)
  }
  loan.outstanding_balance = balance
  loan.balance_date = today
}
