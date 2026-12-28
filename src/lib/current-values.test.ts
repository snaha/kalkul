import { describe, expect, test } from 'vitest'

import {
  cashRunsShort,
  getCurrentProfile,
  getOpeningProfile,
  percentChange,
  withBalancesCarriedForward,
} from './current-values'
import { remainingInstallmentPeriods } from './plan-projection'
import type { Profile, ProfileLiability, Transfer } from './schemas'

// Snapshot on 2026-01-01, read on 2026-07-02 — 182 days, 0.4982888 of a year.
const SNAPSHOT_DATE = '2026-01-01'
const TODAY = new Date(2026, 6, 2)

const PROFILE: Profile = {
  name: 'Alice',
  email: 'a@example.com',
  cash_amount: 15_000,
  investments: [
    { id: 'inv1', name: 'ETF', balance: 100_000, apy: 10 },
    { id: 'inv2', name: 'Fund', balance: 50_000, apy: 8, ter: 0.5 },
  ],
  incomes: [
    {
      id: 'i1',
      name: 'Salary',
      amount: 5_000,
      schedule: 'recurring',
      frequency: 'monthly',
      start: 'immediately',
      end: 'never',
      change_over_time: 'none',
    },
  ],
  expenses: [
    {
      id: 'e1',
      name: 'Living',
      amount: 3_000,
      schedule: 'recurring',
      frequency: 'monthly',
      start: 'immediately',
      end: 'never',
      change_over_time: 'none',
    },
  ],
  liabilities: [
    {
      id: 'l1',
      name: 'Car loan',
      outstanding_balance: 6_000,
      installment_frequency: 'monthly',
      annual_rate: 5,
      installment_amount: 200,
      remaining_term: 3,
    },
  ],
  snapshots: [{ date: SNAPSHOT_DATE, cash_amount: 15_000 }],
}

