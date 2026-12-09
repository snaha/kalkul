import Decimal from 'decimal.js'

import {
  INSTALLMENT_PERIODS_PER_YEAR,
  installmentAmountForLoan,
  installmentPeriodRate,
  termYearsForLoan,
} from '$lib/plan-projection'
import type { CompoundingFrequency, Frequency, InterestType, RemainingTermUnit } from '$lib/schemas'

/** The loan fields a form holds while the user is still typing. */
export interface LoanPairFields {
  outstanding_balance: number | undefined
  installment_frequency: Frequency
  annual_rate: number | undefined
  installment_amount: number | undefined
  remaining_term: number | undefined
  /** Years when absent. */
  remaining_term_unit?: RemainingTermUnit
  interest_type?: InterestType
  compounding_frequency?: CompoundingFrequency
}

/** One side of Installment amount ⇄ Term. */
export type LoanPairSide = 'amount' | 'term'

/** Which of Installment amount / Term the user last edited. */
export type LoanPairAnchor = LoanPairSide

/**
 * What the form's user is doing. A loan being designed (one a projection takes
 * on) has an installment and a term that follow each other, since the user is
 * choosing them. A loan being recorded (financial data, and existing debt in a
 * projection) has figures that come from a statement, so each stays as typed.
 */
export type LoanPairMode = 'designed' | 'recorded'

export interface LoanPairState {
  mode: LoanPairMode
  /** Whether one side follows the other. Always so for a designed loan. */
  linked: boolean
  /**
   * The side that is kept, so the other is the one calculated: the side typed
   * last. Undefined on a new recorded loan until one side is typed.
   */
  kept: LoanPairSide | undefined
}

function round2(value: number): number {
  return new Decimal(value).toDecimalPlaces(2).toNumber()
}

function other(side: LoanPairSide): LoanPairSide {
  return side === 'amount' ? 'term' : 'amount'
}

/**
 * Installment amount ⇄ Term: derives the side that is not `anchor` from it and
 * the principal, rate and frequency. Writes in place, the term in the loan's
 * own unit. Nothing changes while the anchor cannot describe a loan (empty, or
 * a payment that never covers the interest).
 */
export function rederiveLoanPair(loan: LoanPairFields, anchor: LoanPairAnchor): void {
  const terms = {
    outstanding_balance: loan.outstanding_balance ?? 0,
    installment_frequency: loan.installment_frequency,
    annual_rate: loan.annual_rate ?? 0,
    interest_type: loan.interest_type,
    compounding_frequency: loan.compounding_frequency,
  }
  const perYear = loan.remaining_term_unit === 'months' ? 12 : 1
  if (anchor === 'term') {
    const years = (loan.remaining_term ?? 0) / perYear
    if (years <= 0) return
    const amount = installmentAmountForLoan({ ...terms, remaining_term: years })
    if (amount !== undefined) loan.installment_amount = round2(amount)
  } else {
    const amount = loan.installment_amount ?? 0
    if (amount <= 0) return
    const years = termYearsForLoan({ ...terms, remaining_term: 0, installment_amount: amount })
    if (years !== undefined) loan.remaining_term = round2(years * perYear)
  }
}

/**
 * The pair as a form opens on `loan`. A designed loan derives its installment
 * from its term. A recorded loan keeps what is stored; only one with neither
 * side yet, a new loan, has the first side typed fill the other.
 */
export function openLoanPair(
  loan: { installment_amount?: number; remaining_term?: number },
  mode: LoanPairMode,
): LoanPairState {
  if (mode === 'designed') return { mode, linked: true, kept: 'term' }
  const blank = !loan.installment_amount && !loan.remaining_term
  return { mode, linked: blank, kept: undefined }
}

/**
 * Applies an edit the user just made to `loan`: of one side of the pair
 * (`edited`), or of anything else the pair follows from (the balance, rate,
 * frequency, unit or interest options). Writes the calculated side in place
 * and returns the pair's new state.
 *
 * Typing into the calculated side of a recorded loan unlinks the pair, so both
 * figures stay as typed from then on.
 */
export function editLoanPair(
  loan: LoanPairFields,
  state: LoanPairState,
  edited?: LoanPairSide,
): LoanPairState {
  let next = state
  if (edited !== undefined) {
    const typedOverCalculated =
      state.mode === 'recorded' && state.kept !== undefined && state.kept !== edited
    next = { ...state, kept: edited, linked: state.linked && !typedOverCalculated }
  }
  if (next.linked && next.kept !== undefined) rederiveLoanPair(loan, next.kept)
  return next
}

/**
 * Links or unlinks a recorded loan's pair on request. Linking recalculates the
 * side that was not typed last (the installment when neither was), and it
 * follows from then on.
 */
export function toggleLoanPair(loan: LoanPairFields, state: LoanPairState): LoanPairState {
  if (state.linked) return { ...state, linked: false }
  const next: LoanPairState = { ...state, linked: true, kept: state.kept ?? 'term' }
  return editLoanPair(loan, next)
}

/** The side a request to link the pair would calculate. */
export function calculatedSide(state: LoanPairState): LoanPairSide {
  return other(state.kept ?? 'term')
}

/**
 * What typed figures that disagree lead to, as the projection pays them: the
 * loan is repaid before its term ends, or its last payment settles a remainder.
 */
export type LoanPairOutcome =
  | { kind: 'repaid_early'; installment: number; of: number }
  | { kind: 'final_payment'; amount: number }

/** A schedule longer than this is not walked: the note is not worth the wait. */
const MAX_OUTCOME_PERIODS = 6000

/**
 * Where a loan's installment and term disagree by a whole installment or more.
 * The projection pays the installment each period and whatever is owed in the
 * last one, so an installment too high repays the loan early and one too low
 * leaves a larger last payment. Undefined when the figures agree, or cannot
 * be scheduled (no balance or no term).
 */
export function loanPairOutcome(loan: LoanPairFields): LoanPairOutcome | undefined {
  const liability = {
    id: '',
    name: '',
    outstanding_balance: loan.outstanding_balance ?? 0,
    installment_frequency: loan.installment_frequency,
    annual_rate: loan.annual_rate ?? 0,
    installment_amount: loan.installment_amount ?? 0,
    remaining_term: loan.remaining_term ?? 0,
    remaining_term_unit: loan.remaining_term_unit,
    interest_type: loan.interest_type,
    compounding_frequency: loan.compounding_frequency,
  }
  if (liability.outstanding_balance <= 0 || liability.remaining_term <= 0) return undefined
  // As the projection counts them: a term that is not a whole number of
  // periods is paid in the next whole number, the last one settling the rest.
  const perYear = INSTALLMENT_PERIODS_PER_YEAR[liability.installment_frequency]
  const years = liability.remaining_term / (liability.remaining_term_unit === 'months' ? 12 : 1)
  const count = Math.ceil(new Decimal(years).mul(perYear).toDecimalPlaces(9).toNumber())
  if (count > MAX_OUTCOME_PERIODS) return undefined

  const rate = installmentPeriodRate(liability)
  const installment = new Decimal(liability.installment_amount)
  let balance = new Decimal(liability.outstanding_balance)
  for (let paid = 1; paid < count; paid++) {
    const due = balance.plus(balance.mul(rate))
    if (due.lessThanOrEqualTo(installment))
      return { kind: 'repaid_early', installment: paid, of: count }
    balance = due.minus(installment)
  }
  const last = balance.plus(balance.mul(rate))
  if (last.greaterThan(installment.mul(2))) {
    return { kind: 'final_payment', amount: round2(last.toNumber()) }
  }
  return undefined
}
