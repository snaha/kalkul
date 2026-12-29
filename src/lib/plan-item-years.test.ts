import { describe, expect, it } from 'vitest'

import { snapshotFinancialData } from './plan-base'
import { activeYearsOfItem, holdingShareOfItem } from './plan-item-years'
import { openingHoldingIds, projectPlan } from './plan-projection'
import type { Portfolio, Profile } from './schemas'

// A plan from 2025 to 2030 with a salary that ends in 2027, a one-time
// expense in 2028 and a transfer that starts in 2029, which is the first
// money the ETF holds; a boat bought in 2026 and sold in June 2028; and a
// loan of 2,400 paid off within 2025.
const profile: Profile = {
  name: 'Test',
  email: 'test@example.com',
  cash_amount: 100_000,
  investments: [{ id: 'inv1', name: 'ETF', balance: 0, apy: 0 }],
  tangible_assets: [
    {
      id: 'boat',
      name: 'Boat',
      value: 10_000,
      status: 'fully_owned',
      purchase: 'at_specific_date',
      purchase_year: 2026,
      purchase_month: 1,
      sale: 'at_specific_date',
      sale_year: 2028,
      sale_month: 6,
    },
  ],
  liabilities: [
    {
      id: 'loan',
      name: 'Loan',
      outstanding_balance: 2400,
      installment_frequency: 'monthly',
      annual_rate: 0,
      installment_amount: 200,
      remaining_term: 1,
    },
  ],
  incomes: [
    {
      id: 'salary',
      name: 'Salary',
      amount: 1000,
      schedule: 'recurring',
      frequency: 'yearly',
      start: 'immediately',
      end: 'at_specific_date',
      end_year: 2027,
      end_month: 12,
      change_over_time: 'none',
    },
  ],
  expenses: [
    {
      id: 'car',
      name: 'New car',
      amount: 5000,
      schedule: 'one_time',
      transaction_year: 2028,
      transaction_month: 6,
    },
  ],
  transfers: [
    {
      id: 'invest',
      name: 'Invest',
      from_asset_id: 'cash',
      to_asset_id: 'inv1',
      amount: 100,
      schedule: 'recurring',
      frequency: 'yearly',
      start: 'at_specific_date',
      start_year: 2029,
      start_month: 1,
      end: 'never',
      change_over_time: 'none',
    },
  ],
}
const data = snapshotFinancialData(profile)
const plan = {
  id: 'plan-1',
  name: 'Test plan',
  start_date: '2025-01-01',
  end_date: '2030-01-01',
  inflation_rate: 0,
  ...data,
  // The boat is bought in the plan.
  base: { ...data, tangible_assets: [] },
} as Portfolio
const projection = projectPlan(plan, profile).years