describe('getCurrentProfile', () => {
  test('compounds each investment at its effective APY over the elapsed fraction of a year', () => {
    const current = getCurrentProfile(PROFILE, TODAY)
    expect(current.investments?.[0].balance).toBe(104_864)
    // 8% APY minus a 0.5% TER compounds at 7.5%.
    expect(current.investments?.[1].balance).toBe(51_835)
  })

  test('accrues cash at income minus expenses, less the installments due', () => {
    // (60,000 − 36,000) × 0.4982888 added to 15,000, less six installments of 200.
    expect(getCurrentProfile(PROFILE, TODAY).cash_amount).toBe(25_759)
  })

  test('rounds projected balances to whole units', () => {
    // Compounding a fraction of a year otherwise leaves a long tail of digits
    // that would show up verbatim in the Quick update inputs.
    const current = getCurrentProfile(PROFILE, TODAY)
    expect(current.cash_amount).toBe(25_759)
    expect(current.investments?.[0].balance).toBe(104_864)
  })

  test('leaves a fully owned tangible asset untouched', () => {
    const profile: Profile = {
      ...PROFILE,
      tangible_assets: [{ id: 't1', name: 'Car', value: 20_000, status: 'fully_owned' }],
    }
    expect(getCurrentProfile(profile, TODAY).tangible_assets).toEqual(profile.tangible_assets)
  })

  test('amortizes a liability over the whole installments elapsed', () => {
    // Six monthly installments fell due. Each one adds 5%/12 of interest and
    // takes 200 off: 6,000 → 5,825 → 5,649.27 → 5,472.81 → 5,295.61 →
    // 5,117.68 → 4,939.00.
    const current = getCurrentProfile(PROFILE, TODAY)
    expect(current.liabilities?.[0].outstanding_balance).toBe(4_939)
    // Every other field survives.
    expect(current.liabilities?.[0].name).toBe('Car loan')
  })

  test('takes the elapsed installments off the remaining term', () => {
    // Six of the loan's 36 monthly installments have been paid, so 30 are left.
    expect(getCurrentProfile(PROFILE, TODAY).liabilities?.[0].remaining_term).toBe(2.5)
  })

  test('writes the term back at a precision the user can read and edit', () => {
    // The term lands in the financial-data form, where the user typed it by
    // hand — a figure that grows a tail of decimals on its own reads as
    // machine output. Two places still recover the exact installment count.
    const weekly: ProfileLiability = {
      id: 'l2',
      name: 'Weekly loan',
      outstanding_balance: 6_000,
      installment_frequency: 'weekly',
      annual_rate: 5,
      installment_amount: 50,
      remaining_term: 3,
    }
    const carried = getCurrentProfile({ ...PROFILE, liabilities: [weekly] }, TODAY).liabilities![0]
    // 156 weekly installments less the 26 that fell due: 130/52 = 2.5 years.
    expect(carried.remaining_term).toBe(2.5)
    expect(remainingInstallmentPeriods(carried)).toBe(130)
  })

  test('writes the shortened term back in the unit the loan states it in', () => {
    // A term stated in months has to come back in months. Written back as the
    // equivalent in years, `remaining_term_unit` would reinterpret it — 30
    // months becoming 2.5 *months* — and collapse the payoff date.
    const profile: Profile = {
      ...PROFILE,
      liabilities: [
        { ...PROFILE.liabilities![0], remaining_term: 36, remaining_term_unit: 'months' },
      ],
    }
    const current = getCurrentProfile(profile, TODAY)
    expect(current.liabilities?.[0].remaining_term).toBe(30)
    expect(current.liabilities?.[0].remaining_term_unit).toBe('months')
  })

  test('pays the final installment in full so the loan ends with its term', () => {
    // 100/month never amortizes 6,000 at 5% in three years, but the loan's term
    // is what the projection engine honours: its last scheduled installment
    // settles whatever is left. Without the same balloon here, the dashboard
    // would carry a residual balance the projection has already cleared.
    const profile: Profile = {
      ...PROFILE,
      liabilities: [{ ...PROFILE.liabilities![0], installment_amount: 100 }],
      snapshots: [{ date: '2023-01-01', cash_amount: 15_000 }],
    }
    const current = getCurrentProfile(profile, TODAY)
    expect(current.liabilities?.[0].outstanding_balance).toBe(0)
    expect(current.liabilities?.[0].remaining_term).toBe(0)
  })

  test("amortizes a financed asset's debt while leaving its value alone", () => {
    const profile: Profile = {
      ...PROFILE,
      tangible_assets: [
        {
          id: 't1',
          name: 'House',
          value: 300_000,
          status: 'financed',
          outstanding_balance: 200_000,
          installment_frequency: 'monthly',
          annual_rate: 3,
          installment_amount: 1_000,
          remaining_term: 25,
        },
      ],
    }
    const current = getCurrentProfile(profile, TODAY)
    expect(current.tangible_assets?.[0].value).toBe(300_000)
    expect(current.tangible_assets?.[0].outstanding_balance).toBe(196_981)
    // 300 monthly installments less the six that fell due: 294/12.
    expect(current.tangible_assets?.[0].remaining_term).toBe(24.5)
  })

  test('amortizes a liability with an installment and no term', () => {
    // The same six installments come off as with a term; the term stays empty.
    const profile: Profile = {
      ...PROFILE,
      liabilities: [{ ...PROFILE.liabilities![0], remaining_term: 0 }],
    }
    const carried = getCurrentProfile(profile, TODAY).liabilities![0]
    expect(carried.outstanding_balance).toBe(4_939)
    expect(carried.remaining_term).toBe(0)
  })

  test('adds the interest to a liability with no term and no installment', () => {
    // Nothing is paid, so six months of interest at 5 % a year are owed on top.
    const profile: Profile = {
      ...PROFILE,
      liabilities: [{ ...PROFILE.liabilities![0], remaining_term: 0, installment_amount: 0 }],
    }
    const carried = getCurrentProfile(profile, TODAY).liabilities![0]
    expect(carried.outstanding_balance).toBe(6_152)
    expect(carried.remaining_term).toBe(0)
  })

  test('keeps a term shorter than half a period while no installment has fallen due', () => {
    // Five months of a yearly loan round to no installment; 0 would mean no term.
    const short = { remaining_term: 5, remaining_term_unit: 'months' as const }
    const profile: Profile = {
      ...PROFILE,
      liabilities: [
        { ...PROFILE.liabilities![0], installment_frequency: 'yearly' as const, ...short },
      ],
    }
    expect(getCurrentProfile(profile, new Date(2026, 2, 15)).liabilities?.[0]).toMatchObject({
      outstanding_balance: 6_000,
      ...short,
    })
  })

  test('settles a term shorter than half a period with its next installment', () => {
    // 0.04 years is 0.48 of a month.
    const profile: Profile = {
      ...PROFILE,
      liabilities: [{ ...PROFILE.liabilities![0], remaining_term: 0.04 }],
    }
    expect(getCurrentProfile(profile, TODAY).liabilities?.[0]).toMatchObject({
      outstanding_balance: 0,
      remaining_term: 0,
    })
  })

  test('settles a yearly loan with less than half a month left', () => {
    // 0.04 years is 0.48 of a month, and is settled on 1 February.
    const profile: Profile = {
      ...PROFILE,
      liabilities: [
        {
          ...PROFILE.liabilities![0],
          annual_rate: 0,
          installment_frequency: 'yearly' as const,
          remaining_term: 0.04,
        },
      ],
    }
    expect(getCurrentProfile(profile, new Date(2026, 0, 31)).liabilities?.[0]).toMatchObject({
      outstanding_balance: 6_000,
      remaining_term: 0.04,
    })
    expect(getCurrentProfile(profile, new Date(2026, 1, 1)).liabilities?.[0]).toMatchObject({
      outstanding_balance: 0,
      remaining_term: 0,
    })
  })

  test('takes the installments of a loan without a term out of cash until nothing is owed', () => {
    const terms = {
      outstanding_balance: 1_000,
      installment_frequency: 'monthly' as const,
      annual_rate: 0,
      installment_amount: 300,
      remaining_term: 0,
    }
    const loan: Profile = {
      ...PROFILE,
      incomes: [],
      expenses: [],
      liabilities: [{ ...terms, id: 'l1', name: 'Loan' }],
    }
    const asset: Profile = {
      ...loan,
      liabilities: [],
      tangible_assets: [
        { ...terms, id: 't1', name: 'Flat', value: 300_000, status: 'financed' as const },
      ],
    }
    const read = (profile: Profile, on: Date) => {
      const { cash_amount, liabilities, tangible_assets } = getCurrentProfile(profile, on)
      const { outstanding_balance, remaining_term } = (liabilities?.[0] ?? tangible_assets?.[0])!
      return [cash_amount, outstanding_balance, remaining_term]
    }
    for (const profile of [loan, asset]) {
      expect(read(profile, new Date(2026, 3, 1))).toEqual([14_100, 100, 0])
      // The fourth installment is the 100 that is left, and nothing follows it.
      expect(read(profile, new Date(2026, 4, 1))).toEqual([14_000, 0, 0])
      expect(read(profile, new Date(2026, 8, 1))).toEqual([14_000, 0, 0])
    }
  })

  test('floors a liability that pays off inside the window at zero', () => {
    const profile: Profile = {
      ...PROFILE,
      liabilities: [{ ...PROFILE.liabilities![0], outstanding_balance: 400 }],
    }
    expect(getCurrentProfile(profile, TODAY).liabilities?.[0].outstanding_balance).toBe(0)
  })

  test('moves only the loans when the latest snapshot is today', () => {
    const loan = { ...PROFILE.liabilities![0], balance_date: SNAPSHOT_DATE }
    const profile: Profile = {
      ...PROFILE,
      liabilities: [loan],
      snapshots: [{ date: '2026-07-02' }],
    }
    expect(getCurrentProfile(profile, TODAY)).toEqual({
      ...profile,
      liabilities: [
        { ...loan, outstanding_balance: 4_939, remaining_term: 2.5, balance_date: '2026-07-01' },
      ],
    })
  })

  test('stops charging cash for a loan repaid before the latest snapshot', () => {
    // 30 installments of 200 ended in 2025; only income less expenses is left.
    const profile: Profile = {
      ...PROFILE,
      liabilities: [
        {
          ...PROFILE.liabilities![0],
          annual_rate: 0,
          remaining_term: 2.5,
          balance_date: '2023-01-01',
        },
      ],
    }
    // 15,000 + 24,000 × 0.4982888.
    expect(getCurrentProfile(profile, TODAY).cash_amount).toBe(26_959)
  })

  test('returns the profile unchanged when there are no snapshots', () => {
    const { snapshots: _snapshots, ...withoutSnapshots } = PROFILE
    expect(getCurrentProfile(withoutSnapshots, TODAY)).toEqual(withoutSnapshots)
  })

  test('ignores snapshots dated in the future rather than projecting backwards', () => {
    const profile: Profile = {
      ...PROFILE,
      liabilities: [{ ...PROFILE.liabilities![0], balance_date: '2027-01-01' }],
      snapshots: [{ date: '2027-01-01' }],
    }
    expect(getCurrentProfile(profile, TODAY)).toEqual(profile)
  })

  test('floors projected cash at zero when outflows outrun income', () => {
    const profile: Profile = {
      ...PROFILE,
      cash_amount: 100,
      incomes: [],
    }
    expect(getCurrentProfile(profile, TODAY).cash_amount).toBe(0)
  })

  test('keeps the snapshot list intact so history still resolves', () => {
    expect(getCurrentProfile(PROFILE, TODAY).snapshots).toEqual(PROFILE.snapshots)
  })
})

