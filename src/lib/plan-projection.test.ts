import { describe, expect, it, vi } from 'vitest'

import { getFiPercent } from './financial-totals'
import { snapshotFinancialData } from './plan-base'
import {
  type YearlyProjection,
  installmentAmountForLoan,
  loanRepayment,
  openingHoldingIds,
  planLoanLinks,
  projectPlan,
  summarizeCashFlow,
  termYearsForLoan,
  transferBreakdown,
} from './plan-projection'
import { getRunwayYears } from './runway'
import type {
  Expense,
  Income,
  Portfolio,
  Profile,
  ProfileInvestment,
  ProfileLiability,
  ProfileTangibleAsset,
  Transfer,
} from './schemas'

/** What a test changes on a plan created from its profile. */
type PlanEdits = Partial<Portfolio>
type PlanFields = Pick<Portfolio, 'id' | 'name' | 'start_date' | 'end_date' | 'inflation_rate'>

function makePlan(overrides: PlanEdits = {}): PlanEdits & PlanFields {
  return {
    id: 'plan-1',
    name: 'Test plan',
    start_date: '2025-01-01',
    end_date: '2030-01-01',
    inflation_rate: 0,
    ...overrides,
  }
}

/**
 * The plan as created from `profile`, a copy of its financial data as items and
 * base, with `edits` on top: a list given there replaces the copied one.
 */
function planFrom(profile: Profile, edits: PlanEdits): Portfolio {
  const data = snapshotFinancialData(profile)
  return { ...makePlan(), ...data, base: data, ...edits } as Portfolio
}

/**
 * The years of the projection that carries on past an error (skipping what
 * cannot be covered), which is what most tests here read their balances off.
 */
function project(edits: PlanEdits, profile: Profile) {
  return projectPlan(planFrom(profile, edits), profile, { stopAtFirstError: false }).years
}

/** The projection as the app runs it: it stops at its first error. */
function stopping(edits: PlanEdits, profile: Profile) {
  return projectPlan(planFrom(profile, edits), profile)
}

/** Growth over `months` at a yearly rate in percent, compounded monthly. */
/** What cash paid on loans in a year: the installments and the loans paid off. */
const paidOnLoans = (year: YearlyProjection) =>
  year.loansPaidOffByItem.reduce((sum, i) => sum + i.value, year.totalInstallments)

const grown = (ratePercent: number, months: number) => (1 + ratePercent / 100) ** (months / 12)

/** A balance fed `perMonth` each month after that month's growth, over `months`. */
function contributions(perMonth: number, ratePercent: number, months: number): number {
  let balance = 0
  for (let k = 0; k < months; k++) balance = balance * grown(ratePercent, 1) + perMonth
  return balance
}

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    name: 'Test',
    email: 'test@example.com',
    ...overrides,
  }
}

describe('a projection stops at its first error', () => {
  // docs/product/projections.md, "The projection stops at its first error".
  const monthly = {
    schedule: 'recurring',
    frequency: 'monthly',
    start: 'immediately',
    end: 'never',
    change_over_time: 'none',
  } as const
  const etf: ProfileInvestment = { id: 'etf', name: 'ETF', balance: 3000, apy: 0 }
  const draw: Transfer = {
    id: 'draw',
    name: 'Drawdown',
    from_asset_id: 'etf',
    to_asset_id: 'cash',
    amount: 100,
    ...monthly,
  }

  it('runs to the end and reports no error when everything is covered', () => {
    const run = stopping(
      makePlan(),
      makeProfile({ investments: [{ ...etf, balance: 7200 }], transfers: [draw] }),
    )
    expect(run.error).toBeUndefined()
    expect(run.years.map((y) => y.year)).toEqual([2025, 2026, 2027, 2028, 2029, 2030])
    expect(run.years[5].cash).toBe(7200)
  })

  it('stops at a transfer its source cannot cover, and keeps the years before', () => {
    // 2,900 at 100 a month lasts 29 months: the 30th, June 2027, is not covered.
    const longer = stopping(
      makePlan(),
      makeProfile({ investments: [{ ...etf, balance: 2900 }], transfers: [draw] }),
    )
    expect(longer.error).toEqual({
      year: 2027,
      month: 6,
      sourceId: 'etf',
      sourceName: 'ETF',
      item: { id: 'draw', name: 'Drawdown' },
    })
    // The year of the error is not shown, nor any after it.
    expect(longer.years.map((y) => y.year)).toEqual([2025, 2026])
    expect(longer.years[1].cash).toBe(2400)
  })

  it('stops at the first error only', () => {
    const run = stopping(
      makePlan(),
      makeProfile({
        investments: [{ ...etf, balance: 150 }],
        transfers: [draw, { ...draw, id: 'later', name: 'Later', amount: 1000 }],
      }),
    )
    // In January 2025 the first transfer runs and the second cannot.
    expect(run.error).toMatchObject({ year: 2025, month: 1, item: { id: 'later' } })
    expect(run.years).toEqual([])
  })

  it('names cash and the first outflow it cannot pay: installments, property tax, then expenses in order', () => {
    const rent: Expense = { id: 'rent', name: 'Rent', amount: 400, ...monthly }
    const food: Expense = { id: 'food', name: 'Food', amount: 300, ...monthly }
    const loan: ProfileLiability = {
      id: 'loan',
      name: 'Loan',
      outstanding_balance: 12_000,
      installment_frequency: 'monthly',
      annual_rate: 0,
      installment_amount: 200,
      remaining_term: 5,
    }
    const errorWith = (cash: number, extra: Partial<Profile> = {}) =>
      stopping(makePlan(), makeProfile({ cash_amount: cash, expenses: [rent, food], ...extra }))
        .error
    // 1,100 pays January (700) and February's rent, and not its food.
    expect(errorWith(1100)).toEqual({
      year: 2025,
      month: 2,
      sourceId: 'cash',
      item: { id: 'food', name: 'Food' },
    })
    // Rent comes before food in the list, so 300 cannot pay it.
    expect(errorWith(300)?.item).toEqual({ id: 'rent', name: 'Rent' })
    // The installment is paid first: 100 cannot cover it.
    expect(errorWith(100, { liabilities: [loan] })?.item).toEqual({ id: 'loan', name: 'Loan' })
    // 500 pays the installment and not the rent after it.
    expect(errorWith(500, { liabilities: [loan] })?.item).toEqual({ id: 'rent', name: 'Rent' })
    // Property tax of 1,200 a year on a house comes after the installment.
    const house: ProfileTangibleAsset = {
      id: 'house',
      name: 'House',
      value: 100_000,
      status: 'fully_owned',
      property_tax: 1200,
    }
    expect(errorWith(250, { liabilities: [loan], tangible_assets: [house] })?.item).toEqual({
      id: 'house',
      name: 'House',
    })
  })

  it('stops at a purchase cash cannot fund, naming the asset', () => {
    const run = stopping(
      makePlan({
        investments: [
          {
            id: 'fund',
            name: 'Fund',
            balance: 5000,
            apy: 0,
            start: 'at_specific_date',
            start_year: 2026,
            start_month: 3,
          },
        ],
      }),
      makeProfile({ cash_amount: 1000 }),
    )
    expect(run.error).toEqual({
      year: 2026,
      month: 3,
      sourceId: 'cash',
      item: { id: 'fund', name: 'Fund' },
    })
    expect(run.years.map((y) => y.year)).toEqual([2025])
  })

  it('does not stop at a Max transfer out of an empty source: it moves nothing', () => {
    const run = stopping(
      makePlan(),
      makeProfile({
        investments: [{ ...etf, balance: 0 }],
        transfers: [{ ...draw, amount: 0, transfer_all: true }],
      }),
    )
    expect(run.error).toBeUndefined()
    expect(run.years).toHaveLength(6)
  })
})

describe('a projection stops at a loan it cannot pay', () => {
  // Everything a loan takes out of cash is an outflow the projection can stop
  // at: an installment, a planned pay-off and the last scheduled payment. The
  // year it stops in is not kept, so a debt is never reduced by money the plan
  // did not have.
  const loan: ProfileLiability = {
    id: 'loan',
    name: 'Loan',
    outstanding_balance: 1000,
    installment_frequency: 'monthly',
    annual_rate: 0,
    installment_amount: 0,
    remaining_term: 5,
  }
  const house: ProfileTangibleAsset = {
    id: 'house',
    name: 'House',
    value: 100_000,
    status: 'financed',
    outstanding_balance: 50_000,
    installment_frequency: 'monthly',
    annual_rate: 0,
    installment_amount: 500,
    remaining_term: 100,
    remaining_term_unit: 'months',
  }

  // 1,000 at 0%, repaid at 250 a year for four years.
  const yearlyLoan: ProfileLiability = {
    ...loan,
    installment_frequency: 'yearly',
    installment_amount: 250,
    remaining_term: 4,
  }

  it('stops at the first installment of a plan with no cash', () => {
    const run = stopping(makePlan(), makeProfile({ liabilities: [yearlyLoan] }))
    expect(run.error).toEqual({
      year: 2025,
      month: 12,
      sourceId: 'cash',
      item: { id: 'loan', name: 'Loan' },
    })
    expect(run.years).toEqual([])
  })

  it('stops at the first installment once the loan it borrowed has bought a car', () => {
    // The plan borrows 1,000 in January 2025 and spends it on a car in March.
    // The first installment is a year after the loan, in January 2026.
    const run = stopping(
      makePlan({
        liabilities: [
          { ...yearlyLoan, start: 'at_specific_date', start_year: 2025, start_month: 1 },
        ],
        tangible_assets: [
          {
            id: 'car',
            name: 'Car',
            value: 1000,
            status: 'fully_owned',
            purchase: 'at_specific_date',
            purchase_year: 2025,
            purchase_month: 3,
          },
        ],
      }),
      makeProfile(),
    )
    expect(run.error).toEqual({
      year: 2026,
      month: 1,
      sourceId: 'cash',
      item: { id: 'loan', name: 'Loan' },
    })
    expect(run.years.map((y) => y.liabilities)).toEqual([1000])
  })

  it('stops at an installment cash cannot cover, with the debt still owed', () => {
    // 600 pays December 2025 and 2026, and not 2027: the last year kept still
    // owes the 500 the plan could not go on paying.
    const run = stopping(makePlan(), makeProfile({ cash_amount: 600, liabilities: [yearlyLoan] }))
    expect(run.error).toEqual({
      year: 2027,
      month: 12,
      sourceId: 'cash',
      item: { id: 'loan', name: 'Loan' },
    })
    expect(run.years.map((y) => y.year)).toEqual([2025, 2026])
    expect(run.years.map((y) => y.cash)).toEqual([350, 100])
    expect(run.years.map((y) => y.liabilities)).toEqual([750, 500])
    expect(run.years.map((y) => y.netWorth)).toEqual([-400, -400])
  })

  it('stops at a planned pay-off cash cannot cover, with the debt still owed', () => {
    const run = stopping(
      makePlan({
        liabilities: [
          { ...loan, pay_off: 'at_specific_date', pay_off_year: 2026, pay_off_month: 12 },
        ],
      }),
      makeProfile({ cash_amount: 400, liabilities: [loan] }),
    )
    expect(run.error).toEqual({
      year: 2026,
      month: 12,
      sourceId: 'cash',
      item: { id: 'loan', name: 'Loan' },
    })
    expect(run.years.map((y) => y.year)).toEqual([2025])
    expect(run.years[0].cash).toBe(400)
    expect(run.years[0].liabilities).toBe(1000)
    expect(run.years[0].netWorth).toBe(-600)
  })

  it('stops at the last scheduled payment when it is more than cash holds', () => {
    // Nothing is paid for two years, so the whole 10,000 falls due in December 2026.
    const bullet = { ...loan, outstanding_balance: 10_000, remaining_term: 2 }
    const run = stopping(makePlan(), makeProfile({ cash_amount: 5000, liabilities: [bullet] }))
    expect(run.error).toEqual({
      year: 2026,
      month: 12,
      sourceId: 'cash',
      item: { id: 'loan', name: 'Loan' },
    })
    expect(run.years.map((y) => y.year)).toEqual([2025])
    expect(run.years[0].cash).toBe(5000)
    expect(run.years[0].liabilities).toBe(10_000)
    expect(run.years[0].netWorth).toBe(-5000)
  })

  it('names the asset when the loan behind it cannot be paid', () => {
    // 1,200 pays January and February at 500 a month, and not March.
    const run = stopping(makePlan(), makeProfile({ cash_amount: 1200, tangible_assets: [house] }))
    expect(run.error).toEqual({
      year: 2025,
      month: 3,
      sourceId: 'cash',
      item: { id: 'tangible-asset-financing-house', name: 'House', assetId: 'house' },
    })
    expect(run.years).toEqual([])
  })

  it('does not stop at a sale that settles the loan from its proceeds', () => {
    // No installments and no cash: the sale brings in 100,000 the month the
    // 50,000 still owed is settled.
    const interestFree = { ...house, installment_amount: 0, remaining_term: 120 }
    const run = stopping(
      makePlan({
        tangible_assets: [
          { ...interestFree, sale: 'at_specific_date', sale_year: 2026, sale_month: 6 },
        ],
      }),
      makeProfile({ tangible_assets: [interestFree] }),
    )
    expect(run.error).toBeUndefined()
    expect(run.years).toHaveLength(6)
    expect(run.years[1].cash).toBe(50_000)
    expect(run.years[1].liabilities).toBe(0)
    expect(run.years[1].tangibleAssets).toBe(0)
  })

  it('stops at a sale whose proceeds do not cover the loan it settles', () => {
    // The sale brings in 30,000 against the 50,000 still owed, with no cash.
    const underwater = { ...house, value: 30_000, installment_amount: 0, remaining_term: 120 }
    const run = stopping(
      makePlan({
        tangible_assets: [
          { ...underwater, sale: 'at_specific_date', sale_year: 2026, sale_month: 6 },
        ],
      }),
      makeProfile({ tangible_assets: [underwater] }),
    )
    expect(run.error).toEqual({
      year: 2026,
      month: 6,
      sourceId: 'cash',
      item: { id: 'tangible-asset-financing-house', name: 'House', assetId: 'house' },
    })
    expect(run.years.map((y) => y.year)).toEqual([2025])
    expect(run.years[0].cash).toBe(0)
    expect(run.years[0].liabilities).toBe(50_000)
    expect(run.years[0].tangibleAssets).toBe(30_000)
  })
})