describe('activeYearsOfItem', () => {
  it('gives the years a recurring income runs in', () => {
    expect([...activeYearsOfItem(projection, 'salary')]).toEqual([2025, 2026, 2027])
  })

  it('gives the single year of a one-time expense', () => {
    expect([...activeYearsOfItem(projection, 'car')]).toEqual([2028])
  })

  it('gives the years a transfer runs in', () => {
    expect([...activeYearsOfItem(projection, 'invest')]).toEqual([2029, 2030])
  })

  it('gives the years an investment holds money in', () => {
    expect([...activeYearsOfItem(projection, 'inv1')]).toEqual([2029, 2030])
  })

  it('gives the years a tangible asset is owned in, the year of its sale included', () => {
    expect([...activeYearsOfItem(projection, 'boat')]).toEqual([2026, 2027, 2028])
  })

  it('gives the years a loan is paid in', () => {
    expect([...activeYearsOfItem(projection, 'loan')]).toEqual([2025])
  })

  it('gives the first year to what the plan opens with and loses within it', () => {
    // 5,000 in savings all moved to cash in March 2025, and a car sold in May.
    const opening: Profile = {
      ...profile,
      investments: [{ id: 'savings', name: 'Savings', balance: 5000, apy: 0 }],
      tangible_assets: [
        {
          id: 'car',
          name: 'Car',
          value: 8000,
          status: 'fully_owned',
          sale: 'at_specific_date',
          sale_year: 2025,
          sale_month: 5,
        },
      ],
      expenses: [],
      transfers: [
        {
          id: 'empty',
          name: 'Empty savings',
          from_asset_id: 'savings',
          to_asset_id: 'cash',
          amount: 5000,
          schedule: 'one_time',
          transaction_year: 2025,
          transaction_month: 3,
        },
      ],
    }
    const base = snapshotFinancialData(opening)
    const emptied = { ...plan, ...base, base } as Portfolio
    const years = projectPlan(emptied, opening).years
    const held = openingHoldingIds(emptied, opening)
    expect([...activeYearsOfItem(years, 'savings', held)]).toEqual([2025])
    expect([...activeYearsOfItem(years, 'car', held)]).toEqual([2025])
    // Without what the plan opens with there is no opening balance to go by.
    expect([...activeYearsOfItem(years, 'savings')]).toEqual([])
  })

  it('gives an investment the plan buys later no first year', () => {
    // 5,000 of bonds bought in January 2028: worth nothing before.
    const later: Profile = {
      ...profile,
      investments: [
        {
          id: 'bonds',
          name: 'Bonds',
          balance: 5000,
          apy: 0,
          start: 'at_specific_date',
          start_year: 2028,
          start_month: 1,
        },
      ],
      transfers: [],
    }
    const data = snapshotFinancialData(later)
    const buying = { ...plan, ...data, base: { ...data, investments: [] } } as Portfolio
    const years = projectPlan(buying, later).years
    expect(years.map((y) => y.investments)).toEqual([0, 0, 0, 5000, 5000, 5000])
    expect([...activeYearsOfItem(years, 'bonds', openingHoldingIds(buying, later))]).toEqual([
      2028, 2029, 2030,
    ])
  })

  it('gives the first year to an asset bought before the plan and sold within it', () => {
    // A car bought in 2020, which the plan holds from its start, sold in May.
    const bought: Profile = {
      ...profile,
      tangible_assets: [
        {
          id: 'car',
          name: 'Car',
          value: 8000,
          status: 'fully_owned',
          purchase: 'at_specific_date',
          purchase_year: 2020,
          purchase_month: 3,
          sale: 'at_specific_date',
          sale_year: 2025,
          sale_month: 5,
        },
      ],
      expenses: [],
    }
    const base = snapshotFinancialData(bought)
    const selling = { ...plan, ...base, base } as Portfolio
    const years = projectPlan(selling, bought).years
    expect([...activeYearsOfItem(years, 'car', openingHoldingIds(selling, bought))]).toEqual([2025])
  })

  it('gives a financed asset the years it is owned in', () => {
    // A flat bought on a loan in 2026 and sold in June 2028.
    const financed: Profile = {
      ...profile,
      tangible_assets: [
        {
          id: 'flat',
          name: 'Flat',
          value: 50_000,
          status: 'financed',
          outstanding_balance: 30_000,
          installment_frequency: 'monthly',
          annual_rate: 0,
          installment_amount: 500,
          remaining_term: 5,
          purchase: 'at_specific_date',
          purchase_year: 2026,
          purchase_month: 1,
          sale: 'at_specific_date',
          sale_year: 2028,
          sale_month: 6,
        },
      ],
    }
    const data = snapshotFinancialData(financed)
    const buying = { ...plan, ...data, base: { ...data, tangible_assets: [] } } as Portfolio
    const { years, error } = projectPlan(buying, financed)
    expect(error).toBeUndefined()
    expect([...activeYearsOfItem(years, 'flat', openingHoldingIds(buying, financed))]).toEqual([
      2026, 2027, 2028,
    ])
  })

  it('gives the first year to existing debt with a pay-off before the plan starts', () => {
    const settled: Profile = {
      ...profile,
      liabilities: [
        {
          id: 'old',
          name: 'Old loan',
          outstanding_balance: 10_000,
          installment_frequency: 'monthly',
          annual_rate: 0,
          installment_amount: 500,
          remaining_term: 5,
          pay_off: 'at_specific_date',
          pay_off_year: 2024,
          pay_off_month: 12,
        },
      ],
    }
    const base = snapshotFinancialData(settled)
    const paidOff = { ...plan, ...base, base } as Portfolio
    const { years, error } = projectPlan(paidOff, settled)
    expect(error).toBeUndefined()
    // Settled in the plan's first month.
    expect(years.map((y) => y.liabilities)).toEqual([0, 0, 0, 0, 0, 0])
    expect(years.map((y) => y.totalInstallments)).toEqual([500, 0, 0, 0, 0, 0])
    expect(years[0].loansPaidOffByItem[0].value).toBe(9_500)
    const held = openingHoldingIds(paidOff, settled)
    expect([...activeYearsOfItem(years, 'old', held)]).toEqual([2025])
  })

  it('gives no year to a loan the plan adds with a pay-off before it starts', () => {
    const added: Portfolio = {
      ...plan,
      liabilities: [
        {
          id: 'never',
          name: 'Never taken out',
          outstanding_balance: 10_000,
          installment_frequency: 'monthly',
          annual_rate: 0,
          installment_amount: 500,
          remaining_term: 5,
          pay_off: 'at_specific_date',
          pay_off_year: 2024,
          pay_off_month: 12,
        },
      ],
    }
    const { years } = projectPlan(added, profile)
    const held = openingHoldingIds(added, profile)
    expect(held.has('never')).toBe(false)
    expect([...activeYearsOfItem(years, 'never', held)]).toEqual([])
  })

  it('gives no year past the one a stopped projection ends in', () => {
    // 90,000 a year against 100,000 of cash and a 1,000 salary: 2026 cannot
    // be paid, so the projection has 2025 only.
    const short: Profile = {
      ...profile,
      expenses: [
        {
          id: 'rent',
          name: 'Rent',
          amount: 90_000,
          schedule: 'recurring',
          frequency: 'yearly',
          start: 'immediately',
          end: 'never',
          change_over_time: 'none',
        },
      ],
    }
    const base = snapshotFinancialData(short)
    const stopping = { ...plan, ...base, base } as Portfolio
    const { years, error } = projectPlan(stopping, short)
    expect(error?.year).toBe(2026)
    expect([...activeYearsOfItem(years, 'rent')]).toEqual([2025])
    expect([...activeYearsOfItem(years, 'salary')]).toEqual([2025])
  })

  it('gives no years for an id the plan does not have', () => {
    expect([...activeYearsOfItem(projection, 'nothing')]).toEqual([])
  })
})

