import { addMessages, init } from 'svelte-i18n'

import { describe, expect, it } from 'vitest'

import {
  getAnnualDebtServiceTotal,
  getAnnualOutflowsTotal,
  getInvestableNetWorth,
} from '$lib/financial-totals'
import { loanOn, loanPaid } from '$lib/loan-balance'
import {
  type LoanPairFields,
  rederiveLoanPair,
  setRepaymentType,
  storedRepayment,
} from '$lib/loan-pair'
import { snapshotFinancialData } from '$lib/plan-base'
import { projectPlan } from '$lib/plan-projection'
import { DEFAULT_RUNWAY_SETTINGS, getRunwayYears } from '$lib/runway'
import {
  type Portfolio,
  type Profile,
  type ProfileLiability,
  type ProfileTangibleAsset,
  profileLiabilitySchema,
  profileTangibleAssetSchema,
  repairStoredData,
  storedDataSchema,
} from '$lib/schemas'
import { tangibleAssetComplete } from '$lib/tangible-asset-form'

import en from './locales/en.json'

addMessages('en', en)
init({ fallbackLocale: 'en', initialLocale: 'en' })

/** 100,000 at 6%: 500 of interest a month. */
const interestOnly: ProfileLiability = {
  id: 'l1',
  name: 'Family loan',
  outstanding_balance: 100_000,
  installment_frequency: 'monthly',
  annual_rate: 6,
  repayment_type: 'interest_only',
  installment_amount: 0,
  remaining_term: 3,
}

/** 10,000 at 12%: 1% of what is owed is added every month. */
const accruing: ProfileLiability = {
  ...interestOnly,
  outstanding_balance: 10_000,
  annual_rate: 12,
  repayment_type: 'accruing',
  remaining_term: 2,
}

const financed = ({ id: _id, name: _name, ...loan }: ProfileLiability): ProfileTangibleAsset => ({
  id: 't1',
  name: 'Flat',
  value: 250_000,
  status: 'financed',
  ...loan,
})

const profileWith = (data: Partial<Profile>): Profile => ({
  name: 'Test',
  email: 'test@example.com',
  cash_amount: 200_000,
  ...data,
})

/** The years 2025 to 2030 of a plan created from the profile, with no inflation. */
function yearsOf(data: Partial<Profile>) {
  const profile = profileWith(data)
  const copy = snapshotFinancialData(profile)
  const plan = {
    id: 'plan-1',
    name: 'Test plan',
    start_date: '2025-01-01',
    end_date: '2030-01-01',
    inflation_rate: 0,
    ...copy,
    base: copy,
  } as Portfolio
  return projectPlan(plan, profile, { stopAtFirstError: false }).years
}

const paid = (data: Partial<Profile>) => yearsOf(data).map((y) => Math.round(y.totalInstallments))
const paidOff = (data: Partial<Profile>) =>
  yearsOf(data).map((y) => y.loansPaidOffByItem.map((i) => Math.round(i.value)))
const owed = (data: Partial<Profile>) => yearsOf(data).map((y) => Math.round(y.liabilities))

