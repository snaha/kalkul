import { describe, expect, test } from 'vitest'

import { projectPlan } from '$lib/plan-projection'
import type { Profile, ProfileLiability } from '$lib/schemas'

import { CURRENT_PROJECTION_ID, buildCurrentProjectionPlan } from './current-projection'

const TODAY = new Date(2026, 5, 20) // 2026-06-20
const profile: Profile = {
  name: 'Test',
  email: '',
  cash_amount: 500,
  investments: [{ id: 'etf', name: 'ETF', balance: 100, apy: 5 }],
}

describe('buildCurrentProjectionPlan', () => {
  test('starts on the first of the next month, like a new plan', () => {
    expect(buildCurrentProjectionPlan(profile, TODAY).start_date).toBe('2026-07-01')
  })

  test('opens with the balances carried forward to its start', () => {
    // docs/product/projections.md: recorded on 10 June, taken on 20 June, it
    // starts on 1 July, 21 days after the record. Expenses of 365.25 a year
    // are 1 a day, so cash opens at 500 - 21.
    const recorded: Profile = {
      ...profile,
      expenses: [
        {
          id: 'e1',
          name: 'Living',
          amount: 365.25,
          schedule: 'recurring',
          frequency: 'yearly',
          start: 'immediately',
          end: 'never',
          change_over_time: 'none',
        },
      ],
      snapshots: [{ date: '2026-06-10', cash_amount: 500 }],
    }
    const plan = buildCurrentProjectionPlan(recorded, TODAY)
    expect(plan.start_date).toBe('2026-07-01')
    expect(plan.cash_amount).toBe(479)
    expect(plan.base.cash_amount).toBe(479)
  })

  test("leaves a yearly installment due in its first month to that month's payments", () => {
    // Taken out in July 2021, recorded on 10 June 2026 and opened on 20 June:
    // the projection starts on 1 July and pays the installment itself.
    const recorded: Profile = {
      ...profile,
      cash_amount: 5_000,
      liabilities: [
        {
          id: 'l1',
          name: 'Family loan',
          outstanding_balance: 1_000,
          installment_frequency: 'yearly',
          annual_rate: 0,
          installment_amount: 250,
          remaining_term: 4,
          taken_out_year: 2021,
          taken_out_month: 7,
        },
      ],
      snapshots: [{ date: '2026-06-10', cash_amount: 5_000 }],
    }
    const plan = buildCurrentProjectionPlan(recorded, TODAY)
    expect(plan.liabilities[0].outstanding_balance).toBe(1_000)
    // The installment due on the first day has not left cash yet.
    expect(plan.cash_amount).toBe(5_000)
    // Without inflation, so the year's figures read as paid.
    const { years, error } = projectPlan({ ...plan, inflation_rate: 0 }, recorded)
    expect(error).toBeUndefined()
    expect(years[0].liabilities).toBe(750)
    expect(years[0].cash).toBe(4_750)
  })

  const loan: ProfileLiability = {
    id: 'l1',
    name: 'Loan',
    outstanding_balance: 12_000,
    installment_frequency: 'monthly',
    annual_rate: 0,
    installment_amount: 1_000,
    remaining_term: 12,
    remaining_term_unit: 'months',
  }

  test('leaves the installment due on its start to the first month', () => {
    // It starts on 1 July. 1 June is paid before it, 1 July in its first month.
    const recorded: Profile = {
      ...profile,
      cash_amount: 5_000,
      liabilities: [loan],
      snapshots: [{ date: '2026-05-01', cash_amount: 5_000 }],
    }
    const plan = buildCurrentProjectionPlan(recorded, TODAY)
    expect(plan.cash_amount).toBe(4_000)
    expect(plan.liabilities[0]).toMatchObject({ outstanding_balance: 11_000, remaining_term: 11 })
    expect(plan.base.liabilities).toEqual(plan.liabilities)
  })

  // 1 May: 12,000 owed. Recorded again on 1 July, the start, with 1 June and 1 July paid.
  const recordedOnStart = (paid: Partial<ProfileLiability>): Profile => {
    const liability = { ...loan, outstanding_balance: 10_000, remaining_term: 10, ...paid }
    const debt = ({ id, outstanding_balance, remaining_term }: ProfileLiability) => ({
      id,
      outstanding_balance,
      remaining_term,
      remaining_term_unit: 'months' as const,
    })
    return {
      ...profile,
      cash_amount: 3_000,
      liabilities: [liability],
      snapshots: [
        { date: '2026-05-01', cash_amount: 5_000, liabilities: [debt(loan)] },
        { date: '2026-07-01', cash_amount: 3_000, liabilities: [debt(liability)] },
      ],
    }
  }
  const ON_START = new Date(2026, 6, 1)

  test('opens the same when the balances are recorded on its start', () => {
    const plan = buildCurrentProjectionPlan(recordedOnStart({}), ON_START)
    expect(plan.start_date).toBe('2026-07-01')
    expect(plan.cash_amount).toBe(4_000)
    expect(plan.liabilities[0]).toMatchObject({ outstanding_balance: 11_000, remaining_term: 11 })
    expect(plan.base.liabilities).toEqual(plan.liabilities)
  })

  test("opens the same for a financed asset's loan", () => {
    const { liabilities, snapshots, ...rest } = recordedOnStart({})
    const { name: _name, ...terms } = liabilities![0]
    const plan = buildCurrentProjectionPlan(
      {
        ...rest,
        tangible_assets: [{ ...terms, name: 'Flat', value: 50_000, status: 'financed' }],
        snapshots: snapshots!.map(({ liabilities: debts, ...snapshot }) => ({
          ...snapshot,
          tangible_assets: debts!.map((debt) => ({ ...debt, value: 50_000 })),
        })),
      },
      ON_START,
    )
    expect(plan.cash_amount).toBe(4_000)
    expect(plan.tangible_assets[0]).toMatchObject({
      outstanding_balance: 11_000,
      remaining_term: 11,
    })
  })

  test('opens with a balance entered on its start as it is', () => {
    const plan = buildCurrentProjectionPlan(
      recordedOnStart({ outstanding_balance: 9_500 }),
      ON_START,
    )
    expect(plan.cash_amount).toBe(3_000)
    expect(plan.liabilities[0]).toMatchObject({ outstanding_balance: 9_500, remaining_term: 10 })
  })

  test('opens with a yearly installment due on its start paid when the loan has no start', () => {
    // Such a loan next pays in the plan's twelfth month, not its first.
    const yearly = { ...loan, installment_frequency: 'yearly' as const, remaining_term: 36 }
    const recorded: Profile = {
      ...profile,
      cash_amount: 5_000,
      liabilities: [yearly],
      snapshots: [{ date: '2025-07-01', cash_amount: 5_000 }],
    }
    const plan = buildCurrentProjectionPlan(recorded, TODAY)
    expect(plan.cash_amount).toBe(4_000)
    expect(plan.liabilities[0]).toMatchObject({ outstanding_balance: 11_000, remaining_term: 24 })
  })

  test('runs 20 years ahead', () => {
    expect(buildCurrentProjectionPlan(profile, TODAY).end_date).toBe('2046-07-01')
  })

  test('takes an explicit end date instead', () => {
    expect(buildCurrentProjectionPlan(profile, TODAY, '2075-03-01').end_date).toBe('2075-03-01')
  })

  test('is a copy of the profile, cash and every list, like a saved plan at creation', () => {
    const plan = buildCurrentProjectionPlan(profile, TODAY)
    expect(plan.cash_amount).toBe(500)
    expect(plan.investments).toEqual(profile.investments)
    expect(plan.tangible_assets).toEqual([])
    expect(plan.base.investments).toEqual(profile.investments)
  })

  test('carries a stable id so it never collides with a saved plan', () => {
    expect(buildCurrentProjectionPlan(profile, TODAY).id).toBe(CURRENT_PROJECTION_ID)
  })

  test('uses the default inflation rate', () => {
    expect(buildCurrentProjectionPlan(profile, TODAY).inflation_rate).toBe(0.02)
  })
})