describe('projectPlan', () => {
  it('returns one entry per year from start_date.year through end_date.year inclusive', () => {
    const result = project(makePlan(), makeProfile())
    expect(result.map((r) => r.year)).toEqual([2025, 2026, 2027, 2028, 2029, 2030])
  })

  it('returns all zeros for an empty profile', () => {
    const result = project(makePlan(), makeProfile())
    for (const entry of result) {
      expect(entry.cash).toBe(0)
      expect(entry.investments).toBe(0)
      expect(entry.tangibleAssets).toBe(0)
      expect(entry.liabilities).toBe(0)
      expect(entry.netWorth).toBe(0)
    }
  })

  it('puts profile.cash_amount into year-0 cash when no flows are present', () => {
    const result = project(makePlan(), makeProfile({ cash_amount: 1000 }))
    expect(result[0].cash).toBeCloseTo(1000, 6)
    expect(result[result.length - 1].cash).toBeCloseTo(1000, 6)
  })

  it('runs income and installments through cash from 0 when the profile has no cash amount', () => {
    // Cash always exists (#331): with no amount set the plan opens at 0, and
    // the mechanism itself still runs: income arrives, installments drain.
    const incomes: Income[] = [
      {
        id: 'inc1',
        name: 'Salary',
        amount: 1000,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 1000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 250,
        remaining_term: 4,
      },
    ]
    const result = project(makePlan(), makeProfile({ incomes, liabilities }))
    // 12 000 in, 250 out per year, from an opening balance of 0.
    expect(result[0].cash).toBe(11_750)
    expect(result[1].cash).toBe(23_500)
  })

  it('flags insufficient funds from an empty opening balance', () => {
    const expenses: Expense[] = [
      {
        id: 'exp1',
        name: 'Rent',
        amount: 100,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(makePlan(), makeProfile({ expenses }))
    expect(result[0].cash).toBe(0)
    expect(result[0].insufficientFundExpenseIds).toEqual(['exp1'])
  })

  it('pays a mortgage from cash with a financed tangible asset and no opening balance', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'House',
        value: 5_000_000,
        status: 'financed',
        outstanding_balance: 3_000_000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 300_000,
        remaining_term: 10,
      },
    ]
    const incomes: Income[] = [
      {
        id: 'inc1',
        name: 'Salary',
        amount: 500_000,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(makePlan(), makeProfile({ tangible_assets, incomes }))
    expect(result[0].cash).toBe(200_000)
    // Mortgage still amortizes; tangible asset gross unchanged.
    expect(result[0].tangibleAssets).toBe(5_000_000)
    expect(result[0].liabilities).toBeCloseTo(2_700_000, 6)
  })

  it('funds a transfer out of an empty opening balance once income lands', () => {
    const incomes: Income[] = [
      {
        id: 'inc1',
        name: 'Salary',
        amount: 12_000,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'ETF', balance: 0, apy: 0 }]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Invest',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 5_000,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(makePlan(), makeProfile({ incomes, investments, transfers }))
    expect(result[0].cash).toBe(7_000)
    expect(result[0].investments).toBe(5_000)
  })

  it('compounds investments at apy (stored as percent) month by month', () => {
    const investments: ProfileInvestment[] = [{ id: 'i1', name: 'Stocks', balance: 1000, apy: 10 }]
    const result = project(makePlan(), makeProfile({ investments }))
    // The plan starts in January: its first year grows twelve months too.
    expect(result[0].investments).toBeCloseTo(1100, 6)
    expect(result[1].investments).toBeCloseTo(1210, 6)
    expect(result[2].investments).toBeCloseTo(1331, 6)
    expect(result[5].investments).toBeCloseTo(1000 * Math.pow(1.1, 6), 4)
  })

  it('keeps real investment value flat when apy == inflation', () => {
    const investments: ProfileInvestment[] = [{ id: 'i1', name: 'Stocks', balance: 1000, apy: 5 }]
    const result = project(makePlan({ inflation_rate: 0.05 }), makeProfile({ investments }))
    for (const entry of result) {
      // Integer-year deflation makes this exact (no leap-year drift).
      expect(entry.investments).toBeCloseTo(1000, 6)
    }
  })

  it('treats remaining_term as years (multiplies by periods-per-year)', () => {
    // 1-year monthly loan: 12 periods of 100 each, no interest = pays off 1200.
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 1200,
        installment_frequency: 'monthly',
        annual_rate: 0,
        installment_amount: 100,
        remaining_term: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ liabilities }))
    expect(result[0].liabilities).toBeCloseTo(0, 6)
  })

  it('treats annual_rate as a percentage (e.g. 6 → 6 %)', () => {
    // Fixed-rate loan: 12 monthly installments at 6 % annual, balance ~ amortized exactly.
    // With principal P, monthly rate r=0.005, n=12, payment = P*r/(1-(1+r)^-n).
    const principal = 12000
    const monthlyRate = 0.005
    const n = 12
    const payment = (principal * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -n))
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: principal,
        installment_frequency: 'monthly',
        annual_rate: 6,
        installment_amount: payment,
        remaining_term: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ liabilities }))
    expect(result[0].liabilities).toBeCloseTo(0, 4)
  })

  it('amortizes a yearly-installment liability down to zero', () => {
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 1000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 250,
        remaining_term: 4,
      },
    ]
    const result = project(makePlan(), makeProfile({ liabilities }))
    expect(result[0].liabilities).toBeCloseTo(750, 6)
    expect(result[1].liabilities).toBeCloseTo(500, 6)
    expect(result[2].liabilities).toBeCloseTo(250, 6)
    expect(result[3].liabilities).toBeCloseTo(0, 6)
    expect(result[4].liabilities).toBeCloseTo(0, 6)
  })

  it('treats remaining_term in months as the same total installments as years', () => {
    // 18 months at a monthly cadence == 1.5 years * 12 periods/year = 18
    // installments, so it must amortize identically to remaining_term 1.5 years.
    const inMonths: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 1800,
        installment_frequency: 'monthly',
        annual_rate: 0,
        installment_amount: 300,
        remaining_term: 18,
        remaining_term_unit: 'months',
      },
    ]
    const inYears: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 1800,
        installment_frequency: 'monthly',
        annual_rate: 0,
        installment_amount: 300,
        remaining_term: 1.5,
      },
    ]
    const result = project(
      makePlan({ start_date: '2025-01-01', end_date: '2028-01-01' }),
      makeProfile({ liabilities: inMonths, cash_amount: 2000 }),
    )
    const resultYears = project(
      makePlan({ start_date: '2025-01-01', end_date: '2028-01-01' }),
      makeProfile({ liabilities: inYears, cash_amount: 2000 }),
    )
    // 18 monthly installments: 300 * 6 = 1800 clears by mid-2026; both paths
    // must agree on the liability balance and cash each year.
    expect(result[0].liabilities).toBeCloseTo(resultYears[0].liabilities, 6)
    expect(result[1].liabilities).toBeCloseTo(resultYears[1].liabilities, 6)
    expect(result[2].liabilities).toBeCloseTo(resultYears[2].liabilities, 6)
    expect(result[1].liabilities).toBeCloseTo(0, 6)
  })

  it('balloons a fractional final period so a months term with yearly installments clears', () => {
    // 18 months at a yearly cadence is 1.5 periods: one installment, then the
    // term ends in June 2026 and settles the 800 left.
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 1000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 200,
        remaining_term: 18,
        remaining_term_unit: 'months',
      },
    ]
    const result = project(
      makePlan({ start_date: '2025-01-01', end_date: '2030-01-01' }),
      makeProfile({ liabilities, cash_amount: 2000 }),
    )
    expect(result[0].liabilities).toBeCloseTo(800, 6)
    expect(result[1].liabilities).toBeCloseTo(0, 6)
    expect(result[2].liabilities).toBeCloseTo(0, 6)
    expect(result[1].cash).toBeCloseTo(2000 - 1000, 6)
  })

  it('reads a term rounded to two decimals as its whole installments', () => {
    // 0.17 years is two monthly installments: 400 in November, 600 in December.
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 1000,
        installment_frequency: 'monthly',
        annual_rate: 0,
        installment_amount: 400,
        remaining_term: 0.17,
      },
    ]
    const result = project(
      makePlan({ start_date: '2025-11-01', end_date: '2027-01-01' }),
      makeProfile({ liabilities, cash_amount: 2000 }),
    )
    expect(result[0].liabilities).toBe(0)
    expect(result[0].cash).toBe(1000)
  })

  it('clears an under-amortizing liability via a balloon on the final installment', () => {
    // Installment of 200 leaves 200 unpaid after 4 yearly installments at 0%
    // (1000 - 4*200 = 200). The final installment must balloon up to clear it.
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 1000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 200,
        remaining_term: 4,
      },
    ]
    const result = project(
      makePlan({ start_date: '2025-01-01', end_date: '2032-01-01' }),
      makeProfile({ liabilities, cash_amount: 2000 }),
    )
    expect(result[0].liabilities).toBeCloseTo(800, 6)
    expect(result[1].liabilities).toBeCloseTo(600, 6)
    expect(result[2].liabilities).toBeCloseTo(400, 6)
    // Year 3 is the final scheduled installment: balloon of 400 clears it.
    expect(result[3].liabilities).toBeCloseTo(0, 6)
    expect(result[4].liabilities).toBeCloseTo(0, 6)
    expect(result[7].liabilities).toBeCloseTo(0, 6)
    // Cash drained by 4*200 + balloon (no extra over the contractual schedule:
    // year 3 pays 400 instead of 200), so total paid = 200+200+200+400 = 1000.
    expect(result[3].cash).toBeCloseTo(2000 - 1000, 6)
  })

  it('subtracts liability payments from cash each year', () => {
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 1000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 250,
        remaining_term: 4,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 1000, liabilities }))
    expect(result[0].cash).toBeCloseTo(750, 6)
    expect(result[1].cash).toBeCloseTo(500, 6)
    expect(result[2].cash).toBeCloseTo(250, 6)
    expect(result[3].cash).toBeCloseTo(0, 6)
    expect(result[4].cash).toBeCloseTo(0, 6)
  })

  it('accumulates yearly net cash flow from incomes and expenses', () => {
    const incomes: Income[] = [
      {
        id: 'inc1',
        name: 'Salary',
        amount: 1000,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const expenses: Expense[] = [
      {
        id: 'exp1',
        name: 'Rent',
        amount: 500,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(makePlan(), makeProfile({ incomes, expenses }))
    // Net annual = (1000 - 500) * 12 = 6000
    expect(result[0].cash).toBeCloseTo(6000, 6)
    expect(result[1].cash).toBeCloseTo(12000, 6)
    expect(result[5].cash).toBeCloseTo(36000, 6)
  })

  it('projects income at its full net amount, with no tax withholding', () => {
    const incomes: Income[] = [
      {
        id: 'inc1',
        name: 'Salary',
        amount: 1000,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(makePlan(), makeProfile({ incomes }))
    expect(result[0].cash).toBeCloseTo(1000, 6)
    expect(result[1].cash).toBeCloseTo(2000, 6)
  })

  it('pays 300 every 3 months like 100 every month', () => {
    const salary = (amount: number, repeat_every?: number) =>
      project(
        makePlan(),
        makeProfile({
          incomes: [
            {
              id: 'inc1',
              name: 'Salary',
              amount,
              schedule: 'recurring',
              frequency: 'monthly',
              repeat_every,
            },
          ],
        }),
      )
    const quarterly = salary(300, 3)
    expect(quarterly[0].cash).toBeCloseTo(1200, 6)
    expect(quarterly[1].cash).toBeCloseTo(2400, 6)
    expect(quarterly[1].cash).toBeCloseTo(salary(100)[1].cash, 6)
    expect(quarterly[1].cash).not.toBeCloseTo(salary(300)[1].cash, 6)
  })

  it('pays 3,000 every 3 years as 1,000 a year', () => {
    const incomes: Income[] = [
      {
        id: 'inc1',
        name: 'Bonus',
        amount: 3000,
        schedule: 'recurring',
        frequency: 'yearly',
        repeat_every: 3,
      },
    ]
    const result = project(makePlan(), makeProfile({ incomes }))
    expect(result[0].cash).toBeCloseTo(1000, 6)
    expect(result[2].cash).toBeCloseTo(3000, 6)
  })

  it('moves 600 every 3 months as 2,400 a year', () => {
    const result = project(
      makePlan(),
      makeProfile({
        cash_amount: 10_000,
        investments: [{ id: 'i1', name: 'Fund', balance: 0, apy: 0 }],
        transfers: [
          {
            id: 't1',
            name: 'Save',
            from_asset_id: 'cash',
            to_asset_id: 'i1',
            amount: 600,
            schedule: 'recurring',
            frequency: 'monthly',
            repeat_every: 3,
            start: 'immediately',
            end: 'never',
            change_over_time: 'none',
          },
        ],
      }),
    )
    expect(result[0].investments).toBeCloseTo(2400, 6)
    expect(result[0].cash).toBeCloseTo(7600, 6)
  })

  it('grows real income with inflation when change_over_time = match_inflation', () => {
    const baseline = project(
      makePlan({ inflation_rate: 0 }),
      makeProfile({
        incomes: [
          {
            id: 'inc1',
            name: 'Salary',
            amount: 1000,
            schedule: 'recurring',
            frequency: 'yearly',
            start: 'immediately',
            end: 'never',
            change_over_time: 'none',
          },
        ],
      }),
    )
    const matched = project(
      makePlan({ inflation_rate: 0.05 }),
      makeProfile({
        incomes: [
          {
            id: 'inc1',
            name: 'Salary',
            amount: 1000,
            schedule: 'recurring',
            frequency: 'yearly',
            start: 'immediately',
            end: 'never',
            change_over_time: 'match_inflation',
          },
        ],
      }),
    )
    // First year: same real income.
    expect(matched[0].totalIncome).toBeCloseTo(baseline[0].totalIncome, 6)
    // Later years: accumulated cash erodes vs the inflation-free baseline,
    // so matched < baseline in real terms, but still grows.
    expect(matched[5].cash).toBeLessThan(baseline[5].cash)
    expect(matched[5].cash).toBeGreaterThan(matched[0].cash)
  })

  it('honors when_age_is start with birth_date', () => {
    const incomes: Income[] = [
      {
        id: 'inc1',
        name: 'Pension',
        amount: 1200,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'when_age_is',
        start_age: 65,
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const profile = makeProfile({ birth_date: '1965-06-01', incomes })
    const result = project(makePlan({ start_date: '2025-01-01', end_date: '2035-01-01' }), profile)
    // Born June 1965, so 65 is reached in June 2030: 7 of 12 months that year.
    const before = result.find((r) => r.year === 2029)
    const at = result.find((r) => r.year === 2030)
    const after = result.find((r) => r.year === 2031)
    expect(before?.cash).toBeCloseTo(0, 6)
    expect(at?.cash).toBeCloseTo(700, 6)
    expect(after?.cash).toBeCloseTo(1900, 6)
  })

  it('honors at_specific_date end on expenses', () => {
    const expenses: Expense[] = [
      {
        id: 'exp1',
        name: 'Daycare',
        amount: 1000,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'at_specific_date',
        end_year: 2027,
        end_month: 12,
        change_over_time: 'none',
      },
    ]
    const result = project(
      makePlan({ start_date: '2025-01-01', end_date: '2030-01-01' }),
      makeProfile({ cash_amount: 10000, expenses }),
    )
    // 2025, 2026, 2027 → -3 * 1000 = -3000; 2028+ stays flat
    const at2027 = result.find((r) => r.year === 2027)
    const at2028 = result.find((r) => r.year === 2028)
    const at2029 = result.find((r) => r.year === 2029)
    expect(at2027?.cash).toBeCloseTo(7000, 6)
    expect(at2028?.cash).toBeCloseTo(7000, 6)
    expect(at2029?.cash).toBeCloseTo(7000, 6)
  })

  it('prorates the start year by start_month for at_specific_date', () => {
    // Salary starts in June 2025: 7 months active (Jun..Dec) → 7/12 of annual.
    const incomes: Income[] = [
      {
        id: 'inc1',
        name: 'Salary',
        amount: 1200,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'at_specific_date',
        start_year: 2025,
        start_month: 6,
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(
      makePlan({ start_date: '2025-01-01', end_date: '2027-01-01' }),
      makeProfile({ incomes }),
    )
    expect(result[0].cash).toBeCloseTo(1200 * (7 / 12), 6)
    expect(result[1].cash).toBeCloseTo(1200 * (7 / 12) + 1200, 6)
    expect(result[2].cash).toBeCloseTo(1200 * (7 / 12) + 2 * 1200, 6)
  })

  it('prorates the end year by end_month for at_specific_date', () => {
    // Expense ends March 2027: 3 months active (Jan..Mar) in 2027.
    const expenses: Expense[] = [
      {
        id: 'exp1',
        name: 'Daycare',
        amount: 1200,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'at_specific_date',
        end_year: 2027,
        end_month: 3,
        change_over_time: 'none',
      },
    ]
    const result = project(
      makePlan({ start_date: '2025-01-01', end_date: '2029-01-01' }),
      makeProfile({ cash_amount: 10000, expenses }),
    )
    // 2025: -1200, 2026: -1200, 2027: -1200*3/12 = -300, 2028+: flat.
    expect(result[0].cash).toBeCloseTo(10000 - 1200, 6)
    expect(result[1].cash).toBeCloseTo(10000 - 2400, 6)
    expect(result[2].cash).toBeCloseTo(10000 - 2400 - 300, 6)
    expect(result[3].cash).toBeCloseTo(10000 - 2400 - 300, 6)
    expect(result[4].cash).toBeCloseTo(10000 - 2400 - 300, 6)
  })

  it('prorates a flow that starts and ends within the same year', () => {
    // Expense from April through September 2026: 6 months → 6/12 of annual.
    const expenses: Expense[] = [
      {
        id: 'exp1',
        name: 'Course',
        amount: 1200,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'at_specific_date',
        start_year: 2026,
        start_month: 4,
        end: 'at_specific_date',
        end_year: 2026,
        end_month: 9,
        change_over_time: 'none',
      },
    ]
    const result = project(
      makePlan({ start_date: '2025-01-01', end_date: '2028-01-01' }),
      makeProfile({ cash_amount: 10000, expenses }),
    )
    // Only 2026 has any expense activity; 6/12 * 1200 = 600.
    expect(result[0].cash).toBeCloseTo(10000, 6) // 2025
    expect(result[1].cash).toBeCloseTo(10000 - 600, 6) // 2026
    expect(result[2].cash).toBeCloseTo(10000 - 600, 6) // 2027
    expect(result[3].cash).toBeCloseTo(10000 - 600, 6) // 2028
  })

  it('treats start_month=1 / end_month=12 as full-year activity (no proration)', () => {
    const incomes: Income[] = [
      {
        id: 'inc1',
        name: 'Salary',
        amount: 1200,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'at_specific_date',
        start_year: 2025,
        start_month: 1,
        end: 'at_specific_date',
        end_year: 2026,
        end_month: 12,
        change_over_time: 'none',
      },
    ]
    const result = project(
      makePlan({ start_date: '2025-01-01', end_date: '2027-01-01' }),
      makeProfile({ incomes }),
    )
    expect(result[0].cash).toBeCloseTo(1200, 6) // 2025: full year
    expect(result[1].cash).toBeCloseTo(2400, 6) // 2026: full year
    expect(result[2].cash).toBeCloseTo(2400, 6) // 2027: ended
  })

  it('projects the lists the plan holds, not what financial data has', () => {
    const investments: ProfileInvestment[] = [
      { id: 'a', name: 'A', balance: 100, apy: 0 },
      { id: 'b', name: 'B', balance: 200, apy: 0 },
    ]
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'L1',
        outstanding_balance: 500,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 100,
        remaining_term: 5,
      },
      {
        id: 'l2',
        name: 'L2',
        outstanding_balance: 999,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 100,
        remaining_term: 5,
      },
    ]
    const plan = makePlan({ investments: [investments[0]], liabilities: [liabilities[0]] })
    const result = project(plan, makeProfile({ investments, liabilities }))
    expect(result[0].investments).toBeCloseTo(100, 6)
    expect(result[0].liabilities).toBeCloseTo(400, 6)
  })

  it('keeps tangible assets constant at the sum of included values', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      { id: 't1', name: 'House', value: 5_000_000, status: 'fully_owned' },
      { id: 't2', name: 'Car', value: 500_000, status: 'fully_owned' },
    ]
    const result = project(makePlan(), makeProfile({ tangible_assets }))
    for (const entry of result) {
      expect(entry.tangibleAssets).toBe(5_500_000)
    }
  })

  it('keeps tangible-asset real value constant under nonzero inflation', () => {
    // Locks in interpretation A: tangibles passively track inflation, so the
    // chart's real-terms value equals the user-entered amount in every year.
    const tangible_assets: ProfileTangibleAsset[] = [
      { id: 't1', name: 'House', value: 5_000_000, status: 'fully_owned' },
    ]
    const result = project(makePlan({ inflation_rate: 0.05 }), makeProfile({ tangible_assets }))
    for (const entry of result) {
      expect(entry.tangibleAssets).toBe(5_000_000)
    }
  })

  it('treats a financed tangible asset as a liability for net-worth purposes', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'House',
        value: 5_000_000,
        status: 'financed',
        outstanding_balance: 3_000_000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 300_000,
        remaining_term: 10,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 300_000, tangible_assets }))
    // Year 0: gross 5M asset, 300k installment paid → outstanding 2.7M, cash 0.
    expect(result[0].tangibleAssets).toBe(5_000_000)
    expect(result[0].liabilities).toBeCloseTo(2_700_000, 6)
    expect(result[0].cash).toBeCloseTo(0, 6)
    expect(result[0].netWorth).toBeCloseTo(5_000_000 - 2_700_000, 6)
  })

  it('honors remaining_term in months on a financed tangible asset', () => {
    // 36 monthly installments == 3 years of yearly installments at the same
    // 300_000/year total; the financing liability must pay off in both cases.
    const inMonths: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'House',
        value: 5_000_000,
        status: 'financed',
        outstanding_balance: 900_000,
        installment_frequency: 'monthly',
        annual_rate: 0,
        installment_amount: 25_000,
        remaining_term: 36,
        remaining_term_unit: 'months',
      },
    ]
    const result = project(
      makePlan({ start_date: '2025-01-01', end_date: '2028-01-01' }),
      makeProfile({ cash_amount: 2_000_000, tangible_assets: inMonths }),
    )
    // 36 * 25_000 = 900_000; at 25k/mo the balance clears within 2027.
    expect(result[0].liabilities).toBeCloseTo(600_000, 6)
    expect(result[1].liabilities).toBeCloseTo(300_000, 6)
    expect(result[2].liabilities).toBeCloseTo(0, 6)
  })

  it('amortizes a financed tangible asset year-by-year and draws payments from cash', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'House',
        value: 5_000_000,
        status: 'financed',
        outstanding_balance: 1_000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 250,
        remaining_term: 4,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 1000, tangible_assets }))
    expect(result[0].liabilities).toBeCloseTo(750, 6)
    expect(result[1].liabilities).toBeCloseTo(500, 6)
    expect(result[2].liabilities).toBeCloseTo(250, 6)
    expect(result[3].liabilities).toBeCloseTo(0, 6)
    expect(result[0].cash).toBeCloseTo(750, 6)
    expect(result[3].cash).toBeCloseTo(0, 6)
  })

  it('drops a financed tangible asset (and its mortgage) the plan does not hold', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'House',
        value: 5_000_000,
        status: 'financed',
        outstanding_balance: 3_000_000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 300_000,
        remaining_term: 10,
      },
    ]
    const plan = makePlan({ tangible_assets: [] })
    const result = project(plan, makeProfile({ tangible_assets }))
    expect(result[0].tangibleAssets).toBe(0)
    expect(result[0].liabilities).toBe(0)
  })

  it('does not synthesize a liability for a fully-owned tangible asset', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      { id: 't1', name: 'House', value: 5_000_000, status: 'fully_owned' },
    ]
    const result = project(makePlan(), makeProfile({ tangible_assets }))
    for (const entry of result) {
      expect(entry.liabilities).toBe(0)
      expect(entry.tangibleAssets).toBe(5_000_000)
    }
  })

  it('computes netWorth = cash + investments + tangibleAssets - liabilities', () => {
    const investments: ProfileInvestment[] = [{ id: 'i1', name: 'I', balance: 1000, apy: 0 }]
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'L',
        outstanding_balance: 200,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 50,
        remaining_term: 4,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 100, investments, liabilities }))
    for (const entry of result) {
      expect(entry.netWorth).toBeCloseTo(
        entry.cash + entry.investments + entry.tangibleAssets - entry.liabilities,
        6,
      )
    }
  })

  it('preserves netWorth = cash + investments + tangibleAssets - liabilities under nonzero inflation', () => {
    // Unit-consistency invariant: even when cash/investments/liabilities go
    // through the deflation pipeline and tangibles stay at their entered value,
    // netWorth must equal the simple sum of the displayed components.
    const investments: ProfileInvestment[] = [{ id: 'i1', name: 'I', balance: 1000, apy: 5 }]
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'L',
        outstanding_balance: 200,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 50,
        remaining_term: 4,
      },
    ]
    const tangible_assets: ProfileTangibleAsset[] = [
      { id: 't1', name: 'House', value: 5_000_000, status: 'fully_owned' },
    ]
    const result = project(
      makePlan({ inflation_rate: 0.05 }),
      makeProfile({ cash_amount: 100, investments, liabilities, tangible_assets }),
    )
    for (const entry of result) {
      expect(entry.netWorth).toBeCloseTo(
        entry.cash + entry.investments + entry.tangibleAssets - entry.liabilities,
        6,
      )
    }
  })

  it('annualizes a weekly income at 365.25/7 weeks per year (not 52)', () => {
    const incomes: Income[] = [
      {
        id: 'inc1',
        name: 'Stipend',
        amount: 100,
        schedule: 'recurring',
        frequency: 'weekly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(makePlan(), makeProfile({ incomes }))
    const expectedYearly = 100 * (365.25 / 7) // ≈ 5217.857…
    expect(result[0].cash).toBeCloseTo(expectedYearly, 6)
    expect(result[1].cash).toBeCloseTo(2 * expectedYearly, 6)
  })

  it('clamps decrease_yearly change_percentage at 100 % (no negative growth factor)', () => {
    // change_percentage > 100 with decrease_yearly used to make `1 - pct/100`
    // negative, which oscillates sign across integer year exponents.
    const expenses: Expense[] = [
      {
        id: 'exp1',
        name: 'Subscription',
        amount: 1200,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'decrease_yearly',
        change_percentage: 150,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 10000, expenses }))
    // Year 0: full annual (yearsSinceStart=0 → growthFactor=1) → 10000 - 1200 = 8800.
    expect(result[0].cash).toBeCloseTo(8800, 6)
    // From year 1 onward growthFactor is clamped at (1 - 1)^t = 0, so no further drain.
    for (let i = 1; i < result.length; i++) {
      expect(result[i].cash).toBeCloseTo(8800, 6)
    }
  })

  it('exposes per-item investment values that compound at apy and deflate by inflation', () => {
    const investments: ProfileInvestment[] = [
      { id: 'a', name: 'Stocks', balance: 1000, apy: 10 },
      { id: 'b', name: 'Bonds', balance: 500, apy: 0 },
    ]
    const result = project(makePlan(), makeProfile({ investments }))
    expect(result[0].investmentsByItem).toHaveLength(2)
    expect(result[0].investmentsByItem[0]).toMatchObject({ id: 'a', name: 'Stocks' })
    expect(result[0].investmentsByItem[0].value).toBeCloseTo(1100, 6)
    expect(result[2].investmentsByItem[0].value).toBeCloseTo(1331, 6)
    expect(result[2].investmentsByItem[1].value).toBeCloseTo(500, 6)
    // Aggregate matches the sum of per-item values.
    expect(result[2].investments).toBeCloseTo(
      result[2].investmentsByItem.reduce((s, i) => s + i.value, 0),
      6,
    )
  })

  it('exposes per-item tangible assets at their entered value', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      { id: 't1', name: 'House', value: 5_000_000, status: 'fully_owned' },
      { id: 't2', name: 'Car', value: 500_000, status: 'fully_owned' },
    ]
    const result = project(makePlan(), makeProfile({ tangible_assets }))
    expect(result[0].tangibleAssetsByItem).toEqual([
      { id: 't1', name: 'House', value: 5_000_000 },
      { id: 't2', name: 'Car', value: 500_000 },
    ])
  })

  it('exposes per-item liability outstanding balances that amortize year over year', () => {
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 1000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 250,
        remaining_term: 4,
      },
    ]
    const result = project(makePlan(), makeProfile({ liabilities }))
    expect(result[0].liabilitiesByItem).toEqual([{ id: 'l1', name: 'Loan', value: 750 }])
    expect(result[1].liabilitiesByItem[0].value).toBeCloseTo(500, 6)
    expect(result[3].liabilitiesByItem[0].value).toBeCloseTo(0, 6)
  })

  it('lists tangible-asset financings in liabilitiesByItem so the rows add up to the total', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'House',
        value: 5_000_000,
        status: 'financed',
        outstanding_balance: 3_000_000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 300_000,
        remaining_term: 10,
      },
    ]
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 1000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 250,
        remaining_term: 4,
      },
    ]
    const result = project(makePlan(), makeProfile({ tangible_assets, liabilities }))
    expect(result[0].liabilitiesByItem).toEqual([
      { id: 'l1', name: 'Loan', value: 750 },
      { id: 'tangible-asset-financing-t1', name: 'House', value: 2_700_000, assetId: 't1' },
    ])
    for (const year of result) {
      const sum = year.liabilitiesByItem.reduce((s, i) => s + i.value, 0)
      expect(sum).toBeCloseTo(year.liabilities, 6)
    }
    // A paid-off loan stays listed at 0: every liability is always shown.
    expect(result[5].liabilitiesByItem[0]).toEqual({ id: 'l1', name: 'Loan', value: 0 })
  })

  it('exposes totalIncome and totalExpenses per year in real terms', () => {
    const incomes: Income[] = [
      {
        id: 'inc1',
        name: 'Salary',
        amount: 1000,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const expenses: Expense[] = [
      {
        id: 'exp1',
        name: 'Rent',
        amount: 500,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(makePlan(), makeProfile({ incomes, expenses }))
    expect(result[0].totalIncome).toBeCloseTo(12000, 6)
    expect(result[0].totalExpenses).toBeCloseTo(6000, 6)
  })

  it('prorates totalIncome by start_month when the flow begins mid-year', () => {
    // Salary starts June 2025: 7 months active → 7/12 of annual.
    const incomes: Income[] = [
      {
        id: 'inc1',
        name: 'Salary',
        amount: 1200,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'at_specific_date',
        start_year: 2025,
        start_month: 6,
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(
      makePlan({ start_date: '2025-01-01', end_date: '2027-01-01' }),
      makeProfile({ incomes }),
    )
    expect(result[0].totalIncome).toBeCloseTo(1200 * (7 / 12), 6)
    expect(result[1].totalIncome).toBeCloseTo(1200, 6)
  })

  it('reflects the actual final-period draw (not full installment) in payoff-year cash', () => {
    // Loan: 1000 outstanding, monthly installment 100, 0 % interest.
    // Pays off in 10 months → final period draws exactly 100, but the year
    // total is 10 * 100 = 1000 (not 12 * 100 = 1200).
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 1000,
        installment_frequency: 'monthly',
        annual_rate: 0,
        installment_amount: 100,
        remaining_term: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 1500, liabilities }))
    expect(result[0].liabilities).toBeCloseTo(0, 6)
    // Cash drained by exactly 1000 (not 1200).
    expect(result[0].cash).toBeCloseTo(500, 6)
    // No further drain in subsequent years.
    expect(result[1].cash).toBeCloseTo(500, 6)
  })

  it('draws only the remaining balance when the final installment is partial', () => {
    // Loan: 950 outstanding, monthly installment 100, 0 % interest.
    // Nine full installments + a final partial 50 → the payoff year drains
    // exactly 950 from cash, not 10 × 100. Locks the Decimal.min(installment,
    // grossDue) behavior of the final period.
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 950,
        installment_frequency: 'monthly',
        annual_rate: 0,
        installment_amount: 100,
        remaining_term: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 1500, liabilities }))
    expect(result[0].liabilities).toBeCloseTo(0, 6)
    // Cash drained by exactly 950 (partial final installment, not 1000).
    expect(result[0].cash).toBeCloseTo(550, 6)
    // No further drain in subsequent years.
    expect(result[1].cash).toBeCloseTo(550, 6)
  })

  it('never lets cash go below zero when expenses exceed income + starting balance', () => {
    const expenses: Expense[] = [
      {
        id: 'exp1',
        name: 'Big spend',
        amount: 1000,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 2500, expenses }))
    // 2500 - 1000 = 1500
    expect(result[0].cash).toBeCloseTo(1500, 6)
    // 1500 - 1000 = 500
    expect(result[1].cash).toBeCloseTo(500, 6)
    // would be -500; clamped to 0
    expect(result[2].cash).toBeCloseTo(0, 6)
    expect(result[3].cash).toBeCloseTo(0, 6)
    expect(result[4].cash).toBeCloseTo(0, 6)
  })

  // --- Transfers ---

  it('applies a one-time transfer cash -> investment in the chosen year', () => {
    const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'Stocks', balance: 0, apy: 0 }]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Buy stocks',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 1000,
        schedule: 'one_time',
        transaction_year: 2027,
        transaction_month: 6,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 5000, investments, transfers }))
    // 2025, 2026 — no change
    expect(result[0].cash).toBeCloseTo(5000, 6)
    expect(result[0].investments).toBeCloseTo(0, 6)
    expect(result[1].cash).toBeCloseTo(5000, 6)
    expect(result[1].investments).toBeCloseTo(0, 6)
    // 2027 — transfer happens
    expect(result[2].cash).toBeCloseTo(4000, 6)
    expect(result[2].investments).toBeCloseTo(1000, 6)
    // 2028+ — balances persist
    expect(result[3].cash).toBeCloseTo(4000, 6)
    expect(result[3].investments).toBeCloseTo(1000, 6)
  })

  it('lets future compounding work off the post-transfer investment balance', () => {
    const investments: ProfileInvestment[] = [
      { id: 'inv1', name: 'Stocks', balance: 1000, apy: 10 },
    ]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Sell half',
        from_asset_id: 'inv1',
        to_asset_id: 'cash',
        amount: 500,
        schedule: 'one_time',
        transaction_year: 2025, // year 0
        transaction_month: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 0, investments, transfers }))
    // January: 1000 grows a month, 500 leaves, and the rest grows eleven more.
    const afterYear0 = (1000 * grown(10, 1) - 500) * grown(10, 11)
    expect(result[0].investments).toBeCloseTo(afterYear0, 6)
    expect(result[0].cash).toBeCloseTo(500, 6)
    // Later years compound what is left.
    expect(result[1].investments).toBeCloseTo(afterYear0 * 1.1, 6)
    expect(result[2].investments).toBeCloseTo(afterYear0 * 1.21, 6)
  })

  it('honors a recurring monthly transfer cash -> investment', () => {
    const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'Stocks', balance: 0, apy: 0 }]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'DCA',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 100,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 100_000, investments, transfers }),
    )
    // 100/mo * 12 = 1200/year
    expect(result[0].investments).toBeCloseTo(1200, 6)
    expect(result[0].cash).toBeCloseTo(100_000 - 1200, 6)
    expect(result[1].investments).toBeCloseTo(2400, 6)
    expect(result[5].investments).toBeCloseTo(7200, 6) // 6 years inclusive
  })

  it('delays a recurring transfer until its at_specific_date start year', () => {
    const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'Stocks', balance: 0, apy: 0 }]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Future DCA',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 100,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'at_specific_date',
        start_year: 2028,
        start_month: 1,
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 100_000, investments, transfers }),
    )
    // Plan runs 2025-2030; transfer starts 2028, so nothing before then.
    expect(result[0].investments).toBeCloseTo(0, 6) // 2025
    expect(result[1].investments).toBeCloseTo(0, 6) // 2026
    expect(result[2].investments).toBeCloseTo(0, 6) // 2027
    expect(result[3].investments).toBeCloseTo(1200, 6) // 2028
    expect(result[4].investments).toBeCloseTo(2400, 6) // 2029
  })

  it('delays a recurring transfer until the when_age_is start year (birth date set)', () => {
    const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'Stocks', balance: 0, apy: 0 }]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Age DCA',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 100,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'when_age_is',
        start_age: 48, // born 1980 → starts 2028
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 100_000, investments, birth_date: '1980-01-01', transfers }),
    )
    expect(result[0].investments).toBeCloseTo(0, 6) // 2025
    expect(result[2].investments).toBeCloseTo(0, 6) // 2027
    expect(result[3].investments).toBeCloseTo(1200, 6) // 2028
  })

  it('falls back to plan start for when_age_is when no birth date is set', () => {
    // Documents the silent fallback that the dialogs now prevent by disabling
    // the "when age is" option when the profile has no birth date.
    const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'Stocks', balance: 0, apy: 0 }]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Age DCA',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 100,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'when_age_is',
        start_age: 48,
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 100_000, investments, transfers }), // no birth_date
    )
    expect(result[0].investments).toBeCloseTo(1200, 6) // fires from year 1
  })

  it('compounds recurring contributions at apy from the month after they arrive', () => {
    // 1000 / year into an account at 10% APY, paid a twelfth each month from
    // plan start; each month's deposit grows from the next month on.
    const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'Stocks', balance: 0, apy: 10 }]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Yearly contribution',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 1000,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 100_000, investments, transfers }),
    )
    expect(result[0].investments).toBeCloseTo(contributions(1000 / 12, 10, 12), 6)
    expect(result[1].investments).toBeCloseTo(contributions(1000 / 12, 10, 24), 6)
    expect(result[2].investments).toBeCloseTo(contributions(1000 / 12, 10, 36), 6)
  })

  it('reduces a tangible-asset value when transferred out', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      { id: 'house', name: 'House', value: 5_000_000, status: 'fully_owned' },
    ]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Partial sale',
        from_asset_id: 'house',
        to_asset_id: 'cash',
        amount: 1_000_000,
        schedule: 'one_time',
        transaction_year: 2026,
        transaction_month: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 0, tangible_assets, transfers }))
    // Year 0: untouched
    expect(result[0].tangibleAssets).toBeCloseTo(5_000_000, 6)
    expect(result[0].cash).toBeCloseTo(0, 6)
    // Year 1 (2026): tangible drops, cash rises
    expect(result[1].tangibleAssets).toBeCloseTo(4_000_000, 6)
    expect(result[1].cash).toBeCloseTo(1_000_000, 6)
  })

  it('skips a transfer entirely when the source has insufficient funds', () => {
    const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'Stocks', balance: 100, apy: 0 }]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Sell more than I have',
        from_asset_id: 'inv1',
        to_asset_id: 'cash',
        amount: 500,
        schedule: 'one_time',
        transaction_year: 2025,
        transaction_month: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 0, investments, transfers }))
    // Source untouched, destination not credited.
    expect(result[0].investments).toBeCloseTo(100, 6)
    expect(result[0].cash).toBeCloseTo(0, 6)
    // Sidebar warning surfaced for the failed transfer.
    expect(result[0].insufficientFundTransferIds).toEqual(['t1'])
  })

  it('drains the source on a one-time transfer_all (ignores amount)', () => {
    const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'Stocks', balance: 0, apy: 0 }]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Sweep to investment',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 0,
        transfer_all: true,
        schedule: 'one_time',
        transaction_year: 2026,
        transaction_month: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 7500, investments, transfers }))
    // 2025 (year 0): untouched
    expect(result[0].cash).toBeCloseTo(7500, 6)
    expect(result[0].investments).toBeCloseTo(0, 6)
    // 2026: sweep entire cash balance
    expect(result[1].cash).toBeCloseTo(0, 6)
    expect(result[1].investments).toBeCloseTo(7500, 6)
  })

  it('skips a transfer_all when the source is empty', () => {
    const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'Stocks', balance: 0, apy: 0 }]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Try to sweep nothing',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 0,
        transfer_all: true,
        schedule: 'one_time',
        transaction_year: 2025,
        transaction_month: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 0, investments, transfers }))
    expect(result[0].cash).toBeCloseTo(0, 6)
    expect(result[0].investments).toBeCloseTo(0, 6)
    // Sweeping an empty source moves nothing; it is not an error.
    expect(result[0].insufficientFundTransferIds).toEqual([])
  })

  it('sweeps each year for recurring transfer_all', () => {
    // Income deposits 1000/yr into cash; the sweep moves it to investments.
    const incomes: Income[] = [
      {
        id: 'inc1',
        name: 'Salary',
        amount: 1000,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'Stocks', balance: 0, apy: 0 }]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Sweep monthly',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 0,
        transfer_all: true,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 0, incomes, investments, transfers }),
    )
    // Each year: 1000 lands in cash, sweep drains it. Investments accumulate.
    expect(result[0].cash).toBeCloseTo(0, 6)
    expect(result[0].investments).toBeCloseTo(1000, 6)
    expect(result[2].cash).toBeCloseTo(0, 6)
    expect(result[2].investments).toBeCloseTo(3000, 6)
  })

  it('processes transfers in order; later ones fail when an earlier one drained the source', () => {
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'First',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 600,
        schedule: 'one_time',
        transaction_year: 2025,
        transaction_month: 1,
      },
      {
        id: 't2',
        name: 'Second (insufficient)',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 600,
        schedule: 'one_time',
        transaction_year: 2025,
        transaction_month: 1,
      },
    ]
    const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'Stocks', balance: 0, apy: 0 }]
    const result = project(makePlan(), makeProfile({ cash_amount: 1000, investments, transfers }))
    // Only the first transfer applies: cash 1000 -> 400, inv 0 -> 600.
    expect(result[0].cash).toBeCloseTo(400, 6)
    expect(result[0].investments).toBeCloseTo(600, 6)
  })

  it('ignores transfers the plan does not hold', () => {
    const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'Stocks', balance: 0, apy: 0 }]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Included',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 100,
        schedule: 'one_time',
        transaction_year: 2025,
        transaction_month: 1,
      },
      {
        id: 't2',
        name: 'Excluded',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 200,
        schedule: 'one_time',
        transaction_year: 2025,
        transaction_month: 1,
      },
    ]
    const result = project(
      makePlan({ transfers: [transfers[0]] }),
      makeProfile({ cash_amount: 1000, investments, transfers }),
    )
    // Only t1 applies: 100 from cash to inv1; the plan does not hold t2.
    expect(result[0].cash).toBeCloseTo(900, 6)
    expect(result[0].investments).toBeCloseTo(100, 6)
  })

  it('ignores transfers whose endpoints are excluded from the plan', () => {
    const investments: ProfileInvestment[] = [
      { id: 'inv1', name: 'Included', balance: 1000, apy: 0 },
      { id: 'inv2', name: 'Excluded', balance: 1000, apy: 0 },
    ]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Move',
        from_asset_id: 'inv2', // excluded below
        to_asset_id: 'inv1',
        amount: 500,
        schedule: 'one_time',
        transaction_year: 2025,
        transaction_month: 1,
      },
    ]
    const result = project(
      makePlan({ investments: [investments[0]] }),
      makeProfile({ investments, transfers }),
    )
    // inv1 unchanged (transfer ignored)
    expect(result[0].investments).toBeCloseTo(1000, 6)
  })

  // --- Inflation-adjusted toggle ---

  it('grows an inflation-adjusted income at the plan inflation rate (toggle)', () => {
    const incomes: Income[] = [
      {
        id: 'inc1',
        name: 'Salary',
        amount: 1000,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
        inflation_adjusted: true,
      },
    ]
    const result = project(makePlan({ inflation_rate: 0.05 }), makeProfile({ incomes }))
    // Real income per year stays flat at 1000 (toggle cancels inflation in
    // real terms). Cumulative cash compounds and the deflation lags, so we
    // assert the cleaner totalIncome invariant rather than cash sums.
    for (const entry of result) {
      expect(entry.totalIncome).toBeCloseTo(1000, 4)
    }
  })

  it('treats legacy change_over_time=match_inflation as inflation_adjusted (no double counting)', () => {
    // Old data shape stays correct: same behaviour as setting the toggle.
    const legacy: Income[] = [
      {
        id: 'a',
        name: 'A',
        amount: 1000,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'match_inflation',
      },
    ]
    const toggled: Income[] = [
      {
        id: 'b',
        name: 'B',
        amount: 1000,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
        inflation_adjusted: true,
      },
    ]
    const a = project(makePlan({ inflation_rate: 0.05 }), makeProfile({ incomes: legacy }))
    const b = project(makePlan({ inflation_rate: 0.05 }), makeProfile({ incomes: toggled }))
    for (let i = 0; i < a.length; i++) {
      expect(a[i].cash).toBeCloseTo(b[i].cash, 6)
    }
  })

  it('compounds inflation toggle with change_over_time=increase_yearly', () => {
    // Salary that grows 2% real on top of inflation.
    const incomes: Income[] = [
      {
        id: 'inc1',
        name: 'Salary',
        amount: 1000,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        inflation_adjusted: true,
        change_over_time: 'increase_yearly',
        change_percentage: 2,
      },
    ]
    const result = project(makePlan({ inflation_rate: 0.05 }), makeProfile({ incomes }))
    // Real income each year = base * (1+real_raise)^years (inflation cancels).
    // Year 0: 1000, Year 1: 1020, Year 2: 1040.4, ...
    expect(result[0].totalIncome).toBeCloseTo(1000, 4)
    expect(result[1].totalIncome).toBeCloseTo(1020, 4)
    expect(result[2].totalIncome).toBeCloseTo(1020 * 1.02, 4)
  })

  it('scales a one-time transfer forward to the transaction year when inflation_adjusted=true', () => {
    const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'Stocks', balance: 0, apy: 0 }]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Future purchase',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 1000,
        inflation_adjusted: true,
        schedule: 'one_time',
        transaction_year: 2028, // plan starts 2025 → 3 years forward
        transaction_month: 1,
      },
    ]
    const result = project(
      makePlan({ inflation_rate: 0.05 }),
      makeProfile({ cash_amount: 10_000, investments, transfers }),
    )
    // Nominal transfer in January 2028 = 1000 * 1.05^3, worth 1000 then. It
    // sits in a fund without growth, so by the end of 2028 (four years of
    // inflation) it is worth a year's inflation less.
    expect(result[3].investments).toBeCloseTo(1000 / 1.05, 4)
  })

  it('leaves a one-time transfer unscaled when inflation_adjusted is omitted', () => {
    // Confirms default behaviour is unchanged for existing data.
    const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'Stocks', balance: 0, apy: 0 }]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Future purchase',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 1000,
        schedule: 'one_time',
        transaction_year: 2028,
        transaction_month: 1,
      },
    ]
    const result = project(
      makePlan({ inflation_rate: 0.05 }),
      makeProfile({ cash_amount: 10_000, investments, transfers }),
    )
    // Without the toggle the nominal 1000 stays at 1000; in real terms at the
    // end of 2028, four years of 5% inflation in, that's 1000 / 1.05^4.
    expect(result[3].investments).toBeCloseTo(1000 / Math.pow(1.05, 4), 4)
  })

  // --- Investment start / exit ---

  it('holds a future-start investment out of the projection until its start year', () => {
    const investments: ProfileInvestment[] = [
      {
        id: 'i1',
        name: 'Planned ETF',
        balance: 1000,
        apy: 10,
        start: 'at_specific_date',
        start_year: 2027,
      },
    ]
    const result = project(makePlan({ investments }), makeProfile({ cash_amount: 5000 }))
    // 2025, 2026: nothing invested yet, cash untouched.
    expect(result[0].investments).toBeCloseTo(0, 6)
    expect(result[1].investments).toBeCloseTo(0, 6)
    expect(result[1].cash).toBeCloseTo(5000, 6)
    // January 2027: bought out of cash, and it grows from February.
    expect(result[2].investments).toBeCloseTo(1000 * grown(10, 11), 6)
    expect(result[2].cash).toBeCloseTo(4000, 6)
    expect(result[3].investments).toBeCloseTo(1000 * grown(10, 23), 6)
    // The purchase itself moves cash into the fund; only its growth adds.
    expect(result[2].netWorth).toBeCloseTo(4000 + 1000 * grown(10, 11), 6)
  })

  it("buys an investment planned for the plan's first year out of cash", () => {
    // Issue #246: the plan starts 2025-01 and the purchase is planned for
    // 2025-03, so it has not happened yet — the position must be paid for.
    const investments: ProfileInvestment[] = [
      {
        id: 'i1',
        name: 'Planned ETF',
        balance: 1000,
        apy: 10,
        start: 'at_specific_date',
        start_year: 2025,
        start_month: 3,
      },
    ]
    const result = project(makePlan({ investments }), makeProfile({ cash_amount: 5000 }))
    // Bought in March, it grows from April.
    expect(result[0].cash).toBeCloseTo(4000, 6)
    expect(result[0].investments).toBeCloseTo(1000 * grown(10, 9), 6)
    expect(result[0].netWorth).toBeCloseTo(4000 + 1000 * grown(10, 9), 6)
    expect(result[1].investments).toBeCloseTo(1000 * grown(10, 21), 6)
  })

  it("treats a start earlier in the plan's first year than the plan itself as already held", () => {
    // Plan starts 2025-06; a purchase dated 2025-03 is in the past, so the
    // balance is what the user holds and cash already reflects it.
    const investments: ProfileInvestment[] = [
      {
        id: 'i1',
        name: 'Held ETF',
        balance: 1000,
        apy: 0,
        start: 'at_specific_date',
        start_year: 2025,
        start_month: 3,
      },
    ]
    const result = project(
      makePlan({ start_date: '2025-06-01', investments }),
      makeProfile({ cash_amount: 5000 }),
    )
    expect(result[0].cash).toBeCloseTo(5000, 6)
    expect(result[0].investments).toBeCloseTo(1000, 6)
    expect(result[0].netWorth).toBeCloseTo(6000, 6)
  })

  it("buys a tangible asset planned for the plan's first year out of cash", () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'Car',
        value: 1000,
        status: 'fully_owned',
        purchase: 'at_specific_date',
        purchase_year: 2025,
        purchase_month: 3,
      },
    ]
    const result = project(makePlan({ tangible_assets }), makeProfile({ cash_amount: 5000 }))
    expect(result[0].cash).toBeCloseTo(4000, 6)
    expect(result[0].tangibleAssets).toBeCloseTo(1000, 6)
    expect(result[0].netWorth).toBeCloseTo(5000, 6)
  })

  it('charges the entry fee on a future-start purchase', () => {
    const investments: ProfileInvestment[] = [
      {
        id: 'i1',
        name: 'Planned ETF',
        balance: 1000,
        apy: 0,
        entry_fee: 10,
        entry_fee_type: 'percentage',
        start: 'at_specific_date',
        start_year: 2026,
      },
    ]
    const result = project(makePlan({ investments }), makeProfile({ cash_amount: 5000 }))
    // Cash loses the full 1000; 10 % entry fee means 900 lands in the fund.
    expect(result[1].cash).toBeCloseTo(4000, 6)
    expect(result[1].investments).toBeCloseTo(900, 6)
  })

  it('liquidates an investment into cash at its exit year, minus the exit fee', () => {
    const investments: ProfileInvestment[] = [
      {
        id: 'i1',
        name: 'ETF',
        balance: 1000,
        apy: 0,
        exit_fee: 5,
        exit_fee_type: 'percentage',
        exit: 'at_specific_date',
        exit_year: 2027,
      },
    ]
    const result = project(makePlan(), makeProfile({ investments }))
    expect(result[1].investments).toBeCloseTo(1000, 6)
    // 2027: swept out — 5 % of the 1000 is lost to the broker.
    expect(result[2].investments).toBeCloseTo(0, 6)
    expect(result[2].cash).toBeCloseTo(950, 6)
    expect(result[3].investments).toBeCloseTo(0, 6)
  })

  it('leaves an investment without timing fields exactly as before', () => {
    const investments: ProfileInvestment[] = [{ id: 'i1', name: 'ETF', balance: 1000, apy: 10 }]
    const withoutTiming = project(makePlan(), makeProfile({ investments }))
    const immediately = project(
      makePlan(),
      makeProfile({ investments: [{ ...investments[0], start: 'immediately', exit: 'never' }] }),
    )
    expect(withoutTiming.map((r) => r.investments)).toEqual(immediately.map((r) => r.investments))
    expect(withoutTiming[1].investments).toBeCloseTo(1210, 6)
  })

  it('flags a planned investment the plan cannot afford', () => {
    const investments: ProfileInvestment[] = [
      {
        id: 'i1',
        name: 'Planned ETF',
        balance: 1000,
        apy: 0,
        start: 'at_specific_date',
        start_year: 2026,
      },
    ]
    const result = project(makePlan({ investments }), makeProfile({ cash_amount: 10 }))
    // Reported against the investment, not as a transfer id the sidebar has no
    // row for.
    expect(result[1].insufficientFundAssetIds).toContain('i1')
    expect(result[1].insufficientFundTransferIds).toEqual([])
    expect(result[1].investments).toBeCloseTo(0, 6)
    expect(result[1].cash).toBeCloseTo(10, 6)
  })

  it('ignores transfers into an investment that has not started or has exited', () => {
    const investments: ProfileInvestment[] = [
      {
        id: 'i1',
        name: 'Planned ETF',
        balance: 0,
        apy: 0,
        start: 'at_specific_date',
        start_year: 2028,
        exit: 'at_specific_date',
        exit_year: 2029,
      },
    ]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Monthly buy',
        from_asset_id: 'cash',
        to_asset_id: 'i1',
        amount: 100,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(
      makePlan({ investments }),
      makeProfile({ cash_amount: 10_000, transfers }),
    )
    // 2025-2027: dormant, the money stays in cash.
    expect(result[0].investments).toBeCloseTo(0, 6)
    expect(result[0].cash).toBeCloseTo(10_000, 6)
    expect(result[2].cash).toBeCloseTo(10_000, 6)
    // 2028: active, one yearly contribution lands.
    expect(result[3].investments).toBeCloseTo(100, 6)
    // 2029: exited — the sweep takes the balance and later years add nothing.
    expect(result[4].investments).toBeCloseTo(0, 6)
    expect(result[5].investments).toBeCloseTo(0, 6)
    expect(result[5].cash).toBeCloseTo(10_000, 6)
  })

  it('sweeps a same-year contribution out with the exit', () => {
    const investments: ProfileInvestment[] = [
      { id: 'i1', name: 'ETF', balance: 1000, apy: 0, exit: 'at_specific_date', exit_year: 2026 },
    ]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Yearly buy',
        from_asset_id: 'cash',
        to_asset_id: 'i1',
        amount: 500,
        schedule: 'one_time',
        transaction_year: 2026,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 500, investments, transfers }))
    // The 2026 contribution goes in, then the exit sweeps the lot back to cash.
    expect(result[1].investments).toBeCloseTo(0, 6)
    expect(result[1].cash).toBeCloseTo(1500, 6)
  })

  // --- Tangible asset purchase / sale ---

  it('holds a future-purchase tangible asset out of the projection and buys it from cash', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'Cottage',
        value: 1000,
        status: 'fully_owned',
        purchase: 'at_specific_date',
        purchase_year: 2027,
      },
    ]
    const result = project(makePlan({ tangible_assets }), makeProfile({ cash_amount: 5000 }))
    expect(result[0].tangibleAssets).toBeCloseTo(0, 6)
    expect(result[1].cash).toBeCloseTo(5000, 6)
    expect(result[2].tangibleAssets).toBeCloseTo(1000, 6)
    expect(result[2].cash).toBeCloseTo(4000, 6)
    // Buying does not change net worth, only its composition.
    expect(result[2].netWorth).toBeCloseTo(5000, 6)
  })

  it('pays only the down payment from cash on a financed purchase and starts the loan then', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'House',
        value: 1000,
        status: 'financed',
        // 200 down, 800 financed at 0 % over 8 yearly installments of 100.
        outstanding_balance: 800,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 100,
        remaining_term: 8,
        purchase: 'at_specific_date',
        purchase_year: 2027,
      },
    ]
    const result = project(makePlan({ tangible_assets }), makeProfile({ cash_amount: 5000 }))
    // Before the purchase neither the asset nor its mortgage exists.
    expect(result[1].tangibleAssets).toBeCloseTo(0, 6)
    expect(result[1].liabilities).toBeCloseTo(0, 6)
    expect(result[1].cash).toBeCloseTo(5000, 6)
    // Purchase year: 200 leaves cash, the asset is worth the full 1000, and
    // 800 of debt appears. The first installment is a year after the purchase.
    expect(result[2].tangibleAssets).toBeCloseTo(1000, 6)
    expect(result[2].liabilities).toBeCloseTo(800, 6)
    expect(result[2].cash).toBeCloseTo(4800, 6)
    expect(result[2].netWorth).toBeCloseTo(5000, 6)
    expect(result[3].liabilities).toBeCloseTo(700, 6)
    expect(result[3].cash).toBeCloseTo(4700, 6)
  })

  it('sells a tangible asset into cash at its sale year', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'Cottage',
        value: 1000,
        status: 'fully_owned',
        sale: 'at_specific_date',
        sale_year: 2027,
      },
    ]
    const result = project(makePlan(), makeProfile({ tangible_assets }))
    expect(result[1].tangibleAssets).toBeCloseTo(1000, 6)
    expect(result[2].tangibleAssets).toBeCloseTo(0, 6)
    expect(result[2].cash).toBeCloseTo(1000, 6)
    expect(result[3].tangibleAssets).toBeCloseTo(0, 6)
    expect(result[3].cash).toBeCloseTo(1000, 6)
  })

  it('settles the remaining loan out of the sale proceeds and stops the installments', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'House',
        value: 1000,
        status: 'financed',
        outstanding_balance: 800,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 100,
        remaining_term: 8,
        sale: 'at_specific_date',
        sale_year: 2027,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 1000, tangible_assets }))
    // 2025-2026: two installments paid, 600 still owed.
    expect(result[1].liabilities).toBeCloseTo(600, 6)
    // 2027: sold. Proceeds 1000 in, the third installment plus the 500
    // residual settled, so no debt remains and nothing is paid afterwards.
    expect(result[2].liabilities).toBeCloseTo(0, 6)
    expect(result[2].tangibleAssets).toBeCloseTo(0, 6)
    expect(result[3].liabilities).toBeCloseTo(0, 6)
    expect(result[3].cash).toBeCloseTo(result[2].cash, 6)
  })

  it('compounds a tangible asset at its own rate instead of inflation when set', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'Car',
        value: 1000,
        status: 'fully_owned',
        value_over_time: 'depreciate',
        value_rate: 10,
      },
    ]
    // Zero inflation keeps real == nominal, so the 10 % drop is visible directly.
    const result = project(makePlan(), makeProfile({ tangible_assets }))
    expect(result[0].tangibleAssets).toBeCloseTo(900, 6)
    expect(result[1].tangibleAssets).toBeCloseTo(810, 6)
    expect(result[2].tangibleAssets).toBeCloseTo(729, 6)

    const appreciating = project(
      makePlan(),
      makeProfile({
        tangible_assets: [{ ...tangible_assets[0], value_over_time: 'appreciate', value_rate: 10 }],
      }),
    )
    expect(appreciating[1].tangibleAssets).toBeCloseTo(1210, 6)
  })

  it('charges the yearly property tax to cash while the asset is held', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'House',
        value: 1000,
        status: 'fully_owned',
        property_tax: 20,
        sale: 'at_specific_date',
        sale_year: 2026,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 500, tangible_assets }))
    // 20 per held year.
    expect(result[0].cash).toBeCloseTo(480, 6)
    expect(result[0].totalExpenses).toBeCloseTo(20, 6)
    // 2026 is the sale year — still held, still taxed, plus the 1000 proceeds.
    expect(result[1].cash).toBeCloseTo(480 - 20 + 1000, 6)
    // Sold: no more tax.
    expect(result[2].cash).toBeCloseTo(result[1].cash, 6)
    expect(result[2].totalExpenses).toBeCloseTo(0, 6)
  })

  it('charges the property tax as entered: it follows neither the value nor inflation', () => {
    const house = (extra: Partial<ProfileTangibleAsset>): ProfileTangibleAsset[] => [
      { id: 't1', name: 'House', value: 1000, status: 'fully_owned', property_tax: 20, ...extra },
    ]
    // The house gains 10 % a year; the tax stays 20.
    const growing = project(
      makePlan(),
      makeProfile({
        cash_amount: 500,
        tangible_assets: house({ value_over_time: 'appreciate', value_rate: 10 }),
      }),
    )
    expect(growing[2].tangibleAssets).toBeCloseTo(1331, 6)
    expect(growing.slice(0, 3).map((y) => y.cash)).toEqual([480, 460, 440])
    // With 10 % inflation the same 20 is paid each year: cash is 480, 460 and
    // 440 in the money of each year, which the chart deflates to the first.
    const inflating = project(
      makePlan({ inflation_rate: 0.1 }),
      makeProfile({ cash_amount: 500, tangible_assets: house({}) }),
    )
    expect(inflating[0].cash).toBeCloseTo(436.36, 2)
    expect(inflating[1].cash).toBeCloseTo(380.17, 2)
    expect(inflating[2].cash).toBeCloseTo(330.58, 2)
  })

  it('flags a tangible asset purchase the plan cannot afford', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'Cottage',
        value: 1000,
        status: 'fully_owned',
        purchase: 'at_specific_date',
        purchase_year: 2026,
      },
    ]
    const result = project(makePlan({ tangible_assets }), makeProfile({ cash_amount: 10 }))
    expect(result[1].insufficientFundAssetIds).toContain('t1')
    expect(result[1].tangibleAssets).toBeCloseTo(0, 6)
  })

  it('flags an unaffordable financed purchase and leaves the mortgage unstarted', () => {
    // 1000 house, 800 from the lender, so the down payment is 200 — more cash
    // than the plan has. The lender-funded 800 must not be booked, the loan
    // must not amortize, and its installments must not drain cash later.
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'House',
        value: 1000,
        status: 'financed',
        outstanding_balance: 800,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 100,
        remaining_term: 8,
        purchase: 'at_specific_date',
        purchase_year: 2026,
      },
    ]
    const result = project(makePlan({ tangible_assets }), makeProfile({ cash_amount: 10 }))
    expect(result[1].insufficientFundAssetIds).toContain('t1')
    expect(result[1].tangibleAssets).toBeCloseTo(0, 6)
    expect(result[1].liabilities).toBeCloseTo(0, 6)
    // Cash is untouched in the purchase year and every year after it.
    expect(result[1].cash).toBeCloseTo(10, 6)
    expect(result[3].cash).toBeCloseTo(10, 6)
    expect(result[3].tangibleAssets).toBeCloseTo(0, 6)
    expect(result[3].liabilities).toBeCloseTo(0, 6)
  })

  it('charges no property tax on a purchase the plan could not afford', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'Cottage',
        value: 1000,
        status: 'fully_owned',
        purchase: 'at_specific_date',
        purchase_year: 2026,
        property_tax: 10,
      },
    ]
    const result = project(makePlan({ tangible_assets }), makeProfile({ cash_amount: 10 }))
    expect(result[1].insufficientFundAssetIds).toContain('t1')
    expect(result[1].totalExpenses).toBeCloseTo(0, 6)
    expect(result[2].totalExpenses).toBeCloseTo(0, 6)
  })

  it('leaves out an asset whose sale year is before the plan starts', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'Old car',
        value: 1000,
        status: 'fully_owned',
        sale: 'at_specific_date',
        sale_year: 2020,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 100, tangible_assets }))
    expect(result[0].tangibleAssets).toBeCloseTo(0, 6)
    expect(result[3].tangibleAssets).toBeCloseTo(0, 6)
    expect(result[0].cash).toBeCloseTo(100, 6)
  })

  it('leaves a tangible asset without timing or rate fields exactly as before', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      { id: 't1', name: 'House', value: 1000, status: 'fully_owned' },
    ]
    const result = project(
      makePlan({ inflation_rate: 0.02 }),
      makeProfile({ cash_amount: 100, tangible_assets }),
    )
    // Real value stays flat: nominal tracks inflation.
    expect(result[0].tangibleAssets).toBeCloseTo(1000, 6)
    expect(result[3].tangibleAssets).toBeCloseTo(1000, 6)
    expect(result[0].totalExpenses).toBeCloseTo(0, 6)
  })

  // --- Investment fees (TER, entry, exit) ---

  it('subtracts TER from APY when compounding investments', () => {
    const investments: ProfileInvestment[] = [
      { id: 'i1', name: 'Fund', balance: 1000, apy: 7, ter: 1 },
    ]
    const result = project(makePlan(), makeProfile({ investments }))
    // Effective APY = 7 − 1 = 6 %, from the first month.
    expect(result[0].investments).toBeCloseTo(1060, 6)
    expect(result[1].investments).toBeCloseTo(1060 * 1.06, 6)
  })

  it('leaves the growth alone: an entry fee is charged on deposits only', () => {
    const investments: ProfileInvestment[] = [
      { id: 'i1', name: 'Fund', balance: 1000, apy: 7, entry_fee: 1, entry_fee_type: 'percentage' },
    ]
    const result = project(makePlan(), makeProfile({ investments }))
    expect(result[0].investments).toBeCloseTo(1070, 6)
  })

  it('floors the effective APY at −100 % so an extreme TER decays the balance to 0', () => {
    // TER = 250 % ≫ 100 + APY: without the floor the yearly multiplier would
    // be 1 + (5 − 250)/100 = −1.45 and the balance would oscillate in sign;
    // with it the multiplier is 0.
    const investments: ProfileInvestment[] = [
      { id: 'i1', name: 'Fund', balance: 1000, apy: 5, ter: 250 },
    ]
    const result = project(makePlan(), makeProfile({ investments }))
    for (const entry of result) {
      expect(entry.investments).toBe(0)
    }
  })

  it('takes a fixed entry fee off the deposit of each month a recurring transfer runs', () => {
    const investments: ProfileInvestment[] = [
      { id: 'i1', name: 'Fund', balance: 0, apy: 0, entry_fee: 20, entry_fee_type: 'fixed' },
    ]
    const into = (amount: number, frequency: 'weekly' | 'monthly' | 'yearly'): Transfer => ({
      id: 't1',
      name: 'Save',
      from_asset_id: 'cash',
      to_asset_id: 'i1',
      amount,
      schedule: 'recurring',
      frequency,
      start: 'immediately',
      end: 'never',
      change_over_time: 'none',
    })
    const fund = (transfer: Transfer) =>
      project(makePlan(), makeProfile({ cash_amount: 100_000, investments, transfers: [transfer] }))
    // 1,000 a month pays in 980 a month: the fee is per deposit.
    const monthly = fund(into(1000, 'monthly'))
    expect(monthly[0].investments).toBeCloseTo(11_760, 6)
    expect(monthly[1].investments).toBeCloseTo(23_520, 6)
    expect(monthly[0].investmentFeesByItem).toEqual([{ id: 'i1', name: 'Fund', value: 240 }])
    // A yearly 1,200 is spread over the months, 100 each, and each month's
    // 100 pays the fee (docs/product/projections.md, open questions).
    const yearly = fund(into(1200, 'yearly'))
    expect(yearly[0].investments).toBeCloseTo(960, 6)
    expect(yearly[0].investmentFeesByItem).toEqual([{ id: 'i1', name: 'Fund', value: 240 }])
    // A weekly 100 is spread the same way: 5,217.86 a year less 12 fees.
    const weekly = fund(into(100, 'weekly'))
    expect(weekly[0].investments).toBeCloseTo(4977.86, 2)
    expect(weekly[0].investmentFeesByItem).toEqual([{ id: 'i1', name: 'Fund', value: 240 }])
  })

  it('adds a fixed entry fee and the source exit fee on top of an amount to deposit', () => {
    // 1,000 to arrive with a fixed entry fee of 20: 1,020 has to come out of
    // the source after its 2 % exit fee, so 1,020 / 0.98 = 1,040.82 leaves it.
    const investments: ProfileInvestment[] = [
      { id: 'i0', name: 'Source', balance: 5000, apy: 0, exit_fee: 2, exit_fee_type: 'percentage' },
      { id: 'i1', name: 'Fund', balance: 0, apy: 0, entry_fee: 20, entry_fee_type: 'fixed' },
    ]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Deposit',
        from_asset_id: 'i0',
        to_asset_id: 'i1',
        amount: 1000,
        amount_basis: 'deposit',
        schedule: 'one_time',
        transaction_year: 2025,
        transaction_month: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ investments, transfers }))
    const worth = (id: string) => result[0].investmentsByItem.find((i) => i.id === id)?.value
    expect(worth('i1')).toBeCloseTo(1000, 6)
    expect(worth('i0')).toBeCloseTo(3959.18, 2)
  })

  it('adds a fixed entry fee on top of an amount to deposit', () => {
    const investments: ProfileInvestment[] = [
      { id: 'i1', name: 'Fund', balance: 0, apy: 0, entry_fee: 20 },
    ]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Deposit',
        from_asset_id: 'cash',
        to_asset_id: 'i1',
        amount: 1000,
        amount_basis: 'deposit',
        schedule: 'one_time',
        transaction_year: 2025,
        transaction_month: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 1020, investments, transfers }))
    // A fee without a type is a fixed amount: 1,020 leaves cash for the 1,000.
    expect(result[0].investments).toBeCloseTo(1000, 6)
    expect(result[0].cash).toBeCloseTo(0, 6)
  })

  it('takes a fixed entry fee off a deposit', () => {
    const investments: ProfileInvestment[] = [
      { id: 'i1', name: 'Fund', balance: 0, apy: 0, entry_fee: 20, entry_fee_type: 'fixed' },
    ]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Deposit',
        from_asset_id: 'cash',
        to_asset_id: 'i1',
        amount: 1000,
        schedule: 'one_time',
        transaction_year: 2025,
        transaction_month: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 1000, investments, transfers }))
    // Cash loses the full 1000; 20 is the fee, 980 lands in the investment.
    expect(result[0].investments).toBeCloseTo(980, 6)
    expect(result[0].cash).toBeCloseTo(0, 6)
  })

  it('reads an entry fee without a type as fixed', () => {
    const investments: ProfileInvestment[] = [
      { id: 'i1', name: 'Fund', balance: 0, apy: 0, entry_fee: 20 },
    ]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Deposit',
        from_asset_id: 'cash',
        to_asset_id: 'i1',
        amount: 1000,
        schedule: 'one_time',
        transaction_year: 2025,
        transaction_month: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 1000, investments, transfers }))
    expect(result[0].investments).toBeCloseTo(980, 6)
  })

  it('floors a deposit at 0 when the fixed entry fee exceeds it', () => {
    const investments: ProfileInvestment[] = [
      { id: 'i1', name: 'Fund', balance: 0, apy: 0, entry_fee: 5000, entry_fee_type: 'fixed' },
    ]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Deposit',
        from_asset_id: 'cash',
        to_asset_id: 'i1',
        amount: 1000,
        schedule: 'one_time',
        transaction_year: 2025,
        transaction_month: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 1000, investments, transfers }))
    expect(result[0].investments).toBe(0)
    expect(result[0].cash).toBeCloseTo(0, 6)
  })

  it('takes a percentage entry fee off a deposit', () => {
    const investments: ProfileInvestment[] = [
      { id: 'i1', name: 'Fund', balance: 0, apy: 0, entry_fee: 2, entry_fee_type: 'percentage' },
    ]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Deposit',
        from_asset_id: 'cash',
        to_asset_id: 'i1',
        amount: 1000,
        schedule: 'one_time',
        transaction_year: 2025,
        transaction_month: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 1000, investments, transfers }))
    // 2 % of 1000 = 20 deducted → 980 invested.
    expect(result[0].investments).toBeCloseTo(980, 6)
    expect(result[0].cash).toBeCloseTo(0, 6)
  })

  it('takes a percentage exit fee from withdrawal proceeds', () => {
    const investments: ProfileInvestment[] = [
      { id: 'i1', name: 'Fund', balance: 1000, apy: 0, exit_fee: 1, exit_fee_type: 'percentage' },
    ]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Sell',
        from_asset_id: 'i1',
        to_asset_id: 'cash',
        amount: 500,
        schedule: 'one_time',
        transaction_year: 2025,
        transaction_month: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 0, investments, transfers }))
    // Source loses 500. 1 % of 500 = 5 fee → 495 lands in cash.
    expect(result[0].investments).toBeCloseTo(500, 6)
    expect(result[0].cash).toBeCloseTo(495, 6)
  })

  it('takes a fixed exit fee from withdrawal proceeds', () => {
    const investments: ProfileInvestment[] = [
      { id: 'i1', name: 'Fund', balance: 1000, apy: 0, exit_fee: 10, exit_fee_type: 'fixed' },
    ]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Sell',
        from_asset_id: 'i1',
        to_asset_id: 'cash',
        amount: 500,
        schedule: 'one_time',
        transaction_year: 2025,
        transaction_month: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 0, investments, transfers }))
    expect(result[0].investments).toBeCloseTo(500, 6)
    expect(result[0].cash).toBeCloseTo(490, 6)
  })

  it('clamps a fixed exit fee at the transfer amount (no negative inflow)', () => {
    const investments: ProfileInvestment[] = [
      { id: 'i1', name: 'Fund', balance: 1000, apy: 0, exit_fee: 1000, exit_fee_type: 'fixed' },
    ]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Sell',
        from_asset_id: 'i1',
        to_asset_id: 'cash',
        amount: 500,
        schedule: 'one_time',
        transaction_year: 2025,
        transaction_month: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 0, investments, transfers }))
    expect(result[0].cash).toBeCloseTo(0, 6)
  })

  // --- Insufficient-funds warnings ---

  it('reports no insufficient-funds warnings for a healthy plan', () => {
    const incomes: Income[] = [
      {
        id: 'inc1',
        name: 'Salary',
        amount: 1000,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const expenses: Expense[] = [
      {
        id: 'exp1',
        name: 'Rent',
        amount: 500,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 10_000, incomes, expenses }))
    for (const entry of result) {
      expect(entry.insufficientFundTransferIds).toEqual([])
      expect(entry.insufficientFundExpenseIds).toEqual([])
    }
  })

  it('flags a recurring transfer that becomes insufficient mid-plan', () => {
    // Income covers the transfer for the first two years, then stops; the
    // transfer can no longer be funded and should be flagged from year 2.
    const incomes: Income[] = [
      {
        id: 'inc1',
        name: 'Short-term gig',
        amount: 1200,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'at_specific_date',
        end_year: 2026,
        end_month: 12,
        change_over_time: 'none',
      },
    ]
    const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'Stocks', balance: 0, apy: 0 }]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'DCA',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 1200,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 0, incomes, investments, transfers }),
    )
    // 2025, 2026: income covers transfer → no warning.
    expect(result[0].insufficientFundTransferIds).toEqual([])
    expect(result[1].insufficientFundTransferIds).toEqual([])
    // 2027+: income gone, cash empty, recurring transfer cannot fund.
    expect(result[2].insufficientFundTransferIds).toEqual(['t1'])
    expect(result[3].insufficientFundTransferIds).toEqual(['t1'])
  })

  it('flags a transfer whose non-cash source has been drained by an earlier transfer', () => {
    // Drain inv1 in year 0, then try to take more from it in year 1.
    const investments: ProfileInvestment[] = [
      { id: 'inv1', name: 'Source', balance: 1000, apy: 0 },
      { id: 'inv2', name: 'Dest', balance: 0, apy: 0 },
    ]
    const transfers: Transfer[] = [
      {
        id: 'drain',
        name: 'Drain source',
        from_asset_id: 'inv1',
        to_asset_id: 'inv2',
        amount: 1000,
        schedule: 'one_time',
        transaction_year: 2025,
        transaction_month: 1,
      },
      {
        id: 'second',
        name: 'Second try',
        from_asset_id: 'inv1',
        to_asset_id: 'inv2',
        amount: 100,
        schedule: 'one_time',
        transaction_year: 2026,
        transaction_month: 1,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 0, investments, transfers }))
    // Year 0: drain succeeds, second hasn't fired yet.
    expect(result[0].insufficientFundTransferIds).toEqual([])
    // Year 1: second can't fund from drained inv1.
    expect(result[1].insufficientFundTransferIds).toEqual(['second'])
  })

  it('keeps inflation-adjusted amounts in today’s money regardless of cash-flow start year', () => {
    // Regression: previously the inflation factor was anchored to each cash
    // flow's OWN start year. A transfer starting 10 years from now would
    // grow from year 10 onward (so year-10 nominal = base), while an expense
    // starting at plan start had already been compounding for 10 years
    // (year-10 nominal = base * 1.05^10). The transfer never caught up and
    // expenses got flagged a few years in.
    //
    // The fix anchors the inflation factor to PLAN start: both amounts grow
    // by the same (1+inflation)^yearsSincePlanStart, so the today's-money
    // ratio is preserved and a 3000/m transfer covers a 2700/m expense in
    // every year of the plan — even when the transfer starts 10 years late.
    const investments: ProfileInvestment[] = [
      { id: 'inv1', name: 'Brokerage', balance: 10_000_000, apy: 0 },
    ]
    const expenses: Expense[] = [
      {
        id: 'exp1',
        name: 'Living costs',
        amount: 2700,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
        inflation_adjusted: true,
      },
    ]
    const transfers: Transfer[] = [
      {
        id: 'tr1',
        name: 'Drawdown',
        from_asset_id: 'inv1',
        to_asset_id: 'cash',
        amount: 3000,
        schedule: 'recurring',
        frequency: 'monthly',
        // Transfer starts mid-plan.
        start: 'at_specific_date',
        start_year: 2035,
        start_month: 1,
        end: 'never',
        change_over_time: 'none',
        inflation_adjusted: true,
      },
    ]
    // Plan spans 20 years so we cover both pre- and post-transfer-start years.
    // Cash starts large enough to fund expenses during the pre-transfer phase.
    const result = project(
      makePlan({
        start_date: '2026-01-01',
        end_date: '2046-01-01',
        inflation_rate: 0.05,
      }),
      makeProfile({ cash_amount: 1_000_000, expenses, investments, transfers }),
    )
    // From 2035 (year 9) onward the transfer covers the expense in real
    // terms — no expense should ever be flagged.
    for (const entry of result) {
      expect(entry.insufficientFundExpenseIds).toEqual([])
    }
  })

  it('does not flag an expense covered by a transfer-into-cash from another asset', () => {
    // Regression: previously the expense overflow check ran before transfers
    // were applied, so a 3000/m transfer that funded a 2700/m expense never
    // got the chance to cover it and the expense was wrongly flagged in
    // year 0 (where starting cash is too small to cover the expense alone).
    const investments: ProfileInvestment[] = [
      { id: 'inv1', name: 'Brokerage', balance: 1_000_000, apy: 0 },
    ]
    const expenses: Expense[] = [
      {
        id: 'exp1',
        name: 'Living costs',
        amount: 2700,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const transfers: Transfer[] = [
      {
        id: 'tr1',
        name: 'Drawdown',
        from_asset_id: 'inv1',
        to_asset_id: 'cash',
        amount: 3000,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 0, expenses, investments, transfers }),
    )
    for (const entry of result) {
      expect(entry.insufficientFundExpenseIds).toEqual([])
      expect(entry.insufficientFundTransferIds).toEqual([])
    }
    // Net cash gain each year = (3000 - 2700) * 12 = 3600.
    expect(result[0].cash).toBeCloseTo(3600, 6)
    expect(result[1].cash).toBeCloseTo(7200, 6)
  })

  it('flags expenses in any year where cash + income cannot cover them', () => {
    const expenses: Expense[] = [
      {
        id: 'exp1',
        name: 'Big spend',
        amount: 5000,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 7000, expenses }))
    // 2025: 7000 - 5000 = 2000 → ok
    expect(result[0].insufficientFundExpenseIds).toEqual([])
    // 2026: 2000 - 5000 = -3000 → flagged
    expect(result[1].insufficientFundExpenseIds).toEqual(['exp1'])
    expect(result[2].insufficientFundExpenseIds).toEqual(['exp1'])
  })

  it('flags every active expense in a year of cash shortfall', () => {
    // Two co-active expenses jointly exceed cash; both get flagged because
    // there is no honest way to attribute the shortfall to one over the other.
    const expenses: Expense[] = [
      {
        id: 'rent',
        name: 'Rent',
        amount: 800,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
      {
        id: 'food',
        name: 'Food',
        amount: 400,
        schedule: 'recurring',
        frequency: 'monthly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 5000, expenses }))
    // (800+400)*12 = 14400/year vs 5000 cash → shortfall in year 0 already.
    expect(result[0].insufficientFundExpenseIds.sort()).toEqual(['food', 'rent'])
  })

  it('flags active expenses when liability payments push cash below zero too', () => {
    // Cash + income covers the expense alone, but a liability payment in the
    // same year takes cash negative overall. We flag the expense because the
    // user-visible signal is "cash ran out while this expense was active";
    // we don't try to apportion blame between expenses and liabilities.
    const expenses: Expense[] = [
      {
        id: 'exp1',
        name: 'Small spend',
        amount: 100,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Big loan',
        outstanding_balance: 10_000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 5_000,
        remaining_term: 2,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 200, expenses, liabilities }))
    expect(result[0].insufficientFundExpenseIds).toEqual(['exp1'])
  })
  const living: Expense = {
    id: 'exp1',
    name: 'Living',
    amount: 10_000,
    schedule: 'recurring',
    frequency: 'yearly',
    start: 'immediately',
    end: 'never',
    change_over_time: 'none',
  }

  it('computes per-year FI percent and runway from investable wealth and outflows', () => {
    const expenses: Expense[] = [
      {
        id: 'exp1',
        name: 'Living',
        amount: 10_000,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const investments: ProfileInvestment[] = [{ id: 'i1', name: 'Fund', balance: 100_000, apy: 0 }]
    const result = project(makePlan(), makeProfile({ investments, expenses }))
    // Year 0: investable 100,000; outflows 10,000.
    // FI % = 100,000 / (10,000 * 25) * 100 = 40; runway = 10 years.
    expect(result[0].fiPercent).toBeCloseTo(40, 6)
    expect(result[0].runwayYears).toBeCloseTo(10, 6)
  })

  it("uses the profile's withdrawal rate for the FI number", () => {
    const expenses: Expense[] = [
      {
        id: 'e1',
        name: 'Living',
        amount: 10_000,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const investments: ProfileInvestment[] = [{ id: 'i1', name: 'Fund', balance: 100_000, apy: 0 }]
    const result = project(
      makePlan(),
      makeProfile({ investments, expenses, fi_withdrawal_rate: 2 }),
    )
    // At 2% the FI number is 50 times the outflows: 100,000 / 500,000 = 20%.
    expect(result[0].fiPercent).toBeCloseTo(20, 6)
  })

  it('subtracts a standalone loan from investable net worth and leaves its installments out of the FI outflows', () => {
    // docs/product/financial-independence.md, worked example 5.
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 20_000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 10_000,
        remaining_term: 2,
      },
    ]
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 100_000, liabilities, expenses: [living] }),
    )
    // 2025 closes with cash 80,000 and 10,000 still owed: investable 70,000
    // against outflows of 10,000, the loan counted once.
    expect(result[0].investableNetWorth).toBe(70_000)
    expect(result[0].fiPercent).toBeCloseTo(28, 6)
    // The drawdown pays the loan's last year beside the expenses, then the
    // expenses alone: 80,000 - 20,000 = 60,000 lasts six more years.
    expect(result[0].runwayYears).toBeCloseTo(7, 6)
  })

  it('reads a dash for FI percent and an endless runway when only a standalone loan is paid', () => {
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 20_000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 10_000,
        remaining_term: 2,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 100_000, liabilities }))
    expect(result[0].fiPercent).toBeUndefined()
    expect(result[0].runwayYears).toBe(Infinity)
    // 2027: the loan is paid off and nothing is left to pay.
    expect(result[2].fiPercent).toBeUndefined()
    expect(result[2].runwayYears).toBeUndefined()
  })

  it('counts property tax in the FI outflows', () => {
    const result = project(
      makePlan(),
      makeProfile({
        cash_amount: 100_000,
        expenses: [living],
        tangible_assets: [
          { id: 'h1', name: 'House', value: 120_000, status: 'fully_owned', property_tax: 1_200 },
        ],
      }),
    )
    // Cash 100,000 - 10,000 - 1,200 = 88,800 against 11,200 a year.
    expect(result[0].fiPercent).toBeCloseTo((88_800 / (11_200 * 25)) * 100, 6)
  })

  it('leaves a one-time expense out of the FI outflows and the runway', () => {
    const oneTime: Expense = {
      id: 'car',
      name: 'Car',
      amount: 50_000,
      schedule: 'one_time',
      transaction_year: 2025,
      transaction_month: 6,
    }
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 200_000, expenses: [living, oneTime] }),
    )
    expect(result[0].cash).toBe(140_000)
    expect(result[0].fiPercent).toBeCloseTo(56, 6)
    expect(result[0].runwayYears).toBeCloseTo(14, 6)
  })

  it('counts a flow running at the end of the year at its yearly rate', () => {
    const rent: Expense = {
      id: 'rent',
      name: 'Rent',
      amount: 1000,
      schedule: 'recurring',
      frequency: 'monthly',
      start: 'at_specific_date',
      start_year: 2025,
      start_month: 7,
      end: 'at_specific_date',
      end_year: 2026,
      end_month: 6,
      change_over_time: 'none',
    }
    const result = project(makePlan(), makeProfile({ cash_amount: 100_000, expenses: [rent] }))
    // 2025 pays July to December, 6,000, and closes on a level of 12,000 a year.
    expect(result[0].cash).toBe(94_000)
    expect(result[0].fiPercent).toBeCloseTo((94_000 / 300_000) * 100, 6)
    expect(result[0].runwayYears).toBeCloseTo(94_000 / 12_000, 6)
    // 2026 pays until June; nothing runs when the year closes.
    expect(result[1].cash).toBe(88_000)
    expect(result[1].fiPercent).toBeUndefined()
    expect(result[1].runwayYears).toBeUndefined()
  })

  it("runs the runway on the profile's runway settings", () => {
    const investments: ProfileInvestment[] = [{ id: 'i1', name: 'Fund', balance: 100_000, apy: 0 }]
    const profile = makeProfile({ cash_amount: 20_000, investments, expenses: [living] })
    // 2025 closes with cash 10,000 and the fund at 100,000.
    expect(project(makePlan(), profile)[0].runwayYears).toBeCloseTo(11, 6)
    expect(
      project(makePlan(), { ...profile, runway_withdraw_investments: false })[0].runwayYears,
    ).toBeCloseTo(1, 6)
    // With income counted nothing drains.
    const salary: Income = { ...living, id: 'inc1', name: 'Salary', amount: 30_000 }
    expect(
      project(makePlan(), { ...profile, incomes: [salary], runway_include_income: true })[0]
        .runwayYears,
    ).toBe(Infinity)
  })

  it("matches the dashboard's FI percent and runway on the same balances and flows", () => {
    const profile = makeProfile({
      cash_amount: 30_000,
      investments: [{ id: 'i1', name: 'Fund', balance: 200_000, apy: 0 }],
      expenses: [living],
      tangible_assets: [
        {
          id: 't1',
          name: 'House',
          value: 300_000,
          status: 'financed',
          outstanding_balance: 100_000,
          installment_frequency: 'monthly',
          annual_rate: 0,
          installment_amount: 500,
          remaining_term: 20,
          property_tax: 1_500,
        },
      ],
      liabilities: [
        {
          id: 'l1',
          name: 'Loan',
          outstanding_balance: 12_000,
          installment_frequency: 'monthly',
          annual_rate: 0,
          installment_amount: 500,
          remaining_term: 2,
        },
      ],
    })
    const [first] = project(makePlan(), profile)
    // 2025 pays 10,000 + 1,500 + 6,000 + 6,000 and closes on these balances.
    const closing: Profile = {
      ...profile,
      cash_amount: 6_500,
      tangible_assets: [
        { ...profile.tangible_assets![0], outstanding_balance: 94_000, remaining_term: 19 },
      ],
      liabilities: [{ ...profile.liabilities![0], outstanding_balance: 6_000, remaining_term: 1 }],
    }
    expect(first.cash).toBe(6_500)
    expect(first.fiPercent).toBeCloseTo(getFiPercent(closing)!, 6)
    expect(first.runwayYears).toBeCloseTo(getRunwayYears(closing)!, 6)
    // Investable 200,500 over (10,000 + 6,000 + 1,500) x 25.
    expect(first.fiPercent).toBeCloseTo((200_500 / 437_500) * 100, 6)
    expect(first.runwayYears).toBeCloseTo(11.457143, 6)
  })

  it('closes each loan on the term it has left, whatever its cadence, term unit or start', () => {
    const loan = { installment_frequency: 'monthly' as const, annual_rate: 0 }
    // Taken on in the plan: its 12,000 is paid into cash.
    const later: ProfileLiability = {
      ...loan,
      id: 'later',
      name: 'Later',
      outstanding_balance: 12_000,
      installment_amount: 500,
      remaining_term: 2,
      start: 'at_specific_date',
      start_year: 2026,
      start_month: 1,
    }
    const profile = makeProfile({
      cash_amount: 88_000,
      expenses: [living],
      liabilities: [
        {
          ...loan,
          id: 'weekly',
          name: 'Weekly',
          outstanding_balance: 15_600,
          installment_frequency: 'weekly',
          installment_amount: 100,
          remaining_term: 3,
        },
        {
          ...loan,
          id: 'months',
          name: 'Months',
          outstanding_balance: 30_000,
          installment_amount: 1000,
          remaining_term: 30,
          remaining_term_unit: 'months',
        },
      ],
    })
    const second = project(makePlan({ liabilities: [...profile.liabilities!, later] }), profile)[1]
    // 2026 closes with 5,200 owed for a year, 6,000 for six months and, on the
    // loan taken out that January, 6,000 for a year.
    const [weekly, months] = profile.liabilities!
    const closing: Profile = {
      ...profile,
      cash_amount: second.cash,
      liabilities: [
        { ...weekly, outstanding_balance: 5_200, remaining_term: 1 },
        { ...months, outstanding_balance: 6_000, remaining_term: 6 },
        { ...later, outstanding_balance: 6_000, remaining_term: 1, start: undefined },
      ],
    }
    expect(second.cash).toBe(39_600)
    expect(second.fiPercent).toBeCloseTo(getFiPercent(closing)!, 6)
    expect(second.runwayYears).toBeCloseTo(getRunwayYears(closing)!, 6)
    // 27,200 of the 39,600 goes in 2027, and the 12,400 left pays 10,000 a year.
    expect(second.runwayYears).toBeCloseTo(2.24, 6)
  })

  it('keeps a loan pay-off out of the outflow level (#459)', () => {
    // 120,000 of cash, a salary of 30,000 and expenses of 9,000 a year, and a
    // loan of 20,000 at 0% repaid 1,000 a year and paid off in 2026. The
    // level stays the 9,000 of expenses: an FI number of 225,000.
    const result = project(
      makePlan(),
      makeProfile({
        cash_amount: 120_000,
        incomes: [{ ...living, id: 'inc1', name: 'Salary', amount: 30_000 }],
        expenses: [{ ...living, amount: 9000 }],
        liabilities: [
          {
            id: 'l1',
            name: 'Loan',
            outstanding_balance: 20_000,
            installment_frequency: 'yearly',
            annual_rate: 0,
            installment_amount: 1000,
            remaining_term: 20,
            pay_off: 'at_specific_date',
            pay_off_year: 2026,
          },
        ],
      }),
    )
    // 2025 closes on 140,000 of cash with 19,000 owed; 2026 pays the 19,000
    // left and closes on 142,000; 2027 on 163,000.
    expect(result[0].fiPercent).toBeCloseTo((121_000 / 225_000) * 100, 6)
    expect(result[1].fiPercent).toBeCloseTo((142_000 / 225_000) * 100, 6)
    expect(result[2].fiPercent).toBeCloseTo((163_000 / 225_000) * 100, 6)
  })

  it('keeps the final balloon of a loan secured by an asset out of the outflow level', () => {
    // The house's loan of 10,000 at 0% repays 1,000 a year over two years, so
    // 2026 pays 1,000 and the 8,000 left. While it is owed its installment
    // is in the level; the year it is cleared in closes with no loan.
    const result = project(
      makePlan(),
      makeProfile({
        cash_amount: 100_000,
        expenses: [living],
        tangible_assets: [
          {
            id: 't1',
            name: 'House',
            value: 300_000,
            status: 'financed',
            outstanding_balance: 10_000,
            installment_frequency: 'yearly',
            annual_rate: 0,
            installment_amount: 1000,
            remaining_term: 2,
          },
        ],
      }),
    )
    expect(result[0].fiPercent).toBeCloseTo((89_000 / (11_000 * 25)) * 100, 6)
    expect(result[1].fiPercent).toBeCloseTo((70_000 / (10_000 * 25)) * 100, 6)
  })

  it('counts an expense that ends in December in that year and not in the next', () => {
    const school: Expense = {
      ...living,
      id: 'exp2',
      name: 'School',
      amount: 5000,
      end: 'at_specific_date',
      end_year: 2025,
      end_month: 12,
    }
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 100_000, expenses: [living, school] }),
    )
    // 2025 closes on 85,000 with both running; 2026 on 75,000 with one.
    expect(result[0].fiPercent).toBeCloseTo((85_000 / (15_000 * 25)) * 100, 6)
    expect(result[1].fiPercent).toBeCloseTo((75_000 / (10_000 * 25)) * 100, 6)
  })

  it('leaves FI percent and runway undefined in years with zero outflows', () => {
    const result = project(makePlan(), makeProfile({ cash_amount: 50_000 }))
    for (const entry of result) {
      expect(entry.fiPercent).toBeUndefined()
      expect(entry.runwayYears).toBeUndefined()
    }
  })

  it('excludes tangibles and financed-asset debt from investable wealth', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'House',
        value: 1_000_000,
        status: 'financed',
        outstanding_balance: 200_000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 20_000,
        remaining_term: 10,
      },
    ]
    const expenses: Expense[] = [
      {
        id: 'exp1',
        name: 'Living',
        amount: 10_000,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(
      makePlan(),
      makeProfile({
        investments: [{ id: 'i1', name: 'Fund', balance: 150_000, apy: 0 }],
        tangible_assets,
        expenses,
      }),
    )
    // investable = investments only (house + mortgage excluded); outflows =
    // expenses 10,000 + mortgage installment 20,000 = 30,000.
    expect(result[0].runwayYears).toBeCloseTo(150_000 / 30_000, 6)
    expect(result[0].fiPercent).toBeCloseTo((150_000 / (30_000 * 25)) * 100, 6)
  })

  it('conserves net worth when a tangible asset is sold to cash under inflation', () => {
    // Regression for the nominal/real unit mix: the sale-year sweep used to
    // move the tangible's real value into nominal cash, silently shrinking
    // net worth by the accumulated deflator.
    const tangible_assets: ProfileTangibleAsset[] = [
      { id: 't1', name: 'House', value: 1_000_000, status: 'fully_owned' },
    ]
    const transfers: Transfer[] = [
      {
        id: 'tr1',
        name: 'Sell house',
        from_asset_id: 't1',
        to_asset_id: 'cash',
        amount: 0,
        transfer_all: true,
        schedule: 'one_time',
        transaction_year: 2027,
        // December, so the year ends right after the sale: cash held longer
        // loses value to inflation, which is not what this test is about.
        transaction_month: 12,
      },
    ]
    const result = project(
      makePlan({ inflation_rate: 0.02 }),
      makeProfile({ cash_amount: 0, tangible_assets, transfers }),
    )
    const before = result.find((r) => r.year === 2026)
    const saleYear = result.find((r) => r.year === 2027)
    // Real house value is flat pre-sale; the sale converts it 1:1 into cash.
    expect(before?.netWorth).toBeCloseTo(1_000_000, 4)
    expect(saleYear?.netWorth).toBeCloseTo(1_000_000, 4)
    expect(saleYear?.cash).toBeCloseTo(1_000_000, 4)
    expect(saleYear?.tangibleAssets).toBeCloseTo(0, 6)
  })

  it('conserves net worth on a cash -> tangible purchase under inflation', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      { id: 't1', name: 'House', value: 0, status: 'fully_owned' },
    ]
    const transfers: Transfer[] = [
      {
        id: 'tr1',
        name: 'Buy house',
        from_asset_id: 'cash',
        to_asset_id: 't1',
        amount: 500_000,
        schedule: 'one_time',
        transaction_year: 2027,
        // December, so the house has no time to follow inflation before the
        // year ends.
        transaction_month: 12,
      },
    ]
    const result = project(
      makePlan({ inflation_rate: 0.02 }),
      makeProfile({ cash_amount: 600_000, tangible_assets, transfers }),
    )
    const saleYear = result.find((r) => r.year === 2027)
    // An internal move must not change total net worth: cash held nominal, so
    // at the end of 2027 the total is 600,000 deflated by three years.
    expect(saleYear?.netWorth).toBeCloseTo(600_000 / 1.02 ** 3, 4)
    expect(saleYear?.tangibleAssets).toBeCloseTo(500_000 / 1.02 ** 3, 4)
    expect(saleYear?.cash).toBeCloseTo(100_000 / 1.02 ** 3, 4)
  })
})

