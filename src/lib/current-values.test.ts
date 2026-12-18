import { describe, expect, test } from 'vitest'

import { getCurrentProfile, percentChange, withBalancesCarriedForward } from './current-values'
import { remainingInstallmentPeriods } from './plan-projection'
import type { Profile, ProfileLiability, Transfer } from './schemas'
import { toDateOnlyString } from './utils'

// Snapshot on 2026-01-01, read on 2026-07-02 — 182 days, 0.4982888 of a year,
// with six monthly installments due, on the 1st of February to July.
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

  test('accrues cash at income minus expenses, less the installments that fell due', () => {
    // (60,000 − 36,000) × 0.4982888 added to 15,000, less the six
    // installments of 200 that fell due.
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

  test('amortizes a liability over the installments that fell due', () => {
    // Six monthly installments. Each one adds 5%/12 of interest and takes 200
    // off: 6,000 → 5,825 → 5,649.27 → 5,472.81 → 5,295.61 → 5,117.68 →
    // 4,939.00.
    const current = getCurrentProfile(PROFILE, TODAY)
    expect(current.liabilities?.[0].outstanding_balance).toBe(4_939)
    // Every other field survives.
    expect(current.liabilities?.[0].name).toBe('Car loan')
  })

  test('takes the elapsed installments off the remaining term', () => {
    // Six of the loan's 36 monthly installments have been paid, so it now runs
    // for 30 more: 30/12 = 2.5 years. Left at three, every re-dating of the
    // baseline would restart the loan's clock and push the payoff date out.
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
    // 156 weekly installments less the 26 due on the Mondays in the window:
    // 130/52 = 2.5 years.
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
    // 15,000 + 24,000 × 3.4989733 − 35 installments of 100 − a last one of
    // 3,193.50.
    expect(current.cash_amount).toBe(92_282)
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

  test("takes a loan's final balloon out of cash", () => {
    // 1,000,000 with no installment, due in three months: the whole balance is
    // the last scheduled payment, and it falls inside the window.
    const profile: Profile = {
      name: 'Alice',
      email: 'a@example.com',
      cash_amount: 5_000_000,
      liabilities: [
        {
          id: 'l1',
          name: 'Bullet loan',
          outstanding_balance: 1_000_000,
          installment_frequency: 'monthly',
          annual_rate: 0,
          installment_amount: 0,
          remaining_term: 3,
          remaining_term_unit: 'months',
        },
      ],
      snapshots: [{ date: SNAPSHOT_DATE, cash_amount: 5_000_000 }],
    }
    const current = getCurrentProfile(profile, new Date(2026, 4, 15))
    expect(current.liabilities?.[0].outstanding_balance).toBe(0)
    expect(current.cash_amount).toBe(4_000_000)
  })

  test("takes a financed asset's final balloon out of cash", () => {
    const profile: Profile = {
      name: 'Alice',
      email: 'a@example.com',
      cash_amount: 5_000_000,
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
        },
      ],
      snapshots: [{ date: SNAPSHOT_DATE, cash_amount: 5_000_000 }],
    }
    const current = getCurrentProfile(profile, new Date(2026, 4, 15))
    expect(current.tangible_assets?.[0].outstanding_balance).toBe(0)
    expect(current.cash_amount).toBe(4_000_000)
  })

  test('stops charging cash once a loan is paid off inside the window', () => {
    // 400 left at 200 a month and 0%: two installments clear it, and the other
    // three months of the window cost nothing.
    const profile: Profile = {
      ...PROFILE,
      incomes: [],
      expenses: [],
      liabilities: [{ ...PROFILE.liabilities![0], outstanding_balance: 400, annual_rate: 0 }],
    }
    const current = getCurrentProfile(profile, TODAY)
    expect(current.liabilities?.[0].outstanding_balance).toBe(0)
    expect(current.cash_amount).toBe(14_600)
  })

  test('charges cash the interest a loan paid along with its principal', () => {
    // 12% simple is 1% a period. No installment, so the balance grows to
    // 12,120, then 12,241.20, and the third and last period pays 12,363.612.
    const profile: Profile = {
      name: 'Alice',
      email: 'a@example.com',
      cash_amount: 20_000,
      liabilities: [
        {
          id: 'l1',
          name: 'Bullet loan',
          outstanding_balance: 12_000,
          installment_frequency: 'monthly',
          annual_rate: 12,
          interest_type: 'simple',
          installment_amount: 0,
          remaining_term: 3,
          remaining_term_unit: 'months',
        },
      ],
      snapshots: [{ date: SNAPSHOT_DATE, cash_amount: 20_000 }],
    }
    const current = getCurrentProfile(profile, TODAY)
    expect(current.liabilities?.[0].outstanding_balance).toBe(0)
    expect(current.cash_amount).toBe(7_636)
  })

  describe('a monthly installment of 1,000', () => {
    const profile: Profile = {
      name: 'Alice',
      email: 'a@example.com',
      cash_amount: 100_000,
      liabilities: [
        {
          id: 'l1',
          name: 'Loan',
          outstanding_balance: 120_000,
          installment_frequency: 'monthly',
          annual_rate: 0,
          installment_amount: 1_000,
          remaining_term: 10,
        },
      ],
      snapshots: [{ date: SNAPSHOT_DATE, cash_amount: 100_000 }],
    }

    test('costs nothing on 31 January', () => {
      const current = getCurrentProfile(profile, new Date(2026, 0, 31))
      expect(current.cash_amount).toBe(100_000)
      expect(current.liabilities?.[0].outstanding_balance).toBe(120_000)
    })

    test('is paid on 1 February', () => {
      const current = getCurrentProfile(profile, new Date(2026, 1, 1))
      expect(current.cash_amount).toBe(99_000)
      expect(current.liabilities?.[0].outstanding_balance).toBe(119_000)
    })
  })

  describe('installments due on fixed dates', () => {
    // 0%, so each installment takes exactly its amount off cash and the debt.
    const loanOn = (
      date: string,
      installment_frequency: ProfileLiability['installment_frequency'],
    ) =>
      ({
        name: 'Alice',
        email: 'a@example.com',
        cash_amount: 100_000,
        liabilities: [
          {
            id: 'l1',
            name: 'Loan',
            outstanding_balance: 50_000,
            installment_frequency,
            annual_rate: 0,
            installment_amount: 100,
            remaining_term: 10,
          },
        ],
        snapshots: [{ date, cash_amount: 100_000 }],
      }) satisfies Profile
    const paid = (profile: Profile, today: Date) => {
      const current = getCurrentProfile(profile, today)
      return [current.cash_amount, current.liabilities?.[0].outstanding_balance]
    }

    test('pays a monthly loan on every 1st after the snapshot, today included', () => {
      expect(paid(loanOn('2025-12-01', 'monthly'), new Date(2026, 5, 1))).toEqual([99_400, 49_400])
    })

    test('pays a monthly loan for a 1st inside the window, not for a part month after it', () => {
      expect(paid(loanOn('2025-12-01', 'monthly'), new Date(2026, 5, 15))).toEqual([99_400, 49_400])
    })

    test('pays nothing in a window with no 1st inside it', () => {
      expect(paid(loanOn('2026-03-02', 'monthly'), new Date(2026, 2, 31))).toEqual([
        100_000, 50_000,
      ])
    })

    test('pays a monthly loan on the 1st the window ends on', () => {
      expect(paid(loanOn('2026-03-31', 'monthly'), new Date(2026, 3, 1))).toEqual([99_900, 49_900])
    })

    test('pays a yearly loan on every 1 January after the snapshot', () => {
      expect(paid(loanOn('2025-12-31', 'yearly'), new Date(2026, 0, 1))).toEqual([99_900, 49_900])
      expect(paid(loanOn('2025-01-01', 'yearly'), new Date(2026, 11, 31))).toEqual([99_900, 49_900])
    })

    test('pays a weekly loan on every Monday after the snapshot', () => {
      // Monday 2 March 2026 is excluded; Mondays 9, 16 and 23 March are paid.
      expect(paid(loanOn('2026-03-02', 'weekly'), new Date(2026, 2, 29))).toEqual([99_700, 49_700])
      // Sunday 1 March to Monday 2 March: one Monday.
      expect(paid(loanOn('2026-03-01', 'weekly'), new Date(2026, 2, 2))).toEqual([99_900, 49_900])
    })
  })

  describe('re-recording every few weeks', () => {
    // Cash 100,000 and a loan of 120,000 at 0% paid 1,000 a month over 120
    // months, recorded on 1 January 2026, each figure carried forward and
    // recorded again on every date in turn.
    const START: Profile = {
      name: 'Alice',
      email: 'a@example.com',
      cash_amount: 100_000,
      liabilities: [
        {
          id: 'l1',
          name: 'Loan',
          outstanding_balance: 120_000,
          installment_frequency: 'monthly',
          annual_rate: 0,
          installment_amount: 1_000,
          remaining_term: 120,
          remaining_term_unit: 'months',
        },
      ],
      snapshots: [{ date: '2026-01-01', cash_amount: 100_000 }],
    }
    const recordedOn = (dates: Date[]) =>
      dates.reduce((profile, date) => {
        const current = getCurrentProfile(profile, date)
        return { ...current, snapshots: [{ date: toDateOnlyString(date) }] }
      }, START)
    const balances = (profile: Profile) => [
      profile.cash_amount,
      profile.liabilities?.[0].outstanding_balance,
    ]

    test('pays twelve installments recorded on the 1st of every month for a year', () => {
      const dates = Array.from({ length: 12 }, (_, i) => new Date(2026, i + 1, 1))
      expect(balances(recordedOn(dates))).toEqual([88_000, 108_000])
    })

    test('pays one installment per 1st recorded every 29 days', () => {
      // 1 January 2026 + 29 × 13 days is 13 January 2027: twelve 1sts passed.
      const dates = Array.from({ length: 13 }, (_, i) => new Date(2026, 0, 1 + 29 * (i + 1)))
      expect(balances(recordedOn(dates))).toEqual([88_000, 108_000])
    })
  })

  test('floors cash at zero when the loan payments outrun it', () => {
    // Balloons of 1,000 and 700 fell due against 500 of cash.
    const balloon = {
      installment_frequency: 'monthly',
      annual_rate: 0,
      installment_amount: 0,
      remaining_term: 3,
      remaining_term_unit: 'months',
    } as const
    const profile: Profile = {
      name: 'Alice',
      email: 'a@example.com',
      cash_amount: 500,
      liabilities: [
        { ...balloon, id: 'l1', name: 'First loan', outstanding_balance: 1_000 },
        { ...balloon, id: 'l2', name: 'Second loan', outstanding_balance: 700 },
      ],
      snapshots: [{ date: SNAPSHOT_DATE, cash_amount: 500 }],
    }
    const current = getCurrentProfile(profile, TODAY)
    expect(current.cash_amount).toBe(0)
    expect(current.liabilities?.[0].outstanding_balance).toBe(0)
    expect(current.liabilities?.[1].outstanding_balance).toBe(0)
  })

  test('floors a liability that pays off inside the window at zero', () => {
    const profile: Profile = {
      ...PROFILE,
      liabilities: [{ ...PROFILE.liabilities![0], outstanding_balance: 400 }],
    }
    expect(getCurrentProfile(profile, TODAY).liabilities?.[0].outstanding_balance).toBe(0)
  })

  test('returns the profile unchanged when the latest snapshot is today', () => {
    const profile: Profile = { ...PROFILE, snapshots: [{ date: '2026-07-02' }] }
    expect(getCurrentProfile(profile, TODAY)).toEqual(profile)
  })

  test('returns the profile unchanged when there are no snapshots', () => {
    const { snapshots: _snapshots, ...withoutSnapshots } = PROFILE
    expect(getCurrentProfile(withoutSnapshots, TODAY)).toEqual(withoutSnapshots)
  })

  test('ignores snapshots dated in the future rather than projecting backwards', () => {
    const profile: Profile = { ...PROFILE, snapshots: [{ date: '2027-01-01' }] }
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
    // Cash accrues 24,000 − 7,200 a year rather than the full 24,000 …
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
    expect(current.cash_amount).toBe(22_175)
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
    expect(merged.liabilities?.[0].outstanding_balance).toBe(4_939)
  })

  test('carries the elapsed installments out of the remaining term', () => {
    // The re-dated baseline says these balances are today's. The loan's term has
    // to move with them, or every save restarts its clock: six installments
    // paid leave 30 of 36, i.e. 2.5 years.
    const merged = withBalancesCarriedForward(PROFILE, { ...PROFILE }, TODAY)
    expect(merged.liabilities?.[0].remaining_term).toBe(2.5)
  })

  test('keeps a remaining term the edit changed exactly as given', () => {
    const next: Profile = {
      ...PROFILE,
      liabilities: [{ ...PROFILE.liabilities![0], remaining_term: 10 }],
    }
    expect(withBalancesCarriedForward(PROFILE, next, TODAY).liabilities?.[0].remaining_term).toBe(
      10,
    )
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

  test("carries a financed asset's debt forward but not its value", () => {
    const asset = {
      id: 't1',
      name: 'House',
      value: 300_000,
      status: 'financed' as const,
      outstanding_balance: 200_000,
      installment_frequency: 'monthly' as const,
      annual_rate: 3,
      installment_amount: 1_000,
      remaining_term: 25,
    }
    const stored: Profile = { ...PROFILE, tangible_assets: [asset] }
    const merged = withBalancesCarriedForward(stored, { ...stored }, TODAY)

    expect(merged.tangible_assets?.[0].value).toBe(300_000)
    expect(merged.tangible_assets?.[0].outstanding_balance).toBe(196_981)
  })

  test('returns the edit untouched when nothing has elapsed', () => {
    const stored: Profile = { ...PROFILE, snapshots: [{ date: '2026-07-02' }] }
    const next: Profile = { ...stored, cash_amount: 99 }
    expect(withBalancesCarriedForward(stored, next, TODAY)).toBe(next)
  })
})