describe('a yearly installment on the loan anniversary', () => {
  // 1,000 at 0%, 250 a year for four years, taken out in May 2021.
  const loan: ProfileLiability = {
    id: 'l1',
    name: 'Family loan',
    outstanding_balance: 1_000,
    installment_frequency: 'yearly',
    annual_rate: 0,
    installment_amount: 250,
    remaining_term: 4,
    taken_out_year: 2021,
    taken_out_month: 5,
  }
  const recorded = (date: string, liabilities: ProfileLiability[] = [loan]): Profile => ({
    name: 'Carol',
    email: 'c@example.com',
    cash_amount: 5_000,
    liabilities,
    snapshots: [{ date, cash_amount: 5_000 }],
  })
  const owed = (profile: Profile) => profile.liabilities?.[0].outstanding_balance
  const term = (profile: Profile) => profile.liabilities?.[0].remaining_term

  test('is paid once 1 May has come, however long ago the balances were recorded', () => {
    const profile = recorded('2026-01-01')
    expect(owed(getCurrentProfile(profile, new Date(2026, 3, 30)))).toBe(1_000)
    const onTheDay = getCurrentProfile(profile, new Date(2026, 4, 1))
    expect(owed(onTheDay)).toBe(750)
    expect(term(onTheDay)).toBe(3)
    expect(owed(getCurrentProfile(profile, new Date(2026, 6, 2)))).toBe(750)
  })

  test('is not paid a year after the record when no 1 May fell in between', () => {
    // Recorded on 2 May 2026: eleven months and four weeks later nothing is due.
    const profile = recorded('2026-05-02')
    expect(owed(getCurrentProfile(profile, new Date(2027, 3, 30)))).toBe(1_000)
    expect(owed(getCurrentProfile(profile, new Date(2027, 4, 1)))).toBe(750)
  })

  test('is paid once for each 1 May in the window', () => {
    expect(owed(getCurrentProfile(recorded('2026-01-01'), new Date(2028, 5, 1)))).toBe(250)
  })

  test('takes a balance recorded on 1 May as already paid that day', () => {
    expect(owed(getCurrentProfile(recorded('2026-05-01'), new Date(2026, 4, 2)))).toBe(1_000)
  })

  test('is not due in the month the loan was taken out', () => {
    const fresh = { ...loan, taken_out_year: 2026 }
    const profile = recorded('2026-04-20', [fresh])
    expect(owed(getCurrentProfile(profile, new Date(2026, 5, 1)))).toBe(1_000)
    expect(owed(getCurrentProfile(profile, new Date(2027, 5, 1)))).toBe(750)
  })

  test('counts whole years from the record when the loan has no start date', () => {
    const undated = { ...loan, taken_out_year: undefined, taken_out_month: undefined }
    const profile = recorded('2026-01-01', [undated])
    expect(owed(getCurrentProfile(profile, new Date(2026, 6, 2)))).toBe(1_000)
    expect(owed(getCurrentProfile(profile, new Date(2027, 0, 2)))).toBe(750)
  })

  test('leaves a monthly loan counting from its balance, start date or not', () => {
    const monthly: ProfileLiability = {
      ...loan,
      installment_frequency: 'monthly',
      installment_amount: 100,
      remaining_term: 10,
      remaining_term_unit: 'months',
    }
    // The first of February to the first of July: six installments.
    expect(owed(getCurrentProfile(recorded('2026-01-01', [monthly]), TODAY))).toBe(400)
  })

  test("falls on the anniversary for a financed asset's loan too", () => {
    const profile: Profile = {
      ...recorded('2026-01-01', []),
      tangible_assets: [
        {
          id: 't1',
          name: 'House',
          value: 5_000,
          status: 'financed',
          outstanding_balance: 1_000,
          installment_frequency: 'yearly',
          annual_rate: 0,
          installment_amount: 250,
          remaining_term: 4,
          taken_out_year: 2019,
          taken_out_month: 3,
        },
      ],
    }
    const current = getCurrentProfile(profile, TODAY)
    expect(current.tangible_assets?.[0].outstanding_balance).toBe(750)
    expect(current.tangible_assets?.[0].remaining_term).toBe(3)
  })

  test('leaves cash on the day it is paid, not a little every day', () => {
    const profile = recorded('2026-01-01')
    expect(getCurrentProfile(profile, new Date(2026, 3, 30)).cash_amount).toBe(5_000)
    expect(getCurrentProfile(profile, new Date(2026, 4, 1)).cash_amount).toBe(4_750)
    expect(getCurrentProfile(profile, new Date(2027, 4, 1)).cash_amount).toBe(4_500)
    // Four installments pay the loan off; nothing leaves cash after them.
    expect(getCurrentProfile(profile, new Date(2031, 0, 1)).cash_amount).toBe(4_000)
  })

  test('takes the last installment, which settles what is left, out of cash', () => {
    // 1,000 owed with one installment of 250 left.
    const profile = recorded('2026-01-01', [{ ...loan, remaining_term: 1 }])
    const paid = getCurrentProfile(profile, new Date(2026, 4, 1))
    expect(owed(paid)).toBe(0)
    expect(paid.cash_amount).toBe(4_000)
  })

  test('leaves cash on that day for the loan of an asset too', () => {
    const { id, name, ...terms } = loan
    const profile: Profile = {
      ...recorded('2026-01-01', []),
      tangible_assets: [{ id, name, value: 9_000, status: 'financed', ...terms }],
    }
    expect(getCurrentProfile(profile, new Date(2026, 3, 30)).cash_amount).toBe(5_000)
    expect(getCurrentProfile(profile, new Date(2026, 4, 1)).cash_amount).toBe(4_750)
  })

  test('runs cash short only once the installment has fallen due', () => {
    const profile = { ...recorded('2026-01-01'), cash_amount: 200 }
    expect(cashRunsShort(profile, new Date(2026, 3, 30))).toBe(false)
    expect(cashRunsShort(profile, new Date(2026, 4, 1))).toBe(true)
  })

  test('leaves cash a year after the balance without a loan start', () => {
    const undated = { ...loan, taken_out_year: undefined, taken_out_month: undefined }
    const profile = recorded('2026-01-01', [undated])
    expect(getCurrentProfile(profile, new Date(2026, 11, 31)).cash_amount).toBe(5_000)
    expect(getCurrentProfile(profile, new Date(2027, 0, 1)).cash_amount).toBe(4_750)
  })

  test('opens a projection with cash not yet charged for an installment due on its first day', () => {
    const opening = getOpeningProfile(recorded('2026-01-01'), new Date(2026, 4, 1))
    expect(opening.cash_amount).toBe(5_000)
    expect(owed(opening)).toBe(1_000)
  })

  test("leaves an installment due on a projection's first day to the projection", () => {
    const profile = recorded('2026-01-01')
    expect(owed(getOpeningProfile(profile, new Date(2026, 4, 1)))).toBe(1_000)
    expect(owed(getOpeningProfile(profile, new Date(2026, 5, 1)))).toBe(750)
  })
})

