import { describe, expect, it } from 'vitest'

import { getAnnualOutflowsTotal, getInvestableNetWorth } from '$lib/financial-totals'
import { snapshotFinancialData } from '$lib/plan-base'
import { loanRepayment, projectPlan } from '$lib/plan-projection'
import { DEFAULT_RUNWAY_SETTINGS, getRunwayYears } from '$lib/runway'
import {
  type Portfolio,
  type Profile,
  type ProfileLiability,
  type ProfileTangibleAsset,
  profileLiabilitySchema,
} from '$lib/schemas'

const flat: ProfileTangibleAsset = {
  id: 'flat',
  name: 'Flat',
  value: 100_000,
  status: 'fully_owned',
}
const cottage: ProfileTangibleAsset = { ...flat, id: 'cottage', name: 'Cottage', value: 50_000 }
const soldIn = (asset: ProfileTangibleAsset, year: number, month: number) => ({
  ...asset,
  sale: 'at_specific_date' as const,
  sale_year: year,
  sale_month: month,
})

/** 30,000 repaid at 250 a month over 10 years. */
const loan: ProfileLiability = {
  id: 'old',
  name: 'Loan',
  outstanding_balance: 30_000,
  installment_frequency: 'monthly',
  annual_rate: 0,
  installment_amount: 250,
  remaining_term: 10,
  secured_by: ['flat', 'cottage'],
}

const profileWith = (liability: ProfileLiability): Profile => ({
  name: 'Test',
  email: 'test@example.com',
  cash_amount: 10_000,
  tangible_assets: [flat, cottage],
  liabilities: [liability],
})

function planWith(edits: Partial<Portfolio>, profile = profileWith(loan)): Portfolio {
  const copy = snapshotFinancialData(profile)
  return {
    id: 'plan-1',
    name: 'Test plan',
    start_date: '2025-01-01',
    end_date: '2028-01-01',
    inflation_rate: 0,
    ...copy,
    base: copy,
    ...edits,
  } as Portfolio
}
function run(edits: Partial<Portfolio>, profile = profileWith(loan)) {
  const { years } = projectPlan(planWith(edits, profile), profile, { stopAtFirstError: false })
  const round = (key: 'cash' | 'liabilities' | 'investableNetWorth') =>
    years.map((y) => Math.round(y[key]))
  return {
    years,
    cash: round('cash'),
    owed: round('liabilities'),
    investable: round('investableNetWorth'),
  }
}

describe('a liability secured by assets, on the dashboard', () => {
  it('stays off the investable net worth, with its installments in the outflows', () => {
    expect(getInvestableNetWorth(profileWith(loan))).toBe(10_000)
    expect(getAnnualOutflowsTotal(profileWith(loan))).toBe(3000)
  })

  it('comes off the investable net worth when it is repaid at the end', () => {
    const accruing = { ...loan, repayment_type: 'accruing' as const, installment_amount: 0 }
    expect(getInvestableNetWorth(profileWith(accruing))).toBe(-20_000)
    expect(getAnnualOutflowsTotal(profileWith(accruing))).toBe(0)
    const financed: Profile = {
      ...profileWith(loan),
      liabilities: [],
      tangible_assets: [
        {
          ...flat,
          status: 'financed',
          outstanding_balance: 30_000,
          installment_frequency: 'monthly',
          annual_rate: 0,
          repayment_type: 'accruing',
          installment_amount: 0,
          remaining_term: 0,
        },
      ],
    }
    expect(getInvestableNetWorth(financed)).toBe(-20_000)
    expect(getAnnualOutflowsTotal(financed)).toBe(0)
  })

  it('keeps an interest-only loan in the outflows', () => {
    const interestOnly = {
      ...loan,
      annual_rate: 6,
      repayment_type: 'interest_only' as const,
      installment_amount: 0,
    }
    expect(getInvestableNetWorth(profileWith(interestOnly))).toBe(10_000)
    expect(getAnnualOutflowsTotal(profileWith(interestOnly))).toBe(1800)
  })

  it('is a standalone loan when the assets named are gone', () => {
    const gone = profileWith({ ...loan, secured_by: ['gone'] })
    expect(getInvestableNetWorth(gone)).toBe(-20_000)
    expect(getAnnualOutflowsTotal(gone)).toBe(0)
  })

  it('is settled in the runway by the sale of its last asset', () => {
    const living: Profile['expenses'] = [
      { id: 'e', name: 'Living', amount: 1000, schedule: 'recurring', frequency: 'monthly' },
    ]
    const years = (secured_by: string[] | undefined) =>
      getRunwayYears(
        {
          ...profileWith({
            ...loan,
            repayment_type: 'accruing',
            installment_amount: 0,
            remaining_term: 0,
            secured_by,
          }),
          cash_amount: 1000,
          expenses: living,
        },
        { ...DEFAULT_RUNWAY_SETTINGS, sell_tangible_assets: true },
      )
    // 151,000 at 1,000 a month, less the 30,000 owed.
    expect(years(['flat', 'cottage'])).toBeCloseTo(121 / 12, 6)
    expect(years(['cottage'])).toBeCloseTo(121 / 12, 6)
    expect(years(undefined)).toBeCloseTo(151 / 12, 6)
  })
})

