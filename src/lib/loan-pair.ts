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
 * on) has an installment and a term that follow each other. A loan being
 * recorded (financial data, and existing debt in a projection) keeps both as
 * typed.
 */
export type LoanPairMode = 'designed' | 'recorded'

export interface LoanPairState {
  mode: LoanPairMode
  /** Whether one side follows the other. Always so for a designed loan. */
  linked: boolean
  /**
   * The side that is kept, so the other is the one calculated: the side typed
   * last. Undefined on a recorded loan until one side is typed, and again once
   * that side is cleared.
   */
  kept: LoanPairSide | undefined
  /** The figure the calculated side had when the pair was linked on request, if any. */
  replaced?: { side: LoanPairSide; value: number | undefined }
}

type LoanPairFigures = { installment_amount?: number; remaining_term?: number }

function filled(loan: LoanPairFigures, side: LoanPairSide): boolean {
  return (figure(loan, side) ?? 0) > 0
}

/**
 * The side a request to link the pair keeps: the only one filled, else the
 * one typed last, else the term. Undefined when neither is filled.
 */
function keptOnRequest(loan: LoanPairFigures, state: LoanPairState): LoanPairSide | undefined {
  const amount = filled(loan, 'amount')
  const term = filled(loan, 'term')
  if (!amount && !term) return undefined
  if (amount !== term) return amount ? 'amount' : 'term'
  return state.kept ?? 'term'
}

function round2(value: number): number {
  return new Decimal(value).toDecimalPlaces(2).toNumber()
}

function other(side: LoanPairSide): LoanPairSide {
  return side === 'amount' ? 'term' : 'amount'
}

function figure(loan: LoanPairFigures, side: LoanPairSide): number | undefined {
  return side === 'amount' ? loan.installment_amount : loan.remaining_term
}

function setFigure(loan: LoanPairFigures, side: LoanPairSide, value: number | undefined): void {
  if (side === 'amount') loan.installment_amount = value
  else loan.remaining_term = value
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
export function openLoanPair(loan: LoanPairFigures, mode: LoanPairMode): LoanPairState {
  if (mode === 'designed') return { mode, linked: true, kept: 'term' }
  const blank = !filled(loan, 'amount') && !filled(loan, 'term')
  return { mode, linked: blank, kept: undefined }
}

/**
 * Applies an edit the user just made to `loan`: of one side of the pair
 * (`edited`), or of anything else the pair follows from (the balance, rate,
 * frequency, unit or interest options). Writes the calculated side in place
 * and returns the pair's new state.
 *
 * Typing into the calculated side of a recorded loan, or clearing it, unlinks
 * the pair. A side that is cleared is no longer the one kept.
 */
export function editLoanPair(
  loan: LoanPairFields,
  state: LoanPairState,
  edited?: LoanPairSide,
): LoanPairState {
  let next = state
  if (edited !== undefined) {
    const recorded = state.mode === 'recorded'
    const typedOverCalculated = recorded && state.kept !== undefined && state.kept !== edited
    const cleared = recorded && !filled(loan, edited)
    const keptAfterClearing = state.kept === edited ? undefined : state.kept
    next = {
      ...state,
      kept: cleared ? keptAfterClearing : edited,
      linked: state.linked && !typedOverCalculated,
      replaced: typedOverCalculated ? undefined : state.replaced,
    }
  }
  if (next.linked && next.kept !== undefined) rederiveLoanPair(loan, next.kept)
  return next
}

/**
 * Links or unlinks a recorded loan's pair on request. Linking calculates the
 * side that is empty, or the one that was not typed last when both are filled
 * (the installment when neither was typed), and it follows from then on. With
 * neither filled, the first one typed fills the other. Unlinking puts back the
 * figure the calculated side had when it was linked, unless it was empty or
 * typed over since.
 */
export function toggleLoanPair(loan: LoanPairFields, state: LoanPairState): LoanPairState {
  if (state.linked) {
    if (state.replaced) setFigure(loan, state.replaced.side, state.replaced.value)
    return { ...state, linked: false, replaced: undefined }
  }
  const kept = keptOnRequest(loan, state)
  const calculated = kept === undefined ? undefined : other(kept)
  const replaced =
    calculated !== undefined && filled(loan, calculated)
      ? { side: calculated, value: figure(loan, calculated) }
      : undefined
  return editLoanPair(loan, { ...state, linked: true, kept, replaced })
}

/** The side a request to link the pair would calculate. */
export function calculatedSide(loan: LoanPairFigures, state: LoanPairState): LoanPairSide {
  return other(keptOnRequest(loan, state) ?? 'term')
}

/**
 * What typed figures that disagree lead to, as the projection pays them: the
 * loan is repaid before its term ends, or its last payment settles a remainder.
 */
export type LoanPairOutcome =
  | { kind: 'repaid_early'; installment: number; of: number }
  | { kind: 'final_payment'; amount: number }

/** The longest schedule `loanPairOutcome` walks. */
const MAX_OUTCOME_PERIODS = 6000

/**
 * Where a loan's installment and term disagree. The projection pays the
 * installment each period and whatever is owed in the last one. An installment
 * too high repays the loan at least one period before its term ends; one too
 * low leaves a last payment of more than two installments. Undefined when the
 * figures agree, or cannot be scheduled (no balance or no term).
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
  const periods = new Decimal(years).mul(perYear).toDecimalPlaces(9).toNumber()
  const count = Math.ceil(periods)
  if (count > MAX_OUTCOME_PERIODS) return undefined

  const rate = installmentPeriodRate(liability)
  const installment = new Decimal(liability.installment_amount)
  let balance = new Decimal(liability.outstanding_balance)
  for (let paid = 1; paid < count; paid++) {
    const due = balance.plus(balance.mul(rate))
    if (due.lessThanOrEqualTo(installment)) {
      // A part period left over is not a period early.
      return paid + 1 <= periods
        ? { kind: 'repaid_early', installment: paid, of: count }
        : undefined
    }
    balance = due.minus(installment)
  }
  const last = balance.plus(balance.mul(rate))
  if (last.greaterThan(installment.mul(2))) {
    return { kind: 'final_payment', amount: round2(last.toNumber()) }
  }
  return undefined
}

/**
 * The line under the two fields: the outcome of a recorded loan's figures. A
 * calculated side fits the other, so it shows only for figures typed apart or
 * a side that could not be calculated.
 */
export function loanPairNote(
  loan: LoanPairFields,
  state: LoanPairState,
): LoanPairOutcome | undefined {
  return state.mode === 'recorded' ? loanPairOutcome(loan) : undefined
}
