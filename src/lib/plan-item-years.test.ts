import { describe, expect, it } from 'vitest'

import { snapshotFinancialData } from './plan-base'
import { activeYearsOfItem, holdingShareOfItem } from './plan-item-years'
import { projectPlan } from './plan-projection'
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
  base: data,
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
    expect([...activeYearsOfItem(years, 'savings', emptied)]).toEqual([2025])
    expect([...activeYearsOfItem(years, 'car', emptied)]).toEqual([2025])
    // Without the plan there is no opening balance to go by.
    expect([...activeYearsOfItem(years, 'savings')]).toEqual([])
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
  const base = snapshotFinancialData(two)
  const years = projectPlan({ ...plan, ...base, base } as Portfolio, two).years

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