describe('a liability secured by assets, in a projection', () => {
  it('runs on while one of its assets is left', () => {
    const r = run({ tangible_assets: [flat, soldIn(cottage, 2026, 6)] })
    expect(r.owed).toEqual([27_000, 24_000, 21_000, 18_000])
    expect(r.cash).toEqual([7000, 54_000, 51_000, 48_000])
    expect(r.investable).toEqual(r.cash)
  })

  it('comes off the investable net worth every year when it is repaid at the end', () => {
    const accruing = {
      ...loan,
      annual_rate: 12,
      repayment_type: 'accruing' as const,
      installment_amount: 0,
      remaining_term: 0,
    }
    const profile = profileWith(accruing)
    const expenses: Profile['expenses'] = [
      { id: 'e', name: 'Living', amount: 1000, schedule: 'recurring', frequency: 'yearly' },
    ]
    const r = run({}, { ...profile, cash_amount: 100_000, expenses })
    expect(r.investable).toEqual(r.cash.map((cash, i) => cash - r.owed[i]))
    // 99,000 of cash less the 33,805 owed, over 25,000.
    expect(r.years[0].fiPercent).toBeCloseTo(260.78, 2)
  })

  it('is settled by the sale of the last one', () => {
    const r = run({ tangible_assets: [soldIn(flat, 2027, 12), soldIn(cottage, 2026, 6)] })
    expect(r.owed).toEqual([27_000, 24_000, 0, 0])
    // 54,000 less 3,000 of installments, plus the 100,000 less the 21,000 owed.
    expect(r.cash).toEqual([7000, 54_000, 130_000, 130_000])
  })

  it('comes off the investable net worth when nothing secures it', () => {
    const { secured_by: _, ...standalone } = loan
    const r = run({}, profileWith(standalone))
    expect(r.investable[0]).toBe(7000 - 27_000)
  })

  it('counts its installments in the FI outflows', () => {
    // 7,000 over 3,000 a year at 4%.
    expect(run({}).years[0].fiPercent).toBeCloseTo((7000 * 4) / 3000, 6)
  })
})

describe('what secures a refinancing', () => {
  /** Repays the loan in January 2026, when 26,750 is owed. */
  const next: ProfileLiability = {
    ...loan,
    id: 'new',
    name: 'New loan',
    outstanding_balance: 0,
    remaining_term: 0,
    secured_by: undefined,
    start: 'at_specific_date',
    start_year: 2026,
    start_month: 1,
    repays_ids: ['old'],
    repays_keeps: 'installment',
  }
  const tangible_assets = [flat, soldIn(cottage, 2026, 6)]
  const refinanced = (secured_by: string[] | undefined) =>
    run({ tangible_assets, liabilities: [loan, { ...next, secured_by }] })

  it('is what secured the old loan', () => {
    const r = refinanced(undefined)
    expect(r.owed[1]).toBe(23_750)
    expect(r.investable[1]).toBe(53_750)
  })

  it('may be fewer assets: the sale of the one kept settles it', () => {
    const r = refinanced(['cottage'])
    // Six installments to June leave 25,250 to settle from the 50,000.
    expect(r.owed[1]).toBe(0)
    expect(r.cash[1]).toBe(30_000)
  })

  it('may be nothing at all', () => {
    const r = refinanced([])
    expect(r.owed[1]).toBe(23_750)
    expect(r.investable[1]).toBe(30_000)
  })

  it('is given to the dialog', () => {
    const profile = profileWith(loan)
    const secured = (secured_by: string[] | undefined) =>
      loanRepayment({ ...next, secured_by }, planWith({}, profile), profile)?.secured_by
    expect(secured(undefined)).toEqual(['flat', 'cottage'])
    expect(secured(['flat'])).toEqual(['flat'])
  })
})

it('secured_by is kept by the schema', () => {
  expect(profileLiabilitySchema.parse(loan).secured_by).toEqual(['flat', 'cottage'])
})