describe('transferBreakdown', () => {
  // docs/product/projections.md, "A transfer's amount".
  const recurring: Transfer = {
    id: 't1',
    name: 'Monthly',
    from_asset_id: 'cash',
    to_asset_id: 'inv1',
    amount: 1000,
    schedule: 'recurring',
    frequency: 'monthly',
    start: 'immediately',
    end: 'never',
    change_over_time: 'none',
  }
  const oneTime: Transfer = {
    id: 't2',
    name: 'Once',
    from_asset_id: 'cash',
    to_asset_id: 'inv1',
    amount: 1000,
    schedule: 'one_time',
    transaction_year: 2027,
    transaction_month: 6,
  }
  const etf: ProfileInvestment = { id: 'inv1', name: 'ETF', balance: 0, apy: 0 }
  const funded = makeProfile({ cash_amount: 100_000, investments: [etf] })
  // A fund with a 2 % exit fee and another with a 1 % entry fee.
  const fund: ProfileInvestment = {
    id: 'fund',
    name: 'Fund',
    balance: 10_000,
    apy: 0,
    exit_fee: 2,
    exit_fee_type: 'percentage',
  }
  const other: ProfileInvestment = {
    id: 'other',
    name: 'Other',
    balance: 0,
    apy: 0,
    entry_fee: 1,
    entry_fee_type: 'percentage',
  }
  const switchFunds: Transfer = { ...oneTime, from_asset_id: 'fund', to_asset_id: 'other' }
  // Doubles every year. The 1,000 it opens with is its cost basis, so in
  // January 2026, thirteen months in, the rest of it is gain.
  const doubling: ProfileInvestment = { id: 'fund', name: 'Fund', balance: 1000, apy: 100 }
  const gainShare = 1 - 2 ** (-13 / 12)
  // What is left of a withdrawal after 30 % tax on its gain.
  const kept = 1 - 0.3 * gainShare
  const taxedSale: Transfer = {
    ...oneTime,
    from_asset_id: 'fund',
    to_asset_id: 'cash',
    transaction_year: 2026,
    transaction_month: 1,
    deduct_tax: true,
    tax_rate: 30,
  }

  function breakdown(transfer: Transfer, profile: Profile, edits: PlanEdits = {}) {
    return transferBreakdown(transfer, planFrom(profile, edits), profile)
  }

  it('moves a one-time amount once, the same out as in without fees', () => {
    expect(breakdown(oneTime, funded)).toEqual({
      occurrences: 1,
      first: { year: 2027, month: 6 },
      last: { year: 2027, month: 6 },
      withdrawn: 1000,
      withdrawnReal: 1000,
      exitFee: 0,
      gain: 0,
      tax: 0,
      entryFee: 0,
      deposited: 1000,
      depositedReal: 1000,
    })
  })

  it('takes the fees off an amount to withdraw', () => {
    const result = breakdown(switchFunds, makeProfile({ investments: [fund, other] }))
    expect(result.withdrawn).toBe(1000)
    expect(result.exitFee).toBeCloseTo(20, 9)
    expect(result.entryFee).toBeCloseTo(9.8, 9)
    expect(result.deposited).toBeCloseTo(970.2, 9)
  })

  it('adds the fees on top of an amount to deposit', () => {
    const result = breakdown(
      { ...switchFunds, amount_basis: 'deposit' },
      makeProfile({ investments: [fund, other] }),
    )
    expect(result.deposited).toBeCloseTo(1000, 9)
    expect(result.entryFee).toBeCloseTo(1000 / 0.99 - 1000, 9)
    expect(result.withdrawn).toBeCloseTo(1000 / 0.99 / 0.98, 9)
    expect(result.exitFee).toBeCloseTo((1000 / 0.99 / 0.98) * 0.02, 9)
  })

  it('adds a fixed exit fee on top of an amount to deposit', () => {
    const result = breakdown(
      { ...switchFunds, to_asset_id: 'cash', amount_basis: 'deposit' },
      makeProfile({ investments: [{ ...fund, exit_fee: 5, exit_fee_type: 'fixed' }] }),
    )
    expect(result.withdrawn).toBeCloseTo(1005, 9)
    expect(result.deposited).toBeCloseTo(1000, 9)
  })

  it('takes the estimated tax off an amount to withdraw', () => {
    const result = breakdown(taxedSale, makeProfile({ investments: [doubling] }))
    expect(result.withdrawn).toBe(1000)
    expect(result.gain).toBeCloseTo(1000 * gainShare, 9)
    expect(result.tax).toBeCloseTo(1000 * gainShare * 0.3, 9)
    expect(result.deposited).toBeCloseTo(1000 * kept, 9)
    // The gain is reported whatever the rate.
    expect(
      breakdown({ ...taxedSale, tax_rate: 0 }, makeProfile({ investments: [doubling] })),
    ).toMatchObject({ gain: result.gain, tax: 0, deposited: 1000 })
  })

  it('adds the estimated tax on top of an amount to deposit', () => {
    const result = breakdown(
      { ...taxedSale, amount_basis: 'deposit' },
      makeProfile({ investments: [doubling] }),
    )
    expect(result.withdrawn).toBeCloseTo(1000 / kept, 9)
    expect(result.gain).toBeCloseTo((1000 / kept) * gainShare, 9)
    expect(result.tax).toBeCloseTo((1000 / kept) * gainShare * 0.3, 9)
    expect(result.deposited).toBeCloseTo(1000, 9)
    // Out of cash there is no gain to estimate.
    expect(
      breakdown(
        { ...taxedSale, from_asset_id: 'cash', to_asset_id: 'fund', amount_basis: 'deposit' },
        makeProfile({ cash_amount: 5000, investments: [doubling] }),
      ).tax,
    ).toBe(0)
  })

  it('adds exit fee, tax and entry fee on top of an amount to deposit', () => {
    const result = breakdown(
      { ...taxedSale, to_asset_id: 'other', amount_basis: 'deposit' },
      makeProfile({ investments: [{ ...doubling, exit_fee: 2 }, other] }),
    )
    // The tax is 30 % of the gain in what leaves, the exit fee 2 % of what
    // leaves, and 1 % of the rest is the entry fee.
    const gross = 1000 / 0.99 / (kept - 0.02)
    expect(result.withdrawn).toBeCloseTo(gross, 9)
    expect(result.exitFee).toBeCloseTo(gross * 0.02, 9)
    expect(result.tax).toBeCloseTo(gross * gainShare * 0.3, 9)
    expect(result.entryFee).toBeCloseTo(1000 / 0.99 - 1000, 9)
    expect(result.deposited).toBeCloseTo(1000, 9)
  })

  it('moves nothing when the source cannot cover an amount to deposit and its costs', () => {
    // In January 2026 the fund holds 1000 × 2^(13/12) ≈ 2119: the 2,100 to
    // deposit, but not the 2100 / (1 − 0.3 × gain share) that has to leave for it.
    const sale: Transfer = { ...taxedSale, amount: 2100, amount_basis: 'deposit' }
    const profile = makeProfile({ investments: [doubling], transfers: [sale] })
    expect(breakdown(sale, profile)).toMatchObject({ occurrences: 0, withdrawn: 0, deposited: 0 })
    const years = project(makePlan(), profile)
    expect(years[1].insufficientFundTransferIds).toEqual(['t2'])
    expect(years[1].cash).toBe(0)
    // As an amount to withdraw the same 2,100 leaves and lands less the tax.
    expect(breakdown({ ...sale, amount_basis: 'withdraw' }, profile).deposited).toBeCloseTo(
      2100 * kept,
      9,
    )
  })

  it('shows what a Max transfer sweeps on its date', () => {
    const result = breakdown(
      { ...switchFunds, amount: 0, transfer_all: true, amount_basis: 'deposit' },
      makeProfile({ investments: [fund, other] }),
    )
    expect(result.withdrawn).toBe(10_000)
    expect(result.exitFee).toBeCloseTo(200, 9)
    expect(result.deposited).toBeCloseTo(9800 * 0.99, 9)
  })

  it('previews the draft in place of the stored transfer with its id', () => {
    const profile = makeProfile({ cash_amount: 1500, investments: [etf], transfers: [oneTime] })
    // Both would not fit in 1,500: the stored one is replaced, not run twice.
    expect(breakdown({ ...oneTime, amount: 1200 }, profile).withdrawn).toBe(1200)
  })

  it('runs the draft where the stored transfer stands in the list', () => {
    // 1,000 of cash covers the first 800 and not the second.
    const first: Transfer = { ...oneTime, id: 'a', amount: 800 }
    const second: Transfer = { ...oneTime, id: 'b', amount: 800 }
    const profile = makeProfile({
      cash_amount: 1000,
      investments: [etf],
      transfers: [first, second],
    })
    const stopsAt = (id: string) => ({
      year: 2027,
      month: 6,
      sourceId: 'cash',
      item: { id, name: 'Once' },
    })
    // The first runs and the projection stops at the second, not at the draft.
    expect(breakdown(first, profile)).toMatchObject({
      occurrences: 1,
      withdrawn: 800,
      error: stopsAt('b'),
    })
    expect(breakdown(second, profile)).toMatchObject({
      occurrences: 0,
      withdrawn: 0,
      error: stopsAt('b'),
    })
    // A new transfer runs after the stored ones.
    const one = makeProfile({ cash_amount: 1000, investments: [etf], transfers: [first] })
    expect(breakdown({ ...oneTime, id: 'c', amount: 200 }, one)).toMatchObject({
      withdrawn: 200,
      error: undefined,
    })
    expect(breakdown({ ...oneTime, id: 'c', amount: 300 }, one)).toMatchObject({
      withdrawn: 0,
      error: stopsAt('c'),
    })
  })

  it('moves an amount to deposit between two investments, costs on top', () => {
    const sale: Transfer = { ...taxedSale, to_asset_id: 'other', amount_basis: 'deposit' }
    const profile = makeProfile({
      investments: [{ ...doubling, exit_fee: 2 }, other],
      transfers: [sale],
    })
    const balances = project(makePlan(), profile)[1].investmentsByItem
    // The 1,000 with its entry fee, exit fee and tax on top leaves the fund in
    // January 2026, 13 months in, and what stays doubles over the 11 months
    // left of the year.
    const gross = 1000 / 0.99 / (kept - 0.02)
    expect(balances.find((item) => item.id === 'other')?.value).toBeCloseTo(1000, 6)
    expect(balances.find((item) => item.id === 'fund')?.value).toBeCloseTo(
      (1000 * 2 ** (13 / 12) - gross) * 2 ** (11 / 12),
      6,
    )
  })

  it('scales a one-time inflation-adjusted amount forward to its month', () => {
    const result = breakdown({ ...oneTime, inflation_adjusted: true }, funded, {
      inflation_rate: 0.02,
    })
    // June 2027 is 29 months after the plan starts in January 2025.
    expect(result.withdrawn).toBeCloseTo(1000 * 1.02 ** (29 / 12), 6)
    expect(result.withdrawnReal).toBeCloseTo(1000, 9)
    expect(result.depositedReal).toBeCloseTo(1000, 9)
  })

  it('moves nothing for a one-time transfer outside the plan', () => {
    expect(breakdown({ ...oneTime, transaction_year: 2035 }, funded)).toMatchObject({
      occurrences: 0,
      first: undefined,
      last: undefined,
      withdrawn: 0,
    })
  })

  it('counts every month of a never-ending recurring transfer over the plan', () => {
    expect(breakdown(recurring, funded)).toMatchObject({
      occurrences: 72,
      first: { year: 2025, month: 1 },
      last: { year: 2030, month: 12 },
      withdrawn: 72_000,
      deposited: 72_000,
    })
  })

  it('stops counting at an at_specific_date end (inclusive of the end month)', () => {
    expect(
      breakdown({ ...recurring, end: 'at_specific_date', end_year: 2026, end_month: 6 }, funded),
    ).toMatchObject({ occurrences: 18, last: { year: 2026, month: 6 }, withdrawn: 18_000 })
  })

  it('stops counting at a when_age_is end the month before the birthday', () => {
    // Born July 1990: 36 in July 2026, so 2025 and January–June 2026 count.
    const result = breakdown(
      { ...recurring, end: 'when_age_is', end_age: 36 },
      { ...funded, birth_date: '1990-07-01' },
    )
    expect(result.occurrences).toBe(18)
    expect(result.withdrawn).toBe(18_000)
  })

  it('grows the amounts with inflation while today’s money stays flat', () => {
    const result = breakdown({ ...recurring, inflation_adjusted: true }, funded, {
      inflation_rate: 0.02,
    })
    expect(result.occurrences).toBe(72)
    // Month k of the plan pays 1000 * 1.02^(k/12).
    let nominal = 0
    for (let k = 0; k < 72; k++) nominal += 1000 * 1.02 ** (k / 12)
    expect(result.withdrawn).toBeCloseTo(nominal, 6)
    expect(result.withdrawnReal).toBeCloseTo(72_000, 6)
  })

  it('counts yearly transfers once per plan year', () => {
    expect(breakdown({ ...recurring, frequency: 'yearly' }, funded)).toMatchObject({
      occurrences: 6,
      withdrawn: 6000,
    })
  })

  it.each([
    ['yearly', 2, 3, 3000],
    ['yearly', 3, 2, 2000],
    ['monthly', 24, 3, 3000],
    ['monthly', 5, 14, 14_400],
  ] as const)(
    'counts a transfer every %s × %i as %i occurrences',
    (frequency, repeat_every, occurrences, withdrawn) => {
      const result = breakdown({ ...recurring, frequency, repeat_every }, funded)
      expect(result.occurrences).toBe(occurrences)
      expect(result.withdrawn).toBeCloseTo(withdrawn, 6)
    },
  )

  it('counts a yearly transfer that runs for part of a year as one', () => {
    // September to December 2027 pays four twelfths of the yearly 1,200.
    expect(
      breakdown(
        {
          ...recurring,
          amount: 1200,
          frequency: 'yearly',
          start: 'at_specific_date',
          start_year: 2027,
          start_month: 9,
          end: 'at_specific_date',
          end_year: 2027,
          end_month: 12,
        },
        funded,
      ),
    ).toMatchObject({
      occurrences: 1,
      first: { year: 2027, month: 9 },
      last: { year: 2027, month: 12 },
      withdrawn: 400,
    })
  })

  it('counts weekly transfers by the weeks in the plan', () => {
    // Six years of 365.25 / 7 weeks each.
    const result = breakdown({ ...recurring, amount: 100, frequency: 'weekly' }, funded)
    expect(result.occurrences).toBe(313)
    expect(result.withdrawn).toBeCloseTo(((100 * 365.25) / 7) * 6, 6)
  })

  it('counts a recurring Max once for each month it had something to sweep', () => {
    // The first month empties the fund, which does not grow back.
    expect(
      breakdown(
        { ...recurring, from_asset_id: 'fund', to_asset_id: 'cash', amount: 0, transfer_all: true },
        makeProfile({ investments: [fund] }),
      ),
    ).toMatchObject({
      occurrences: 1,
      first: { year: 2025, month: 1 },
      last: { year: 2025, month: 1 },
      withdrawn: 10_000,
      exitFee: 200,
      deposited: 9800,
    })
  })

  it('leaves out the months the source could not cover', () => {
    expect(
      breakdown(recurring, makeProfile({ cash_amount: 2500, investments: [etf] })),
    ).toMatchObject({ occurrences: 2, last: { year: 2025, month: 2 }, withdrawn: 2000 })
  })

  it('reports the error the projection stops at with it', () => {
    // docs/product/projections.md, worked example 22.
    expect(breakdown(oneTime, funded).error).toBeUndefined()
    expect(
      breakdown(recurring, makeProfile({ cash_amount: 2500, investments: [etf] })).error,
    ).toEqual({ year: 2025, month: 3, sourceId: 'cash', item: { id: 't1', name: 'Monthly' } })
    // An amount to deposit the source holds, but not with its tax on top.
    expect(
      breakdown(
        { ...taxedSale, amount: 2100, amount_basis: 'deposit' },
        makeProfile({ investments: [doubling] }),
      ).error,
    ).toMatchObject({ year: 2026, month: 1, sourceId: 'fund', item: { id: 't2' } })
    // A Max transfer out of an empty source moves nothing and is no error.
    expect(
      breakdown({ ...oneTime, amount: 0, transfer_all: true }, makeProfile({ investments: [etf] }))
        .error,
    ).toBeUndefined()
  })

  it('counts the gain from a purchase by age, and from the plan start for one before it', () => {
    const sale: Transfer = {
      ...taxedSale,
      transaction_year: 2029,
      tax_rate: 25,
      amount_basis: 'deposit',
    }
    const grossOf = (investment: ProfileInvestment) =>
      breakdown(sale, makeProfile({ cash_amount: 100_000, birth_date: '1980-01-01' }), {
        investments: [investment],
      }).withdrawn
    // Bought at 47 (January 2027) at its balance, grown 24 months at 7 % by
    // the sale: 1 − 1.07^−2 of the gross is gain.
    expect(
      grossOf({
        id: 'fund',
        name: 'Fund',
        balance: 20_000,
        apy: 7,
        start: 'when_age_is',
        start_age: 47,
      }),
    ).toBeCloseTo(1000 / (1 - (1 - 1.07 ** -2) * 0.25), 6)
    // Bought before the plan: its balance at the plan start is the cost
    // basis, grown 49 months by January 2029.
    expect(
      grossOf({
        id: 'fund',
        name: 'Fund',
        balance: 20_000,
        apy: 7,
        start: 'at_specific_date',
        start_year: 2020,
      }),
    ).toBeCloseTo(1000 / (1 - (1 - 1.07 ** -(49 / 12)) * 0.25), 6)
  })
})