describe('cash that cannot cover what was paid', () => {
  // docs/product/projections.md: 100,000 owed at 1,000 a month, expenses of
  // 1,000 a month, no income and 2,500 of cash, recorded on 1 September.
  const tight: Profile = {
    name: 'Bob',
    email: 'b@example.com',
    cash_amount: 2_500,
    expenses: PROFILE.expenses?.map((e) => ({ ...e, amount: 1_000 })),
    liabilities: [
      {
        id: 'l1',
        name: 'Loan',
        outstanding_balance: 100_000,
        installment_frequency: 'monthly',
        annual_rate: 0,
        installment_amount: 1_000,
        remaining_term: 100,
        remaining_term_unit: 'months',
      },
    ],
    snapshots: [{ date: '2026-09-01', cash_amount: 2_500 }],
  }
  const threeMonthsOn = new Date(2026, 11, 5)

  test('says so, and the loan is still paid down on its schedule', () => {
    expect(cashRunsShort(tight, threeMonthsOn)).toBe(true)
    const current = getCurrentProfile(tight, threeMonthsOn)
    expect(current.liabilities?.[0].outstanding_balance).toBe(97_000)
    // Counted as nothing wherever a figure needs it.
    expect(current.cash_amount).toBe(0)
  })

  test('is not said while cash covers it', () => {
    // One month in: 30 days of 12,000 a year and one installment out of 2,500.
    expect(cashRunsShort(tight, new Date(2026, 9, 1))).toBe(false)
    expect(getCurrentProfile(tight, new Date(2026, 9, 1)).cash_amount).toBe(514)
    expect(cashRunsShort({ ...tight, cash_amount: 10_000 }, threeMonthsOn)).toBe(false)
  })

  test('is not said for cash that ends a fraction above nothing', () => {
    const exact: Profile = { ...tight, liabilities: [], cash_amount: 1_000 }
    // 30 days of 12,000 a year are 985.63.
    expect(getCurrentProfile(exact, new Date(2026, 9, 1)).cash_amount).toBe(14)
    expect(cashRunsShort({ ...exact, cash_amount: 986 }, new Date(2026, 9, 1))).toBe(false)
  })

  test('is said from half a unit short, as the figure rounds', () => {
    // 1 a year over 1,461 days, four years to the day: 4 paid.
    const slow = (cash: number): Profile => ({
      ...tight,
      liabilities: [],
      cash_amount: cash,
      expenses: tight.expenses?.map((e) => ({ ...e, amount: 1, frequency: 'yearly' })),
    })
    const fourYearsOn = new Date(2030, 8, 1)
    expect(cashRunsShort(slow(3.51), fourYearsOn)).toBe(false)
    expect(cashRunsShort(slow(3.5), fourYearsOn)).toBe(true)
    expect(cashRunsShort(slow(3.49), fourYearsOn)).toBe(true)
  })

  test('is said for cash that was never entered, once anything is paid', () => {
    const noCash: Profile = { ...tight, liabilities: [], cash_amount: undefined }
    expect(cashRunsShort(noCash, new Date(2026, 8, 2))).toBe(true)
    expect(cashRunsShort({ ...noCash, expenses: [] }, threeMonthsOn)).toBe(false)
  })

  test('is not said for a transfer out of cash, which is cut to what cash holds', () => {
    // 600 a month into the ETF out of 1,000 of cash, 90 days on: cash is
    // emptied into the ETF and nothing is short.
    const saving: Profile = {
      ...tight,
      liabilities: [],
      expenses: [],
      cash_amount: 1_000,
      investments: [{ id: 'inv1', name: 'ETF', balance: 0, apy: 0 }],
      transfers: [
        {
          id: 'tr1',
          name: 'Monthly ETF contribution',
          from_asset_id: 'cash',
          to_asset_id: 'inv1',
          amount: 600,
          schedule: 'recurring',
          frequency: 'monthly',
          start: 'immediately',
          end: 'never',
          change_over_time: 'none',
        },
      ],
    }
    const ninetyDaysOn = new Date(2026, 10, 30)
    expect(cashRunsShort(saving, ninetyDaysOn)).toBe(false)
    const current = getCurrentProfile(saving, ninetyDaysOn)
    expect(current.cash_amount).toBe(0)
    expect(current.investments?.[0].balance).toBe(1_000)
  })

  test('is not said while a transfer into cash covers what is paid', () => {
    // Expenses of 1,000 a month out of 1,000 of cash, fed 2,000 a month from
    // the ETF.
    const fed: Profile = {
      ...tight,
      liabilities: [],
      cash_amount: 1_000,
      investments: [{ id: 'inv1', name: 'ETF', balance: 100_000, apy: 0 }],
      transfers: [
        {
          id: 'tr1',
          name: 'Monthly withdrawal',
          from_asset_id: 'inv1',
          to_asset_id: 'cash',
          amount: 2_000,
          schedule: 'recurring',
          frequency: 'monthly',
          start: 'immediately',
          end: 'never',
          change_over_time: 'none',
        },
      ],
    }
    const ninetyDaysOn = new Date(2026, 10, 30)
    expect(cashRunsShort(fed, ninetyDaysOn)).toBe(false)
    expect(getCurrentProfile(fed, ninetyDaysOn).cash_amount).toBe(3_957)
    expect(cashRunsShort({ ...fed, transfers: [] }, ninetyDaysOn)).toBe(true)
  })

  test('is not said when nothing has elapsed or nothing was recorded', () => {
    expect(cashRunsShort(tight, new Date(2026, 8, 1))).toBe(false)
    expect(cashRunsShort({ ...tight, snapshots: [] }, threeMonthsOn)).toBe(false)
  })
})