describe('an interest-only loan in a projection', () => {
  it('pays its interest and the whole balance with the last installment', () => {
    expect(paid({ liabilities: [interestOnly] })).toEqual([6000, 6000, 6000, 0, 0, 0])
    expect(paidOff({ liabilities: [interestOnly] })).toEqual([[], [], [100_000], [], [], []])
    expect(owed({ liabilities: [interestOnly] })).toEqual([100_000, 100_000, 0, 0, 0, 0])
  })

  it('ignores a stored installment amount', () => {
    const liabilities = [{ ...interestOnly, installment_amount: 5000 }]
    expect(paid({ liabilities })).toEqual([6000, 6000, 6000, 0, 0, 0])
  })

  it('stays owed without a term', () => {
    const liabilities = [{ ...interestOnly, remaining_term: 0 }]
    expect(paid({ liabilities })).toEqual([6000, 6000, 6000, 6000, 6000, 6000])
    expect(owed({ liabilities }).at(-1)).toBe(100_000)
  })

  it('is settled by a pay-off', () => {
    const loan: ProfileLiability = {
      ...interestOnly,
      remaining_term: 0,
      pay_off: 'at_specific_date',
      pay_off_year: 2026,
      pay_off_month: 6,
    }
    // Seeded as an edit of the plan: financial data carries no pay-off.
    const profile = profileWith({ liabilities: [interestOnly] })
    const copy = snapshotFinancialData(profile)
    const plan = {
      id: 'plan-1',
      name: 'Test plan',
      start_date: '2025-01-01',
      end_date: '2030-01-01',
      inflation_rate: 0,
      ...copy,
      base: copy,
      liabilities: [loan],
    } as Portfolio
    const { years } = projectPlan(plan, profile, { stopAtFirstError: false })
    expect(years.map((y) => Math.round(y.totalInstallments))).toEqual([6000, 3000, 0, 0, 0, 0])
    expect(years[1].loansPaidOffByItem.map((i) => Math.round(i.value))).toEqual([100_000])
  })

  it('is paid the same way behind a financed asset', () => {
    expect(paid({ tangible_assets: [financed(interestOnly)] })).toEqual([6000, 6000, 6000, 0, 0, 0])
    expect(paidOff({ tangible_assets: [financed(interestOnly)] })[2]).toEqual([100_000])
  })
})

describe('an accruing loan in a projection', () => {
  it('pays nothing until its term ends, then everything', () => {
    // 10,000 x 1.01^12 = 11,268.25 and 10,000 x 1.01^24 = 12,697.35.
    expect(owed({ liabilities: [accruing] })).toEqual([11_268, 0, 0, 0, 0, 0])
    expect(paid({ liabilities: [accruing] })).toEqual([0, 0, 0, 0, 0, 0])
    expect(paidOff({ liabilities: [accruing] })).toEqual([[], [12_697], [], [], [], []])
  })

  it('grows for as long as the projection runs without a term', () => {
    const liabilities = [{ ...accruing, remaining_term: 0 }]
    expect(owed({ liabilities })).toEqual([11_268, 12_697, 14_308, 16_122, 18_167, 20_471])
    expect(paid({ liabilities })).toEqual([0, 0, 0, 0, 0, 0])
  })
})

describe('loans on the dashboard', () => {
  const dated = { balance_date: '2026-01-15', remaining_term: 24, remaining_term_unit: 'months' }

  it('keeps the balance of an interest-only loan and pays its interest from cash', () => {
    const loan = { ...interestOnly, ...dated } as ProfileLiability
    expect(loanOn(loan, '2026-06-20')).toMatchObject({
      outstanding_balance: 100_000,
      remaining_term: 19,
    })
    expect(loanPaid(loan, '2026-01-15', '2026-06-20').toNumber()).toBe(2500)
  })

  it('adds the interest to an accruing loan and takes nothing from cash', () => {
    const loan = { ...accruing, ...dated } as ProfileLiability
    // 10,000 x 1.01^5 = 10,510.10.
    expect(loanOn(loan, '2026-06-20').outstanding_balance).toBe(10_510)
    expect(loanPaid(loan, '2026-01-15', '2026-06-20').toNumber()).toBe(0)
    // The last installment pays 10,000 x 1.01^24.
    expect(loanPaid(loan, '2026-01-15', '2028-01-15').toNumber()).toBeCloseTo(12_697.35, 2)
  })

  it('counts the interest of an interest-only loan as its yearly installments', () => {
    expect(getAnnualDebtServiceTotal(profileWith({ liabilities: [interestOnly] }))).toBe(6000)
    expect(getAnnualDebtServiceTotal(profileWith({ liabilities: [accruing] }))).toBe(0)
    const secured = profileWith({ tangible_assets: [financed(interestOnly)] })
    expect(getAnnualDebtServiceTotal(secured)).toBe(6000)
    expect(getAnnualOutflowsTotal(secured)).toBe(6000)
  })

  it('takes both off the investable net worth when not secured by an asset', () => {
    const profile = profileWith({ liabilities: [interestOnly, { ...accruing, id: 'l2' }] })
    expect(getInvestableNetWorth(profile)).toBe(90_000)
  })
})