describe('summarizeCashFlow', () => {
  const recurring: Expense = {
    id: 'e1',
    name: 'Rent',
    amount: 1000,
    schedule: 'recurring',
    frequency: 'monthly',
    start: 'immediately',
    end: 'never',
    change_over_time: 'none',
  }
  const oneTime: Expense = {
    id: 'e2',
    name: 'New car',
    amount: 1000,
    schedule: 'one_time',
    transaction_year: 2027,
    transaction_month: 6,
  }

  it('counts a one-time expense once at face value without inflation', () => {
    expect(summarizeCashFlow(oneTime, makePlan(), undefined)).toEqual({
      occurrences: 1,
      nominalTotal: 1000,
      realTotal: 1000,
    })
  })

  it('scales a one-time inflation-adjusted expense forward to its transaction year', () => {
    const result = summarizeCashFlow(
      { ...oneTime, inflation_adjusted: true },
      makePlan({ inflation_rate: 0.02 }),
      undefined,
    )
    expect(result.occurrences).toBe(1)
    // June 2027 is 29 months after the plan starts in January 2025.
    expect(result.nominalTotal).toBeCloseTo(1000 * 1.02 ** (29 / 12), 6)
    expect(result.realTotal).toBe(1000)
  })

  it('reports zero occurrences for a one-time expense outside the plan', () => {
    expect(
      summarizeCashFlow({ ...oneTime, transaction_year: 2035 }, makePlan(), undefined),
    ).toEqual({ occurrences: 0, nominalTotal: 0, realTotal: 0 })
  })

  it('counts every month of a never-ending recurring expense over the plan', () => {
    expect(summarizeCashFlow(recurring, makePlan(), undefined)).toEqual({
      occurrences: 72,
      nominalTotal: 72000,
      realTotal: 72000,
    })
  })

  it("shrinks a flow that does not follow inflation month by month in today's money", () => {
    const result = summarizeCashFlow(
      { ...recurring, end: 'at_specific_date', end_year: 2025, end_month: 3 },
      makePlan({ inflation_rate: 0.02 }),
      undefined,
    )
    // January to March 2025, paid as entered: 1,000 + 998.35 + 996.70.
    expect(result.nominalTotal).toBe(3000)
    expect(result.realTotal).toBeCloseTo(
      1000 + 1000 / 1.02 ** (1 / 12) + 1000 / 1.02 ** (2 / 12),
      6,
    )
    expect(result.realTotal).toBeCloseTo(2995.06, 2)
  })

  it('stops counting at an at_specific_date end (inclusive of the end month)', () => {
    const result = summarizeCashFlow(
      { ...recurring, end: 'at_specific_date', end_year: 2026, end_month: 6 },
      makePlan(),
      undefined,
    )
    expect(result).toEqual({ occurrences: 18, nominalTotal: 18000, realTotal: 18000 })
  })

  it('stops counting at a when_age_is end the month before the birthday', () => {
    // Born July 1990: 36 in July 2026, so 2025 and January–June 2026 count.
    const result = summarizeCashFlow(
      { ...recurring, end: 'when_age_is', end_age: 36 },
      makePlan(),
      '1990-07-01',
    )
    expect(result.occurrences).toBe(18)
    expect(result.nominalTotal).toBe(18000)
  })

  it('grows the nominal total with inflation while the real total stays flat', () => {
    const result = summarizeCashFlow(
      { ...recurring, inflation_adjusted: true },
      makePlan({ inflation_rate: 0.02 }),
      undefined,
    )
    expect(result.occurrences).toBe(72)
    // Month k of the plan pays 1000 * 1.02^(k/12).
    let nominal = 0
    for (let k = 0; k < 72; k++) nominal += 1000 * 1.02 ** (k / 12)
    expect(result.nominalTotal).toBeCloseTo(nominal, 6)
    expect(result.realTotal).toBe(72000)
  })

  // Six plan years: the count is summed unrounded and rounded once.
  it.each([
    ['yearly', 2, 3, 3000],
    ['yearly', 3, 2, 2000],
    ['monthly', 24, 3, 3000],
    ['monthly', 5, 14, 14_400],
  ] as const)(
    'counts a flow every %s × %i as %i occurrences',
    (frequency, repeat_every, occurrences, total) => {
      const summary = summarizeCashFlow(
        { ...recurring, frequency, repeat_every },
        makePlan(),
        undefined,
      )
      expect(summary.occurrences).toBe(occurrences)
      expect(summary.nominalTotal).toBeCloseTo(total, 6)
    },
  )

  it('counts a flow that pays less than one whole payment once', () => {
    // 1,000 every 5 years over a two-year plan: two fifths of a payment.
    const summary = summarizeCashFlow(
      { ...recurring, frequency: 'yearly', repeat_every: 5 },
      makePlan({ end_date: '2026-01-01' }),
      undefined,
    )
    expect(summary.occurrences).toBe(1)
    expect(summary.nominalTotal).toBeCloseTo(400, 6)
  })

  it('counts yearly incomes once per plan year', () => {
    const income: Income = {
      ...recurring,
      id: 'i1',
      name: 'Bonus',
      schedule: 'recurring',
      frequency: 'yearly',
    }
    expect(summarizeCashFlow(income, makePlan(), undefined)).toEqual({
      occurrences: 6,
      nominalTotal: 6000,
      realTotal: 6000,
    })
  })

  it('grows a recurring expense with change_over_time alongside inflation', () => {
    const result = summarizeCashFlow(
      {
        ...recurring,
        inflation_adjusted: true,
        change_over_time: 'increase_yearly',
        change_percentage: 100,
      },
      makePlan({ inflation_rate: 0 }),
      undefined,
    )
    expect(result.occurrences).toBe(72)
    // 12000 * (1 + 2 + 4 + ... + 2^5) = 12000 * 63
    expect(result.nominalTotal).toBe(756_000)
    expect(result.realTotal).toBe(756_000)
  })
})