describe('getCurrentProfile with transfers', () => {
  // 600 a month out of cash and into the ETF: the shape the Claire example
  // ships with, and the one every regular contribution takes.
  const CONTRIBUTION: Transfer = {
    id: 'tr1',
    name: 'Monthly ETF contribution',
    from_asset_id: 'cash',
    to_asset_id: 'inv1',
    amount: 600,
    schedule: 'recurring',
    frequency: 'monthly',
    start: 'immediately',
    end: 'never',
    change_over_time: 'none',
  }
  const WITH_CONTRIBUTION: Profile = { ...PROFILE, transfers: [CONTRIBUTION] }

  test('takes a recurring transfer out of the source and pays it into the destination', () => {
    const current = getCurrentProfile(WITH_CONTRIBUTION, TODAY)
    // Cash accrues 21,600 − 7,200 a year rather than the full 21,600 …
    expect(current.cash_amount).toBe(22_171)
    // … and the ETF gets the 7,200 on top of its own growth.
    expect(current.investments?.[0].balance).toBe(108_451)
  })

  test('divides a flow and a transfer by their repeat count', () => {
    // 15,000 and 1,800 every 3 months are the 5,000 and 600 a month above.
    const quarterly: Profile = {
      ...PROFILE,
      incomes: [{ ...PROFILE.incomes![0], amount: 15_000, repeat_every: 3 }],
      transfers: [{ ...CONTRIBUTION, amount: 1_800, repeat_every: 3 }],
    }
    const current = getCurrentProfile(quarterly, TODAY)
    expect(current.cash_amount).toBe(22_171)
    expect(current.investments?.[0].balance).toBe(108_451)
  })

  test('leaves net worth where it was, since the money only changed hands', () => {
    const before = getCurrentProfile(PROFILE, TODAY)
    const after = getCurrentProfile(WITH_CONTRIBUTION, TODAY)
    const netWorth = (profile: Profile) =>
      (profile.cash_amount ?? 0) + (profile.investments ?? []).reduce((s, i) => s + i.balance, 0)
    // Each balance is rounded to a whole unit on its own, so the total may be
    // off by one either way.
    expect(Math.abs(netWorth(after) - netWorth(before))).toBeLessThanOrEqual(1)
  })

  test('charges the exit fee on the way out, so the destination receives less', () => {
    const profile: Profile = {
      ...PROFILE,
      investments: [{ ...PROFILE.investments![0], exit_fee: 10 }, PROFILE.investments![1]],
      transfers: [{ ...CONTRIBUTION, from_asset_id: 'inv1', to_asset_id: 'cash', amount: 100 }],
    }
    const current = getCurrentProfile(profile, TODAY)
    // The ETF loses the full 1,200 a year …
    expect(current.investments?.[0].balance).toBe(104_266)
    // … and cash receives 1,080 of it.
    expect(current.cash_amount).toBe(26_297)
  })

  test('takes the exit fee on top of an amount to deposit', () => {
    const profile: Profile = {
      ...PROFILE,
      investments: [{ ...PROFILE.investments![0], exit_fee: 10 }, PROFILE.investments![1]],
      transfers: [
        {
          ...CONTRIBUTION,
          from_asset_id: 'inv1',
          to_asset_id: 'cash',
          amount: 100,
          amount_basis: 'deposit',
        },
      ],
    }
    const current = getCurrentProfile(profile, TODAY)
    // Cash receives the full 1,200 a year …
    expect(current.cash_amount).toBe(26_357)
    // … and the ETF loses 1,200 / 0.9 for it.
    expect(current.investments?.[0].balance).toBe(104_199)
  })

  test('charges the entry fee on the way in', () => {
    const profile: Profile = {
      ...PROFILE,
      investments: [
        { ...PROFILE.investments![0], entry_fee: 5, entry_fee_type: 'percentage' },
        PROFILE.investments![1],
      ],
      transfers: [{ ...CONTRIBUTION, amount: 100 }],
    }
    const current = getCurrentProfile(profile, TODAY)
    expect(current.cash_amount).toBe(25_161)
    expect(current.investments?.[0].balance).toBe(105_432)
  })

  test('charges a fixed entry fee once a year on the way in', () => {
    const fixed: Profile = {
      ...PROFILE,
      investments: [
        { ...PROFILE.investments![0], entry_fee: 20, entry_fee_type: 'fixed' },
        PROFILE.investments![1],
      ],
      transfers: [{ ...CONTRIBUTION, amount: 100 }],
    }
    const free: Profile = { ...PROFILE, transfers: [{ ...CONTRIBUTION, amount: 100 }] }
    const current = getCurrentProfile(fixed, TODAY)
    // Cash pays the same 1,200 a year. The ETF gets 20 a year less of it, 10
    // over the half year since the snapshot; a 5 % fee took 30 (105,432).
    expect(current.cash_amount).toBe(getCurrentProfile(free, TODAY).cash_amount)
    expect(current.investments?.[0].balance).toBe(105_452)
  })

  test('ignores a one-time transfer, which is an event rather than a rate', () => {
    const profile: Profile = {
      ...PROFILE,
      transfers: [
        {
          ...CONTRIBUTION,
          schedule: 'one_time',
          transaction_year: 2026,
          transaction_month: 3,
          frequency: undefined,
        },
      ],
    }
    expect(getCurrentProfile(profile, TODAY).cash_amount).toBe(25_759)
  })

  test('ignores a "transfer all" sweep, which has no yearly rate to accrue', () => {
    const profile: Profile = {
      ...PROFILE,
      transfers: [{ ...CONTRIBUTION, transfer_all: true }],
    }
    expect(getCurrentProfile(profile, TODAY).cash_amount).toBe(25_759)
  })

  test('ignores a transfer pointing at something the profile no longer holds', () => {
    const profile: Profile = { ...PROFILE, transfers: [{ ...CONTRIBUTION, to_asset_id: 'gone' }] }
    expect(getCurrentProfile(profile, TODAY).cash_amount).toBe(25_759)
  })

  test('floors an investment drained by a transfer at zero', () => {
    const profile: Profile = {
      ...PROFILE,
      transfers: [{ ...CONTRIBUTION, from_asset_id: 'inv2', to_asset_id: 'cash', amount: 100_000 }],
    }
    expect(getCurrentProfile(profile, TODAY).investments?.[1].balance).toBe(0)
  })

  const netWorth = (profile: Profile) =>
    (profile.cash_amount ?? 0) + (profile.investments ?? []).reduce((s, i) => s + i.balance, 0)

  test('does not pay in more than the source can fund', () => {
    // 200 in cash, nothing coming in, 600 a month promised to the ETF: half a
    // year of that is 3,588 the cash never had.
    const profile: Profile = {
      ...PROFILE,
      cash_amount: 200,
      investments: [{ id: 'inv1', name: 'ETF', balance: 0, apy: 10 }],
      incomes: [],
      expenses: [],
      liabilities: [],
      transfers: [CONTRIBUTION],
    }
    const current = getCurrentProfile(profile, TODAY)
    expect(current.cash_amount).toBe(0)
    // The destination receives only what cash could actually cover, not the
    // full annualized rate — net worth must not grow out of a transfer.
    expect(current.investments?.[0].balance).toBe(200)
    expect(netWorth(current)).toBe(200)
  })

  test('pays a drained investment out only as far as it could fund', () => {
    // The same rule on the other side: the fund is emptied, and cash receives
    // what was in it rather than the whole promised sweep.
    const profile: Profile = {
      ...PROFILE,
      transfers: [{ ...CONTRIBUTION, from_asset_id: 'inv2', to_asset_id: 'cash', amount: 100_000 }],
    }
    const current = getCurrentProfile(profile, TODAY)
    expect(current.investments?.[1].balance).toBe(0)
    expect(netWorth(current)).toBeCloseTo(netWorth(getCurrentProfile(PROFILE, TODAY)), 2)
  })

  test('funds a chain of transfers out of what actually reaches each link', () => {
    // A position being wound down through cash into another one, with the
    // first already empty. Cash must not pay the second leg out of money the
    // first never delivered.
    const profile: Profile = {
      ...PROFILE,
      cash_amount: 0,
      investments: [
        { id: 'inv1', name: 'Old fund', balance: 0, apy: 0 },
        { id: 'inv2', name: 'New fund', balance: 0, apy: 0 },
      ],
      incomes: [],
      expenses: [],
      liabilities: [],
      transfers: [
        { ...CONTRIBUTION, id: 'tr1', from_asset_id: 'inv1', to_asset_id: 'cash', amount: 1_000 },
        { ...CONTRIBUTION, id: 'tr2', from_asset_id: 'cash', to_asset_id: 'inv2', amount: 1_000 },
      ],
    }
    const current = getCurrentProfile(profile, TODAY)
    expect(current.cash_amount).toBe(0)
    expect(current.investments?.[0].balance).toBe(0)
    expect(current.investments?.[1].balance).toBe(0)
    expect(netWorth(current)).toBe(0)
  })

  test('passes a part-funded chain through at the rate the first link can fund', () => {
    // The same chain with 1,000 in the old fund: that 1,000 is what the sweep
    // can deliver, and it is what cash can pass on — so it arrives whole at
    // the far end rather than being paid twice or stopped halfway.
    const profile: Profile = {
      ...PROFILE,
      cash_amount: 0,
      investments: [
        { id: 'inv1', name: 'Old fund', balance: 1_000, apy: 0 },
        { id: 'inv2', name: 'New fund', balance: 0, apy: 0 },
      ],
      incomes: [],
      expenses: [],
      liabilities: [],
      transfers: [
        { ...CONTRIBUTION, id: 'tr1', from_asset_id: 'inv1', to_asset_id: 'cash', amount: 1_000 },
        { ...CONTRIBUTION, id: 'tr2', from_asset_id: 'cash', to_asset_id: 'inv2', amount: 1_000 },
      ],
    }
    const current = getCurrentProfile(profile, TODAY)
    expect(current.cash_amount).toBe(0)
    expect(current.investments?.[0].balance).toBe(0)
    expect(current.investments?.[1].balance).toBe(1_000)
    expect(netWorth(current)).toBe(1_000)
  })

  test('settles transfers that circle back on each other without inventing money', () => {
    // Two transfers pointing at each other have no chain end to work back
    // from. What matters is that the pair nets out: cash lends what it has and
    // gets it straight back, and nothing appears that was not there.
    const profile: Profile = {
      ...PROFILE,
      cash_amount: 1_000,
      investments: [{ id: 'inv1', name: 'Fund', balance: 0, apy: 0 }],
      incomes: [],
      expenses: [],
      liabilities: [],
      transfers: [
        { ...CONTRIBUTION, id: 'tr1', from_asset_id: 'cash', to_asset_id: 'inv1', amount: 1_000 },
        { ...CONTRIBUTION, id: 'tr2', from_asset_id: 'inv1', to_asset_id: 'cash', amount: 1_000 },
      ],
    }
    const current = getCurrentProfile(profile, TODAY)
    expect(current.cash_amount).toBe(1_000)
    expect(current.investments?.[0].balance).toBe(0)
    expect(netWorth(current)).toBe(1_000)
  })
})

