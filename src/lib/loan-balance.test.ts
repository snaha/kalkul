import { describe, expect, it } from 'vitest'

import { enterBalance, keepUntouchedLoans, loanOn, loanPaid } from './loan-balance'
import type { ProfileLiability } from './schemas'

const LOAN: ProfileLiability = {
  id: 'l1',
  name: 'Car loan',
  outstanding_balance: 12_000,
  installment_frequency: 'monthly',
  annual_rate: 0,
  installment_amount: 1_000,
  remaining_term: 12,
  remaining_term_unit: 'months',
  balance_date: '2026-01-15',
}

describe('loanOn', () => {
  it.each([
    ['2026-02-14', 12_000, 12, '2026-01-15'],
    ['2026-02-15', 11_000, 11, '2026-02-15'],
    ['2026-06-20', 7_000, 7, '2026-06-15'],
    ['2027-01-15', 0, 0, '2027-01-15'],
    ['2030-01-01', 0, 0, '2027-01-15'],
  ])('on %s owes %d', (date, balance, term, balanceDate) => {
    expect(loanOn(LOAN, date)).toMatchObject({
      outstanding_balance: balance,
      remaining_term: term,
      balance_date: balanceDate,
    })
  })

  it('pays a yearly installment on the anniversary', () => {
    const yearly: ProfileLiability = {
      ...LOAN,
      installment_frequency: 'yearly',
      remaining_term: 12,
      remaining_term_unit: 'years',
    }
    expect(loanOn(yearly, '2027-01-14').outstanding_balance).toBe(12_000)
    expect(loanOn(yearly, '2027-01-15').outstanding_balance).toBe(11_000)
  })

  it('pays a weekly installment every seven days', () => {
    const weekly: ProfileLiability = { ...LOAN, installment_frequency: 'weekly' }
    expect(loanOn(weekly, '2026-01-21').outstanding_balance).toBe(12_000)
    expect(loanOn(weekly, '2026-01-29').outstanding_balance).toBe(10_000)
  })

  it('owes the same however often it is brought forward', () => {
    let loan = LOAN
    for (const date of ['2026-02-04', '2026-02-24', '2026-03-16', '2026-04-05', '2026-05-15'])
      loan = loanOn(loan, date)
    expect(loan.outstanding_balance).toBe(8_000)
    expect(loan.remaining_term).toBe(8)
  })

  it('leaves the loan as it is before the date of its balance', () => {
    expect(loanOn(LOAN, '2025-12-01')).toBe(LOAN)
  })

  it('counts a loan without a date from the one given', () => {
    const undated: ProfileLiability = { ...LOAN, balance_date: undefined }
    expect(loanOn(undated, '2026-06-20', '2026-04-20').outstanding_balance).toBe(10_000)
    expect(loanOn(undated, '2026-06-20')).toBe(undated)
  })
})

describe('keepUntouchedLoans', () => {
  // The card shows the loan as of the last record.
  const shown = loanOn(LOAN, '2026-06-20')

  it('keeps the stored figures of a loan saved as it was shown', () => {
    const [saved] = keepUntouchedLoans([LOAN], [{ ...shown, name: 'Renamed' }], '2026-06-20')
    expect(saved).toEqual({ ...LOAN, name: 'Renamed' })
  })

  it('keeps the figures as shown once one of them is edited', () => {
    const [saved] = keepUntouchedLoans([LOAN], [{ ...shown, annual_rate: 5 }], '2026-06-20')
    expect(saved).toEqual({ ...shown, annual_rate: 5 })
  })
})

describe('enterBalance', () => {
  it('dates a typed balance today and takes the paid installments off the term', () => {
    const loan = { ...LOAN }
    enterBalance(loan, 7_500, '2026-06-20')
    expect(loan).toMatchObject({
      outstanding_balance: 7_500,
      remaining_term: 7,
      balance_date: '2026-06-20',
    })
    enterBalance(loan, 7_400, '2026-06-20')
    expect(loan).toMatchObject({ outstanding_balance: 7_400, remaining_term: 7 })
  })
})

describe('a yearly loan whose term is not a whole number of years', () => {
  // 1,000 at 12% simple, 120 a year: 10 of interest a month.
  const yearly: ProfileLiability = {
    ...LOAN,
    outstanding_balance: 1_000,
    installment_frequency: 'yearly',
    annual_rate: 12,
    interest_type: 'simple',
    installment_amount: 120,
    remaining_term: 18,
  }

  it.each([
    ['2027-01-14', 1_000, 18, '2026-01-15'],
    ['2027-01-15', 1_000, 6, '2027-01-15'],
    ['2027-07-14', 1_000, 6, '2027-01-15'],
    ['2027-07-15', 0, 0, '2027-07-15'],
  ])('on %s owes %d', (date, balance, term, balanceDate) => {
    expect(loanOn(yearly, date)).toMatchObject({
      outstanding_balance: balance,
      remaining_term: term,
      balance_date: balanceDate,
    })
  })

  it('pays the interest of the part year with the rest', () => {
    expect(loanPaid(yearly, '2026-01-15', '2027-01-15').toNumber()).toBe(120)
    expect(loanPaid(yearly, '2027-01-15', '2030-01-01').toNumber()).toBe(1_060)
  })

  it('settles one with less than half a year left', () => {
    const short: ProfileLiability = { ...yearly, annual_rate: 0, remaining_term: 3 }
    expect(loanOn(short, '2026-04-14').outstanding_balance).toBe(1_000)
    expect(loanOn(short, '2026-04-15').outstanding_balance).toBe(0)
  })

  it('keeps its part year when a balance is typed', () => {
    const loan = { ...yearly }
    enterBalance(loan, 900, '2026-03-01')
    expect(loan.remaining_term).toBe(18)
    enterBalance(loan, 900, '2027-04-01')
    expect(loan.remaining_term).toBe(6)
  })
})

describe('loanPaid', () => {
  it('counts the installments due after the first day, up to the second', () => {
    expect(loanPaid(LOAN, '2026-01-15', '2026-02-14').toNumber()).toBe(0)
    expect(loanPaid(LOAN, '2026-01-15', '2026-02-15').toNumber()).toBe(1_000)
    expect(loanPaid(LOAN, '2026-02-15', '2026-04-20').toNumber()).toBe(2_000)
  })

  it('is negative when the days run backwards', () => {
    expect(loanPaid(LOAN, '2026-02-15', '2026-02-14').toNumber()).toBe(-1_000)
  })

  it('includes the last payment, and nothing after it', () => {
    const balloon: ProfileLiability = { ...LOAN, installment_amount: 100, remaining_term: 3 }
    expect(loanPaid(balloon, '2026-01-15', '2030-01-01').toNumber()).toBe(12_000)
  })

  it('counts a loan without a date from the one given', () => {
    const undated: ProfileLiability = { ...LOAN, balance_date: undefined }
    expect(loanPaid(undated, '2026-04-20', '2026-06-20', '2026-04-20').toNumber()).toBe(2_000)
  })
})
