import { addMessages, init } from 'svelte-i18n'

import { describe, expect, it } from 'vitest'

import { snapshotFinancialData } from '$lib/plan-base'
import { activeYearsOfItem } from '$lib/plan-item-years'
import { projectPlan } from '$lib/plan-projection'
import type { Portfolio, Profile, ProfileLiability, ProfileTangibleAsset } from '$lib/schemas'

import en from './locales/en.json'

addMessages('en', en)
init({ fallbackLocale: 'en', initialLocale: 'en' })

/** 12,000 with no interest, 100 a month for ten years. */
const loan: ProfileLiability = {
  id: 'l1',
  name: 'Family loan',
  outstanding_balance: 12_000,
  installment_frequency: 'monthly',
  annual_rate: 0,
  installment_amount: 100,
  remaining_term: 10,
}

const payOffIn = (year: number, month: number) => ({
  pay_off: 'at_specific_date' as const,
  pay_off_year: year,
  pay_off_month: month,
})

/** 2025 to 2028 of a plan with 50,000 of cash, no inflation and `edits` on top. */
function yearsOf(data: Partial<Profile>, edits: Partial<Portfolio> = {}) {
  const profile: Profile = {
    name: 'Test',
    email: 'test@example.com',
    cash_amount: 50_000,
    ...data,
  }
  const copy = snapshotFinancialData(profile)
  const plan = {
    id: 'plan-1',
    name: 'Test plan',
    start_date: '2025-01-01',
    end_date: '2028-01-01',
    inflation_rate: 0,
    ...copy,
    base: copy,
    ...edits,
  } as Portfolio
  return projectPlan(plan, profile).years
}

type Years = ReturnType<typeof yearsOf>
const installments = (years: Years) => years.map((y) => Math.round(y.totalInstallments))
const cashFlow = (years: Years) => years.map((y) => Math.round(y.cashFlow))
const paidOff = (years: Years) =>
  years.map((y) => y.loansPaidOffByItem.map((i) => [i.name, Math.round(i.value)]))

describe('a loan paid off', () => {
  it('is listed apart from installments and outside the cash flow', () => {
    const years = yearsOf(
      { liabilities: [loan] },
      { liabilities: [{ ...loan, ...payOffIn(2026, 6) }] },
    )
    // Eighteen installments leave 10,200.
    expect(installments(years)).toEqual([1200, 600, 0, 0])
    expect(paidOff(years)).toEqual([[], [['Family loan', 10_200]], [], []])
    expect(cashFlow(years)).toEqual([-1200, -600, 0, 0])
    expect(years.map((y) => y.cash)).toEqual([48_800, 38_000, 38_000, 38_000])
  })

  it('by the sale of its asset carries the asset id', () => {
    const { id: _id, name: _name, ...terms } = loan
    const flat: ProfileTangibleAsset = {
      id: 't1',
      name: 'Flat',
      value: 30_000,
      status: 'financed',
      ...terms,
    }
    const sale = { sale: 'at_specific_date' as const, sale_year: 2026, sale_month: 6 }
    const years = yearsOf({ tangible_assets: [flat] }, { tangible_assets: [{ ...flat, ...sale }] })
    expect(years[1].loansPaidOffByItem).toMatchObject([
      { name: 'Flat', value: 10_200, assetId: 't1' },
    ])
    expect(cashFlow(years)).toEqual([-1200, -600, 0, 0])
    expect(years[1].cash).toBe(68_000)
  })

  it('holds the balance an interest-only loan owes at the end of its term', () => {
    const years = yearsOf({
      liabilities: [
        { ...loan, repayment_type: 'interest_only', annual_rate: 12, remaining_term: 2 },
      ],
    })
    expect(installments(years)).toEqual([1440, 1440, 0, 0])
    expect(paidOff(years)).toEqual([[], [['Family loan', 12_000]], [], []])
  })

  it('holds all that a loan repaid at the end pays', () => {
    const years = yearsOf({
      liabilities: [{ ...loan, repayment_type: 'accruing', annual_rate: 12, remaining_term: 2 }],
    })
    // 12,000 x 1.01^24
    expect(installments(years)).toEqual([0, 0, 0, 0])
    expect(paidOff(years)).toEqual([[], [['Family loan', 15_237]], [], []])
  })

  it('leaves the last payment of a loan repaid in installments an installment', () => {
    // Eleven installments of 100 and a last one of 150.
    const years = yearsOf({
      liabilities: [{ ...loan, outstanding_balance: 1250, remaining_term: 1 }],
    })
    expect(installments(years)).toEqual([1250, 0, 0, 0])
    expect(paidOff(years)).toEqual([[], [], [], []])
  })

  it('lists what cash paid and not what the loan that repays it covered', () => {
    const repaying: ProfileLiability = {
      ...loan,
      id: 'l2',
      name: 'New loan',
      start: 'at_specific_date',
      start_year: 2026,
      start_month: 1,
      repays_ids: ['l1'],
    }
    // 10,700 is owed in January 2026, after that month's installment.
    const whole = yearsOf({ liabilities: [loan] }, { liabilities: [loan, repaying] })
    expect(paidOff(whole)).toEqual([[], [], [], []])
    const typed = { repays_principal: 'specific_amount' as const, outstanding_balance: 8000 }
    const part = yearsOf(
      { liabilities: [loan] },
      { liabilities: [loan, { ...repaying, ...typed }] },
    )
    expect(paidOff(part)).toEqual([[], [['Family loan', 2700]], [], []])
  })

  it('counts as a year the loan is active in', () => {
    const years = yearsOf(
      { liabilities: [loan] },
      { liabilities: [{ ...loan, ...payOffIn(2025, 1) }] },
    )
    expect([...activeYearsOfItem(years, 'l1')]).toEqual([2025])
  })
})

describe('a loan whose term ended before the loan that repays it starts', () => {
  it('is owed nothing then, with a part period at its end too', () => {
    // Yearly installments over 18 months: the rest falls due in July 2026.
    const yearly: ProfileLiability = {
      ...loan,
      outstanding_balance: 1000,
      installment_frequency: 'yearly',
      installment_amount: 200,
      remaining_term: 18,
      remaining_term_unit: 'months',
    }
    const repaying: ProfileLiability = {
      ...loan,
      id: 'l2',
      name: 'New loan',
      start: 'at_specific_date',
      start_year: 2027,
      start_month: 1,
      repays_ids: ['l1'],
    }
    const years = yearsOf({ liabilities: [yearly] }, { liabilities: [yearly, repaying] })
    expect(years.map((y) => y.liabilities)).toEqual([800, 0, 0, 0])
    expect(years.at(-1)?.cash).toBe(49_000)
  })
})
