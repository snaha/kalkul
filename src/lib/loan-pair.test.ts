import { describe, expect, it } from 'vitest'

import { type LoanPairAnchor, type LoanPairFields, rederiveLoanPair } from '$lib/loan-pair'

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

  it('reads a term rounded to two decimals as the whole installments it stands for', () => {
    const l: LoanPairFields = {
      ...loan,
      outstanding_balance: 1500,
      annual_rate: 0,
      remaining_term: 0.17,
    }
    rederiveLoanPair(l, 'term')
    expect(l.installment_amount).toBe(750)
    expect(l.remaining_term).toBe(0.17)
  })

  it('keeps a term that ends between two installments', () => {
    const l: LoanPairFields = {
      ...loan,
      outstanding_balance: 1500,
      annual_rate: 0,
      installment_frequency: 'yearly',
      remaining_term: 18,
      remaining_term_unit: 'months',
    }
    rederiveLoanPair(l, 'term')
    expect(l.installment_amount).toBe(1000)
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

// docs/product/loans.md, worked examples 1 to 7.
describe('loans.md form examples', () => {
  const mortgage: LoanPairFields = {
    outstanding_balance: 391_949,
    installment_frequency: 'monthly',
    annual_rate: 4.5,
    installment_amount: undefined,
    remaining_term: 350,
    remaining_term_unit: 'months',
  }
  const edited = (fields: Partial<LoanPairFields>, anchor: LoanPairAnchor) => {
    const l = { ...mortgage, ...fields }
    rederiveLoanPair(l, anchor)
    return [l.installment_amount, l.remaining_term]
  }

  it('1. derives a new mortgage from either side', () => {
    expect(edited({}, 'term')).toEqual([2012.91, 350])
    expect(edited({ installment_amount: 2013.45 }, 'amount')).toEqual([2013.45, 349.81])
  })

  it('2. keeps the term at a new rate when the form was reopened', () => {
    const stored = { installment_amount: 2013.45, remaining_term: 349.81 }
    expect(edited({ ...stored, annual_rate: 5 }, 'term')).toEqual([2130.66, 349.81])
  })

  it('3. keeps an installment typed on the same visit at a new rate', () => {
    const typed = { installment_amount: 2013.45, remaining_term: 349.81 }
    expect(edited({ ...typed, annual_rate: 5 }, 'amount')).toEqual([2013.45, 400.81])
    expect(edited({ ...typed, remaining_term: 400.81, annual_rate: 8 }, 'amount')).toEqual([
      2013.45, 400.81,
    ])
  })

  it('4. turns an interest-only installment into a very long term', () => {
    const land = { outstanding_balance: 182_000, annual_rate: 1.75, remaining_term: 51 }
    expect(edited({ ...land, installment_amount: 265.42 }, 'amount')).toEqual([265.42, 7743.99])
  })

  it('5. derives the term from an installment', () => {
    const loan = { outstanding_balance: 12_000, annual_rate: 0, installment_amount: 1000 }
    expect(edited({ ...loan, remaining_term: 2, remaining_term_unit: 'years' }, 'amount')).toEqual([
      1000, 1,
    ])
  })

  it.each([
    [{}, 2012.91],
    [{ interest_type: 'simple' }, 2012.91],
    [{ interest_type: 'compound', compounding_frequency: 'monthly' }, 2012.91],
    [{ interest_type: 'compound', compounding_frequency: 'daily' }, 2014.8],
    [{ interest_type: 'compound', compounding_frequency: 'yearly' }, 1992.1],
  ] as const)('7. derives the installment with interest %o', (interest, installment) => {
    expect(edited(interest, 'term')[0]).toBe(installment)
  })
})
