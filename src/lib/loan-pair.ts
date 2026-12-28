import Decimal from 'decimal.js'

import {
  INSTALLMENT_PERIODS_PER_YEAR,
  installmentAmountForLoan,
  remainingTermPeriods,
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

/** Which of Installment amount / Term a form keeps; the other is derived. */
export type LoanPairAnchor = 'amount' | 'term'

function round2(value: number): number {
  return new Decimal(value).toDecimalPlaces(2).toNumber()
}

/** The side a form keeps until the user types the other: the installment of a loan that has one. */
export function openingAnchor(loan: { installment_amount?: number }): LoanPairAnchor {
  return (loan.installment_amount ?? 0) > 0 ? 'amount' : 'term'
}

/**
 * Installment amount ⇄ Term. The anchor is kept and the other follows from it
 * and the principal, rate and frequency. A derived term is the nearest whole
 * number of installments, at least one; the last payment settles the rest.
 * Writes in place, the term in the loan's own unit. Nothing changes while the
 * anchor cannot describe a loan (empty, or a payment that never covers the
 * interest).
 */
export function rederiveLoanPair(loan: LoanPairFields, anchor: LoanPairAnchor): void {
  const terms = {
    outstanding_balance: loan.outstanding_balance ?? 0,
    installment_frequency: loan.installment_frequency,
    annual_rate: loan.annual_rate ?? 0,
    interest_type: loan.interest_type,
    compounding_frequency: loan.compounding_frequency,
  }
  const unitsPerYear = loan.remaining_term_unit === 'months' ? 12 : 1
  const periodsPerYear = INSTALLMENT_PERIODS_PER_YEAR[loan.installment_frequency]
  if (anchor === 'term') {
    const years =
      remainingTermPeriods(loan.remaining_term ?? 0, loan.remaining_term_unit, periodsPerYear) /
      periodsPerYear
    if (years <= 0) return
    const amount = installmentAmountForLoan({ ...terms, remaining_term: years })
    if (amount !== undefined) loan.installment_amount = round2(amount)
  } else {
    const amount = loan.installment_amount ?? 0
    if (amount <= 0) return
    const years = termYearsForLoan({ ...terms, remaining_term: 0, installment_amount: amount })
    if (years === undefined) return
    const periods = Decimal.max(new Decimal(years).mul(periodsPerYear).round(), 1)
    loan.remaining_term = round2(periods.mul(unitsPerYear).div(periodsPerYear).toNumber())
  }
}