describe('one-time cash flows in the projection', () => {
  const oneTimeExpense: Expense = {
    id: 'e1',
    name: 'New car',
    amount: 1000,
    schedule: 'one_time',
    transaction_year: 2027,
    transaction_month: 6,
  }

  it('subtracts a one-time expense from cash in its transaction year only', () => {
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 1000, expenses: [oneTimeExpense] }),
    )
    const year2027 = result.find((r) => r.year === 2027)
    expect(year2027?.cash).toBeCloseTo(0, 6)
    expect(year2027?.totalExpenses).toBeCloseTo(1000, 6)
    const year2026 = result.find((r) => r.year === 2026)
    expect(year2026?.cash).toBeCloseTo(1000, 6)
    expect(year2026?.totalExpenses).toBe(0)
  })

  it('scales a one-time inflation-adjusted expense from plan start to the transaction year', () => {
    const result = project(
      makePlan({ inflation_rate: 0.02 }),
      makeProfile({
        cash_amount: 10_000,
        expenses: [{ ...oneTimeExpense, inflation_adjusted: true }],
      }),
    )
    const year2027 = result.find((r) => r.year === 2027)
    // 1000 * 1.02^(29/12) nominal in June 2027, deflated back by the same
    // factor → 1000 real.
    expect(year2027?.totalExpenses).toBeCloseTo(1000, 4)
    // Cash is what is left of 10,000 nominal after that payment, at the end
    // of 2027: three years of inflation in.
    expect(year2027?.cash).toBeCloseTo((10_000 - 1000 * 1.02 ** (29 / 12)) / 1.02 ** 3, 4)
  })

  it('adds a one-time income to cash in its transaction year only', () => {
    const oneTimeIncome: Income = {
      id: 'i1',
      name: 'Lottery',
      amount: 5000,
      schedule: 'one_time',
      transaction_year: 2028,
      transaction_month: 3,
    }
    const result = project(makePlan(), makeProfile({ incomes: [oneTimeIncome] }))
    const year2028 = result.find((r) => r.year === 2028)
    expect(year2028?.totalIncome).toBeCloseTo(5000, 6)
    expect(year2028?.cash).toBeCloseTo(5000, 6)
    const year2027 = result.find((r) => r.year === 2027)
    expect(year2027?.totalIncome).toBe(0)
  })

  it('flags a one-time expense when cash cannot cover it', () => {
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 100, expenses: [{ ...oneTimeExpense, amount: 2000 }] }),
    )
    const year2027 = result.find((r) => r.year === 2027)
    expect(year2027?.insufficientFundExpenseIds).toContain('e1')
  })
})

describe('estimated tax on a transfer out of an investment', () => {
  // Doubles every year. The 1,000 it opens with is its cost basis, so in
  // January 2026, thirteen months in, the rest of it is gain.
  const doubling: ProfileInvestment[] = [{ id: 'i1', name: 'Fund', balance: 1000, apy: 100 }]
  // What is left of a withdrawal after 30 % tax on its gain.
  const kept = 1 - 0.3 * (1 - 2 ** (-13 / 12))
  function sell(year: number, deduct = true): Transfer {
    return {
      id: 't1',
      name: 'Sell',
      from_asset_id: 'i1',
      to_asset_id: 'cash',
      amount: 1000,
      schedule: 'one_time',
      transaction_year: year,
      transaction_month: 1,
      deduct_tax: deduct,
      tax_rate: 30,
      amount_basis: 'deposit',
    }
  }

  it('takes the tax off an amount to withdraw', () => {
    const result = project(
      makePlan(),
      makeProfile({
        cash_amount: 0,
        investments: doubling,
        transfers: [{ ...sell(2026), amount_basis: 'withdraw' }],
      }),
    )
    // The fund loses the 1000 as entered and cash gets it less the tax.
    expect(result[1].cash).toBeCloseTo(1000 * kept, 6)
    expect(result[1].investments).toBeCloseTo((2000 * grown(100, 1) - 1000) * grown(100, 11), 6)
  })

  it('withdraws an amount to deposit plus the tax on the gain share above the cost basis', () => {
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 0, investments: doubling, transfers: [sell(2026)] }),
    )
    // Cash gets the 1000 as entered; the fund loses 1000 / (1 − 0.3 × gain
    // share) in January, after its January growth, so the tax is covered.
    expect(result[1].cash).toBeCloseTo(1000, 6)
    expect(result[1].investments).toBeCloseTo(
      (2000 * grown(100, 1) - 1000 / kept) * grown(100, 11),
      6,
    )
  })

  it('charges nothing in the year the plan starts, or without the switch', () => {
    const atStart = project(
      makePlan(),
      makeProfile({ cash_amount: 0, investments: doubling, transfers: [sell(2025)] }),
    )
    expect(atStart[0].cash).toBeCloseTo(1000, 6)
    const off = project(
      makePlan(),
      makeProfile({ cash_amount: 0, investments: doubling, transfers: [sell(2026, false)] }),
    )
    expect(off[1].cash).toBeCloseTo(1000, 6)
  })

  it('applies to a Max transfer on whatever the source holds', () => {
    const result = project(
      makePlan(),
      makeProfile({
        cash_amount: 0,
        investments: doubling,
        transfers: [{ ...sell(2026), amount: 0, transfer_all: true }],
      }),
    )
    // All of it swept in January 2026, its gain taxed at 30 %.
    expect(result[1].cash).toBeCloseTo(2000 * grown(100, 1) * kept, 6)
  })
})

describe('age-based timing at the birthday month', () => {
  const salary: Income = {
    id: 'salary',
    name: 'Salary',
    amount: 5000,
    schedule: 'recurring',
    frequency: 'monthly',
    start: 'immediately',
    end: 'when_age_is',
    end_age: 60,
    change_over_time: 'none',
  }
  const pension: Income = {
    ...salary,
    id: 'pension',
    name: 'Pension',
    start: 'when_age_is',
    start_age: 60,
    end: 'never',
  }
  const plan = { start_date: '2038-01-01', end_date: '2040-12-01' }

  it('hands over from an income ending at an age to one starting at it with no overlap', () => {
    const profile = makeProfile({ birth_date: '1979-03-01', incomes: [salary, pension] })
    const years = project(makePlan(plan), profile)
    // 60 in March 2039: two months of salary, then ten of pension.
    expect(years[1].cash - years[0].cash).toBeCloseTo(60_000, 6)
    expect(summarizeCashFlow(salary, makePlan(plan), '1979-03-01').occurrences).toBe(14)
    expect(summarizeCashFlow(pension, makePlan(plan), '1979-03-01').occurrences).toBe(22)
  })

  it('hands over between transfers the same way', () => {
    const drawdown: Transfer = {
      id: 'draw',
      name: 'Drawdown',
      from_asset_id: 'inv1',
      to_asset_id: 'cash',
      amount: 5000,
      schedule: 'recurring',
      frequency: 'monthly',
      start: 'immediately',
      end: 'when_age_is',
      end_age: 60,
      change_over_time: 'none',
    }
    const years = project(
      makePlan(plan),
      makeProfile({
        birth_date: '1979-03-01',
        investments: [{ id: 'inv1', name: 'Fund', balance: 1_000_000, apy: 0 }],
        transfers: [
          drawdown,
          {
            ...drawdown,
            id: 'bigger',
            amount: 8000,
            start: 'when_age_is',
            start_age: 60,
            end: 'never',
          },
        ],
      }),
    )
    // 60 in March 2039: two months at 5,000, then ten at 8,000.
    expect(years[1].cash - years[0].cash).toBeCloseTo(90_000, 6)
    expect(years[0].investments - years[1].investments).toBeCloseTo(90_000, 6)
  })

  it('ends a flow before the year it would reach the age with a January birthday', () => {
    const years = project(
      makePlan(plan),
      makeProfile({ birth_date: '1979-01-01', incomes: [salary] }),
    )
    expect(years[0].cash).toBeCloseTo(60_000, 6)
    expect(years[1].cash - years[0].cash).toBeCloseTo(0, 6)
  })
})

describe('opening cash', () => {
  it("opens at the plan's own cash amount: copied from the profile at creation, edited since", () => {
    const profile = makeProfile({ cash_amount: 1000 })
    expect(project(makePlan({ cash_amount: 250 }), profile)[0].cash).toBe(250)
    expect(project(makePlan(), profile)[0].cash).toBe(1000)
    expect(project(makePlan(), makeProfile())[0].cash).toBe(0)
  })
})

describe("the plan's own copy", () => {
  const flow: Income = {
    id: 'f',
    name: 'Flow',
    amount: 100,
    schedule: 'recurring',
    frequency: 'monthly',
    start: 'immediately',
    end: 'never',
    change_over_time: 'none',
  }

  it('projects items the plan added, which financial data never had', () => {
    const result = project(
      makePlan({
        incomes: [{ ...flow, id: 'i' }],
        investments: [{ id: 'v', name: 'ETF', balance: 100, apy: 0 }],
      }),
      makeProfile({ cash_amount: 1000 }),
    )
    expect(result[0].totalIncome).toBe(1200)
    expect(result[0].investments).toBe(100)
  })

  it("projects the plan's copy of an item, not what financial data says now", () => {
    const result = project(
      makePlan({ investments: [{ id: 'v', name: 'ETF', balance: 900, apy: 0 }] }),
      makeProfile({ investments: [{ id: 'v', name: 'ETF', balance: 100, apy: 0 }] }),
    )
    expect(result[0].investments).toBe(900)
  })

  it("honours the plan's transfer into an investment it added", () => {
    const result = project(
      makePlan({
        investments: [{ id: 'inv1', name: 'Stocks', balance: 0, apy: 0 }],
        transfers: [
          {
            id: 'own',
            name: 'Buy',
            from_asset_id: 'cash',
            to_asset_id: 'inv1',
            schedule: 'one_time',
            transaction_year: 2026,
            transaction_month: 1,
            amount: 1000,
          },
        ],
      }),
      makeProfile({ cash_amount: 5000 }),
    )
    expect(result[2].cash).toBeCloseTo(4000, 6)
    expect(result[2].investments).toBeCloseTo(1000, 6)
  })
})

describe('liability start and pay-off', () => {
  it('defers a liability until its planned start month', () => {
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 1000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 250,
        remaining_term: 4,
        start: 'at_specific_date',
        start_year: 2027,
        start_month: 1,
      },
    ]
    const result = project(
      makePlan({ start_date: '2025-01-01', end_date: '2030-01-01', liabilities }),
      makeProfile(),
    )
    expect(result.map((r) => Math.round(r.liabilities))).toEqual([0, 0, 1000, 750, 500, 250])
  })

  it('ignores a start on debt the user already carries', () => {
    // The plan's copy of the loan stores a start of January 2027: the loan is
    // owed from the plan's first month.
    const existing: ProfileLiability = {
      id: 'l1',
      name: 'Loan',
      outstanding_balance: 1000,
      installment_frequency: 'yearly',
      annual_rate: 0,
      installment_amount: 250,
      remaining_term: 4,
    }
    const deferred: ProfileLiability = {
      ...existing,
      start: 'at_specific_date',
      start_year: 2027,
      start_month: 1,
    }
    const result = project(
      makePlan({ liabilities: [deferred] }),
      makeProfile({ cash_amount: 1000, liabilities: [existing] }),
    )
    expect(result.map((r) => r.liabilities)).toEqual([750, 500, 250, 0, 0, 0])
    expect(result.map((r) => r.cash)).toEqual([750, 500, 250, 0, 0, 0])
    expect(result.map((r) => r.netWorth)).toEqual([0, 0, 0, 0, 0, 0])
  })

  const loan: ProfileLiability = {
    id: 'l1',
    name: 'Loan',
    outstanding_balance: 1000,
    installment_frequency: 'yearly',
    annual_rate: 0,
    installment_amount: 250,
    remaining_term: 4,
  }
  const plan = makePlan({ start_date: '2025-01-01', end_date: '2030-01-01' })

  it('ignores a start at an age on debt the user already carries', () => {
    // Born in March 1979: 48 in March 2027.
    const result = project(
      { ...plan, liabilities: [{ ...loan, start: 'when_age_is', start_age: 48 }] },
      makeProfile({ cash_amount: 1000, birth_date: '1979-03-15', liabilities: [loan] }),
    )
    expect(result.map((r) => r.liabilities)).toEqual([750, 500, 250, 0, 0, 0])
    expect(result.map((r) => r.cash)).toEqual([750, 500, 250, 0, 0, 0])
    expect(result.map((r) => r.netWorth)).toEqual([0, 0, 0, 0, 0, 0])
  })

  it('pays the principal of a loan the plan takes on into cash in its start year (#322)', () => {
    const liabilities: ProfileLiability[] = [
      { ...loan, start: 'at_specific_date', start_year: 2027, start_month: 1 },
    ]
    const result = project({ ...plan, liabilities }, makeProfile())
    // Borrowed in January 2027, repaid each January from 2028.
    expect(result.map((r) => Math.round(r.cash))).toEqual([0, 0, 1000, 750, 500, 250])
    expect(result.map((r) => Math.round(r.netWorth))).toEqual([0, 0, 0, 0, 0, 0])
    expect(result.map((r) => r.totalIncome)).toEqual([0, 0, 0, 0, 0, 0])
  })

  it('pays the principal in the first year when the loan starts with the plan', () => {
    const liabilities: ProfileLiability[] = [{ ...loan }]
    const result = project({ ...plan, liabilities }, makeProfile())
    expect(result.map((r) => Math.round(r.cash))).toEqual([1000, 750, 500, 250, 0, 0])
  })

  it('adds nothing to cash for a loan the user already carries', () => {
    const result = project(plan, makeProfile({ liabilities: [loan] }))
    expect(result.map((r) => Math.round(r.cash))).toEqual([0, 0, 0, 0, 0, 0])
    expect(result.map((r) => Math.round(r.liabilities))).toEqual([750, 500, 250, 0, 0, 0])
  })

  it("adds nothing to cash for the plan's override of a loan the user already carries (#347)", () => {
    // Editing the loan inside the plan puts an override under the same id on
    // the plan; it is still debt the user has, not new borrowing.
    const result = project(
      { ...plan, liabilities: [{ ...loan, name: 'Renamed', installment_amount: 500 }] },
      makeProfile({ liabilities: [loan] }),
    )
    expect(result.map((r) => Math.round(r.cash))).toEqual([0, 0, 0, 0, 0, 0])
    expect(result.map((r) => Math.round(r.liabilities))).toEqual([500, 0, 0, 0, 0, 0])
  })

  it('pays nothing in when a planned pay-off precedes the start, since the loan never goes live', () => {
    const payOff = { pay_off: 'at_specific_date' as const, pay_off_month: 1 }
    const beforePlan: ProfileLiability[] = [{ ...loan, ...payOff, pay_off_year: 2020 }]
    let result = project({ ...plan, liabilities: beforePlan }, makeProfile())
    expect(result.map((r) => Math.round(r.cash))).toEqual([0, 0, 0, 0, 0, 0])
    expect(result.map((r) => Math.round(r.liabilities))).toEqual([0, 0, 0, 0, 0, 0])
    expect(result.map((r) => Math.round(r.netWorth))).toEqual([0, 0, 0, 0, 0, 0])

    const beforeStart: ProfileLiability[] = [
      {
        ...loan,
        start: 'at_specific_date',
        start_year: 2028,
        start_month: 1,
        ...payOff,
        pay_off_year: 2026,
      },
    ]
    result = project({ ...plan, liabilities: beforeStart }, makeProfile())
    expect(result.map((r) => Math.round(r.cash))).toEqual([0, 0, 0, 0, 0, 0])
    expect(result.map((r) => Math.round(r.liabilities))).toEqual([0, 0, 0, 0, 0, 0])
  })

  it('pays a loan dated before the plan in at plan start', () => {
    const liabilities: ProfileLiability[] = [
      { ...loan, start: 'at_specific_date', start_year: 2020, start_month: 1 },
    ]
    const result = project({ ...plan, liabilities }, makeProfile())
    expect(result.map((r) => Math.round(r.cash))).toEqual([1000, 750, 500, 250, 0, 0])
    expect(result.map((r) => Math.round(r.liabilities))).toEqual([1000, 750, 500, 250, 0, 0])
  })

  it('leaves net worth unchanged by the loan under inflation too', () => {
    const liabilities: ProfileLiability[] = [
      { ...loan, start: 'at_specific_date', start_year: 2027, start_month: 1 },
    ]
    const inflated = makePlan({
      start_date: '2025-01-01',
      end_date: '2030-01-01',
      inflation_rate: 5,
    })
    const result = project({ ...inflated, liabilities }, makeProfile())
    expect(result.map((r) => Math.round(r.netWorth))).toEqual([0, 0, 0, 0, 0, 0])
    expect(result.map((r) => r.cash)).toEqual(result.map((r) => r.liabilities))
  })

  it('settles the remaining balance in the planned pay-off month', () => {
    const liabilities: ProfileLiability[] = [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 1000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 250,
        remaining_term: 8,
        pay_off: 'at_specific_date',
        pay_off_year: 2027,
        pay_off_month: 1,
      },
    ]
    const result = project(
      makePlan({ start_date: '2025-01-01', end_date: '2030-01-01' }),
      makeProfile({ liabilities }),
    )
    expect(result.map((r) => Math.round(r.liabilities))).toEqual([750, 500, 0, 0, 0, 0])
  })
})

describe('a loan follows its start and pay-off month', () => {
  // 1,200 at 0%, 100 a month for a year.
  const monthly: ProfileLiability = {
    id: 'l1',
    name: 'Loan',
    outstanding_balance: 1200,
    installment_frequency: 'monthly',
    annual_rate: 0,
    installment_amount: 100,
    remaining_term: 12,
    remaining_term_unit: 'months',
  }
  const startingIn = (year: number, month: number): ProfileLiability => ({
    ...monthly,
    start: 'at_specific_date',
    start_year: year,
    start_month: month,
  })

  it('takes a loan out in its start month and pays it from there', () => {
    const result = project(makePlan({ liabilities: [startingIn(2026, 12)] }), makeProfile())
    // December 2026 borrows 1,200 and pays the first 100; the other eleven
    // installments are paid by November 2027.
    expect(result.map((r) => r.liabilities)).toEqual([0, 1100, 0, 0, 0, 0])
    expect(result.map((r) => r.cash)).toEqual([0, 1100, 0, 0, 0, 0])
    expect(result.map((r) => r.totalInstallments)).toEqual([0, 100, 1100, 0, 0, 0])
  })

  it("takes a loan out later in the plan's first year", () => {
    const result = project(makePlan({ liabilities: [startingIn(2025, 7)] }), makeProfile())
    // July to December 2025 is six installments.
    expect(result.map((r) => r.liabilities)).toEqual([600, 0, 0, 0, 0, 0])
    expect(result.map((r) => r.totalInstallments)).toEqual([600, 600, 0, 0, 0, 0])
  })

  it('takes a loan timed by an age out in the birthday month', () => {
    // Born in March 1979: 48 in March 2027, so ten installments that year.
    const atAge: ProfileLiability = { ...monthly, start: 'when_age_is', start_age: 48 }
    const result = project(
      makePlan({ liabilities: [atAge] }),
      makeProfile({ birth_date: '1979-03-15' }),
    )
    expect(result.map((r) => r.liabilities)).toEqual([0, 0, 200, 0, 0, 0])
    expect(result.map((r) => r.totalInstallments)).toEqual([0, 0, 1000, 200, 0, 0])
  })

  // 1,000 at 12%, 10 a month: the installment is the interest.
  const interestOnly: ProfileLiability = {
    id: 'l1',
    name: 'Loan',
    outstanding_balance: 1000,
    installment_frequency: 'monthly',
    annual_rate: 12,
    installment_amount: 10,
    remaining_term: 10,
  }
  const paidOffIn = (year: number, month: number): ProfileLiability => ({
    ...interestOnly,
    pay_off: 'at_specific_date',
    pay_off_year: year,
    pay_off_month: month,
  })

  it('settles a loan in its pay-off month', () => {
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 2000, liabilities: [paidOffIn(2026, 1)] }),
    )
    // 2025 pays twelve installments. January 2026 pays one more and the 1,000.
    expect(result.map(paidOnLoans)).toEqual([120, 1010, 0, 0, 0, 0])
    expect(result.map((r) => r.liabilities)).toEqual([1000, 0, 0, 0, 0, 0])
    expect(result.map((r) => r.cash)).toEqual([1880, 870, 870, 870, 870, 870])
  })

  it('pays nothing after a pay-off earlier in the year', () => {
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 2000, liabilities: [paidOffIn(2025, 6)] }),
    )
    // January to June is six installments, then the 1,000.
    expect(result.map(paidOnLoans)).toEqual([1060, 0, 0, 0, 0, 0])
    expect(result.map((r) => r.liabilities)).toEqual([0, 0, 0, 0, 0, 0])
  })

  it('never takes out a loan whose pay-off month is before its start month', () => {
    const liabilities: ProfileLiability[] = [
      { ...startingIn(2027, 6), pay_off: 'at_specific_date', pay_off_year: 2027, pay_off_month: 3 },
    ]
    const result = project(makePlan({ liabilities }), makeProfile())
    // Nothing is borrowed, so nothing is repaid either.
    expect(result.map((r) => r.totalInstallments)).toEqual([0, 0, 0, 0, 0, 0])
    expect(result.map((r) => r.cash)).toEqual([0, 0, 0, 0, 0, 0])
    expect(result.map((r) => r.liabilities)).toEqual([0, 0, 0, 0, 0, 0])
  })

  it('borrows and repays a loan paid off in the month it starts', () => {
    // An interest-only loan taken out and paid off in June 2027 pays one
    // installment of 10 and the 1,000.
    const liabilities: ProfileLiability[] = [
      {
        ...interestOnly,
        start: 'at_specific_date',
        start_year: 2027,
        start_month: 6,
        pay_off: 'at_specific_date',
        pay_off_year: 2027,
        pay_off_month: 6,
      },
    ]
    const result = project(makePlan({ liabilities }), makeProfile({ cash_amount: 100 }))
    expect(result.map(paidOnLoans)).toEqual([0, 0, 1010, 0, 0, 0])
    expect(result.map((r) => r.cash)).toEqual([100, 100, 90, 90, 90, 90])
    expect(result.map((r) => r.liabilities)).toEqual([0, 0, 0, 0, 0, 0])
  })

  // 1,000 at 12%, repaid at 120 a year: the installment is the year's interest.
  const yearly: ProfileLiability = {
    id: 'l1',
    name: 'Loan',
    outstanding_balance: 1000,
    installment_frequency: 'yearly',
    annual_rate: 12,
    installment_amount: 120,
    remaining_term: 10,
  }
  const yearlyPaidOffIn = (month: number, loan = yearly) =>
    project(
      makePlan(),
      makeProfile({
        cash_amount: 2000,
        liabilities: [
          { ...loan, pay_off: 'at_specific_date', pay_off_year: 2025, pay_off_month: month },
        ],
      }),
    )

  it('charges the interest of the part period at a pay-off between installments', () => {
    // No installment is due before December, so a pay-off in June owes six
    // months of the year's 120, and one in November eleven.
    expect(yearlyPaidOffIn(6).map(paidOnLoans)).toEqual([1060, 0, 0, 0, 0, 0])
    expect(yearlyPaidOffIn(6).map((r) => r.cash)).toEqual([940, 940, 940, 940, 940, 940])
    expect(paidOnLoans(yearlyPaidOffIn(11)[0])).toBe(1110)
    // In December the installment is due: it pays the year's interest.
    expect(paidOnLoans(yearlyPaidOffIn(12)[0])).toBe(1120)
  })

  it('counts the months of a yearly loan the plan takes on from its start month', () => {
    // Worked example 32: taken out in December 2026 and paid off in January
    // 2027, one month of the year's 120.
    const liabilities: ProfileLiability[] = [
      {
        ...yearly,
        start: 'at_specific_date',
        start_year: 2026,
        start_month: 12,
        pay_off: 'at_specific_date',
        pay_off_year: 2027,
        pay_off_month: 1,
      },
    ]
    const result = project(makePlan({ liabilities }), makeProfile({ cash_amount: 100 }))
    // No installment falls in December 2026; January 2027 pays 10 and the 1,000.
    expect(result.map(paidOnLoans)).toEqual([0, 0, 1010, 0, 0, 0])
    expect(result.map((r) => r.liabilities)).toEqual([0, 1000, 0, 0, 0, 0])
    expect(result.map((r) => r.cash)).toEqual([100, 1100, 90, 90, 90, 90])
  })

  it('ends a term that is not a whole number of periods in its last month', () => {
    // From July 2025, 18 months of yearly installments: one in June 2026, then
    // the term ends in December 2026 with half a period of interest.
    const loan: ProfileLiability = { ...yearly, remaining_term: 18, remaining_term_unit: 'months' }
    const run = (edits: Partial<ProfileLiability> = {}) =>
      project(
        makePlan({ start_date: '2025-07-01', end_date: '2029-01-01' }),
        makeProfile({ cash_amount: 2000, liabilities: [{ ...loan, ...edits }] }),
      )
    expect(run().map((r) => r.totalInstallments)).toEqual([0, 1180, 0, 0, 0])
    expect(run().map((r) => r.liabilities)).toEqual([1000, 0, 0, 0, 0])
    const paidOffAfterTerm = run({
      pay_off: 'at_specific_date',
      pay_off_year: 2027,
      pay_off_month: 3,
    })
    expect(paidOffAfterTerm.map((r) => r.totalInstallments)).toEqual([0, 1180, 0, 0, 0])
  })

  it('charges the interest of the part period when a sale settles the loan', () => {
    // An asset worth 5,000 with 1,000 owed, sold in June 2025: the sale pays
    // the 1,000 and six months of the year's 120.
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'House',
        value: 5000,
        status: 'financed',
        outstanding_balance: 1000,
        installment_frequency: 'yearly',
        annual_rate: 12,
        installment_amount: 120,
        remaining_term: 10,
        sale: 'at_specific_date',
        sale_year: 2025,
        sale_month: 6,
      },
    ]
    const result = project(makePlan(), makeProfile({ tangible_assets }))
    expect(paidOnLoans(result[0])).toBe(1060)
    expect(result[0].cash).toBe(3940)
    expect(result[0].netWorth).toBe(3940)
  })

  // Debt the user already carries: 1,000 at 0%, 10 a month.
  const carried: ProfileLiability = {
    ...monthly,
    outstanding_balance: 1000,
    installment_amount: 10,
  }
  const carriedPaidOffIn = (year: number, month: number) =>
    project(
      makePlan({
        start_date: '2025-06-01',
        liabilities: [
          { ...carried, pay_off: 'at_specific_date', pay_off_year: year, pay_off_month: month },
        ],
      }),
      makeProfile({ cash_amount: 5000, liabilities: [carried] }),
    )

  it("settles existing debt in the plan's first month when its pay-off is before it", () => {
    // The plan starts in June 2025 and the debt is still owed then: a pay-off
    // dated March pays June's installment and the rest in June.
    for (const result of [carriedPaidOffIn(2025, 3), carriedPaidOffIn(2024, 3)]) {
      expect(result.map(paidOnLoans)).toEqual([1000, 0, 0, 0, 0, 0])
      expect(result.map((r) => r.liabilities)).toEqual([0, 0, 0, 0, 0, 0])
      expect(result.map((r) => r.cash)).toEqual([4000, 4000, 4000, 4000, 4000, 4000])
      expect(result.map((r) => r.netWorth)).toEqual([4000, 4000, 4000, 4000, 4000, 4000])
    }
  })
})

describe('loan installment / term derivation', () => {
  const base = {
    outstanding_balance: 12000,
    installment_frequency: 'monthly' as const,
    annual_rate: 6,
  }

  it('derives the fully-amortizing installment for a term', () => {
    expect(installmentAmountForLoan({ ...base, remaining_term: 1 })).toBeCloseTo(1032.8, 1)
  })

  it('derives the term from an installment and back again', () => {
    const payment = installmentAmountForLoan({ ...base, remaining_term: 1 })
    expect(payment).toBeDefined()
    expect(
      termYearsForLoan({
        ...base,
        remaining_term: 0,
        installment_amount: payment as number,
      }),
    ).toBeCloseTo(1, 3)
  })

  it('handles a zero-rate loan linearly', () => {
    const terms = {
      outstanding_balance: 1200,
      installment_frequency: 'monthly' as const,
      annual_rate: 0,
      remaining_term: 1,
    }
    expect(installmentAmountForLoan(terms)).toBe(100)
    expect(termYearsForLoan({ ...terms, installment_amount: 100 })).toBe(1)
    expect(installmentAmountForLoan({ ...terms, outstanding_balance: 0 })).toBeUndefined()
    expect(termYearsForLoan({ ...terms, installment_amount: 0 })).toBeUndefined()
  })

  it('returns undefined when the payment cannot cover the period interest', () => {
    expect(
      termYearsForLoan({
        outstanding_balance: 12000,
        installment_frequency: 'monthly',
        annual_rate: 6,
        remaining_term: 0,
        installment_amount: 10,
      }),
    ).toBeUndefined()
  })
})