describe('holdingShareOfItem', () => {
  // 3,000 in the ETF beside 1,000 in bonds, neither growing.
  const two: Profile = {
    ...profile,
    investments: [
      { id: 'etf', name: 'ETF', balance: 3000, apy: 0 },
      { id: 'bonds', name: 'Bonds', balance: 1000, apy: 0 },
    ],
    transfers: [],
  }
  const data = snapshotFinancialData(two)
  const base = { ...data, tangible_assets: [] }
  const years = projectPlan({ ...plan, ...data, base } as Portfolio, two).years

  it('gives an investment its part of the investments of each year', () => {
    const share = holdingShareOfItem(years, 'etf')
    expect(Object.keys(share ?? {})).toEqual(['investments'])
    expect(share?.investments?.get(2025)).toBeCloseTo(0.75, 6)
    expect(holdingShareOfItem(years, 'bonds')?.investments?.get(2030)).toBeCloseTo(0.25, 6)
  })

  it('gives a tangible asset and a loan theirs, and none once they are gone', () => {
    const boat = holdingShareOfItem(years, 'boat')
    expect(Object.keys(boat ?? {})).toEqual(['tangibleAssets'])
    expect(boat?.tangibleAssets?.get(2025)).toBe(0)
    expect(boat?.tangibleAssets?.get(2026)).toBe(1)
    expect(boat?.tangibleAssets?.get(2028)).toBe(0)
    const loan = holdingShareOfItem(years, 'loan')
    expect(Object.keys(loan ?? {})).toEqual(['liabilities'])
    expect(loan?.liabilities?.get(2025)).toBe(0)
  })

  it('gives a financed asset the loan behind it as well', () => {
    // A house with 60,000 owed on it, interest-free at 1,000 a month, beside
    // a 30,000 loan paid 500 a month: 48,000 of 72,000 owed after 2025.
    const financed: Profile = {
      ...two,
      tangible_assets: [
        {
          id: 'house',
          name: 'House',
          value: 200_000,
          status: 'financed',
          outstanding_balance: 60_000,
          installment_frequency: 'monthly',
          annual_rate: 0,
          installment_amount: 1000,
          remaining_term: 5,
        },
      ],
      liabilities: [
        {
          id: 'loan',
          name: 'Loan',
          outstanding_balance: 30_000,
          installment_frequency: 'monthly',
          annual_rate: 0,
          installment_amount: 500,
          remaining_term: 5,
        },
      ],
    }
    const financedBase = snapshotFinancialData(financed)
    const financedYears = projectPlan(
      { ...plan, ...financedBase, base: financedBase } as Portfolio,
      financed,
    ).years
    const house = holdingShareOfItem(financedYears, 'house')
    expect(Object.keys(house ?? {})).toEqual(['tangibleAssets', 'liabilities'])
    expect(house?.tangibleAssets?.get(2025)).toBe(1)
    expect(house?.liabilities?.get(2025)).toBeCloseTo(48 / 72, 6)
    // The loan on its own is the rest.
    expect(holdingShareOfItem(financedYears, 'loan')?.liabilities?.get(2025)).toBeCloseTo(
      24 / 72,
      6,
    )
  })

  it('gives cash the whole of its category', () => {
    expect(holdingShareOfItem(years, 'cash')).toEqual({
      cash: new Map([2025, 2026, 2027, 2028, 2029, 2030].map((year) => [year, 1])),
    })
  })

  it('gives nothing for a cash flow', () => {
    expect(holdingShareOfItem(years, 'salary')).toBeUndefined()
  })
})