describe('loans in the runway', () => {
  const expenses = (amount: number): Profile['expenses'] => [
    { id: 'e', name: 'Living', amount, schedule: 'recurring', frequency: 'monthly' },
  ]

  it('draws the interest of an interest-only loan every month', () => {
    const profile = profileWith({
      cash_amount: 5000,
      liabilities: [{ ...interestOnly, remaining_term: 0 }],
      expenses: expenses(500),
    })
    expect(getRunwayYears(profile, DEFAULT_RUNWAY_SETTINGS)).toBeCloseTo(5 / 12, 6)
  })

  it('draws a yearly interest-only loan at a twelfth of its yearly interest', () => {
    const profile = profileWith({
      cash_amount: 5000,
      liabilities: [{ ...interestOnly, installment_frequency: 'yearly', remaining_term: 0 }],
      expenses: expenses(500),
    })
    expect(getRunwayYears(profile, DEFAULT_RUNWAY_SETTINGS)).toBeCloseTo(5 / 12, 6)
  })

  it('has nothing to pay on an accruing loan without a term', () => {
    const profile = profileWith({ liabilities: [{ ...accruing, remaining_term: 0 }] })
    expect(getRunwayYears(profile, DEFAULT_RUNWAY_SETTINGS)).toBeUndefined()
  })

  it('draws an accruing loan in one go when its term ends', () => {
    const profile = profileWith({
      cash_amount: 5000,
      liabilities: [
        {
          ...accruing,
          outstanding_balance: 1000,
          remaining_term: 2,
          remaining_term_unit: 'months',
        },
      ],
      expenses: expenses(1000),
    })
    // 1,000, then 1,000 and the 1,020.10 owed: 1,979.90 is left for the rest.
    expect(getRunwayYears(profile, DEFAULT_RUNWAY_SETTINGS)).toBeCloseTo(3.9799 / 12, 6)
  })
})

describe('the repayment type in a form', () => {
  const form = (): LoanPairFields => ({
    outstanding_balance: 12_000,
    installment_frequency: 'yearly',
    annual_rate: 0,
    installment_amount: 3000,
    remaining_term: 4,
    remaining_term_unit: 'years',
    repayment_type: 'amortizing',
  })

  it('has no installment to enter on the other two types', () => {
    const loan = form()
    setRepaymentType(loan, 'interest_only')
    expect(loan).toMatchObject({ installment_amount: undefined, installment_frequency: 'yearly' })
    rederiveLoanPair(loan, 'term')
    expect(loan.installment_amount).toBeUndefined()
  })

  it('makes an accruing loan monthly', () => {
    const loan = form()
    setRepaymentType(loan, 'accruing')
    expect(loan.installment_frequency).toBe('monthly')
  })

  it('calculates the installment from the term again when back on installments', () => {
    const loan = form()
    setRepaymentType(loan, 'interest_only')
    setRepaymentType(loan, 'amortizing')
    expect(loan.installment_amount).toBe(3000)
  })

  it('stores no type for installments and no installment for the others', () => {
    expect(storedRepayment(form())).toEqual({ repayment_type: undefined, installment_amount: 3000 })
    expect(storedRepayment({ ...form(), repayment_type: 'accruing' })).toEqual({
      repayment_type: 'accruing',
      installment_amount: 0,
    })
  })

  it('lets a financed asset without a term be saved', () => {
    const asset = {
      value: 250_000,
      status: 'financed' as const,
      outstanding_balance: 100_000,
      installment_amount: undefined,
      remaining_term: undefined,
    }
    expect(tangibleAssetComplete({ ...asset, repayment_type: 'interest_only' })).toBe(true)
    expect(tangibleAssetComplete({ ...asset, repayment_type: 'amortizing' })).toBe(false)
  })
})