describe('percentChange', () => {
  test('reports growth as a positive percentage', () => {
    expect(percentChange(100, 125)).toBe(25)
  })

  test('reports a decline as a negative percentage', () => {
    expect(percentChange(200, 150)).toBe(-25)
  })

  test('is undefined when there is nothing to compare against', () => {
    expect(percentChange(0, 500)).toBeUndefined()
  })

  test('reads a debt getting smaller as an improvement', () => {
    // Measured against the size of the baseline, not its sign: halving what is
    // owed is a 50% move in the right direction, and dividing by the signed
    // figure would render it in the destructive red.
    expect(percentChange(-1_000, -500)).toBe(50)
    expect(percentChange(-1_000, -1_500)).toBe(-50)
  })
})

describe('withBalancesCarriedForward', () => {
  test('carries a balance the edit left alone forward to today', () => {
    // Renaming one investment must not freeze the other balances at the values
    // they had on the snapshot date.
    const next: Profile = {
      ...PROFILE,
      investments: [{ ...PROFILE.investments![0], name: 'Renamed ETF' }, PROFILE.investments![1]],
    }
    const merged = withBalancesCarriedForward(PROFILE, next, TODAY)

    expect(merged.cash_amount).toBe(25_759)
    expect(merged.investments?.[0].balance).toBe(104_864)
    expect(merged.investments?.[0].name).toBe('Renamed ETF')
    expect(merged.investments?.[1].balance).toBe(51_835)
  })

  test('leaves loans alone, since they count from their own date', () => {
    const merged = withBalancesCarriedForward(PROFILE, { ...PROFILE }, TODAY)
    expect(merged.liabilities).toEqual(PROFILE.liabilities)
  })

  test('keeps a balance the edit confirmed outright, even when it matches the stored one', () => {
    // Quick update's Confirm submits what the user saw in the dialog. Re-typing
    // the stored figure is the user's word on today's balance, not a field left
    // untouched — substituting the projection would discard the correction.
    const next: Profile = { ...PROFILE, cash_amount: 15_000 }
    const merged = withBalancesCarriedForward(PROFILE, next, TODAY, {
      cash: true,
      investmentIds: new Set(['inv1']),
    })

    expect(merged.cash_amount).toBe(15_000)
    expect(merged.investments?.[0].balance).toBe(100_000)
    // Not confirmed, so it still arrives at today's value.
    expect(merged.investments?.[1].balance).toBe(51_835)
  })

  test('keeps a balance the edit changed exactly as given', () => {
    const next: Profile = {
      ...PROFILE,
      cash_amount: 1_000,
      investments: [{ ...PROFILE.investments![0], balance: 42 }, PROFILE.investments![1]],
    }
    const merged = withBalancesCarriedForward(PROFILE, next, TODAY)

    expect(merged.cash_amount).toBe(1_000)
    expect(merged.investments?.[0].balance).toBe(42)
    // The one it did not touch still arrives at today's value.
    expect(merged.investments?.[1].balance).toBe(51_835)
  })

  test('leaves an item the profile did not hold before untouched', () => {
    const next: Profile = {
      ...PROFILE,
      investments: [
        ...(PROFILE.investments ?? []),
        { id: 'inv3', name: 'Bonds', balance: 5_000, apy: 3 },
      ],
    }
    expect(withBalancesCarriedForward(PROFILE, next, TODAY).investments?.[2].balance).toBe(5_000)
  })

  test('returns the edit untouched when nothing has elapsed', () => {
    const stored: Profile = { ...PROFILE, snapshots: [{ date: '2026-07-02' }] }
    const next: Profile = { ...stored, cash_amount: 99 }
    expect(withBalancesCarriedForward(stored, next, TODAY)).toEqual(next)
  })
})

