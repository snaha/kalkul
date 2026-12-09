import { describe, expect, it } from 'vitest'

import {
  type LoanPairFields,
  editLoanPair,
  loanPairOutcome,
  openLoanPair,
  rederiveLoanPair,
  toggleLoanPair,
} from '$lib/loan-pair'

// A financed remainder: 345 000 bought with 70 000 down, at 4.5 % over 20
// years of monthly installments.
const loan: LoanPairFields = {
  outstanding_balance: 275_000,
  installment_frequency: 'monthly',
  annual_rate: 4.5,
  installment_amount: undefined,
  remaining_term: 20,
  remaining_term_unit: 'years',
}

describe('rederiveLoanPair', () => {
  it('derives the installment from the term', () => {
    const l = { ...loan }
    rederiveLoanPair(l, 'term')
    expect(l.installment_amount).toBe(1739.79)
  })

  it('reads and writes the term in months when that is the unit', () => {
    const l: LoanPairFields = { ...loan, remaining_term: 240, remaining_term_unit: 'months' }
    rederiveLoanPair(l, 'term')
    expect(l.installment_amount).toBe(1739.79)

    const back: LoanPairFields = { ...l, remaining_term: undefined }
    rederiveLoanPair(back, 'amount')
    expect(back.remaining_term).toBe(240)
  })

  it('derives the term from the installment', () => {
    const l: LoanPairFields = { ...loan, remaining_term: undefined, installment_amount: 1739.79 }
    rederiveLoanPair(l, 'amount')
    expect(l.remaining_term).toBe(20)
  })

  it('compounds the way the loan says it does', () => {
    const yearly: LoanPairFields = {
      ...loan,
      interest_type: 'compound',
      compounding_frequency: 'yearly',
    }
    rederiveLoanPair(yearly, 'term')
    expect(yearly.installment_amount).toBe(1726.42)
  })

  it('leaves both sides alone while the anchor cannot describe a loan', () => {
    const empty: LoanPairFields = { ...loan, remaining_term: undefined }
    rederiveLoanPair(empty, 'term')
    expect(empty.installment_amount).toBeUndefined()

    const tooSmall: LoanPairFields = { ...loan, remaining_term: 7, installment_amount: 100 }
    rederiveLoanPair(tooSmall, 'amount')
    expect(tooSmall.remaining_term).toBe(7)
  })
})

// A mortgage as its statement gives it. The four figures do not agree to the
// cent: 350 months would take 2,012.91, and 2,013.45 takes 349.81 months.
const mortgage: LoanPairFields = {
  outstanding_balance: 391_949,
  installment_frequency: 'monthly',
  annual_rate: 4.5,
  installment_amount: 2013.45,
  remaining_term: 350,
  remaining_term_unit: 'months',
}

describe('a loan being designed', () => {
  it('derives the installment from the term when it opens', () => {
    const state = openLoanPair(mortgage, 'designed')
    expect(state).toEqual({ mode: 'designed', linked: true, kept: 'term' })
  })

  it('follows the side typed last, and re-derives on any other edit', () => {
    const l = { ...mortgage }
    let state = openLoanPair(l, 'designed')

    l.remaining_term = 350
    state = editLoanPair(l, state, 'term')
    expect(l.installment_amount).toBe(2012.91)

    l.installment_amount = 2013.45
    state = editLoanPair(l, state, 'amount')
    expect(l.remaining_term).toBe(349.81)
    expect(state.kept).toBe('amount')

    l.annual_rate = 5
    editLoanPair(l, state)
    expect(l.installment_amount).toBe(2013.45)
    expect(l.remaining_term).toBe(400.81)
  })
})

describe('interest type', () => {
  // docs/product/loans.md, worked example 7.
  const installmentAt = (interest: Partial<LoanPairFields>) => {
    const loan = { ...mortgage, ...interest }
    rederiveLoanPair(loan, 'term')
    return loan.installment_amount
  }

  it('gives the same installment not set, simple, and compound at the installment cadence', () => {
    expect(installmentAt({})).toBe(2012.91)
    expect(installmentAt({ interest_type: 'simple' })).toBe(2012.91)
    expect(installmentAt({ interest_type: 'compound', compounding_frequency: 'monthly' })).toBe(
      2012.91,
    )
  })

  it('changes the installment for a cadence other than the installments', () => {
    expect(installmentAt({ interest_type: 'compound', compounding_frequency: 'daily' })).toBe(
      2014.8,
    )
    expect(installmentAt({ interest_type: 'compound', compounding_frequency: 'yearly' })).toBe(
      1992.1,
    )
  })
})

