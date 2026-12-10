import { describe, expect, it, vi } from 'vitest'

import { snapshotFinancialData } from './plan-base'
import {
  getYearlyPlanProjection,
  installmentAmountForLoan,
  summarizeCashFlow,
  summarizeTransfer,
  termYearsForLoan,
} from './plan-projection'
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

function project(edits: PlanEdits, profile: Profile) {
  return getYearlyPlanProjection(planFrom(profile, edits), profile)
}

/** Growth over `months` at a yearly rate in percent, compounded monthly. */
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

describe('getYearlyPlanProjection', () => {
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

  it("anchors start='now' to the real-world current month at projection time", () => {
    // Freeze current time so the test is deterministic. Project a yearly
    // income starting "now" → activeMonthFraction uses the current month.
    vi.setSystemTime(new Date('2027-04-15'))
    try {
      const incomes: Income[] = [
        {
          id: 'inc1',
          name: 'Salary',
          amount: 1200,
          schedule: 'recurring',
          frequency: 'yearly',
          start: 'now',
          end: 'never',
          change_over_time: 'none',
        },
      ]
      const result = project(
        makePlan({ start_date: '2025-01-01', end_date: '2030-01-01' }),
        makeProfile({ incomes }),
      )
      // Pre-"now" years are inactive; cash stays 0.
      expect(result[0].cash).toBeCloseTo(0, 6) // 2025
      expect(result[1].cash).toBeCloseTo(0, 6) // 2026
      // 2027: 9 months active (Apr..Dec) → 9/12 * 1200 = 900.
      expect(result[2].cash).toBeCloseTo(900, 6)
      // 2028: full year, accumulates.
      expect(result[3].cash).toBeCloseTo(900 + 1200, 6)
    } finally {
      vi.useRealTimers()
    }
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
    // An empty-source sweep is still a failed transfer for sidebar purposes.
    expect(result[0].insufficientFundTransferIds).toEqual(['t1'])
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

  // --- Liability interest options ---

  it('preserves legacy behaviour when interest_type and compounding_frequency are omitted', () => {
    // Identical inputs to "treats annual_rate as a percentage" further up,
    // re-asserting that fully-amortizing loan still hits zero with the new
    // code path enabled (defaults fall back to compounding at the installment
    // frequency, which is what the old engine did unconditionally).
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

  it('charges more interest with daily compounding than yearly compounding', () => {
    // Same loan, same payment, only the compounding frequency differs.
    // Daily compounding lifts the effective annual rate above the nominal
    // rate, so a fixed installment amount leaves a larger residual balance
    // after one year.
    const liability: Omit<ProfileLiability, 'compounding_frequency'> = {
      id: 'l1',
      name: 'Loan',
      outstanding_balance: 10_000,
      installment_frequency: 'monthly',
      annual_rate: 12,
      installment_amount: 200,
      remaining_term: 10,
    }
    const yearly = project(
      makePlan(),
      makeProfile({ liabilities: [{ ...liability, compounding_frequency: 'yearly' }] }),
    )
    const daily = project(
      makePlan(),
      makeProfile({ liabilities: [{ ...liability, compounding_frequency: 'daily' }] }),
    )
    expect(daily[0].liabilities).toBeGreaterThan(yearly[0].liabilities)
  })

  it('uses straight nominal rate per installment for simple interest', () => {
    // 'simple' bypasses the EAR conversion: per-installment rate is just
    // annualRate / installmentsPerYear regardless of compounding_frequency.
    const simple = project(
      makePlan(),
      makeProfile({
        liabilities: [
          {
            id: 'l1',
            name: 'Loan',
            outstanding_balance: 10_000,
            installment_frequency: 'monthly',
            annual_rate: 12,
            installment_amount: 200,
            remaining_term: 10,
            interest_type: 'simple',
            compounding_frequency: 'daily',
          },
        ],
      }),
    )
    const compoundMonthly = project(
      makePlan(),
      makeProfile({
        liabilities: [
          {
            id: 'l1',
            name: 'Loan',
            outstanding_balance: 10_000,
            installment_frequency: 'monthly',
            annual_rate: 12,
            installment_amount: 200,
            remaining_term: 10,
            interest_type: 'compound',
            compounding_frequency: 'monthly',
          },
        ],
      }),
    )
    // Simple at 12 % nominal monthly == compound with monthly compounding
    // (both produce 1 %/month). The daily compounding_frequency on the
    // simple loan must be ignored.
    expect(simple[0].liabilities).toBeCloseTo(compoundMonthly[0].liabilities, 6)
  })

  it('applies interest options to a financed tangible asset like a standalone liability', () => {
    // A financed asset is simulated as a synthetic liability, so its interest
    // options must reach the same code path: same numbers as the equivalent
    // standalone loan, and 'simple' must differ from the compound default.
    const financing = {
      outstanding_balance: 10_000,
      installment_frequency: 'monthly',
      annual_rate: 12,
      installment_amount: 200,
      remaining_term: 10,
    } as const
    const asAsset = (
      options: Pick<ProfileTangibleAsset, 'interest_type' | 'compounding_frequency'>,
    ): ProfileTangibleAsset[] => [
      { id: 't1', name: 'House', value: 50_000, status: 'financed', ...financing, ...options },
    ]
    const asLiability = (
      options: Pick<ProfileLiability, 'interest_type' | 'compounding_frequency'>,
    ): ProfileLiability[] => [{ id: 'l1', name: 'Loan', ...financing, ...options }]

    const daily = { compounding_frequency: 'daily' } as const
    const dailyOnAsset = project(makePlan(), makeProfile({ tangible_assets: asAsset(daily) }))[0]
      .liabilities
    expect(dailyOnAsset).toBeCloseTo(
      project(makePlan(), makeProfile({ liabilities: asLiability(daily) }))[0].liabilities,
      6,
    )

    const simple = project(
      makePlan(),
      makeProfile({ tangible_assets: asAsset({ interest_type: 'simple' }) }),
    )[0].liabilities
    const legacy = project(makePlan(), makeProfile({ tangible_assets: asAsset({}) }))[0].liabilities
    expect(simple).toBeCloseTo(
      project(makePlan(), makeProfile({ liabilities: asLiability({ interest_type: 'simple' }) }))[0]
        .liabilities,
      6,
    )
    // Legacy (no options) keeps compounding at the installment frequency, so
    // daily compounding must still cost more than an unconfigured asset.
    expect(dailyOnAsset).toBeGreaterThan(legacy)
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
        entry_fee_type: 'upfront',
        start: 'at_specific_date',
        start_year: 2026,
      },
    ]
    const result = project(makePlan({ investments }), makeProfile({ cash_amount: 5000 }))
    // Cash loses the full 1000; 10 % upfront fee means 900 lands in the fund.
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
    const withoutTiming = project(makePlan({ investments }), makeProfile())
    const immediately = project(
      makePlan({ investments: [{ ...investments[0], start: 'immediately', exit: 'never' }] }),
      makeProfile(),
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
    // 800 of debt appears — less the first installment paid that year.
    expect(result[2].tangibleAssets).toBeCloseTo(1000, 6)
    expect(result[2].liabilities).toBeCloseTo(700, 6)
    expect(result[2].cash).toBeCloseTo(4700, 6)
    expect(result[2].netWorth).toBeCloseTo(5000, 6)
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
        property_tax_rate: 2,
        sale: 'at_specific_date',
        sale_year: 2026,
      },
    ]
    const result = project(makePlan(), makeProfile({ cash_amount: 500, tangible_assets }))
    // 2 % of the 1000 purchase price per held year.
    expect(result[0].cash).toBeCloseTo(480, 6)
    expect(result[0].totalExpenses).toBeCloseTo(20, 6)
    // 2026 is the sale year — still held, still taxed, plus the 1000 proceeds.
    expect(result[1].cash).toBeCloseTo(480 - 20 + 1000, 6)
    // Sold: no more tax.
    expect(result[2].cash).toBeCloseTo(result[1].cash, 6)
    expect(result[2].totalExpenses).toBeCloseTo(0, 6)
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
        property_tax_rate: 1,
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

  it('treats an ongoing entry fee as additional APY drag', () => {
    const investments: ProfileInvestment[] = [
      { id: 'i1', name: 'Fund', balance: 1000, apy: 7, entry_fee: 1, entry_fee_type: 'ongoing' },
    ]
    const result = project(makePlan(), makeProfile({ investments }))
    // Effective APY = 7 − 1 = 6 % (whole entry_fee as drag, no upfront cut).
    expect(result[0].investments).toBeCloseTo(1060, 6)
  })

  it('floors the effective APY at −100 % so extreme fees decay the balance to 0', () => {
    // TER + ongoing fee = 250 % ≫ 100 + APY: without the floor the yearly
    // multiplier would be 1 + (5 − 250)/100 = −1.45 and the balance would
    // oscillate in sign; with it the multiplier is 0.
    const investments: ProfileInvestment[] = [
      {
        id: 'i1',
        name: 'Fund',
        balance: 1000,
        apy: 5,
        ter: 200,
        entry_fee: 50,
        entry_fee_type: 'ongoing',
      },
    ]
    const result = project(makePlan(), makeProfile({ investments }))
    for (const entry of result) {
      expect(entry.investments).toBe(0)
    }
  })

  it('splits a forty-sixty entry fee 40% upfront + 60% ongoing drag', () => {
    const investments: ProfileInvestment[] = [
      {
        id: 'i1',
        name: 'Fund',
        balance: 0,
        apy: 0,
        entry_fee: 5,
        entry_fee_type: 'forty-sixty',
      },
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
    // 40 % of 5 % = 2 % upfront cut → 1000 → 980 lands in the investment.
    // Source loses the full 1000; the broker pockets the missing 20. The
    // other 60 % (3 %) drags it from February on.
    expect(result[0].investments).toBeCloseTo(980 * grown(-3, 11), 6)
    expect(result[0].cash).toBeCloseTo(0, 6)
  })

  it('takes the full entry fee upfront when payment type is upfront', () => {
    const investments: ProfileInvestment[] = [
      { id: 'i1', name: 'Fund', balance: 0, apy: 0, entry_fee: 2, entry_fee_type: 'upfront' },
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

  it('subtracts standalone liabilities from investable wealth and counts their installments as outflows', () => {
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
    // Year 0: cash 100,000 - installment 10,000 = 90,000; outstanding 10,000.
    // investable = 90,000 - 10,000 = 80,000; outflows = 10,000 (installment).
    expect(result[0].fiPercent).toBeCloseTo((80_000 / 250_000) * 100, 6)
    expect(result[0].runwayYears).toBeCloseTo(8, 6)
    // Year 2: loan paid off, no expenses left -> no outflows -> undefined.
    expect(result[2].fiPercent).toBeUndefined()
    expect(result[2].runwayYears).toBeUndefined()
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

describe('summarizeTransfer', () => {
  // The preview reads the plan's investments for the tax and the fees.
  function summaryPlan(overrides: PlanEdits = {}) {
    return { investments: [], ...makePlan(overrides) }
  }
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

  it('counts a one-time transfer once at face value without inflation', () => {
    expect(summarizeTransfer(oneTime, summaryPlan(), undefined)).toMatchObject({
      occurrences: 1,
      nominalTotal: 1000,
      realTotal: 1000,
    })
  })

  it('scales a one-time inflation-adjusted transfer forward to its transaction year', () => {
    const result = summarizeTransfer(
      { ...oneTime, inflation_adjusted: true },
      summaryPlan({ inflation_rate: 0.02 }),
      undefined,
    )
    expect(result.occurrences).toBe(1)
    // June 2027 is 29 months after the plan starts in January 2025.
    expect(result.nominalTotal).toBeCloseTo(1000 * 1.02 ** (29 / 12), 6)
    expect(result.realTotal).toBe(1000)
  })

  it('estimates the gain from the source APY and deducts the tax rate from it', () => {
    const sale: Transfer = {
      ...oneTime,
      from_asset_id: 'inv1',
      to_asset_id: 'cash',
      transaction_year: 2026,
      deduct_tax: true,
      tax_rate: 30,
    }
    const plan = summaryPlan({
      investments: [{ id: 'inv1', name: 'Fund', balance: 1000, apy: 100 }],
    })
    // Held a year at 100%: half of what is sold is gain, taxed at 30%. The
    // 1,000 is what cash receives, so 1000 / (1 − 0.5 × 0.3) leaves the fund.
    const result = summarizeTransfer(sale, plan, undefined)
    expect(result).toMatchObject({ occurrences: 1, nominalTotal: 1000, realTotal: 1000 })
    expect(result.grossTotal).toBeCloseTo(1000 / 0.85, 6)
    expect(result.gainTotal).toBeCloseTo((1000 / 0.85) * 0.5, 6)
    expect(result.taxTotal).toBeCloseTo((1000 / 0.85) * 0.15, 6)
    // Sold from cash there is no gain to estimate.
    expect(
      summarizeTransfer({ ...sale, from_asset_id: 'cash', to_asset_id: 'inv1' }, plan, undefined)
        .taxTotal,
    ).toBe(0)
  })

  it('grosses up for the tax only: the fees still come off what arrives', () => {
    const investments: ProfileInvestment[] = [
      {
        id: 'inv1',
        name: 'Fund',
        balance: 1000,
        apy: 100,
        exit_fee: 2,
        exit_fee_type: 'percentage',
      },
      { id: 'inv2', name: 'Other', balance: 0, apy: 0, entry_fee: 1, entry_fee_type: 'upfront' },
    ]
    const sale: Transfer = {
      ...oneTime,
      from_asset_id: 'inv1',
      to_asset_id: 'inv2',
      transaction_year: 2026,
      deduct_tax: true,
      tax_rate: 30,
    }
    const years = project(
      makePlan(),
      makeProfile({ cash_amount: 0, investments, transfers: [sale] }),
    )
    // In June 2026, 1000 / 0.85 leaves the fund (doubled over 2025, grown six
    // months since, and six more after); (gross − 2 % exit fee − tax) − 1 %
    // entry fee arrives.
    const gross = 1000 / 0.85
    expect(years[1].investments).toBeCloseTo(
      (2000 * grown(100, 6) - gross) * grown(100, 6) + (gross * 0.98 - gross * 0.15) * 0.99,
      6,
    )
  })

  it('counts the holding years the way the engine does: by age, and never before the plan', () => {
    const sale: Transfer = {
      ...oneTime,
      from_asset_id: 'inv1',
      to_asset_id: 'cash',
      transaction_year: 2029,
      deduct_tax: true,
      tax_rate: 25,
    }
    function grossOf(investment: ProfileInvestment) {
      const profile = makeProfile({
        cash_amount: 100_000,
        transfers: [sale],
        birth_date: '1980-01-01',
      })
      const edits = { investments: [investment] }
      const years = project(makePlan(edits), profile)
      const preview = summarizeTransfer(sale, planFrom(profile, edits), '1980-01-01')
      // Cash gets the 1,000 as entered; the fund (grown first) loses the gross.
      expect(years[4].cash - years[3].cash).toBeCloseTo(1000, 6)
      // The sale is in June: the fund grows six months before and after it.
      return {
        engine: (years[3].investments * 1.07 - years[4].investments) / grown(7, 6),
        preview: preview.grossTotal,
      }
    }
    // Bought at 47 (2027), held two years at 7 %: 1 − 1.07^−2 of the gross is gain.
    const byAge = grossOf({
      id: 'inv1',
      name: 'Fund',
      balance: 20_000,
      apy: 7,
      start: 'when_age_is',
      start_age: 47,
    })
    expect(byAge.preview).toBeCloseTo(1000 / (1 - (1 - 1.07 ** -2) * 0.25), 6)
    expect(byAge.preview).toBeCloseTo(byAge.engine, 6)
    // Bought before the plan: held since the plan start, four years.
    const before = grossOf({
      id: 'inv1',
      name: 'Fund',
      balance: 20_000,
      apy: 7,
      start: 'at_specific_date',
      start_year: 2020,
    })
    expect(before.preview).toBeCloseTo(1000 / (1 - (1 - 1.07 ** -4) * 0.25), 6)
    expect(before.preview).toBeCloseTo(before.engine, 6)
  })

  it('reports zero occurrences for a one-time transfer outside the plan', () => {
    expect(
      summarizeTransfer({ ...oneTime, transaction_year: 2035 }, summaryPlan(), undefined),
    ).toMatchObject({ occurrences: 0, nominalTotal: 0, realTotal: 0 })
  })

  it('counts every month of a never-ending recurring transfer over the plan', () => {
    expect(summarizeTransfer(recurring, summaryPlan(), undefined)).toMatchObject({
      occurrences: 72,
      nominalTotal: 72000,
      realTotal: 72000,
    })
  })

  it('stops counting at an at_specific_date end (inclusive of the end month)', () => {
    const result = summarizeTransfer(
      { ...recurring, end: 'at_specific_date', end_year: 2026, end_month: 6 },
      summaryPlan(),
      undefined,
    )
    expect(result).toMatchObject({ occurrences: 18, nominalTotal: 18000, realTotal: 18000 })
  })

  it('stops counting at a when_age_is end the month before the birthday', () => {
    // Born July 1990: 36 in July 2026, so 2025 and January–June 2026 count.
    const result = summarizeTransfer(
      { ...recurring, end: 'when_age_is', end_age: 36 },
      summaryPlan(),
      '1990-07-01',
    )
    expect(result.occurrences).toBe(18)
    expect(result.nominalTotal).toBe(18000)
  })

  it('grows the nominal total with inflation while the real total stays flat', () => {
    const result = summarizeTransfer(
      { ...recurring, inflation_adjusted: true },
      summaryPlan({ inflation_rate: 0.02 }),
      undefined,
    )
    expect(result.occurrences).toBe(72)
    // Month k of the plan pays 1000 * 1.02^(k/12).
    let nominal = 0
    for (let k = 0; k < 72; k++) nominal += 1000 * 1.02 ** (k / 12)
    expect(result.nominalTotal).toBeCloseTo(nominal, 6)
    expect(result.realTotal).toBe(72000)
  })

  it('counts yearly transfers once per plan year', () => {
    expect(
      summarizeTransfer({ ...recurring, frequency: 'yearly' }, summaryPlan(), undefined),
    ).toMatchObject({
      occurrences: 6,
      nominalTotal: 6000,
      realTotal: 6000,
    })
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
  // Investment doubles in year 2 (apy 100 %), so half of any withdrawal is gain.
  const doubling: ProfileInvestment[] = [{ id: 'i1', name: 'Fund', balance: 1000, apy: 100 }]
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
    }
  }

  it('withdraws the amount plus the tax on the gain share estimated by the APY', () => {
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 0, investments: doubling, transfers: [sell(2026)] }),
    )
    // Held a year: 1 − 2^−1 = 50 % gain, taxed at 30 %. Cash gets the 1000 as
    // entered; the fund loses 1000 / (1 − 0.5 × 0.3) in January, after its
    // January growth, so the tax is covered.
    expect(result[1].cash).toBeCloseTo(1000, 6)
    expect(result[1].investments).toBeCloseTo(
      (2000 * grown(100, 1) - 1000 / 0.85) * grown(100, 11),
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

  it('sweeps the source when it holds the amount but not the tax on top', () => {
    const result = project(
      makePlan(),
      makeProfile({
        cash_amount: 0,
        investments: doubling,
        transfers: [{ ...sell(2026), amount: 2100 }],
      }),
    )
    // In January 2026 the fund holds 2000 × 2^(1/12) ≈ 2119: the 2100 entered,
    // but not the gross 2100 / 0.85. Rather than skip the transfer, it goes
    // the way Max would: all of it out, 85 % in, and no insufficient-funds flag.
    const held = 2000 * grown(100, 1)
    expect(result[1].insufficientFundTransferIds).toEqual([])
    expect(result[1].investments).toBeCloseTo(0, 6)
    expect(result[1].cash).toBeCloseTo(held * 0.85, 6)
    // Short of the amount itself, it is still skipped.
    const short = project(
      makePlan(),
      makeProfile({
        cash_amount: 0,
        investments: doubling,
        transfers: [{ ...sell(2026), amount: 2200 }],
      }),
    )
    expect(short[1].insufficientFundTransferIds).toEqual(['t1'])
    expect(short[1].cash).toBe(0)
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
    // All of it swept in January 2026, half of it gain, taxed at 30 %.
    expect(result[1].cash).toBeCloseTo(2000 * grown(100, 1) * 0.85, 6)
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
    expect(result.map((r) => Math.round(r.liabilities))).toEqual([0, 0, 750, 500, 250, 0])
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

  it("ignores a start at an age or 'now' on debt the user already carries", () => {
    // Born in March 1979: 48 in March 2027. 'Now' is April 2027.
    vi.setSystemTime(new Date('2027-04-15'))
    try {
      const starts: Partial<ProfileLiability>[] = [
        { start: 'when_age_is', start_age: 48 },
        { start: 'now' },
      ]
      for (const start of starts) {
        const result = project(
          { ...plan, liabilities: [{ ...loan, ...start }] },
          makeProfile({ cash_amount: 1000, birth_date: '1979-03-15', liabilities: [loan] }),
        )
        expect(result.map((r) => r.liabilities)).toEqual([750, 500, 250, 0, 0, 0])
        expect(result.map((r) => r.cash)).toEqual([750, 500, 250, 0, 0, 0])
        expect(result.map((r) => r.netWorth)).toEqual([0, 0, 0, 0, 0, 0])
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('pays the principal of a loan the plan takes on into cash in its start year (#322)', () => {
    const liabilities: ProfileLiability[] = [
      { ...loan, start: 'at_specific_date', start_year: 2027, start_month: 1 },
    ]
    const result = project({ ...plan, liabilities }, makeProfile())
    expect(result.map((r) => Math.round(r.cash))).toEqual([0, 0, 750, 500, 250, 0])
    expect(result.map((r) => Math.round(r.netWorth))).toEqual([0, 0, 0, 0, 0, 0])
    expect(result.map((r) => r.totalIncome)).toEqual([0, 0, 0, 0, 0, 0])
  })

  it('pays the principal in the first year when the loan starts with the plan', () => {
    const liabilities: ProfileLiability[] = [{ ...loan }]
    const result = project({ ...plan, liabilities }, makeProfile())
    expect(result.map((r) => Math.round(r.cash))).toEqual([750, 500, 250, 0, 0, 0])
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
    expect(result.map((r) => Math.round(r.cash))).toEqual([750, 500, 250, 0, 0, 0])
    expect(result.map((r) => Math.round(r.liabilities))).toEqual([750, 500, 250, 0, 0, 0])
  })

  it("pays a loan starting 'now' in at plan start when the plan starts later", () => {
    vi.setSystemTime(new Date('2026-04-15'))
    try {
      const liabilities: ProfileLiability[] = [{ ...loan, start: 'now' }]
      const later = makePlan({ start_date: '2028-01-01', end_date: '2033-01-01' })
      const result = project({ ...later, liabilities }, makeProfile())
      expect(result.map((r) => Math.round(r.cash))).toEqual([750, 500, 250, 0, 0, 0])
    } finally {
      vi.useRealTimers()
    }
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

  it("takes a loan starting 'now' out in the current month", () => {
    vi.setSystemTime(new Date('2026-04-15'))
    try {
      const result = project(
        makePlan({ liabilities: [{ ...monthly, start: 'now' }] }),
        makeProfile(),
      )
      // April to December 2026 is nine installments.
      expect(result.map((r) => r.liabilities)).toEqual([0, 300, 0, 0, 0, 0])
    } finally {
      vi.useRealTimers()
    }
  })

  // 1,000 at 12% simple interest, 10 a month: the installment is the interest.
  const interestOnly: ProfileLiability = {
    id: 'l1',
    name: 'Loan',
    outstanding_balance: 1000,
    installment_frequency: 'monthly',
    annual_rate: 12,
    interest_type: 'simple',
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
    expect(result.map((r) => r.totalInstallments)).toEqual([120, 1010, 0, 0, 0, 0])
    expect(result.map((r) => r.liabilities)).toEqual([1000, 0, 0, 0, 0, 0])
    expect(result.map((r) => r.cash)).toEqual([1880, 870, 870, 870, 870, 870])
  })

  it('pays nothing after a pay-off earlier in the year', () => {
    const result = project(
      makePlan(),
      makeProfile({ cash_amount: 2000, liabilities: [paidOffIn(2025, 6)] }),
    )
    // January to June is six installments, then the 1,000.
    expect(result.map((r) => r.totalInstallments)).toEqual([1060, 0, 0, 0, 0, 0])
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
    expect(result.map((r) => r.totalInstallments)).toEqual([0, 0, 1010, 0, 0, 0])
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
    interest_type: 'simple',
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
    expect(yearlyPaidOffIn(6).map((r) => r.totalInstallments)).toEqual([1060, 0, 0, 0, 0, 0])
    expect(yearlyPaidOffIn(6).map((r) => r.cash)).toEqual([940, 940, 940, 940, 940, 940])
    expect(yearlyPaidOffIn(11)[0].totalInstallments).toBe(1110)
    // In December the installment is due: it pays the year's interest.
    expect(yearlyPaidOffIn(12)[0].totalInstallments).toBe(1120)
  })

  it('charges simple interest for the part period when interest options are not set', () => {
    const unset: ProfileLiability = { ...yearly, interest_type: undefined }
    expect(yearlyPaidOffIn(6, unset)[0].totalInstallments).toBe(1060)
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

  it('compounds the interest of the part period on a compound loan', () => {
    // Half a year at 12% compounded yearly: 1,000 x (1.12^0.5 - 1) = 58.30.
    const compound: ProfileLiability = { ...yearly, interest_type: 'compound' }
    expect(yearlyPaidOffIn(6, compound)[0].totalInstallments).toBeCloseTo(1058.3, 2)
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
        interest_type: 'simple',
        installment_amount: 120,
        remaining_term: 10,
        sale: 'at_specific_date',
        sale_year: 2025,
        sale_month: 6,
      },
    ]
    const result = project(makePlan(), makeProfile({ tangible_assets }))
    expect(result[0].totalInstallments).toBe(1060)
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
      expect(result.map((r) => r.totalInstallments)).toEqual([1000, 0, 0, 0, 0, 0])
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
    interest_type: 'compound' as const,
    compounding_frequency: 'monthly' as const,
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

describe('per-item cash flows and portfolio value of a year', () => {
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
      property_tax_rate: 2,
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
          { id: 't1', name: 'House', value: 100_000, status: 'fully_owned', property_tax_rate: 2 },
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
            entry_fee_type: 'upfront',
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

  it('lists the tax a transfer deducts and takes it off the cash flow', () => {
    const result = project(
      makePlan(),
      makeProfile({
        investments: [{ id: 'inv1', name: 'ETF', balance: 100_000, apy: 10 }],
        transfers: [yearly('sell', 'inv1', 'cash', 1000, { deduct_tax: true, tax_rate: 15 })],
      }),
    )
    // Held two years at 10%, the gain is 1 − 1.1⁻² of the value and is taxed at
    // 15%, so 1,000 net takes 1,000 / (1 − 0.15 × 0.21 / 1.21) out of the ETF.
    const tax = 26.728892660161
    expect(result[2].transfersByItem[0].value).toBeCloseTo(1000 + tax, 6)
    expect(result[2].transferTaxByItem).toHaveLength(1)
    expect(result[2].transferTaxByItem[0].id).toBe('sell')
    expect(result[2].transferTaxByItem[0].value).toBeCloseTo(tax, 6)
    expect(result[2].investmentFeesByItem).toEqual([])
    expect(result[2].cashFlow).toBeCloseTo(-tax, 6)
  })

  it('reports the portfolio value: cash plus investments minus standalone loans', () => {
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
    expect(result[0].portfolioValue).toBeCloseTo(450_000, 6)
  })
})

describe('inflation by the month', () => {
  // docs/product/projections.md, "Inflation counts months".
  const plan = { investments: [], ...makePlan({ start_date: '2026-11-01', inflation_rate: 0.02 }) }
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
    const nominal = (year: number, month: number) =>
      summarizeTransfer(once(year, month), plan, undefined).nominalTotal
    expect(nominal(2026, 11)).toBe(100)
    expect(nominal(2026, 12)).toBeCloseTo(100 * 1.02 ** (1 / 12), 9)
    expect(nominal(2027, 1)).toBeCloseTo(100 * 1.02 ** (2 / 12), 9)
    expect(nominal(2027, 12)).toBeCloseTo(100 * 1.02 ** (13 / 12), 9)
    expect(summarizeTransfer(once(2027, 12), plan, undefined).realTotal).toBeCloseTo(100, 9)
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
          { id: 'h1', name: 'House', value: 120_000, status: 'fully_owned', property_tax_rate: 1 },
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
    expect(result[0].portfolioValue).toBe(118_000)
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
    const summaryPlan = { investments: [], ...plan }
    expect(summarizeTransfer(invest, summaryPlan, undefined)).toMatchObject({
      occurrences: 14,
      nominalTotal: 7000,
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
  it('sweeps a yearly Max transfer once a year, without flagging the empty months', () => {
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
    // Nothing left to sweep the next year: one flag, for that year's sweep.
    expect(result[1].insufficientFundTransferIds).toEqual(['t1'])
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

  it('counts a sale preview from the plan start, whatever start is stored', () => {
    // Held from January 2025 at 100%, sold in January 2026: half of what is
    // sold is gain, taxed at 30%, so 1,000 / 0.85 leaves the fund.
    const grower: ProfileInvestment = { ...fund, apy: 100 }
    const sale: Transfer = {
      id: 't1',
      name: 'Sale',
      from_asset_id: 'i1',
      to_asset_id: 'cash',
      amount: 1000,
      schedule: 'one_time',
      transaction_year: 2026,
      transaction_month: 1,
      deduct_tax: true,
      tax_rate: 30,
    }
    const profile = makeProfile({ investments: [grower] })
    const plan = planFrom(profile, {
      investments: [{ ...grower, start: 'at_specific_date', start_year: 2026, start_month: 1 }],
    })
    expect(summarizeTransfer(sale, plan, undefined).grossTotal).toBeCloseTo(1000 / 0.85, 6)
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
    // docs/product/projections.md, worked example 22.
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
    expect(result.map((r) => r.liabilities)).toEqual([0, 0, 750, 500, 250, 0])
  })
})