describe('cash pays what the loans paid', () => {
  const LOAN: ProfileLiability = {
    id: 'l1',
    name: 'Loan',
    outstanding_balance: 120_000,
    installment_frequency: 'monthly',
    annual_rate: 0,
    installment_amount: 1_000,
    remaining_term: 120,
    remaining_term_unit: 'months',
    balance_date: '2026-01-01',
  }
  const holding = (loan: Partial<ProfileLiability>, cash = 100_000): Profile => ({
    name: 'Jan',
    email: '',
    cash_amount: cash,
    liabilities: [{ ...LOAN, ...loan }],
    snapshots: [{ date: '2026-01-01', cash_amount: cash }],
  })
  const on = (profile: Profile, today: Date) => {
    const current = getCurrentProfile(profile, today)
    return [current.cash_amount, current.liabilities?.[0].outstanding_balance]
  }

  test('takes each installment on its day', () => {
    expect(on(holding({}), new Date(2026, 0, 31))).toEqual([100_000, 120_000])
    expect(on(holding({}), new Date(2026, 1, 1))).toEqual([99_000, 119_000])
    expect(on(holding({}), new Date(2026, 5, 15))).toEqual([95_000, 115_000])
  })

  test('takes the last payment when it clears the debt', () => {
    const balloon = {
      outstanding_balance: 1_000_000,
      installment_amount: 0,
      remaining_term: 3,
    }
    expect(on(holding(balloon, 5_000_000), new Date(2026, 2, 31))).toEqual([5_000_000, 1_000_000])
    expect(on(holding(balloon, 5_000_000), new Date(2026, 4, 15))).toEqual([4_000_000, 0])
  })

  test('takes the last payment of a financed asset too', () => {
    const profile: Profile = {
      ...holding({}, 5_000_000),
      liabilities: [],
      tangible_assets: [
        {
          id: 't1',
          name: 'Flat',
          value: 3_000_000,
          status: 'financed',
          outstanding_balance: 1_000_000,
          installment_frequency: 'monthly',
          annual_rate: 0,
          installment_amount: 0,
          remaining_term: 3,
          remaining_term_unit: 'months',
          balance_date: '2026-01-01',
        },
      ],
    }
    const current = getCurrentProfile(profile, new Date(2026, 4, 15))
    expect(current.cash_amount).toBe(4_000_000)
    expect(current.tangible_assets?.[0].outstanding_balance).toBe(0)
  })

  test('takes nothing after a loan is repaid', () => {
    const last = { outstanding_balance: 1_000, remaining_term: 1 }
    expect(on(holding(last, 5_000), new Date(2028, 0, 1))).toEqual([4_000, 0])
    expect(cashRunsShort(holding(last, 5_000), new Date(2028, 0, 1))).toBe(false)
  })

  test('says cash ran short when it cannot pay the last payment', () => {
    const balloon = { outstanding_balance: 50_000, installment_amount: 0, remaining_term: 3 }
    expect(on(holding(balloon, 10_000), new Date(2026, 4, 15))).toEqual([0, 0])
    expect(cashRunsShort(holding(balloon, 10_000), new Date(2026, 4, 15))).toBe(true)
    expect(cashRunsShort(holding(balloon, 10_000), new Date(2026, 2, 31))).toBe(false)
  })

  test('settles a yearly loan on the day a term of part of a year ends', () => {
    const short = {
      outstanding_balance: 1_000_000,
      installment_frequency: 'yearly' as const,
      installment_amount: 0,
      remaining_term: 3,
    }
    expect(on(holding(short, 5_000_000), new Date(2026, 2, 31))).toEqual([5_000_000, 1_000_000])
    expect(on(holding(short, 5_000_000), new Date(2026, 3, 1))).toEqual([4_000_000, 0])
    expect(on(holding(short, 5_000_000), new Date(2030, 4, 15))).toEqual([4_000_000, 0])
  })

  test('settles the part year after the whole ones, with its interest', () => {
    // 1,000 at 12% simple over 18 months: 120 in January 2027, 1,060 in July.
    const loan = {
      outstanding_balance: 1_000,
      installment_frequency: 'yearly' as const,
      annual_rate: 12,
      interest_type: 'simple' as const,
      installment_amount: 120,
      remaining_term: 18,
    }
    const afterFirst = getCurrentProfile(holding(loan, 5_000), new Date(2027, 0, 1))
    expect(afterFirst.cash_amount).toBe(4_880)
    expect(afterFirst.liabilities?.[0]).toMatchObject({
      outstanding_balance: 1_000,
      remaining_term: 6,
    })
    expect(on(holding(loan, 5_000), new Date(2027, 5, 30))).toEqual([4_880, 1_000])
    expect(on(holding(loan, 5_000), new Date(2027, 6, 1))).toEqual([3_820, 0])
  })

  test('counts a part year from the anniversary of the loan start', () => {
    // Six months from September 2025 end in March 2026.
    const loan = {
      outstanding_balance: 1_000,
      installment_frequency: 'yearly' as const,
      installment_amount: 500,
      remaining_term: 6,
      taken_out_year: 2021,
      taken_out_month: 9,
    }
    expect(on(holding(loan, 5_000), new Date(2026, 1, 28))).toEqual([5_000, 1_000])
    expect(on(holding(loan, 5_000), new Date(2026, 2, 1))).toEqual([4_000, 0])
  })

  test('settles a monthly loan with under half a month left with its next installment', () => {
    const loan = { outstanding_balance: 1_000, remaining_term: 0.4 }
    expect(on(holding(loan, 5_000), new Date(2026, 0, 31))).toEqual([5_000, 1_000])
    expect(on(holding(loan, 5_000), new Date(2026, 1, 1))).toEqual([4_000, 0])
  })

  test('takes the installments since the record, not since the balance', () => {
    const profile: Profile = {
      ...holding({}),
      snapshots: [{ date: '2026-04-10', cash_amount: 100_000 }],
    }
    expect(on(profile, new Date(2026, 5, 15))).toEqual([98_000, 115_000])
  })
})