describe('a loan being recorded', () => {
  it('keeps both figures of a stored loan, whatever is edited', () => {
    const l = { ...mortgage }
    let state = openLoanPair(l, 'recorded')
    expect(state.linked).toBe(false)

    l.outstanding_balance = 391_000
    state = editLoanPair(l, state)
    l.annual_rate = 4.6
    state = editLoanPair(l, state)
    l.remaining_term = 349
    state = editLoanPair(l, state, 'term')
    expect(l.installment_amount).toBe(2013.45)

    l.installment_amount = 2020
    state = editLoanPair(l, state, 'amount')
    expect(l.remaining_term).toBe(349)
    expect(state.linked).toBe(false)
  })

  it('fills the other side of a new loan until that side is typed too', () => {
    const l: LoanPairFields = {
      ...mortgage,
      installment_amount: undefined,
      remaining_term: undefined,
    }
    let state = openLoanPair(l, 'recorded')
    expect(state.linked).toBe(true)

    // The term is typed digit by digit; the installment follows each one.
    l.remaining_term = 35
    state = editLoanPair(l, state, 'term')
    expect(l.installment_amount).toBe(11970.47)
    l.remaining_term = 350
    state = editLoanPair(l, state, 'term')
    expect(l.installment_amount).toBe(2012.91)

    // Typing the installment from the statement keeps the term as typed.
    l.installment_amount = 2013.45
    state = editLoanPair(l, state, 'amount')
    expect(l.remaining_term).toBe(350)
    expect(state.linked).toBe(false)

    l.annual_rate = 5
    editLoanPair(l, state)
    expect(l.installment_amount).toBe(2013.45)
    expect(l.remaining_term).toBe(350)
  })

  it('fills the term of a new loan when the installment is typed first', () => {
    const l: LoanPairFields = {
      ...mortgage,
      installment_amount: 2013.45,
      remaining_term: undefined,
    }
    const state = editLoanPair(
      l,
      openLoanPair({ ...l, installment_amount: undefined }, 'recorded'),
      'amount',
    )
    expect(l.remaining_term).toBe(349.81)
    expect(state).toEqual({ mode: 'recorded', linked: true, kept: 'amount' })
  })

  it('leaves a stored loan with one side empty as it is', () => {
    // An installment and no term is a loan with no scheduled end.
    const l: LoanPairFields = { ...mortgage, remaining_term: undefined }
    const state = openLoanPair(l, 'recorded')
    expect(state.linked).toBe(false)
    l.installment_amount = 2500
    editLoanPair(l, state, 'amount')
    expect(l.remaining_term).toBeUndefined()
  })

  it('recalculates on request the side that was not typed last', () => {
    const l = { ...mortgage }
    let state = openLoanPair(l, 'recorded')

    // Nothing typed yet: the term is kept and the installment recalculated.
    state = toggleLoanPair(l, state)
    expect(l.installment_amount).toBe(2012.91)
    expect(state).toEqual({ mode: 'recorded', linked: true, kept: 'term' })

    // It follows from then on, until it is switched off again.
    l.annual_rate = 5
    state = editLoanPair(l, state)
    expect(l.installment_amount).toBe(2130.15)
    state = toggleLoanPair(l, state)
    expect(state.linked).toBe(false)
    l.annual_rate = 4.5
    state = editLoanPair(l, state)
    expect(l.installment_amount).toBe(2130.15)

    // After the installment is typed, a request recalculates the term.
    l.installment_amount = 2013.45
    state = editLoanPair(l, state, 'amount')
    state = toggleLoanPair(l, state)
    expect(l.remaining_term).toBe(349.81)
    expect(state.kept).toBe('amount')
  })
})

describe('loanPairOutcome', () => {
  it('says nothing when the figures agree to within one installment', () => {
    expect(loanPairOutcome(mortgage)).toBeUndefined()
    expect(loanPairOutcome({ ...mortgage, installment_amount: 2012.91 })).toBeUndefined()
  })

  it('reports the last payment when the installments leave more than two of them', () => {
    // Interest only: 182,000 at 1.75% costs 265.42 a month and repays nothing.
    const land: LoanPairFields = {
      outstanding_balance: 182_000,
      installment_frequency: 'monthly',
      annual_rate: 1.75,
      installment_amount: 265.42,
      remaining_term: 51,
      remaining_term_unit: 'months',
    }
    expect(loanPairOutcome(land)).toEqual({ kind: 'final_payment', amount: 182265.24 })
    // No installment at all: the balance and its last month of interest.
    expect(loanPairOutcome({ ...land, installment_amount: undefined, annual_rate: 0 })).toEqual({
      kind: 'final_payment',
      amount: 182000,
    })
  })

  it('reports the last payment of a mortgage whose rate went up', () => {
    // docs/product/loans.md, worked example 2.
    expect(loanPairOutcome({ ...mortgage, annual_rate: 5 })).toEqual({
      kind: 'final_payment',
      amount: 94039.35,
    })
  })

  it('reports the installment that repays the loan before its term ends', () => {
    // 12,000 at 0% and 1,000 a month is repaid by the twelfth of 24.
    const loan: LoanPairFields = {
      outstanding_balance: 12_000,
      installment_frequency: 'monthly',
      annual_rate: 0,
      installment_amount: 1000,
      remaining_term: 2,
      remaining_term_unit: 'years',
    }
    expect(loanPairOutcome(loan)).toEqual({ kind: 'repaid_early', installment: 12, of: 24 })
    // One installment early is still early; the last one being smaller is not.
    expect(loanPairOutcome({ ...loan, remaining_term: 13, remaining_term_unit: 'months' })).toEqual(
      { kind: 'repaid_early', installment: 12, of: 13 },
    )
    expect(
      loanPairOutcome({ ...loan, installment_amount: 1090, remaining_term: 1 }),
    ).toBeUndefined()
  })

  it('says nothing for a loan it cannot schedule', () => {
    expect(loanPairOutcome({ ...mortgage, outstanding_balance: undefined })).toBeUndefined()
    expect(loanPairOutcome({ ...mortgage, remaining_term: undefined })).toBeUndefined()
  })
})