describe('per-item cash flows and investable net worth of a year', () => {
  const salary: Income = {
    id: 'inc1',
    name: 'Salary',
    amount: 1000,
    schedule: 'recurring',
    frequency: 'yearly',
    start: 'immediately',
    end: 'never',
    change_over_time: 'none',
  }
  const bonus: Income = {
    id: 'inc2',
    name: 'Bonus',
    amount: 500,
    schedule: 'one_time',
    transaction_year: 2026,
    transaction_month: 3,
  }
  const rent: Expense = {
    id: 'e1',
    name: 'Rent',
    amount: 300,
    schedule: 'recurring',
    frequency: 'yearly',
    start: 'immediately',
    end: 'never',
    change_over_time: 'none',
  }
  const loan: ProfileLiability = {
    id: 'l1',
    name: 'Car loan',
    outstanding_balance: 10_000,
    installment_frequency: 'monthly',
    annual_rate: 0,
    installment_amount: 200,
    remaining_term: 10,
  }

  it('lists the incomes and expenses active in the year, each with its amount', () => {
    const result = project(makePlan(), makeProfile({ incomes: [salary, bonus], expenses: [rent] }))
    expect(result[0].incomesByItem).toEqual([{ id: 'inc1', name: 'Salary', value: 1000 }])
    expect(result[1].incomesByItem).toEqual([
      { id: 'inc1', name: 'Salary', value: 1000 },
      { id: 'inc2', name: 'Bonus', value: 500 },
    ])
    expect(result[1].expensesByItem).toEqual([{ id: 'e1', name: 'Rent', value: 300 }])
  })

  it('deflates the per-item amounts like the totals', () => {
    const result = project(
      makePlan({ inflation_rate: 0.1 }),
      makeProfile({ incomes: [{ ...salary, change_over_time: 'none' }] }),
    )
    expect(result[2].incomesByItem[0].value).toBeCloseTo(result[2].totalIncome, 6)
  })

  it('lists property tax per taxed asset while it is held', () => {
    const house: ProfileTangibleAsset = {
      id: 't1',
      name: 'House',
      value: 1000,
      status: 'fully_owned',
      property_tax: 20,
      sale: 'at_specific_date',
      sale_year: 2026,
    }
    const result = project(makePlan(), makeProfile({ cash_amount: 500, tangible_assets: [house] }))
    expect(result[0].propertyTaxByItem).toEqual([{ id: 't1', name: 'House', value: 20 }])
    expect(result[2].propertyTaxByItem).toEqual([])
  })

  it('lists the installments paid in the year and their total', () => {
    const result = project(makePlan(), makeProfile({ cash_amount: 50_000, liabilities: [loan] }))
    expect(result[0].installmentsByItem).toEqual([{ id: 'l1', name: 'Car loan', value: 2400 }])
    expect(result[0].totalInstallments).toBeCloseTo(2400, 6)
    // 10,000 at 2,400 a year is paid off during 2029: nothing left in 2030.
    expect(result[5].installmentsByItem).toEqual([])
    expect(result[5].totalInstallments).toBe(0)
  })

  it("lists the plan's transfers with the amount that left the source, 0 when skipped", () => {
    const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'Stocks', balance: 0, apy: 0 }]
    const transfers: Transfer[] = [
      {
        id: 't1',
        name: 'Invest',
        from_asset_id: 'cash',
        to_asset_id: 'inv1',
        amount: 1000,
        schedule: 'recurring',
        frequency: 'yearly',
        start: 'immediately',
        end: 'never',
        change_over_time: 'none',
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 2000, investments, transfers }))
    // A twelfth leaves each month.
    expect(result[0].transfersByItem[0].value).toBeCloseTo(1000, 9)
    expect(result[1].transfersByItem[0].value).toBeCloseTo(1000, 9)
    // Cash is spent: the third year's transfers are skipped.
    expect(result[2].transfersByItem).toEqual([{ id: 't1', name: 'Invest', value: 0 }])
  })

  it("adds up a year's cash flow from incomes, expenses, property tax and installments", () => {
    // docs/product/projections.md, worked example 9.
    const result = project(
      makePlan(),
      makeProfile({
        cash_amount: 50_000,
        incomes: [{ ...salary, amount: 60_000 }],
        expenses: [{ ...rent, amount: 24_000 }],
        investments: [{ id: 'inv1', name: 'ETF', balance: 0, apy: 0 }],
        tangible_assets: [
          { id: 't1', name: 'House', value: 100_000, status: 'fully_owned', property_tax: 2000 },
        ],
        liabilities: [{ ...loan, outstanding_balance: 6000, installment_amount: 500 }],
        transfers: [
          {
            id: 'tr1',
            name: 'Invest',
            from_asset_id: 'cash',
            to_asset_id: 'inv1',
            amount: 10_000,
            schedule: 'recurring',
            frequency: 'yearly',
            start: 'immediately',
            end: 'never',
            change_over_time: 'none',
          },
        ],
      }),
    )
    expect(result[0].totalIncome).toBeCloseTo(60_000, 6)
    expect(result[0].totalExpenses).toBeCloseTo(26_000, 6)
    expect(result[0].totalInstallments).toBeCloseTo(6000, 6)
    expect(result[0].cashFlow).toBeCloseTo(28_000, 6)
    expect(result[0].transfersByItem).toEqual([{ id: 'tr1', name: 'Invest', value: 10_000 }])
    // The loan is paid off: its row is gone and the cash flow is 6,000 up.
    expect(result[1].installmentsByItem).toEqual([])
    expect(result[1].cashFlow).toBeCloseTo(34_000, 6)
  })

  const yearly = (
    id: string,
    from: string,
    to: string,
    amount: number,
    extra: Partial<Transfer> = {},
  ): Transfer => ({
    id,
    name: id,
    from_asset_id: from,
    to_asset_id: to,
    amount,
    schedule: 'recurring',
    frequency: 'yearly',
    start: 'immediately',
    end: 'never',
    change_over_time: 'none',
    ...extra,
  })

  it('lists the TER an investment pays each month and takes it off the cash flow', () => {
    const result = project(
      makePlan(),
      makeProfile({
        investments: [{ id: 'inv1', name: 'ETF', balance: 10_000, apy: 5, ter: 1 }],
      }),
    )
    // Each month the balance grows at 4% a year instead of 5%: the difference,
    // summed over the year's twelve months, is the fee.
    const gross = Math.pow(1.05, 1 / 12)
    const net = Math.pow(1.04, 1 / 12)
    const feesOver = (from: number) =>
      Array.from({ length: 12 }, (_, k) => 10_000 * Math.pow(net, from + k) * (gross - net)).reduce(
        (a, b) => a + b,
      )
    expect(result[0].investmentFeesByItem).toHaveLength(1)
    expect(result[0].investmentFeesByItem[0].value).toBeCloseTo(feesOver(0), 6)
    expect(result[0].investmentFeesByItem[0].value).toBeCloseTo(97.79, 2)
    expect(result[1].investmentFeesByItem[0].value).toBeCloseTo(101.71, 2)
    expect(result[1].cashFlow).toBeCloseTo(-feesOver(12), 6)
  })

  it('adds the entry and exit fees of a transfer to the fees of the investment that charges them', () => {
    const result = project(
      makePlan(),
      makeProfile({
        cash_amount: 10_000,
        investments: [
          {
            id: 'inv1',
            name: 'ETF',
            balance: 0,
            apy: 0,
            entry_fee: 2,
            entry_fee_type: 'percentage',
          },
          { id: 'inv2', name: 'Bonds', balance: 1000, apy: 0, exit_fee: 1 },
        ],
        transfers: [yearly('in', 'cash', 'inv1', 1000), yearly('out', 'inv2', 'cash', 500)],
      }),
    )
    expect(result[0].investmentFeesByItem).toEqual([
      { id: 'inv1', name: 'ETF', value: 20 },
      { id: 'inv2', name: 'Bonds', value: 5 },
    ])
    expect(result[0].cashFlow).toBeCloseTo(-25, 6)
  })

  it('lists a fixed entry fee of 20 on a one-time deposit as 20 of fees', () => {
    // docs/product/projections.md, worked example 10.
    const result = project(
      makePlan(),
      makeProfile({
        cash_amount: 10_000,
        investments: [
          { id: 'inv1', name: 'ETF', balance: 0, apy: 0, entry_fee: 20, entry_fee_type: 'fixed' },
        ],
        transfers: [
          {
            id: 'in',
            name: 'in',
            from_asset_id: 'cash',
            to_asset_id: 'inv1',
            amount: 1000,
            schedule: 'one_time',
            transaction_year: 2025,
            transaction_month: 6,
          },
        ],
      }),
    )
    expect(result[0].investmentFeesByItem).toEqual([{ id: 'inv1', name: 'ETF', value: 20 }])
    expect(result[0].cashFlow).toBeCloseTo(-20, 6)
  })

  it('lists the tax a transfer deducts and takes it off the cash flow', () => {
    const result = project(
      makePlan(),
      makeProfile({
        investments: [{ id: 'inv1', name: 'ETF', balance: 100_000, apy: 10 }],
        transfers: [
          {
            id: 'sell',
            name: 'sell',
            from_asset_id: 'inv1',
            to_asset_id: 'cash',
            amount: 1000,
            amount_basis: 'deposit',
            schedule: 'one_time',
            transaction_year: 2027,
            transaction_month: 1,
            deduct_tax: true,
            tax_rate: 15,
          },
        ],
      }),
    )
    // The 100,000 it opens with is its cost basis. Grown 25 months at 10% by
    // January 2027, 1 − 1.1^(−25/12) ≈ 18.0% of it is gain, taxed at 15%, so
    // 1,000 to deposit takes 1,000 / (1 − 0.15 × 0.180) out of the ETF.
    const tax = 27.763771402465
    expect(result[2].transfersByItem[0].value).toBeCloseTo(1000 + tax, 6)
    expect(result[2].transferTaxByItem).toHaveLength(1)
    expect(result[2].transferTaxByItem[0].id).toBe('sell')
    expect(result[2].transferTaxByItem[0].value).toBeCloseTo(tax, 6)
    expect(result[2].investmentFeesByItem).toEqual([])
    expect(result[2].cashFlow).toBeCloseTo(-tax, 6)
  })

  it('reports the investable net worth: cash plus investments minus standalone loans', () => {
    // docs/product/net-worth.md, worked example 1.
    const result = project(
      makePlan(),
      makeProfile({
        cash_amount: 100_000,
        investments: [{ id: 'inv1', name: 'ETF', balance: 400_000, apy: 0 }],
        tangible_assets: [
          {
            id: 't1',
            name: 'House',
            value: 5_000_000,
            status: 'financed',
            outstanding_balance: 3_000_000,
            installment_frequency: 'monthly',
            annual_rate: 0,
            installment_amount: 0,
            remaining_term: 30,
          },
        ],
        liabilities: [{ ...loan, outstanding_balance: 50_000, installment_amount: 0 }],
      }),
    )
    expect(result[0].netWorth).toBeCloseTo(2_450_000, 6)
    expect(result[0].investableNetWorth).toBeCloseTo(450_000, 6)
  })
})

describe('inflation by the month', () => {
  // docs/product/projections.md, "Inflation counts months".
  const plan = makePlan({ start_date: '2026-11-01', inflation_rate: 0.02 })
  const once = (year: number, month: number): Transfer => ({
    id: 't1',
    name: 'Once',
    from_asset_id: 'cash',
    to_asset_id: 'inv1',
    amount: 100,
    schedule: 'one_time',
    transaction_year: year,
    transaction_month: month,
    inflation_adjusted: true,
  })

  it('inflates a one-time amount by the months since the plan starts', () => {
    const profile = makeProfile({
      cash_amount: 1000,
      investments: [{ id: 'inv1', name: 'ETF', balance: 0, apy: 0 }],
    })
    const moved = (year: number, month: number) =>
      transferBreakdown(once(year, month), planFrom(profile, plan), profile)
    const nominal = (year: number, month: number) => moved(year, month).withdrawn
    expect(nominal(2026, 11)).toBe(100)
    expect(nominal(2026, 12)).toBeCloseTo(100 * 1.02 ** (1 / 12), 9)
    expect(nominal(2027, 1)).toBeCloseTo(100 * 1.02 ** (2 / 12), 9)
    expect(nominal(2027, 12)).toBeCloseTo(100 * 1.02 ** (13 / 12), 9)
    expect(moved(2027, 12).withdrawnReal).toBeCloseTo(100, 9)
  })

  it('inflates each month of a recurring flow by its own month', () => {
    const salary: Income = {
      id: 'inc1',
      name: 'Salary',
      amount: 1000,
      schedule: 'recurring',
      frequency: 'monthly',
      start: 'immediately',
      end: 'never',
      change_over_time: 'none',
      inflation_adjusted: true,
    }
    const result = project(makePlan({ inflation_rate: 0.12 }), makeProfile({ incomes: [salary] }))
    let nominal = 0
    for (let k = 0; k < 12; k++) nominal += 1000 * 1.12 ** (k / 12)
    // Plan starts in January 2025: the first year's months are 0..11 months
    // in. Cash at the end of December is deflated by a whole year.
    expect(result[0].cash).toBeCloseTo(nominal / 1.12, 6)
    // In today's money it is the amount entered.
    expect(result[0].totalIncome).toBeCloseTo(12_000, 6)
    expect(result[1].totalIncome).toBeCloseTo(12_000, 6)
  })

  it('pays an inflation-adjusted salary by its month and shows it as entered', () => {
    // docs/product/projections.md, worked example 10.
    const salary: Income = {
      id: 'inc1',
      name: 'Salary',
      amount: 1000,
      schedule: 'recurring',
      frequency: 'monthly',
      start: 'at_specific_date',
      start_year: 2026,
      start_month: 11,
      end: 'never',
      change_over_time: 'none',
      inflation_adjusted: true,
    }
    const result = project(
      makePlan({ start_date: '2026-11-01', end_date: '2028-01-01', inflation_rate: 0.02 }),
      makeProfile({ incomes: [salary] }),
    )
    // November and December 2026: 1,000 and 1,001.65, deflated at the end of
    // December, two months in.
    expect(result[0].cash).toBeCloseTo((1000 + 1000 * 1.02 ** (1 / 12)) / 1.02 ** (2 / 12), 6)
    expect(1000 * 1.02 ** (1 / 12)).toBeCloseTo(1001.65, 2)
    expect(1000 * 1.02 ** (2 / 12)).toBeCloseTo(1003.31, 2)
    expect(result[1].totalIncome).toBeCloseTo(12_000, 6)
  })

  it('deflates each month of a flow that does not follow inflation', () => {
    const rent: Expense = {
      id: 'e1',
      name: 'Rent',
      amount: 1000,
      schedule: 'recurring',
      frequency: 'monthly',
      start: 'immediately',
      end: 'never',
      change_over_time: 'none',
    }
    const result = project(
      makePlan({ inflation_rate: 0.12 }),
      makeProfile({ cash_amount: 100_000, expenses: [rent] }),
    )
    let real = 0
    for (let k = 12; k < 24; k++) real += 1000 / 1.12 ** (k / 12)
    expect(result[1].totalExpenses).toBeCloseTo(real, 6)
    expect(result[1].expensesByItem[0].value).toBeCloseTo(real, 6)
  })
})