// docs/product/loans.md, worked example 18.
describe('carrying the loans of loans.md forward', () => {
  const JAN: Profile = {
    name: 'Jan',
    email: 'jan@example.com',
    cash_amount: 30_000,
    incomes: PROFILE.incomes?.map((income) => ({ ...income, amount: 8_000 })),
    expenses: PROFILE.expenses?.map((expense) => ({ ...expense, amount: 5_000 })),
    tangible_assets: [
      {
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
      },
      {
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
      },
    ],
    liabilities: [
      {
        id: 'family',
        name: 'Family loan',
        outstanding_balance: 32_800,
        installment_frequency: 'monthly',
        annual_rate: 0,
        installment_amount: 400,
        remaining_term: 82,
        remaining_term_unit: 'months',
      },
    ],
    snapshots: [{ date: '2026-12-01', cash_amount: 30_000 }],
  }
  const loansOn = (today: Date) => {
    const current = getCurrentProfile(JAN, today)
    return [...(current.tangible_assets ?? []), ...(current.liabilities ?? [])].map((loan) => [
      loan.name,
      loan.outstanding_balance,
      loan.remaining_term,
    ])
  }

  test.each([new Date(2027, 5, 1), new Date(2027, 5, 15)])(
    'takes six installments off each loan and its term by %s',
    (today) => {
      expect(loansOn(today)).toEqual([
        ['House', 388_656, 344],
        ['Land', 182_000, 45],
        ['Family loan', 30_400, 76],
      ])
    },
  )

  test('takes five the day before the sixth falls due', () => {
    expect(loansOn(new Date(2027, 4, 31))).toEqual([
      ['House', 389_210, 345],
      ['Land', 182_000, 46],
      ['Family loan', 30_800, 77],
    ])
  })

  test('takes the six installments out of cash', () => {
    // 30,000 + 196 days of the 36,000 a year left after expenses, less six times 2,678.87.
    expect(getCurrentProfile(JAN, new Date(2027, 5, 15)).cash_amount).toBe(33_245)
  })
})