describe('the repayment type in the schema', () => {
  it('is kept on both kinds of loan', () => {
    expect(profileLiabilitySchema.parse(accruing).repayment_type).toBe('accruing')
    expect(profileTangibleAssetSchema.parse(financed(interestOnly)).repayment_type).toBe(
      'interest_only',
    )
  })

  it('rejects an accruing loan that is not monthly', () => {
    const yearly = { ...accruing, installment_frequency: 'yearly' as const }
    for (const result of [
      profileLiabilitySchema.safeParse(yearly),
      profileTangibleAssetSchema.safeParse(financed(yearly)),
    ])
      expect(result.error?.issues.map((i) => i.path)).toEqual([['installment_frequency']])
  })
})

describe('the terms a loan repaid in installments needs', () => {
  const amortizing: ProfileLiability = {
    ...interestOnly,
    repayment_type: undefined,
    installment_amount: 500,
    remaining_term: 3,
  }
  const accepted = (loan: Partial<ProfileLiability>) => [
    profileLiabilitySchema.safeParse({ ...amortizing, ...loan }).success,
    profileTangibleAssetSchema.safeParse(financed({ ...amortizing, ...loan })).success,
  ]
  const neither = { installment_amount: 0, remaining_term: 0 }

  it('are an installment or a term', () => {
    expect(accepted({})).toEqual([true, true])
    expect(accepted({ installment_amount: 0 })).toEqual([true, true])
    expect(accepted({ remaining_term: 0 })).toEqual([true, true])
    expect(accepted(neither)).toEqual([false, false])
  })

  it('are reported on the installment', () => {
    const { error } = profileLiabilitySchema.safeParse({ ...amortizing, ...neither })
    expect(error?.issues.map((i) => [i.path, i.message])).toEqual([
      [['installment_amount'], 'Enter an installment or a term'],
    ])
  })

  it('are not asked for on the other types, or once nothing is owed', () => {
    expect(accepted({ ...neither, repayment_type: 'interest_only' })).toEqual([true, true])
    expect(accepted({ ...neither, repayment_type: 'accruing' })).toEqual([true, true])
    expect(accepted({ ...neither, outstanding_balance: 0 })).toEqual([true, true])
  })

  it('are asked for on a loan whose principal follows what it repays', () => {
    const repaying = { ...amortizing, outstanding_balance: 0, repays_ids: ['l2'] }
    expect(profileLiabilitySchema.safeParse(repaying).success).toBe(true)
    expect(profileLiabilitySchema.safeParse({ ...repaying, ...neither }).success).toBe(false)
  })

  it('are not asked for on an asset owned in full', () => {
    const asset = { ...financed({ ...amortizing, ...neither }), status: 'fully_owned' }
    expect(profileTangibleAssetSchema.safeParse(asset).success).toBe(true)
  })

  it('missing in stored data make the loan one repaid at the end', () => {
    const stored = { ...amortizing, ...neither, installment_frequency: 'yearly' as const }
    const data = () => ({ liabilities: [{ ...stored }], tangible_assets: [financed(stored)] })
    const profile = profileWith(data())
    const copy = snapshotFinancialData(profile)
    const plan = {
      id: 'plan-1',
      name: 'Test plan',
      start_date: '2025-01-01',
      end_date: '2030-01-01',
      inflation_rate: 0,
      ...copy,
      ...data(),
      base: { ...copy, ...data() },
    }
    const parsed = storedDataSchema.parse(
      repairStoredData({ lastUpdated: 1, profile, portfolios: [plan] }),
    )
    const atTheEnd = { repayment_type: 'accruing', installment_frequency: 'monthly' }
    for (const owner of [parsed.profile, parsed.portfolios[0], parsed.portfolios[0].base]) {
      expect(owner.liabilities?.[0]).toMatchObject(atTheEnd)
      expect(owner.tangible_assets?.[0]).toMatchObject(atTheEnd)
    }
  })
})