describe("the plan's first year starts at its start month", () => {
  // docs/product/projections.md, "A projection starts in its start month".
  const plan = makePlan({ start_date: '2026-11-01', end_date: '2027-12-01' })
  const monthly = {
    schedule: 'recurring' as const,
    frequency: 'monthly' as const,
    start: 'immediately' as const,
    end: 'never' as const,
    change_over_time: 'none' as const,
  }
  const salary: Income = { id: 'inc1', name: 'Salary', amount: 1000, ...monthly }
  const rent: Expense = { id: 'e1', name: 'Rent', amount: 400, ...monthly }
  const invest: Transfer = {
    id: 't1',
    name: 'Invest',
    from_asset_id: 'cash',
    to_asset_id: 'inv1',
    amount: 500,
    ...monthly,
  }
  const investments: ProfileInvestment[] = [{ id: 'inv1', name: 'ETF', balance: 0, apy: 0 }]

  it('counts only the months from the start month', () => {
    const result = project(
      plan,
      makeProfile({
        cash_amount: 10_000,
        incomes: [salary],
        expenses: [rent],
        investments,
        transfers: [invest],
      }),
    )
    expect(result[0].totalIncome).toBe(2000)
    expect(result[0].totalExpenses).toBe(800)
    expect(result[0].transfersByItem).toEqual([{ id: 't1', name: 'Invest', value: 1000 }])
    expect(result[0].cash).toBe(10_000 + 2000 - 800 - 1000)
    expect(result[1].totalIncome).toBe(12_000)
  })

  it('starts a flow dated earlier in the first year at the start month', () => {
    const result = project(
      plan,
      makeProfile({
        incomes: [{ ...salary, start: 'at_specific_date', start_year: 2026, start_month: 3 }],
      }),
    )
    expect(result[0].totalIncome).toBe(2000)
  })

  it('skips a one-time item dated before the start month', () => {
    const result = project(
      plan,
      makeProfile({
        cash_amount: 10_000,
        expenses: [
          {
            id: 'e2',
            name: 'Car',
            amount: 5000,
            schedule: 'one_time',
            transaction_year: 2026,
            transaction_month: 3,
          },
        ],
      }),
    )
    expect(result[0].totalExpenses).toBe(0)
    expect(result[0].cash).toBe(10_000)
  })

  it('pays a loan from the start month and shifts the rest of its term', () => {
    const result = project(
      plan,
      makeProfile({
        cash_amount: 50_000,
        liabilities: [
          {
            id: 'l1',
            name: 'Car loan',
            outstanding_balance: 12_000,
            installment_frequency: 'monthly',
            annual_rate: 0,
            installment_amount: 1000,
            remaining_term: 1,
          },
        ],
      }),
    )
    // November and December 2026, then the remaining ten in 2027.
    expect(result[0].totalInstallments).toBe(2000)
    expect(result[0].liabilities).toBe(10_000)
    expect(result[1].totalInstallments).toBe(10_000)
    expect(result[1].liabilities).toBe(0)
  })

  it('charges the first year the property tax of its months', () => {
    const result = project(
      plan,
      makeProfile({
        cash_amount: 10_000,
        tangible_assets: [
          { id: 'h1', name: 'House', value: 120_000, status: 'fully_owned', property_tax: 1200 },
        ],
      }),
    )
    expect(result[0].propertyTaxByItem).toEqual([{ id: 'h1', name: 'House', value: 200 }])
    expect(result[1].propertyTaxByItem).toEqual([{ id: 'h1', name: 'House', value: 1200 }])
  })

  it("measures the first year's FI percent and runway on a year of its outflows", () => {
    // docs/product/projections.md, worked example 13.
    const rent: Expense = {
      id: 'exp1',
      name: 'Rent',
      amount: 1000,
      schedule: 'recurring',
      frequency: 'monthly',
      start: 'immediately',
      end: 'never',
      change_over_time: 'none',
    }
    const result = project(plan, makeProfile({ cash_amount: 120_000, expenses: [rent] }))
    // November and December 2026 cost 2,000, a level of 12,000 a year.
    expect(result[0].investableNetWorth).toBe(118_000)
    expect(result[0].runwayYears).toBeCloseTo(118_000 / 12_000, 6)
    expect(result[0].fiPercent).toBeCloseTo((118_000 / 300_000) * 100, 6)
    expect(result[1].runwayYears).toBeCloseTo(106_000 / 12_000, 6)
    expect(result[1].fiPercent).toBeCloseTo((106_000 / 300_000) * 100, 6)
  })

  it('does not warn about a flow that simply ended before the plan starts', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    project(
      plan,
      makeProfile({
        incomes: [
          {
            ...salary,
            start: 'at_specific_date',
            start_year: 2026,
            start_month: 3,
            end: 'at_specific_date',
            end_year: 2026,
            end_month: 6,
          },
        ],
      }),
    )
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('pays a yearly installment in the first year only when the year starts in January', () => {
    const loan = {
      id: 'l1',
      name: 'Loan',
      outstanding_balance: 1200,
      installment_frequency: 'yearly' as const,
      annual_rate: 0,
      installment_amount: 1200,
      remaining_term: 1,
    }
    const july = project(
      makePlan({ start_date: '2026-07-01', end_date: '2027-12-01' }),
      makeProfile({ cash_amount: 5000, liabilities: [loan] }),
    )
    expect(july[0].totalInstallments).toBe(0)
    expect(july[1].totalInstallments).toBe(1200)
  })

  it('counts the same months in the dialog previews', () => {
    const profile = makeProfile({ cash_amount: 10_000, investments })
    expect(transferBreakdown(invest, planFrom(profile, plan), profile)).toMatchObject({
      occurrences: 14,
      withdrawn: 7000,
    })
    expect(summarizeCashFlow(salary, plan, undefined)).toMatchObject({
      occurrences: 14,
      nominalTotal: 14_000,
    })
    expect(
      summarizeCashFlow(
        { ...rent, schedule: 'one_time', transaction_year: 2026, transaction_month: 3 },
        plan,
        undefined,
      ).occurrences,
    ).toBe(0)
  })
})

describe('the projection runs month by month', () => {
  // docs/product/projections.md, "The projection runs month by month".
  const november = makePlan({ start_date: '2026-11-01', end_date: '2027-12-01' })

  it('grows a balance from the start month, a month at a time', () => {
    const result = project(
      november,
      makeProfile({ investments: [{ id: 'inv1', name: 'ETF', balance: 10_000, apy: 6 }] }),
    )
    // November and December 2026, then all of 2027.
    expect(result[0].investments).toBeCloseTo(10_000 * 1.06 ** (2 / 12), 6)
    expect(result[1].investments).toBeCloseTo(10_000 * 1.06 ** (14 / 12), 6)
  })

  it('flags a month cash cannot cover, even when the year adds up', () => {
    const rent: Expense = {
      id: 'e1',
      name: 'Rent',
      amount: 100,
      schedule: 'recurring',
      frequency: 'monthly',
      start: 'immediately',
      end: 'never',
      change_over_time: 'none',
    }
    const bonus: Income = {
      id: 'inc1',
      name: 'Bonus',
      amount: 1200,
      schedule: 'one_time',
      transaction_year: 2025,
      transaction_month: 12,
    }
    const result = project(makePlan(), makeProfile({ incomes: [bonus], expenses: [rent] }))
    // The bonus pays the year's rent, but only in December: January is short.
    expect(result[0].insufficientFundExpenseIds).toEqual(['e1'])
  })

  it('pays a loan on its cadence from the month it runs from', () => {
    const result = project(
      makePlan({ start_date: '2025-02-01' }),
      makeProfile({
        cash_amount: 10_000,
        liabilities: [
          {
            id: 'l1',
            name: 'Loan',
            outstanding_balance: 4000,
            installment_frequency: 'yearly',
            annual_rate: 0,
            installment_amount: 1000,
            remaining_term: 4,
          },
        ],
      }),
    )
    // A yearly installment falls in the twelfth month: January 2026, not 2025.
    expect(result[0].totalInstallments).toBe(0)
    expect(result[1].totalInstallments).toBe(1000)
    expect(result[1].liabilities).toBe(3000)
  })

  it('deflates balances at the end of December and each payment by its own month', () => {
    const rent: Expense = {
      id: 'e1',
      name: 'Rent',
      amount: 100,
      schedule: 'recurring',
      frequency: 'monthly',
      start: 'immediately',
      end: 'never',
      change_over_time: 'none',
    }
    const result = project(
      makePlan({ inflation_rate: 0.12 }),
      makeProfile({ cash_amount: 10_000, expenses: [rent] }),
    )
    // Cash at the end of December 2025 is a year of inflation in.
    expect(result[0].cash).toBeCloseTo((10_000 - 1200) / 1.12, 6)
    let rentReal = 0
    for (let k = 0; k < 12; k++) rentReal += 100 / 1.12 ** (k / 12)
    expect(result[0].totalExpenses).toBeCloseTo(rentReal, 6)
  })
})

describe('one-time and Max transfers in the month loop', () => {
  it('sweeps a yearly Max transfer once a year, without flagging an empty source', () => {
    const result = project(
      makePlan(),
      makeProfile({
        investments: [{ id: 'inv1', name: 'ETF', balance: 1000, apy: 0 }],
        transfers: [
          {
            id: 't1',
            name: 'Sweep',
            from_asset_id: 'inv1',
            to_asset_id: 'cash',
            amount: 0,
            transfer_all: true,
            schedule: 'recurring',
            frequency: 'yearly',
            start: 'immediately',
            end: 'never',
            change_over_time: 'none',
          },
        ],
      }),
    )
    expect(result[0].cash).toBe(1000)
    expect(result[0].insufficientFundTransferIds).toEqual([])
    // Nothing left to sweep the next year: it moves nothing and flags nothing.
    expect(result[1].insufficientFundTransferIds).toEqual([])
  })

  it('sweeps a recurring Max transfer as before, whatever its count', () => {
    // 100 a month into the ETF and a monthly Max out of it: with or without
    // "every 3 months" the sweep runs every month (#490).
    const swept = (repeat_every?: number) =>
      project(
        makePlan(),
        makeProfile({
          cash_amount: 10_000,
          investments: [{ id: 'inv1', name: 'ETF', balance: 1000, apy: 0 }],
          transfers: [
            {
              id: 't0',
              name: 'Save',
              from_asset_id: 'cash',
              to_asset_id: 'inv1',
              amount: 100,
              schedule: 'recurring',
              frequency: 'monthly',
              start: 'immediately',
              end: 'never',
              change_over_time: 'none',
            },
            {
              id: 't1',
              name: 'Sweep',
              from_asset_id: 'inv1',
              to_asset_id: 'cash',
              amount: 0,
              transfer_all: true,
              schedule: 'recurring',
              frequency: 'monthly',
              repeat_every,
              start: 'immediately',
              end: 'never',
              change_over_time: 'none',
            },
          ],
        }),
      )
    expect(swept(3)).toEqual(swept())
    expect(swept(3)[0].investments).toBe(0)
    expect(swept(3)[0].cash).toBe(11_000)
  })

  it('pays a one-time item stored without a month in the first month it can', () => {
    const result = project(
      makePlan({ start_date: '2026-11-01', end_date: '2027-12-01' }),
      makeProfile({
        cash_amount: 1000,
        expenses: [
          {
            id: 'e1',
            name: 'Repair',
            amount: 300,
            schedule: 'one_time',
            transaction_year: 2026,
          } as Expense,
        ],
      }),
    )
    expect(result[0].totalExpenses).toBe(300)
    expect(result[0].cash).toBe(700)
  })
})

describe('a month cash cannot cover', () => {
  const rent: Expense = {
    id: 'e1',
    name: 'Rent',
    amount: 1000,
    schedule: 'recurring',
    frequency: 'monthly',
    start: 'immediately',
    end: 'never',
    change_over_time: 'none',
  }

  it('carries the shortfall, so a later inflow repays it first', () => {
    // docs/product/projections.md, worked example 16.
    const bonus: Income = {
      id: 'inc1',
      name: 'Bonus',
      amount: 12_000,
      schedule: 'one_time',
      transaction_year: 2025,
      transaction_month: 12,
    }
    const result = project(makePlan(), makeProfile({ incomes: [bonus], expenses: [rent] }))
    // Eleven months short by 1,000 each: the bonus repays them and pays December.
    expect(result[0].insufficientFundExpenseIds).toEqual(['e1'])
    expect(result[0].cash).toBe(0)
    expect(result[0].netWorth).toBe(0)
  })

  it('shows cash and net worth at zero while the shortfall is open', () => {
    const result = project(
      makePlan(),
      makeProfile({
        expenses: [rent],
        investments: [{ id: 'inv1', name: 'ETF', balance: 5000, apy: 0 }],
      }),
    )
    expect(result[0].cash).toBe(0)
    expect(result[0].netWorth).toBe(5000)
  })
})

describe('a purchase or sale timed by an age', () => {
  it('sells in the birthday month, in time for a flow starting at that age', () => {
    // docs/product/projections.md, worked example 17.
    const result = project(
      makePlan(),
      makeProfile({
        birth_date: '1965-03-01',
        investments: [
          { id: 'inv1', name: 'ETF', balance: 50_000, apy: 0, exit: 'when_age_is', exit_age: 60 },
        ],
        expenses: [
          {
            id: 'e1',
            name: 'Rent',
            amount: 1000,
            schedule: 'recurring',
            frequency: 'monthly',
            start: 'when_age_is',
            start_age: 60,
            end: 'never',
            change_over_time: 'none',
          },
        ],
      }),
    )
    // 60 in March 2025: the sale pays the rent from March on, ten months.
    expect(result[0].insufficientFundExpenseIds).toEqual([])
    expect(result[0].cash).toBe(40_000)
  })

  it('buys in the birthday month', () => {
    const result = project(
      makePlan({
        investments: [
          {
            id: 'inv1',
            name: 'ETF',
            balance: 10_000,
            apy: 12,
            start: 'when_age_is',
            start_age: 60,
          },
        ],
      }),
      makeProfile({ birth_date: '1965-03-01', cash_amount: 10_000 }),
    )
    // Bought in March 2025, it earns from April: nine months.
    expect(result[0].investments).toBeCloseTo(10_000 * 1.12 ** (9 / 12), 6)
  })
})

describe('the cost basis of an investment (average cost, #495)', () => {
  const once = (
    id: string,
    from: string,
    to: string,
    amount: number,
    year: number,
    month: number,
    extra: Partial<Transfer> = {},
  ): Transfer => ({
    id,
    name: id,
    from_asset_id: from,
    to_asset_id: to,
    amount,
    schedule: 'one_time',
    transaction_year: year,
    transaction_month: month,
    ...extra,
  })
  // An amount to deposit: what arrives is the amount, the tax goes on top.
  const taxed = { deduct_tax: true, tax_rate: 30, amount_basis: 'deposit' as const }
  /** The tax on a sale that delivers `net`, with `gainShare` of what leaves taxed at 30%. */
  const taxOn = (net: number, gainShare: number) => {
    const gross = net / (1 - 0.3 * gainShare)
    return { gross, tax: gross * gainShare * 0.3 }
  }
  const taxOf = (year: { transferTaxByItem: { id: string; value: number }[] }, id: string) =>
    year.transferTaxByItem.find((item) => item.id === id)?.value ?? 0

  it('takes the opening balance as paid in: only the growth since is gain', () => {
    const result = project(
      makePlan(),
      makeProfile({
        investments: [{ id: 'inv1', name: 'Fund', balance: 1000, apy: 100 }],
        transfers: [once('sell', 'inv1', 'cash', 100, 2026, 1, taxed)],
      }),
    )
    // January 2025 to January 2026 is thirteen months of growth.
    const balance = 1000 * grown(100, 13)
    const { gross, tax } = taxOn(100, 1 - 1000 / balance)
    expect(taxOf(result[1], 'sell')).toBeCloseTo(tax, 6)
    expect(result[1].transfersByItem[0].value).toBeCloseTo(gross, 6)
  })

  it('adds what is paid in to the cost basis, so it is not taxed as gain', () => {
    const result = project(
      makePlan(),
      makeProfile({
        cash_amount: 10_000,
        investments: [{ id: 'inv1', name: 'Fund', balance: 1000, apy: 100 }],
        transfers: [
          once('buy', 'cash', 'inv1', 1000, 2025, 12),
          once('sell', 'inv1', 'cash', 100, 2026, 1, taxed),
        ],
      }),
    )
    const balance = 1000 * grown(100, 13) + 1000 * grown(100, 1)
    expect(taxOf(result[1], 'sell')).toBeCloseTo(taxOn(100, 1 - 2000 / balance).tax, 6)
  })

  it('takes a withdrawal out of the cost basis in proportion to the balance', () => {
    const result = project(
      makePlan(),
      makeProfile({
        investments: [{ id: 'inv1', name: 'Fund', balance: 1000, apy: 100 }],
        transfers: [
          once('untaxed', 'inv1', 'cash', 1000, 2026, 1),
          once('sell', 'inv1', 'cash', 100, 2026, 2, taxed),
        ],
      }),
    )
    const before = 1000 * grown(100, 13)
    const basis = 1000 * (1 - 1000 / before)
    const balance = (before - 1000) * grown(100, 1)
    expect(taxOf(result[1], 'sell')).toBeCloseTo(taxOn(100, 1 - basis / balance).tax, 6)
  })

  it('gives what arrives from another investment as the destination cost basis', () => {
    const result = project(
      makePlan(),
      makeProfile({
        investments: [
          { id: 'inv1', name: 'Fund', balance: 1000, apy: 100 },
          { id: 'inv2', name: 'Other', balance: 0, apy: 100 },
        ],
        transfers: [
          once('move', 'inv1', 'inv2', 500, 2026, 1, taxed),
          once('sell', 'inv2', 'cash', 100, 2027, 1, taxed),
        ],
      }),
    )
    // 500 arrives in January 2026 and doubles by January 2027: half is gain.
    expect(taxOf(result[2], 'sell')).toBeCloseTo(taxOn(100, 0.5).tax, 6)
  })

  it('takes a later purchase at its balance as paid in', () => {
    const result = project(
      makePlan({
        investments: [
          {
            id: 'inv1',
            name: 'Fund',
            balance: 1000,
            apy: 100,
            start: 'at_specific_date',
            start_year: 2026,
            start_month: 1,
          },
        ],
      }),
      makeProfile({
        cash_amount: 10_000,
        transfers: [once('sell', 'inv1', 'cash', 100, 2027, 7, taxed)],
      }),
    )
    // Bought in January 2026, eighteen months of growth by July 2027.
    expect(taxOf(result[2], 'sell')).toBeCloseTo(taxOn(100, 1 - 1 / grown(100, 18)).tax, 6)
  })

  it('worked example 24: what was paid in is not taxed', () => {
    const result = project(
      makePlan(),
      makeProfile({
        cash_amount: 20_000,
        investments: [{ id: 'inv1', name: 'ETF', balance: 10_000, apy: 7 }],
        transfers: [
          {
            id: 'save',
            name: 'save',
            from_asset_id: 'cash',
            to_asset_id: 'inv1',
            amount: 500,
            schedule: 'recurring',
            frequency: 'monthly',
            start: 'immediately',
            end: 'at_specific_date',
            end_year: 2026,
            end_month: 12,
          },
          once('sell', 'inv1', 'cash', 1000, 2027, 1, taxed),
        ],
      }),
    )
    expect(taxOf(result[2], 'sell')).toBeCloseTo(30.4, 2)
    expect(result[2].transfersByItem.find((t) => t.id === 'sell')?.value).toBeCloseTo(1030.4, 2)
    // The cost basis falls by the same share as the balance, which grows on
    // for the eleven months left of 2027.
    expect(result[2].costBasisByItem[0].value).toBeCloseTo(21_070.94, 2)
    expect(result[2].investmentsByItem[0].value).toBeCloseTo((24_399.79 - 1030.4) * grown(7, 11), 1)
  })

  it('reports what is left of each cost basis at the end of the year', () => {
    const result = project(
      makePlan(),
      makeProfile({
        cash_amount: 10_000,
        investments: [{ id: 'inv1', name: 'Fund', balance: 1000, apy: 100 }],
        transfers: [
          once('buy', 'cash', 'inv1', 1000, 2025, 12),
          once('untaxed', 'inv1', 'cash', 1000, 2026, 1),
        ],
      }),
    )
    expect(result[0].costBasisByItem).toEqual([{ id: 'inv1', name: 'Fund', value: 2000 }])
    // January 2026 takes 1,000 out of a balance of 1000 × 2^(13/12) + 1000 × 2^(1/12).
    const balance = 1000 * grown(100, 13) + 1000 * grown(100, 1)
    expect(result[1].costBasisByItem[0].value).toBeCloseTo(2000 * (1 - 1000 / balance), 6)
  })

  it('taxes nothing on a loss', () => {
    const result = project(
      makePlan(),
      makeProfile({
        investments: [{ id: 'inv1', name: 'Fund', balance: 1000, apy: -10 }],
        transfers: [once('sell', 'inv1', 'cash', 100, 2026, 1, taxed)],
      }),
    )
    expect(result[1].transferTaxByItem).toEqual([])
    expect(result[1].transfersByItem[0].value).toBeCloseTo(100, 9)
  })
})

// docs/product/loans.md, worked examples 8 to 17. Jan's household: three loans
// on a salary of 8,000 and expenses of 5,000 a month, from January 2027.
describe('loans.md worked examples', () => {
  const house: ProfileTangibleAsset = {
    id: 'house',
    name: 'House',
    value: 401_000,
    status: 'financed',
    outstanding_balance: 391_949,
    installment_frequency: 'monthly',
    annual_rate: 4.5,
    installment_amount: 2_013.45,
    remaining_term: 350,
    remaining_term_unit: 'months',
  }
  const land: ProfileTangibleAsset = {
    id: 'land',
    name: 'Land',
    value: 182_000,
    status: 'financed',
    outstanding_balance: 182_000,
    installment_frequency: 'monthly',
    annual_rate: 1.75,
    installment_amount: 265.42,
    remaining_term: 51,
    remaining_term_unit: 'months',
  }
  const familyLoan: ProfileLiability = {
    id: 'family',
    name: 'Family loan',
    outstanding_balance: 32_800,
    installment_frequency: 'monthly',
    annual_rate: 0,
    installment_amount: 400,
    remaining_term: 82,
    remaining_term_unit: 'months',
  }
  const cabin: ProfileTangibleAsset = {
    id: 'cabin',
    name: 'Cabin',
    value: 100_000,
    status: 'financed',
    purchase: 'at_specific_date',
    purchase_year: 2029,
    purchase_month: 5,
    down_payment: 20_000,
    outstanding_balance: 80_000,
    installment_frequency: 'monthly',
    annual_rate: 5,
    installment_amount: 848.52,
    remaining_term: 10,
  }
  const household = (tangibleAssets: ProfileTangibleAsset[]) =>
    makeProfile({
      cash_amount: 30_000,
      incomes: [
        {
          id: 'salary',
          name: 'Salary',
          amount: 8_000,
          schedule: 'recurring',
          frequency: 'monthly',
          start: 'immediately',
          end: 'never',
          change_over_time: 'none',
        },
      ],
      expenses: [
        {
          id: 'living',
          name: 'Living',
          amount: 5_000,
          schedule: 'recurring',
          frequency: 'monthly',
          start: 'immediately',
          end: 'never',
          change_over_time: 'none',
        },
      ],
      tangible_assets: tangibleAssets,
      liabilities: [familyLoan],
    })
  const withLand = household([house, land])
  const withoutLand = household([house])

  /** The household's plan from January 2027, with `edits` on top, by year. */
  function years(profile: Profile, edits: PlanEdits = {}) {
    const result = project(
      { start_date: '2027-01-01', end_date: '2058-01-01', inflation_rate: 0, ...edits },
      profile,
    )
    const byYear = new Map(result.map((r) => [r.year, r]))
    return (year: number) => {
      const r = byYear.get(year)
      if (r === undefined) throw new Error(`no year ${year}`)
      const valueOf = (items: { name: string; value: number }[], name: string) =>
        items.find((i) => i.name === name)?.value
      return {
        cash: r.cash,
        cashFlow: r.cashFlow,
        owed: (name: string) => valueOf(r.liabilitiesByItem, name),
        paid: (name: string) => valueOf(r.installmentsByItem, name),
        paidOff: (name: string) => valueOf(r.loansPaidOffByItem, name),
      }
    }
  }

  it('8. runs the mortgage to the end of its term', () => {
    const at = years(withoutLand)
    expect(at(2027).paid('House')).toBeCloseTo(24_161.4, 2)
    expect(at(2027).owed('House')).toBeCloseTo(385_289.06, 2)
    expect(at(2055).owed('House')).toBeCloseTo(3_615.29, 2)
    // January's installment and a last payment of 1,621.46 in February.
    expect(at(2056).paid('House')).toBeCloseTo(3_634.91, 2)
    expect(at(2056).owed('House')).toBe(0)
    expect(at(2057).owed('House')).toBe(0)
    expect(at(2057).paid('House')).toBeUndefined()
  })

  it('9. ends the family loan in October 2033', () => {
    const at = years(withoutLand)
    expect(at(2027).paid('Family loan')).toBe(4_800)
    expect(at(2032).owed('Family loan')).toBe(4_000)
    expect(at(2033).paid('Family loan')).toBe(4_000)
    expect(at(2033).owed('Family loan')).toBe(0)
    expect(at(2034).paid('Family loan')).toBeUndefined()
  })

  it('10. ends an interest-only loan with its whole balance', () => {
    const at = years(withLand)
    expect(at(2027).paid('Land')).toBeCloseTo(3_185.04, 2)
    expect(at(2030).owed('Land')).toBeCloseTo(181_999.83, 2)
    expect(at(2030).cash).toBeCloseTo(45_414.24, 2)
    // Two installments and a last payment of 182,265.24 in March.
    expect(at(2031).paid('Land')).toBeCloseTo(182_796.08, 2)
    expect(at(2031).owed('Land')).toBe(0)
  })

  it('11. settles the loan of an asset that is sold', () => {
    const kept = years(withLand)
    const sold = years(withLand, {
      tangible_assets: [
        house,
        { ...land, sale: 'at_specific_date', sale_year: 2029, sale_month: 6 },
      ],
    })
    expect(sold(2029).paid('Land')).toBeCloseTo(1_592.52, 2)
    expect(sold(2029).paidOff('Land')).toBeCloseTo(181_999.9, 2)
    expect(sold(2029).owed('Land')).toBe(0)
    expect(kept(2029).cash).toBeCloseTo(41_560.68, 2)
    expect(sold(2029).cash).toBeCloseTo(43_153.3, 2)
    // Neither the settlement nor the sale price is in the year's cash flow.
    expect(sold(2029).cashFlow).toBeCloseTo(5_446.08, 2)
    expect(sold(2030).paid('Land')).toBeUndefined()
  })

  it('12. pays the principal of a loan the plan takes on into cash', () => {
    const carLoan: ProfileLiability = {
      id: 'car',
      name: 'Car loan',
      outstanding_balance: 20_000,
      installment_frequency: 'monthly',
      annual_rate: 6,
      installment_amount: 386.66,
      remaining_term: 5,
      start: 'at_specific_date',
      start_year: 2028,
      start_month: 1,
    }
    const before = years(withoutLand)
    const at = years(withoutLand, { liabilities: [familyLoan, carLoan] })
    expect(at(2027).owed('Car loan')).toBe(0)
    expect(at(2027).cash).toBeCloseTo(37_038.6, 2)
    expect(before(2028).cash).toBeCloseTo(44_077.2, 2)
    expect(at(2028).cash).toBeCloseTo(59_437.28, 2)
    expect(at(2028).paid('Car loan')).toBeCloseTo(4_639.92, 2)
    expect(at(2028).owed('Car loan')).toBeCloseTo(16_463.89, 2)
    expect(at(2032).paid('Car loan')).toBeCloseTo(4_639.64, 2)
    expect(at(2032).owed('Car loan')).toBe(0)
  })

  it('13. pays nothing into cash when existing debt is edited', () => {
    const at = years(withoutLand, {
      liabilities: [{ ...familyLoan, outstanding_balance: 40_000, installment_amount: 487.8 }],
    })
    expect(at(2027).cash).toBeCloseTo(35_985, 2)
    expect(at(2027).owed('Family loan')).toBeCloseTo(34_146.4, 2)
  })

  it('14. pays a loan off in December of its pay-off year', () => {
    const at = years(withoutLand, {
      liabilities: [
        { ...familyLoan, pay_off: 'at_specific_date', pay_off_year: 2028, pay_off_month: 12 },
      ],
    })
    expect(at(2028).paid('Family loan')).toBe(4_800)
    expect(at(2028).paidOff('Family loan')).toBe(23_200)
    expect(at(2028).owed('Family loan')).toBe(0)
    expect(at(2028).cash).toBeCloseTo(20_877.2, 2)
    expect(at(2029).paid('Family loan')).toBeUndefined()
  })

  it('15. pays a loan with no installment in the last month of its term', () => {
    const at = years(withoutLand, {
      liabilities: [{ ...familyLoan, installment_amount: 0, remaining_term: 24 }],
    })
    expect(at(2027).paid('Family loan')).toBeUndefined()
    expect(at(2027).owed('Family loan')).toBe(32_800)
    expect(at(2028).paid('Family loan')).toBe(32_800)
    expect(at(2028).owed('Family loan')).toBe(0)
  })

  it('16. runs the loan of an asset the plan buys from the month of the purchase', () => {
    const at = years(withoutLand, { tangible_assets: [house, cabin] })
    expect(at(2028).owed('Cabin')).toBe(0)
    // Eight installments, from May.
    expect(at(2029).paid('Cabin')).toBeCloseTo(6_788.16, 2)
    expect(at(2029).owed('Cabin')).toBeCloseTo(75_817.9, 2)
    // 44,077.20 + 7,038.60 saved - 20,000 down - 6,788.16: no principal came in.
    expect(at(2029).cash).toBeCloseTo(24_327.64, 2)
    // The 120th installment is April 2039.
    expect(at(2039).paid('Cabin')).toBeCloseTo(3_394.72, 2)
    expect(at(2039).owed('Cabin')).toBe(0)
    expect(at(2031).cash).toBeCloseTo(18_040.36, 2)

    const sold = years(withoutLand, {
      tangible_assets: [
        house,
        { ...cabin, sale: 'at_specific_date', sale_year: 2031, sale_month: 9 },
      ],
    })
    expect(sold(2031).paid('Cabin')).toBeCloseTo(7_636.68, 2)
    expect(sold(2031).paidOff('Cabin')).toBeCloseTo(64_154.48, 2)
    expect(sold(2031).cash).toBeCloseTo(56_431.44, 2)
  })

  it('17. pays weekly installments 52 a year and yearly ones each December', () => {
    const weekly = years(withoutLand, {
      liabilities: [{ ...familyLoan, installment_frequency: 'weekly', installment_amount: 100 }],
    })
    expect(weekly(2027).paid('Family loan')).toBe(5_200)

    // 82 months of yearly installments: six, and a seventh that pays the rest.
    const yearly = years(withoutLand, {
      liabilities: [{ ...familyLoan, installment_frequency: 'yearly', installment_amount: 4_800 }],
    })
    expect(yearly(2027).paid('Family loan')).toBe(4_800)
    expect(yearly(2032).paid('Family loan')).toBe(4_800)
    expect(yearly(2032).owed('Family loan')).toBe(4_000)
    expect(yearly(2033).paid('Family loan')).toBe(4_000)
    expect(yearly(2033).owed('Family loan')).toBe(0)
  })
})

describe("a planned pay-off of a financed asset's loan", () => {
  // A house worth 100,000 with 50,000 owed at 0%, repaid at 500 a month.
  const house: ProfileTangibleAsset = {
    id: 'house',
    name: 'House',
    value: 100_000,
    status: 'financed',
    outstanding_balance: 50_000,
    installment_frequency: 'monthly',
    annual_rate: 0,
    installment_amount: 500,
    remaining_term: 100,
    remaining_term_unit: 'months',
  }
  const plan = makePlan({ start_date: '2025-01-01', end_date: '2028-01-01' })
  const paidOff: ProfileTangibleAsset = {
    ...house,
    pay_off: 'at_specific_date',
    pay_off_year: 2026,
    pay_off_month: 6,
  }

  it('settles what is owed from cash in its month and keeps the asset', () => {
    // 17 installments to May 2026 leave 41,500; June pays its 500 and the
    // remaining 41,000.
    const profile = makeProfile({ cash_amount: 60_000, tangible_assets: [house] })
    const run = projectPlan(planFrom(profile, { ...plan, tangible_assets: [paidOff] }), profile)
    expect(run.error).toBeUndefined()
    expect(run.years.map((y) => Math.round(y.liabilities))).toEqual([44_000, 0, 0, 0])
    expect(run.years.map((y) => Math.round(y.cash))).toEqual([54_000, 10_000, 10_000, 10_000])
    expect(run.years.map((y) => Math.round(y.tangibleAssets))).toEqual([
      100_000, 100_000, 100_000, 100_000,
    ])
    expect(Math.round(run.years[1].installmentsByItem[0].value)).toBe(3000)
    expect(Math.round(run.years[1].loansPaidOffByItem[0].value)).toBe(41_000)
  })

  it('stops there when cash cannot cover it, naming the asset', () => {
    const profile = makeProfile({ cash_amount: 20_000, tangible_assets: [house] })
    const run = projectPlan(planFrom(profile, { ...plan, tangible_assets: [paidOff] }), profile)
    expect(run.error).toEqual({
      year: 2026,
      month: 6,
      sourceId: 'cash',
      item: { id: 'tangible-asset-financing-house', name: 'House', assetId: 'house' },
    })
  })

  it('settles in the first month when dated before the plan starts', () => {
    const profile = makeProfile({ cash_amount: 60_000, tangible_assets: [house] })
    const early: ProfileTangibleAsset = { ...paidOff, pay_off_year: 2024, pay_off_month: 6 }
    const run = projectPlan(planFrom(profile, { ...plan, tangible_assets: [early] }), profile)
    expect(run.years.map((y) => Math.round(y.liabilities))).toEqual([0, 0, 0, 0])
    expect(Math.round(run.years[0].cash)).toBe(10_000)
  })

  it('yields to an earlier sale, which settles the loan from the proceeds', () => {
    const profile = makeProfile({ tangible_assets: [house] })
    const sold: ProfileTangibleAsset = {
      ...paidOff,
      sale: 'at_specific_date',
      sale_year: 2025,
      sale_month: 12,
    }
    const run = projectPlan(
      planFrom(profile, {
        ...plan,
        cash_amount: 6000,
        tangible_assets: [sold],
      }),
      profile,
    )
    expect(run.error).toBeUndefined()
    // 12 installments, then 100,000 in and 44,000 out.
    expect(Math.round(run.years[0].cash)).toBe(56_000)
  })

  it('yields to a sale in the same month too', () => {
    const profile = makeProfile({ tangible_assets: [house] })
    const sold: ProfileTangibleAsset = {
      ...paidOff,
      sale: 'at_specific_date',
      sale_year: 2026,
      sale_month: 6,
    }
    const run = projectPlan(
      planFrom(profile, { ...plan, cash_amount: 9000, tangible_assets: [sold] }),
      profile,
    )
    expect(run.error).toBeUndefined()
    // 18 installments out of 9,000, then 100,000 in and 41,000 out.
    expect(run.years.map((y) => Math.round(y.cash))).toEqual([3000, 59_000, 59_000, 59_000])
    expect(run.years.map((y) => Math.round(y.liabilities))).toEqual([44_000, 0, 0, 0])
  })

  it('settles in the purchase month when dated before a planned purchase', () => {
    const profile = makeProfile({ cash_amount: 200_000 })
    const bought: ProfileTangibleAsset = {
      ...paidOff,
      id: 'cabin',
      name: 'Cabin',
      purchase: 'at_specific_date',
      purchase_year: 2027,
      purchase_month: 3,
    }
    const run = projectPlan(planFrom(profile, { ...plan, tangible_assets: [bought] }), profile)
    expect(run.error).toBeUndefined()
    // March 2027: 50,000 down and the 50,000 borrowed paid straight back.
    expect(run.years.map((y) => Math.round(y.liabilities))).toEqual([0, 0, 0, 0])
    expect(run.years.map((y) => Math.round(y.cash))).toEqual([200_000, 200_000, 100_000, 100_000])
  })

  it('pays the interest of every month up to the pay-off', () => {
    // 12% on 50,000 is 500 a month, so the 500 installments leave
    // 50,000 owed. A pay-off in March 2025 pays three installments and it.
    const profile = makeProfile({ cash_amount: 60_000, tangible_assets: [house] })
    const withInterest: ProfileTangibleAsset = {
      ...paidOff,
      annual_rate: 12,
      pay_off_year: 2025,
      pay_off_month: 3,
    }
    const run = projectPlan(
      planFrom(profile, { ...plan, tangible_assets: [withInterest] }),
      profile,
    )
    expect(run.error).toBeUndefined()
    expect(Math.round(run.years[0].cash)).toBe(8500)
    expect(Math.round(run.years[0].liabilities)).toBe(0)
  })

  it('charges the interest of the months since the last installment', () => {
    // 50,000 at 12%, 6,000 each December: paid off in November it
    // costs the 50,000 and eleven months of 500.
    const yearly: ProfileTangibleAsset = {
      ...house,
      installment_frequency: 'yearly',
      installment_amount: 6000,
      remaining_term: 30,
      remaining_term_unit: 'years',
      annual_rate: 12,
    }
    const profile = makeProfile({ cash_amount: 100_000, tangible_assets: [yearly] })
    const cashAfter = (month: number) =>
      Math.round(
        projectPlan(
          planFrom(profile, {
            ...plan,
            tangible_assets: [
              { ...yearly, pay_off: 'at_specific_date', pay_off_year: 2025, pay_off_month: month },
            ],
          }),
          profile,
        ).years[0].cash,
      )
    expect(cashAfter(11)).toBe(44_500)
    expect(cashAfter(12)).toBe(44_000)
  })

  it('refinances a mortgage: paid off and borrowed again in one month, cash unchanged', () => {
    // January 2026: 43,500 is owed after thirteen installments. A new loan of
    // 43,500 at 400 a month pays it off, so the pay-off needs no cash.
    const refinanced: ProfileTangibleAsset = { ...paidOff, pay_off_month: 1 }
    const newLoan: ProfileLiability = {
      id: 'new',
      name: 'New mortgage',
      outstanding_balance: 43_500,
      installment_frequency: 'monthly',
      annual_rate: 0,
      installment_amount: 400,
      remaining_term: 20,
      start: 'at_specific_date',
      start_year: 2026,
      start_month: 1,
    }
    const profile = makeProfile({
      cash_amount: 400,
      tangible_assets: [house],
      incomes: [
        {
          id: 'pay',
          name: 'Salary',
          amount: 500,
          schedule: 'recurring',
          frequency: 'monthly',
          start: 'immediately',
          end: 'never',
          change_over_time: 'none',
        },
      ],
    })
    const run = projectPlan(
      planFrom(profile, { ...plan, tangible_assets: [refinanced], liabilities: [newLoan] }),
      profile,
    )
    expect(run.error).toBeUndefined()
    // 2025: income pays the installments. January 2026: 500 of income and
    // 43,500 borrowed in; the old loan's 500 and its 43,500, and the new
    // loan's first 400, out. Every month after it keeps 100.
    expect(run.years.map((y) => Math.round(y.cash))).toEqual([400, 1100, 2300, 3500])
    expect(run.years.map((y) => Math.round(y.liabilities))).toEqual([
      44_000, 38_700, 33_900, 29_100,
    ])

    // An extra repayment of 10,000: the new loan is 33,500 and cash pays the rest.
    const smaller = { ...newLoan, outstanding_balance: 33_500 }
    const repaid = projectPlan(
      planFrom(
        { ...profile, cash_amount: 10_400 },
        { ...plan, tangible_assets: [refinanced], liabilities: [smaller] },
      ),
      profile,
    )
    expect(repaid.error).toBeUndefined()
    expect(repaid.years.map((y) => Math.round(y.cash))).toEqual([10_400, 1100, 2300, 3500])
    expect(Math.round(repaid.years[1].liabilities)).toBe(28_700)

    // Without that cash the plan stops at the pay-off.
    const short = projectPlan(
      planFrom(profile, { ...plan, tangible_assets: [refinanced], liabilities: [smaller] }),
      profile,
    )
    expect(short.error).toMatchObject({ year: 2026, month: 1, sourceId: 'cash' })
  })
})

describe('"Now" in a plan that has started', () => {
  // docs/product/projections.md, worked example 27: "Now" picked in June 2027
  // is stored as June 2027.
  const plan = makePlan({
    start_date: '2027-01-01',
    end_date: '2030-01-01',
    investments: [
      {
        id: 'fund',
        name: 'Investment 1',
        balance: 1000,
        apy: 0,
        start: 'at_specific_date',
        start_year: 2027,
        start_month: 6,
      },
    ],
  })

  it('buys the investment from cash in that month', () => {
    const run = stopping(plan, makeProfile({ cash_amount: 5000 }))
    expect(run.error).toBeUndefined()
    expect(run.years[0]).toMatchObject({ year: 2027, cash: 4000, investments: 1000 })
  })

  it('stops there when cash cannot pay for it', () => {
    const run = stopping(plan, makeProfile({ cash_amount: 0 }))
    expect(run.error).toEqual({
      year: 2027,
      month: 6,
      sourceId: 'cash',
      item: { id: 'fund', name: 'Investment 1' },
    })
  })
})

describe('an item a plan adds with "When projection starts"', () => {
  // docs/product/projections.md, "An asset added in a projection is bought there".
  const window = { start_date: '2027-01-01', end_date: '2030-01-01' }
  const fund: ProfileInvestment = {
    id: 'fund',
    name: 'Investment 1',
    balance: 1000,
    apy: 0,
    start: 'immediately',
  }
  const car: ProfileTangibleAsset = {
    id: 'car',
    name: 'Car',
    value: 1000,
    status: 'fully_owned',
    purchase: 'immediately',
  }

  it('buys an added investment from cash in the first month', () => {
    const run = stopping(
      makePlan({ ...window, investments: [fund] }),
      makeProfile({ cash_amount: 5000 }),
    )
    expect(run.error).toBeUndefined()
    expect(run.years[0]).toMatchObject({ year: 2027, cash: 4000, investments: 1000 })
  })

  it('stops in the first month when cash cannot pay for the investment', () => {
    const run = stopping(
      makePlan({ ...window, investments: [fund] }),
      makeProfile({ cash_amount: 0 }),
    )
    expect(run.error).toEqual({
      year: 2027,
      month: 1,
      sourceId: 'cash',
      item: { id: 'fund', name: 'Investment 1' },
    })
  })

  it('buys an added investment with no start the same way', () => {
    const run = stopping(
      makePlan({ ...window, investments: [{ ...fund, start: undefined }] }),
      makeProfile({ cash_amount: 5000 }),
    )
    expect(run.years[0]).toMatchObject({ cash: 4000, investments: 1000 })
  })

  it('keeps an imported investment held at no cost', () => {
    const run = stopping(makePlan(window), makeProfile({ cash_amount: 5000, investments: [fund] }))
    expect(run.error).toBeUndefined()
    expect(run.years[0]).toMatchObject({ year: 2027, cash: 5000, investments: 1000 })
  })

  it('buys an added tangible asset from cash in the first month', () => {
    const run = stopping(
      makePlan({ ...window, tangible_assets: [car] }),
      makeProfile({ cash_amount: 5000 }),
    )
    expect(run.error).toBeUndefined()
    expect(run.years[0]).toMatchObject({ year: 2027, cash: 4000, tangibleAssets: 1000 })
  })

  it('stops in the first month when cash cannot pay for the tangible asset', () => {
    const run = stopping(
      makePlan({ ...window, tangible_assets: [car] }),
      makeProfile({ cash_amount: 0 }),
    )
    expect(run.error).toEqual({
      year: 2027,
      month: 1,
      sourceId: 'cash',
      item: { id: 'car', name: 'Car' },
    })
  })

  it('keeps an imported tangible asset held at no cost', () => {
    const run = stopping(
      makePlan(window),
      makeProfile({ cash_amount: 5000, tangible_assets: [car] }),
    )
    expect(run.error).toBeUndefined()
    expect(run.years[0]).toMatchObject({ year: 2027, cash: 5000, tangibleAssets: 1000 })
  })

  it('takes the entry fee off an added investment', () => {
    const run = stopping(
      makePlan({
        ...window,
        investments: [{ ...fund, entry_fee: 10, entry_fee_type: 'percentage' }],
      }),
      makeProfile({ cash_amount: 5000 }),
    )
    expect(run.years[0]).toMatchObject({ cash: 4000, investments: 900 })
  })

  it('never buys an added investment sold before the plan starts', () => {
    const run = stopping(
      makePlan({
        ...window,
        investments: [{ ...fund, exit: 'at_specific_date', exit_year: 2026, exit_month: 6 }],
      }),
      makeProfile({ cash_amount: 5000 }),
    )
    expect(run.error).toBeUndefined()
    expect(run.years.map((y) => [y.cash, y.investments])).toEqual(run.years.map(() => [5000, 0]))
  })

  it('never buys an added tangible asset sold before the plan starts', () => {
    const run = stopping(
      makePlan({
        ...window,
        tangible_assets: [{ ...car, sale: 'at_specific_date', sale_year: 2026, sale_month: 6 }],
      }),
      makeProfile({ cash_amount: 5000 }),
    )
    expect(run.error).toBeUndefined()
    expect(run.years.map((y) => [y.cash, y.tangibleAssets])).toEqual(run.years.map(() => [5000, 0]))
  })

  it('opens with an imported item and not with an added one', () => {
    const added = { ...fund, id: 'added' }
    const profile = makeProfile({ investments: [fund] })
    const plan = planFrom(profile, makePlan({ ...window, investments: [fund, added] }))
    expect([...openingHoldingIds(plan, profile)]).toEqual(['fund'])
  })
})

describe('an imported investment is already held', () => {
  const fund: ProfileInvestment = { id: 'i1', name: 'Fund', balance: 1000, apy: 0 }
  const bought2027 = {
    start: 'at_specific_date' as const,
    start_year: 2027,
    start_month: 1,
  }

  it('ignores a start on an investment the plan was created with', () => {
    const result = project(
      makePlan({ investments: [{ ...fund, ...bought2027 }] }),
      makeProfile({ cash_amount: 1000, investments: [fund] }),
    )
    expect(result.map((r) => r.investments)).toEqual([1000, 1000, 1000, 1000, 1000, 1000])
    expect(result.map((r) => r.cash)).toEqual([1000, 1000, 1000, 1000, 1000, 1000])
    expect(result.flatMap((r) => r.insufficientFundAssetIds)).toEqual([])
  })

  it('buys an investment added in the plan on its start date', () => {
    const result = project(
      makePlan({ investments: [{ ...fund, ...bought2027 }] }),
      makeProfile({ cash_amount: 1000 }),
    )
    expect(result.map((r) => r.investments)).toEqual([0, 0, 1000, 1000, 1000, 1000])
    expect(result.map((r) => r.cash)).toEqual([1000, 1000, 0, 0, 0, 0])
  })
})

describe('an imported asset is already owned', () => {
  const house: ProfileTangibleAsset = {
    id: 't1',
    name: 'House',
    value: 5000,
    status: 'financed',
    outstanding_balance: 1000,
    installment_frequency: 'yearly',
    annual_rate: 0,
    installment_amount: 250,
    remaining_term: 4,
  }
  const bought2027 = {
    purchase: 'at_specific_date' as const,
    purchase_year: 2027,
    purchase_month: 1,
  }

  it('ignores a purchase date on a financed asset the plan was created with', () => {
    // docs/product/projections.md, worked example 34.
    const result = project(
      makePlan({ tangible_assets: [{ ...house, ...bought2027 }] }),
      makeProfile({ cash_amount: 1000, tangible_assets: [house] }),
    )
    expect(result.map((r) => r.tangibleAssets)).toEqual([5000, 5000, 5000, 5000, 5000, 5000])
    expect(result.map((r) => r.liabilities)).toEqual([750, 500, 250, 0, 0, 0])
    expect(result.map((r) => r.cash)).toEqual([750, 500, 250, 0, 0, 0])
    expect(result.map((r) => r.netWorth)).toEqual([5000, 5000, 5000, 5000, 5000, 5000])
    expect(result.flatMap((r) => r.insufficientFundAssetIds)).toEqual([])
  })

  it('ignores a purchase date on a fully owned asset the plan was created with', () => {
    const owned: ProfileTangibleAsset = {
      id: 't1',
      name: 'House',
      value: 5000,
      status: 'fully_owned',
    }
    const result = project(
      makePlan({ tangible_assets: [{ ...owned, ...bought2027 }] }),
      makeProfile({ cash_amount: 1000, tangible_assets: [owned] }),
    )
    expect(result.map((r) => r.tangibleAssets)).toEqual([5000, 5000, 5000, 5000, 5000, 5000])
    expect(result.map((r) => r.cash)).toEqual([1000, 1000, 1000, 1000, 1000, 1000])
    expect(result.flatMap((r) => r.insufficientFundAssetIds)).toEqual([])
  })

  it('buys an asset added in the plan on its purchase date', () => {
    const result = project(
      makePlan({ tangible_assets: [{ ...house, ...bought2027 }] }),
      makeProfile({ cash_amount: 5000 }),
    )
    expect(result.map((r) => r.tangibleAssets)).toEqual([0, 0, 5000, 5000, 5000, 5000])
    expect(result.map((r) => r.liabilities)).toEqual([0, 0, 1000, 750, 500, 250])
  })
})

describe('a yearly installment falls on the loan anniversary', () => {
  // 1,000 at 0%, repaid at 250 a year for four years.
  const yearlyLoan: ProfileLiability = {
    id: 'loan',
    name: 'Loan',
    outstanding_balance: 1000,
    installment_frequency: 'yearly',
    annual_rate: 0,
    installment_amount: 250,
    remaining_term: 4,
  }
  const plan = makePlan({ start_date: '2025-01-01', end_date: '2030-01-01' })
  const owed = (years: { liabilities: number }[]) => years.map((y) => Math.round(y.liabilities))

  it('pays a loan the plan takes on a year after it starts, not in its twelfth month', () => {
    // Taken on in January 2026: the first installment is January 2027, so the
    // whole 1,000 is still owed at the end of 2026.
    const liabilities: ProfileLiability[] = [
      { ...yearlyLoan, start: 'at_specific_date', start_year: 2026, start_month: 1 },
    ]
    const years = project({ ...plan, liabilities }, makeProfile())
    expect(owed(years)).toEqual([0, 1000, 750, 500, 250, 0])
    expect(years.map((y) => Math.round(y.cash))).toEqual([0, 1000, 750, 500, 250, 0])
  })

  it('stops in the anniversary month when cash cannot pay', () => {
    const liabilities: ProfileLiability[] = [
      { ...yearlyLoan, start: 'at_specific_date', start_year: 2026, start_month: 1 },
    ]
    const run = stopping(
      {
        ...plan,
        liabilities,
        expenses: [
          {
            id: 'car',
            name: 'Car',
            amount: 1000,
            schedule: 'one_time',
            transaction_year: 2026,
            transaction_month: 3,
            change_over_time: 'none',
          },
        ],
      },
      makeProfile(),
    )
    expect(run.error).toEqual({
      year: 2027,
      month: 1,
      sourceId: 'cash',
      item: { id: 'loan', name: 'Loan' },
    })
  })

  it('counts from the month the plan takes the loan on, its own start month', () => {
    const spend = (year: number, month: number): Expense => ({
      id: 'car',
      name: 'Car',
      amount: 1000,
      schedule: 'one_time',
      transaction_year: year,
      transaction_month: month,
      change_over_time: 'none',
    })
    // Taken on in June 2026, paid each June.
    const later = stopping(
      {
        ...plan,
        liabilities: [
          { ...yearlyLoan, start: 'at_specific_date', start_year: 2026, start_month: 6 },
        ],
        expenses: [spend(2026, 8)],
      },
      makeProfile(),
    )
    expect(later.error).toMatchObject({ year: 2027, month: 6, item: { id: 'loan' } })
    // A start before the plan's first month counts from that month.
    const sameYear = stopping(
      {
        ...makePlan({ start_date: '2025-03-01', end_date: '2030-01-01' }),
        liabilities: [
          { ...yearlyLoan, start: 'at_specific_date', start_year: 2025, start_month: 1 },
        ],
        expenses: [spend(2025, 4)],
      },
      makeProfile(),
    )
    expect(sameYear.error).toMatchObject({ year: 2026, month: 3, item: { id: 'loan' } })
  })

  it('charges a whole year of interest at the first anniversary', () => {
    // 10,000 at 6% simple, 2,000 a year: January 2027 pays 600 of interest
    // and 1,400 of principal.
    const liabilities: ProfileLiability[] = [
      {
        ...yearlyLoan,
        outstanding_balance: 10_000,
        annual_rate: 6,
        installment_amount: 2000,
        remaining_term: 10,
        start: 'at_specific_date',
        start_year: 2026,
        start_month: 1,
      },
    ]
    const years = project({ ...plan, liabilities }, makeProfile())
    expect(owed(years).slice(0, 3)).toEqual([0, 10_000, 8600])
  })

  it('pays debt the user already carries in the month it was taken out', () => {
    // Taken out in May 2021. A plan from March 2025 pays every May: 250 in
    // May 2025, 2026, 2027 and 2028.
    const profile = makeProfile({
      cash_amount: 1000,
      liabilities: [{ ...yearlyLoan, taken_out_year: 2021, taken_out_month: 5 }],
    })
    const march = makePlan({ start_date: '2025-03-01', end_date: '2030-01-01' })
    const run = projectPlan(planFrom(profile, march), profile)
    expect(owed(run.years)).toEqual([750, 500, 250, 0, 0, 0])
    expect(run.years.map((y) => Math.round(y.cash))).toEqual([750, 500, 250, 0, 0, 0])
  })

  it('pays in the first month of a plan that starts in the anniversary month', () => {
    const profile = makeProfile({
      liabilities: [{ ...yearlyLoan, taken_out_year: 2021, taken_out_month: 3 }],
    })
    const march = makePlan({ start_date: '2025-03-01', end_date: '2030-01-01' })
    expect(projectPlan(planFrom(profile, march), profile).error).toEqual({
      year: 2025,
      month: 3,
      sourceId: 'cash',
      item: { id: 'loan', name: 'Loan' },
    })
  })

  it('pays nothing in the month the debt was taken out', () => {
    // Recorded and taken out in March 2025: the first installment is March 2026.
    const profile = makeProfile({
      liabilities: [{ ...yearlyLoan, taken_out_year: 2025, taken_out_month: 3 }],
    })
    const march = makePlan({ start_date: '2025-03-01', end_date: '2030-01-01' })
    expect(projectPlan(planFrom(profile, march), profile).error).toEqual({
      year: 2026,
      month: 3,
      sourceId: 'cash',
      item: { id: 'loan', name: 'Loan' },
    })
  })

  it('keeps debt without a start date in the twelfth month from the start of the plan', () => {
    const profile = makeProfile({ cash_amount: 1000, liabilities: [yearlyLoan] })
    const march = makePlan({ start_date: '2025-03-01', end_date: '2030-01-01' })
    const run = projectPlan(planFrom(profile, march), profile)
    // February 2026, 2027, 2028 and 2029.
    expect(owed(run.years)).toEqual([1000, 750, 500, 250, 0, 0])
  })

  it('ignores the taken-out month of a loan the plan takes on', () => {
    const liabilities: ProfileLiability[] = [
      {
        ...yearlyLoan,
        start: 'at_specific_date',
        start_year: 2026,
        start_month: 1,
        taken_out_year: 2020,
        taken_out_month: 6,
      },
    ]
    expect(owed(project({ ...plan, liabilities }, makeProfile()))).toEqual([
      0, 1000, 750, 500, 250, 0,
    ])
  })

  const house: ProfileTangibleAsset = {
    id: 'house',
    name: 'House',
    value: 5000,
    status: 'financed',
    outstanding_balance: 1000,
    installment_frequency: 'yearly',
    annual_rate: 0,
    installment_amount: 250,
    remaining_term: 4,
  }

  it('pays the loan of an asset the plan buys a year after the purchase', () => {
    // Bought in June 2025 with 4,000 down: installments in June 2026 to 2029.
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        ...house,
        down_payment: 4000,
        purchase: 'at_specific_date',
        purchase_year: 2025,
        purchase_month: 6,
      },
    ]
    const run = stopping({ ...plan, tangible_assets }, makeProfile({ cash_amount: 5000 }))
    expect(run.error).toBeUndefined()
    expect(owed(run.years)).toEqual([1000, 750, 500, 250, 0, 0])
  })

  it('pays the loan of an asset already owned in the month it was taken out', () => {
    const profile = makeProfile({
      cash_amount: 1000,
      tangible_assets: [{ ...house, taken_out_year: 2019, taken_out_month: 11 }],
    })
    const run = projectPlan(planFrom(profile, plan), profile)
    expect(run.error).toBeUndefined()
    expect(owed(run.years)).toEqual([750, 500, 250, 0, 0, 0])
  })

  it('pays the loan of an asset added in the plan a year after the plan starts', () => {
    // Added with no purchase date, the plan buys it in its first month. Its loan is one
    // the plan takes on at its start, as a liability added there is: the first
    // installment is January 2026, not December 2025.
    const run = stopping({ ...plan, tangible_assets: [house] }, makeProfile({ cash_amount: 5000 }))
    expect(run.error).toBeUndefined()
    expect(owed(run.years)).toEqual([1000, 750, 500, 250, 0, 0])
  })

  it('counts an asset added in the plan with an earlier purchase from the start of the plan', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      { ...house, purchase: 'at_specific_date', purchase_year: 2022, purchase_month: 6 },
    ]
    const run = stopping({ ...plan, tangible_assets }, makeProfile({ cash_amount: 1000 }))
    expect(run.error).toBeUndefined()
    expect(owed(run.years)).toEqual([1000, 750, 500, 250, 0, 0])
  })

  it('ignores the taken-out month of an asset added in the plan', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      { ...house, taken_out_year: 2019, taken_out_month: 11 },
    ]
    const run = stopping({ ...plan, tangible_assets }, makeProfile({ cash_amount: 5000 }))
    expect(run.error).toBeUndefined()
    expect(owed(run.years)).toEqual([1000, 750, 500, 250, 0, 0])
  })

  // 1,000 at 12%, 120 a year: 10 of interest a month.
  const interestOnly: ProfileLiability = {
    ...yearlyLoan,
    annual_rate: 12,
    installment_amount: 120,
    remaining_term: 10,
  }
  const paidIn = (years: YearlyProjection[]) => years.map(paidOnLoans)

  it('counts the part period of a pay-off from the last anniversary', () => {
    // docs/product/projections.md, worked example 40.
    // Taken out in September: a pay-off in January 2025, the plan's first
    // month, owes September to January, four months. One in September 2025
    // pays that month's installment and the 1,000.
    const loan = { ...interestOnly, taken_out_year: 2021, taken_out_month: 9 }
    const profile = makeProfile({ cash_amount: 2000, liabilities: [loan] })
    const paidOffIn = (month: number) =>
      paidIn(
        projectPlan(
          planFrom(profile, {
            ...plan,
            liabilities: [
              { ...loan, pay_off: 'at_specific_date', pay_off_year: 2025, pay_off_month: month },
            ],
          }),
          profile,
        ).years,
      )
    expect(paidOffIn(1)).toEqual([1040, 0, 0, 0, 0, 0])
    expect(paidOffIn(9)).toEqual([1120, 0, 0, 0, 0, 0])
    // October: September's installment, then one month and the 1,000.
    expect(paidOffIn(10)).toEqual([1130, 0, 0, 0, 0, 0])
  })

  it('ends a term in months counted from the start of a loan the plan takes on', () => {
    // 18 months from January 2026: 120 in January 2027, then half a year's
    // interest and the 1,000 in July 2027.
    const liabilities: ProfileLiability[] = [
      {
        ...interestOnly,
        remaining_term: 18,
        remaining_term_unit: 'months',
        start: 'at_specific_date',
        start_year: 2026,
        start_month: 1,
      },
    ]
    const years = project({ ...plan, liabilities }, makeProfile({ cash_amount: 200 }))
    expect(paidIn(years)).toEqual([0, 0, 1180, 0, 0, 0])
    expect(owed(years)).toEqual([0, 1000, 0, 0, 0, 0])
  })

  it('ends a term in months counted from the last anniversary of existing debt', () => {
    // Taken out in a May, 18 months left: 120 in May 2025, the rest in
    // November 2025.
    const loan: ProfileLiability = {
      ...interestOnly,
      remaining_term: 18,
      remaining_term_unit: 'months',
      taken_out_year: 2021,
      taken_out_month: 5,
    }
    const profile = makeProfile({ cash_amount: 2000, liabilities: [loan] })
    const from = makePlan({ start_date: '2025-03-01', end_date: '2028-01-01' })
    expect(paidIn(projectPlan(planFrom(profile, from), profile).years)).toEqual([1180, 0, 0, 0])
    // Six months left ran out in November 2024: settled in the first month.
    const ended = makeProfile({
      cash_amount: 2000,
      liabilities: [{ ...loan, remaining_term: 6 }],
    })
    expect(paidIn(projectPlan(planFrom(ended, from), ended).years)).toEqual([1060, 0, 0, 0])
  })

  it('still owes the last installment of a term as long as the plan', () => {
    const liabilities: ProfileLiability[] = [
      {
        ...yearlyLoan,
        outstanding_balance: 3000,
        installment_amount: 1000,
        remaining_term: 3,
        start: 'at_specific_date',
        start_year: 2025,
        start_month: 1,
      },
    ]
    const short = makePlan({ start_date: '2025-01-01', end_date: '2027-01-01' })
    expect(owed(project({ ...short, liabilities }, makeProfile()))).toEqual([3000, 2000, 1000])
  })

  it('charges no interest when a yearly loan is paid off in the month it starts', () => {
    const liabilities: ProfileLiability[] = [
      {
        ...interestOnly,
        start: 'at_specific_date',
        start_year: 2026,
        start_month: 6,
        pay_off: 'at_specific_date',
        pay_off_year: 2026,
        pay_off_month: 6,
      },
    ]
    expect(paidIn(project({ ...plan, liabilities }, makeProfile()))).toEqual([0, 1000, 0, 0, 0, 0])
  })

  it('leaves monthly installments where they were', () => {
    const liabilities: ProfileLiability[] = [
      {
        ...yearlyLoan,
        outstanding_balance: 1200,
        installment_frequency: 'monthly',
        installment_amount: 100,
        remaining_term: 1,
        start: 'at_specific_date',
        start_year: 2026,
        start_month: 1,
      },
    ]
    expect(owed(project({ ...plan, liabilities }, makeProfile()))).toEqual([0, 0, 0, 0, 0, 0])
  })
})

describe('a loan without a term', () => {
  // 1,000 at 0 %, 250 a year, no term: the dialog stores an empty term as 0.
  // Taken on in January 2025, its first installment falls in January 2026.
  const loan: ProfileLiability = {
    id: 'l1',
    name: 'Loan',
    outstanding_balance: 1000,
    installment_frequency: 'yearly',
    annual_rate: 0,
    installment_amount: 250,
    remaining_term: 0,
  }
  const plan = makePlan({ start_date: '2025-01-01', end_date: '2030-01-01' })

  it('is paid down by its installments until nothing is owed', () => {
    const result = project({ ...plan, liabilities: [loan] }, makeProfile())
    expect(result.map((r) => Math.round(r.liabilities))).toEqual([1000, 750, 500, 250, 0, 0])
    expect(result.map((r) => Math.round(r.cash))).toEqual([1000, 750, 500, 250, 0, 0])
  })

  it('pays only what is left in its last installment', () => {
    const result = project(
      { ...plan, liabilities: [{ ...loan, installment_amount: 400 }] },
      makeProfile(),
    )
    expect(result.map((r) => Math.round(r.liabilities))).toEqual([1000, 600, 200, 0, 0, 0])
    expect(result.map((r) => Math.round(r.cash))).toEqual([1000, 600, 200, 0, 0, 0])
  })

  it('grows when the installment does not cover the interest', () => {
    // 10 % of 1,000 is 100 a year; 60 is paid, so 40 is added each year.
    const result = project(
      { ...plan, liabilities: [{ ...loan, annual_rate: 10, installment_amount: 60 }] },
      makeProfile({ cash_amount: 1000 }),
    )
    expect(result.map((r) => Math.round(r.liabilities)).slice(0, 4)).toEqual([
      1000, 1040, 1084, 1132,
    ])
  })

  // No installment either: nothing is ever paid, so the interest is added to
  // what is owed. 10 % a year on 1,000: 1,100, then 1,210, then 1,331.
  const unpaid: ProfileLiability = { ...loan, annual_rate: 10, installment_amount: 0 }

  it('accrues its interest when it has no installment either', () => {
    const result = project({ ...plan, liabilities: [unpaid] }, makeProfile())
    expect(result.map((r) => Math.round(r.liabilities))).toEqual([
      1000, 1100, 1210, 1331, 1464, 1611,
    ])
    expect(result.map((r) => Math.round(r.cash))).toEqual([1000, 1000, 1000, 1000, 1000, 1000])
  })

  // Debt the user already carries, with no Loan start: its first year ends with
  // the plan's first twelve months.
  const owedAfterAYear = (overrides: Partial<ProfileLiability>) => {
    const liabilities = [{ ...unpaid, ...overrides }]
    return project({ ...plan, liabilities }, makeProfile({ liabilities }))[0].liabilities
  }

  it('adds unpaid interest once per installment period', () => {
    // The same loan on a monthly cadence adds 10 % / 12 of what is owed every
    // month, so the unpaid interest earns interest twelve times a year:
    // 1,000 x (1 + 0.1 / 12)^12 = 1,104.71.
    expect(owedAfterAYear({ installment_frequency: 'yearly' })).toBeCloseTo(1100, 2)
    expect(owedAfterAYear({ installment_frequency: 'monthly' })).toBeCloseTo(1104.71, 2)
  })

  it('stays as entered with no installment and no interest', () => {
    const result = project(
      { ...plan, liabilities: [{ ...loan, installment_amount: 0 }] },
      makeProfile(),
    )
    expect(result.map((r) => Math.round(r.liabilities))).toEqual([
      1000, 1000, 1000, 1000, 1000, 1000,
    ])
  })

  it('is repaid with its interest at a planned pay-off', () => {
    const liabilities: ProfileLiability[] = [
      { ...unpaid, pay_off: 'at_specific_date', pay_off_year: 2028, pay_off_month: 1 },
    ]
    const result = project({ ...plan, liabilities }, makeProfile({ cash_amount: 1000 }))
    expect(result.map((r) => Math.round(r.liabilities))).toEqual([1000, 1100, 1210, 0, 0, 0])
    expect(result.map((r) => Math.round(r.cash))).toEqual([2000, 2000, 2000, 669, 669, 669])
  })

  it('is paid down on a financed asset too', () => {
    const tangible_assets: ProfileTangibleAsset[] = [
      {
        id: 't1',
        name: 'Car',
        value: 1000,
        status: 'financed',
        outstanding_balance: 1000,
        installment_frequency: 'yearly',
        annual_rate: 0,
        installment_amount: 250,
        remaining_term: 0,
      },
    ]
    const result = project(plan, makeProfile({ cash_amount: 1000, tangible_assets }))
    expect(result.map((r) => Math.round(r.liabilities))).toEqual([750, 500, 250, 0, 0, 0])
    expect(result.map((r) => Math.round(r.cash))).toEqual([750, 500, 250, 0, 0, 0])
  })

  it('charges the interest since the last period when it is paid off between periods', () => {
    // 1,000 at 10% from July 2025: 1,210 owed in June 2027, and half a year's
    // interest of 60.50 by December.
    const carried: ProfileLiability = { ...loan, annual_rate: 10, installment_amount: 0 }
    const result = project(
      makePlan({
        start_date: '2025-07-01',
        end_date: '2030-01-01',
        liabilities: [
          { ...carried, pay_off: 'at_specific_date', pay_off_year: 2027, pay_off_month: 12 },
        ],
      }),
      makeProfile({ cash_amount: 5000, liabilities: [carried] }),
    )
    expect(result.map(paidOnLoans)).toEqual([0, 0, 1270.5, 0, 0, 0])
    expect(result.map((r) => r.liabilities)).toEqual([1000, 1100, 0, 0, 0, 0])
  })
})

describe('a loan that repays others', () => {
  // docs/product/projections.md, "A loan may repay other loans". The mortgage
  // of examples 36 and 37: 50,000 owed at 0%, repaid at 500 a month.
  const house: ProfileTangibleAsset = {
    id: 'house',
    name: 'House',
    value: 100_000,
    status: 'financed',
    outstanding_balance: 50_000,
    installment_frequency: 'monthly',
    annual_rate: 0,
    installment_amount: 500,
    remaining_term: 100,
    remaining_term_unit: 'months',
  }
  const plan = makePlan({ start_date: '2025-01-01', end_date: '2028-01-01' })
  // Its principal follows what the house owes; the installment is kept.
  const newLoan: ProfileLiability = {
    id: 'new',
    name: 'New mortgage',
    outstanding_balance: 0,
    installment_frequency: 'monthly',
    annual_rate: 0,
    installment_amount: 400,
    remaining_term: 0,
    start: 'at_specific_date',
    start_year: 2026,
    start_month: 1,
    repays_ids: ['house'],
    repays_keeps: 'installment',
  }
  const salary: Income = {
    id: 'pay',
    name: 'Salary',
    amount: 500,
    schedule: 'recurring',
    frequency: 'monthly',
    start: 'immediately',
    end: 'never',
    change_over_time: 'none',
  }
  const profile = makeProfile({ cash_amount: 400, tangible_assets: [house], incomes: [salary] })
  const run = (edits: PlanEdits, from: Profile = profile) =>
    projectPlan(planFrom(from, { ...plan, ...edits }), from)
  const debt = (r: ReturnType<typeof run>) => r.years.map((y) => Math.round(y.liabilities))
  const cash = (r: ReturnType<typeof run>) => r.years.map((y) => Math.round(y.cash))
  const installments = (r: ReturnType<typeof run>, year: number) =>
    Object.fromEntries(
      r.years
        .find((y) => y.year === year)!
        .installmentsByItem.map((i) => [i.name, Math.round(i.value)]),
    )

  const paidOff = (r: ReturnType<typeof run>, year: number) =>
    Object.fromEntries(
      r.years
        .find((y) => y.year === year)!
        .loansPaidOffByItem.map((i) => [i.name, Math.round(i.value)]),
    )

  it('pays the old loan off in its start month and borrows what is owed then', () => {
    // January 2026: 43,500 is owed after thirteen installments. No pay-off is
    // stored on the house and no principal on the new loan.
    const r = run({ liabilities: [newLoan] })
    expect(r.error).toBeUndefined()
    expect(cash(r)).toEqual([400, 1100, 2300, 3500])
    expect(debt(r)).toEqual([44_000, 38_700, 33_900, 29_100])
    expect(r.years[1].liabilitiesByItem.map((i) => [i.name, Math.round(i.value)])).toEqual([
      ['New mortgage', 38_700],
      ['House', 0],
    ])
  })

  it('repays in the month it starts, not in January of that year', () => {
    // Seventeen installments by May 2026 leave 41,500; eight of 400 follow.
    const r = run({ liabilities: [{ ...newLoan, start_month: 5 }] })
    expect(r.error).toBeUndefined()
    expect(debt(r)[1]).toBe(38_300)
  })

  it('borrows the interest since the last anniversary of a yearly loan', () => {
    // Worked example 40: taken out in September 2021, 1,040 is owed in January 2025.
    const family: ProfileLiability = {
      id: 'family',
      name: 'Family loan',
      outstanding_balance: 1_000,
      installment_frequency: 'yearly',
      annual_rate: 12,
      installment_amount: 120,
      remaining_term: 20,
      taken_out_year: 2021,
      taken_out_month: 9,
    }
    const from = makeProfile({ cash_amount: 400, liabilities: [family], incomes: [salary] })
    const repaying = { ...newLoan, start_year: 2025, repays_ids: ['family'] }
    const edited = planFrom(from, { ...plan, liabilities: [family, repaying] })
    expect(loanRepayment(repaying, edited, from)).toMatchObject({ owed: 1_040, principal: 1_040 })
  })

  it('lists only what cash paid under installments', () => {
    const r = run({ liabilities: [newLoan] })
    expect(installments(r, 2026)).toEqual({ 'New mortgage': 4800, House: 500 })
    expect(Math.round(r.years[1].totalInstallments)).toBe(5300)
  })

  it('follows the month it starts in', () => {
    // January 2027: 25 installments leave 37,500.
    const r = run({ liabilities: [{ ...newLoan, start_year: 2027 }] })
    expect(debt(r)).toEqual([44_000, 38_000, 32_700, 27_900])
  })

  it('follows an edit of the old loan', () => {
    const r = run({
      tangible_assets: [{ ...house, outstanding_balance: 60_000 }],
      liabilities: [newLoan],
    })
    expect(r.error).toBeUndefined()
    expect(debt(r)).toEqual([54_000, 48_700, 43_900, 39_100])
    expect(cash(r)).toEqual([400, 1100, 2300, 3500])
  })

  it('keeps the term and lets the installment follow', () => {
    // 43,500 over 10 years at 0% is 362.50 a month.
    const r = run({
      liabilities: [{ ...newLoan, repays_keeps: 'term', remaining_term: 10 }],
    })
    expect(debt(r)).toEqual([44_000, 39_150, 34_800, 30_450])
    expect(installments(r, 2027)).toEqual({ 'New mortgage': 4350 })
  })

  it('borrows a specific amount: less is an extra repayment from cash', () => {
    const smaller: ProfileLiability = {
      ...newLoan,
      repays_principal: 'specific_amount',
      outstanding_balance: 33_500,
      remaining_term: 20,
    }
    const r = run({ liabilities: [smaller] }, { ...profile, cash_amount: 10_400 })
    expect(r.error).toBeUndefined()
    expect(cash(r)).toEqual([10_400, 1100, 2300, 3500])
    expect(debt(r)[1]).toBe(28_700)
    // The 10,000 cash paid is listed; the 33,500 the new loan covered is not.
    expect(installments(r, 2026)).toEqual({ 'New mortgage': 4800, House: 500 })
    expect(paidOff(r, 2026)).toEqual({ House: 10_000 })

    const short = run({ liabilities: [smaller] })
    expect(short.error).toEqual({
      year: 2026,
      month: 1,
      sourceId: 'cash',
      item: { id: 'tangible-asset-financing-house', name: 'House', assetId: 'house' },
    })
  })

  it('borrows a specific amount: more is left in cash', () => {
    const larger: ProfileLiability = {
      ...newLoan,
      repays_principal: 'specific_amount',
      outstanding_balance: 50_000,
      remaining_term: 125,
      remaining_term_unit: 'months',
    }
    const r = run({ liabilities: [larger] })
    expect(cash(r)).toEqual([400, 7600, 8800, 10_000])
    expect(debt(r)[1]).toBe(45_200)
    expect(installments(r, 2026)).toEqual({ 'New mortgage': 4800, House: 500 })
  })

  it('is not taken out when nothing is owed', () => {
    // Sold in December 2025: the sale settles the loan.
    const sold: ProfileTangibleAsset = {
      ...house,
      sale: 'at_specific_date',
      sale_year: 2025,
      sale_month: 12,
    }
    const r = run({ tangible_assets: [sold], liabilities: [newLoan] })
    expect(r.error).toBeUndefined()
    expect(debt(r)).toEqual([0, 0, 0, 0])
    // 400 + 100,000 - 44,000, then 500 a month.
    expect(cash(r)).toEqual([56_400, 62_400, 68_400, 74_400])

    // A loan the plan does not have, and one with a typed amount, alike.
    const lost = run({
      liabilities: [
        {
          ...newLoan,
          repays_ids: ['gone'],
          repays_principal: 'specific_amount',
          outstanding_balance: 9000,
          remaining_term: 20,
        },
      ],
    })
    expect(debt(lost)).toEqual([44_000, 38_000, 32_000, 26_000])
    expect(cash(lost)).toEqual([400, 400, 400, 400])
  })

  it('stays secured by the asset: off the investable net worth, in the FI outflows', () => {
    const rich = makeProfile({
      cash_amount: 5000,
      tangible_assets: [house],
      investments: [{ id: 'etf', name: 'ETF', balance: 300_000, apy: 0 }],
      incomes: [{ ...salary, amount: 2000 }],
      expenses: [{ ...salary, id: 'living', name: 'Living', amount: 1000 }],
    })
    const r = run({ liabilities: [newLoan] }, rich)
    // Cash and the ETF, with the new mortgage left out as the old one was;
    // its installments are outflows as the old one's were: 12,000 + 4,800.
    expect(Math.round(r.years[1].cash)).toBe(17_700)
    expect(Math.round(r.years[1].investableNetWorth)).toBe(317_700)
    expect(r.years[1].fiPercent).toBeCloseTo((317_700 * 4) / 16_800, 6)
    // The year before, on the old mortgage of 500 a month: 311,000 over 18,000.
    expect(r.years[0].fiPercent).toBeCloseTo((311_000 * 4) / 18_000, 6)
  })

  it('is settled by the sale of the asset its loan was behind', () => {
    const sold: ProfileTangibleAsset = {
      ...house,
      sale: 'at_specific_date',
      sale_year: 2027,
      sale_month: 12,
    }
    const r = run({ tangible_assets: [sold], liabilities: [newLoan] })
    expect(r.error).toBeUndefined()
    // December 2027 pays its 400 and the 33,900 left from the 100,000, and
    // nothing is paid after it.
    expect(debt(r)).toEqual([44_000, 38_700, 0, 0])
    expect(cash(r)).toEqual([400, 1100, 68_400, 74_400])
  })

  it('chains: a loan repays the loan that repaid the mortgage', () => {
    // January 2027: the new mortgage owes 43,500 less thirteen times 400.
    const third: ProfileLiability = {
      ...newLoan,
      id: 'third',
      name: 'Third',
      start_year: 2027,
      installment_amount: 300,
      repays_ids: ['new'],
    }
    const r = run({ liabilities: [newLoan, third] })
    expect(r.error).toBeUndefined()
    expect(debt(r)).toEqual([44_000, 38_700, 34_700, 31_100])
    expect(installments(r, 2027)).toEqual({ 'New mortgage': 400, Third: 3600 })
    // Listed the other way round, it resolves the same.
    expect(debt(run({ liabilities: [third, newLoan] }))).toEqual([44_000, 38_700, 34_700, 31_100])
  })

  it('refinances an interest-only loan in the month its balance falls due', () => {
    // The thirteenth installment, 250, is in January 2026, with the 50,000.
    const due: ProfileTangibleAsset = {
      ...house,
      annual_rate: 6,
      repayment_type: 'interest_only',
      installment_amount: 0,
      remaining_term: 13,
    }
    const r = run({ tangible_assets: [due], liabilities: [newLoan] })
    expect(r.error).toBeUndefined()
    expect(installments(r, 2026)).toEqual({ 'New mortgage': 4800, House: 250 })
    expect(cash(r).slice(0, 2)).toEqual([3400, 4350])
    expect(debt(r).slice(0, 2)).toEqual([50_000, 45_200])
  })

  it('repays an accruing loan with the interest added to it', () => {
    // 10,000 x 1.01^13 = 11,380.93 in January 2026.
    const bridge: ProfileLiability = {
      ...newLoan,
      id: 'bridge',
      name: 'Bridge',
      outstanding_balance: 10_000,
      annual_rate: 12,
      repayment_type: 'accruing',
      installment_amount: 0,
      start: 'immediately',
      start_year: undefined,
      start_month: undefined,
      repays_ids: undefined,
      repays_keeps: undefined,
    }
    const from = makeProfile({ cash_amount: 400, liabilities: [bridge], incomes: [salary] })
    const repaying = { ...newLoan, repays_ids: ['bridge'] }
    const edited = planFrom(from, { ...plan, liabilities: [bridge, repaying] })
    expect(loanRepayment(repaying, edited, from)).toMatchObject({ owed: 11_380.93 })
  })

  it('may be interest only itself, and is still secured', () => {
    const rich = makeProfile({
      cash_amount: 5000,
      tangible_assets: [house],
      incomes: [{ ...salary, amount: 2000 }],
      expenses: [{ ...salary, id: 'living', name: 'Living', amount: 1000 }],
    })
    const interestOnly: ProfileLiability = {
      ...newLoan,
      annual_rate: 6,
      repayment_type: 'interest_only',
      installment_amount: 0,
      repays_keeps: undefined,
    }
    const r = run({ liabilities: [interestOnly] }, rich)
    // 43,500 at 6% is 217.50 a month.
    expect(debt(r)).toEqual([44_000, 43_500, 43_500, 43_500])
    expect(installments(r, 2027)).toEqual({ 'New mortgage': 2610 })
    // 5,000 + 6,000 in 2025, then 12,000 less the 500 and the 2,610.
    expect(Math.round(r.years[1].investableNetWorth)).toBe(19_890)
    expect(r.years[1].fiPercent).toBeCloseTo((19_890 * 4) / (12_000 + 2610), 6)
  })

  it('is read on a loan the plan takes on only', () => {
    const existing: ProfileLiability = {
      id: 'old',
      name: 'Old debt',
      outstanding_balance: 1200,
      installment_frequency: 'monthly',
      annual_rate: 0,
      installment_amount: 100,
      remaining_term: 1,
      repays_ids: ['house'],
    }
    const from = makeProfile({
      cash_amount: 100_000,
      tangible_assets: [house],
      liabilities: [existing],
    })
    const r = run({}, from)
    expect(debt(r)).toEqual([44_000, 38_000, 32_000, 26_000])
  })

  it('takes neither of two loans that name each other', () => {
    const a: ProfileLiability = { ...newLoan, id: 'a', repays_ids: ['b'] }
    const b: ProfileLiability = { ...newLoan, id: 'b', start_year: 2027, repays_ids: ['a'] }
    const circle = run({ liabilities: [a, b] })
    expect(debt(circle)).toEqual([44_000, 38_000, 32_000, 26_000])
    expect(cash(circle)).toEqual([400, 400, 400, 400])
  })

  describe('a consolidation', () => {
    // Worked example 50: in January 2026 the house owes 43,500 and the car 3,700.
    const car: ProfileLiability = {
      id: 'car',
      name: 'Car',
      outstanding_balance: 5000,
      installment_frequency: 'monthly',
      annual_rate: 0,
      installment_amount: 100,
      remaining_term: 50,
      remaining_term_unit: 'months',
    }
    const both: ProfileLiability = {
      ...newLoan,
      installment_amount: 600,
      repays_ids: ['house', 'car'],
    }
    const from = (cash_amount: number) =>
      makeProfile({
        cash_amount,
        tangible_assets: [house],
        liabilities: [car],
        incomes: [{ ...salary, amount: 600 }],
      })

    it('borrows what the loans owe together and pays each off', () => {
      const r = run({ liabilities: [car, both] }, from(1000))
      expect(r.error).toBeUndefined()
      expect(debt(r)).toEqual([47_800, 40_000, 32_800, 25_600])
      expect(cash(r)).toEqual([1000, 400, 400, 400])
      expect(installments(r, 2026)).toEqual({ Car: 100, 'New mortgage': 7200, House: 500 })
    })

    it('is secured by what secured any of them', () => {
      const r = run({ liabilities: [car, both] }, from(1000))
      expect(Math.round(r.years[0].investableNetWorth)).toBe(1000 - 3800)
      expect(Math.round(r.years[1].investableNetWorth)).toBe(400)
      const sold: ProfileTangibleAsset = {
        ...house,
        sale: 'at_specific_date',
        sale_year: 2027,
        sale_month: 12,
      }
      expect(debt(run({ tangible_assets: [sold], liabilities: [car, both] }, from(1000)))).toEqual([
        47_800, 40_000, 0, 0,
      ])
    })

    it('pays them with a typed amount in the order it names them', () => {
      const typed: ProfileLiability = {
        ...both,
        repays_principal: 'specific_amount',
        outstanding_balance: 45_000,
        remaining_term: 75,
        remaining_term_unit: 'months',
      }
      const r = run({ liabilities: [car, typed] }, from(3200))
      expect(r.error).toBeUndefined()
      expect(cash(r)[1]).toBe(400)
      // Cash pays the 2,200 left on the car.
      expect(installments(r, 2026)).toEqual({ Car: 100, 'New mortgage': 7200, House: 500 })
      expect(paidOff(r, 2026)).toEqual({ Car: 2200 })

      const carFirst = { ...typed, repays_ids: ['car', 'house'] }
      expect(paidOff(run({ liabilities: [car, carFirst] }, from(3200)), 2026)).toEqual({
        House: 2200,
      })
    })

    it('leaves out a loan that owes nothing by then', () => {
      const paidOff: ProfileLiability = {
        ...car,
        pay_off: 'at_specific_date',
        pay_off_year: 2025,
        pay_off_month: 6,
      }
      const r = run({ liabilities: [paidOff, both] }, from(10_000))
      expect(r.error).toBeUndefined()
      expect(debt(r)).toEqual([44_000, 36_300, 29_100, 21_900])
    })

    it('counts a loan named twice once', () => {
      const twice = { ...both, repays_ids: ['house', 'car', 'car'] }
      expect(debt(run({ liabilities: [car, twice] }, from(1000)))[1]).toBe(40_000)
    })

    it('leaves out the loan of a purchase the plan could not afford', () => {
      const flat: ProfileTangibleAsset = {
        ...house,
        id: 'flat',
        name: 'Flat',
        down_payment: 50_000,
        purchase: 'at_specific_date',
        purchase_year: 2025,
        purchase_month: 6,
      }
      const years = project(
        {
          ...plan,
          tangible_assets: [flat],
          liabilities: [car, { ...both, installment_amount: 100, repays_ids: ['flat', 'car'] }],
        },
        makeProfile({ liabilities: [car], incomes: [salary] }),
      )
      expect(years.map((y) => Math.round(y.liabilities))).toEqual([3800, 2500, 1300, 100])
      expect(years.map((y) => Math.round(y.cash))).toEqual([4800, 9500, 14_300, 19_100])
    })
  })

  it('is not taken out for a purchase the plan could not afford', () => {
    // A flat the plan buys in June 2025 with 50,000 down, and has no cash for.
    const flat: ProfileTangibleAsset = {
      ...house,
      id: 'flat',
      name: 'Flat',
      down_payment: 50_000,
      purchase: 'at_specific_date',
      purchase_year: 2025,
      purchase_month: 6,
    }
    const empty = makeProfile({ incomes: [salary] })
    const years = project(
      { ...plan, tangible_assets: [flat], liabilities: [{ ...newLoan, repays_ids: ['flat'] }] },
      empty,
    )
    expect(years.map((y) => Math.round(y.liabilities))).toEqual([0, 0, 0, 0])
    expect(years.map((y) => Math.round(y.cash))).toEqual([6000, 12_000, 18_000, 24_000])
  })
})

describe('what a loan that repays another borrows, for its dialog', () => {
  const house: ProfileTangibleAsset = {
    id: 'house',
    name: 'House',
    value: 100_000,
    status: 'financed',
    outstanding_balance: 50_000,
    installment_frequency: 'monthly',
    annual_rate: 5,
    installment_amount: 500,
    remaining_term: 130,
    remaining_term_unit: 'months',
  }
  const profile = makeProfile({ cash_amount: 1000, tangible_assets: [house] })
  const plan = planFrom(profile, makePlan({ start_date: '2025-01-01', end_date: '2030-01-01' }))
  const fixation: ProfileLiability = {
    id: 'fix2',
    name: 'Fixation 2',
    outstanding_balance: 0,
    installment_frequency: 'monthly',
    annual_rate: 4,
    installment_amount: 0,
    remaining_term: 20,
    start: 'at_specific_date',
    start_year: 2026,
    start_month: 1,
    repays_ids: ['house'],
  }

  it('gives what is owed, the month and the terms that follow', () => {
    const preview = loanRepayment(fixation, plan, profile)
    expect(preview).toEqual({
      year: 2026,
      month: 1,
      owed: 46_112.08,
      principal: 46_112.08,
      installment_amount: 279.43,
      remaining_term: 20,
      remaining_term_unit: 'years',
      secured_by: ['house'],
    })
    // The installment kept, the term follows.
    expect(
      loanRepayment(
        { ...fixation, repays_keeps: 'installment', installment_amount: 500 },
        plan,
        profile,
      ),
    ).toMatchObject({ principal: 46_112.08, installment_amount: 500, remaining_term: 9.2 })
  })

  it('follows down a chain of fixations', () => {
    // Fixation 3 repays fixation 2 in January 2029, after its 37th installment.
    const third: ProfileLiability = {
      ...fixation,
      id: 'fix3',
      name: 'Fixation 3',
      start_year: 2029,
      repays_ids: ['fix2'],
    }
    const chained = (second: ProfileLiability) =>
      loanRepayment(third, { ...plan, liabilities: [second] }, profile)
    expect(chained(fixation)).toMatchObject({ year: 2029, month: 1, owed: 41_170.05 })
    // At 6% fixation 2 pays 330.36 a month, and owes more by then.
    expect(chained({ ...fixation, annual_rate: 6 })).toMatchObject({ owed: 42_066.92 })
  })

  it('is undefined for a loan that repays nothing', () => {
    expect(loanRepayment({ ...fixation, repays_ids: undefined }, plan, profile)).toBeUndefined()
  })

  it('reads zero owed when the loan would not be taken out', () => {
    expect(loanRepayment({ ...fixation, repays_ids: ['gone'] }, plan, profile)).toMatchObject({
      owed: 0,
      principal: 0,
    })
  })

  it('names the loan each loan is repaid by, and the terms a loan runs on', () => {
    const links = planLoanLinks({ ...plan, liabilities: [fixation] }, profile)
    expect(links.repaidBy.get('house')).toEqual({
      id: 'fix2',
      name: 'Fixation 2',
      year: 2026,
      month: 1,
    })
    expect(links.repaidBy.get('fix2')).toBeUndefined()
    expect(links.terms.get('fix2')).toMatchObject({
      outstanding_balance: 46_112.08,
      installment_amount: 279.43,
      remaining_term: 20,
    })
  })
})
