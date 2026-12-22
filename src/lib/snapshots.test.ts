import { init } from 'svelte-i18n'

import { describe, expect, test } from 'vitest'

import { getCurrentProfile } from './current-values'
import { getNetWorth } from './financial-totals'
import { type Profile, type Snapshot, profileSchema } from './schemas'
import {
  captureSnapshot,
  hasSameBalances,
  latestSnapshot,
  profileAtSnapshot,
  removeSnapshot,
  resolveSnapshots,
  snapshotNetWorth,
  staleSince,
  unknownCategories,
  upsertSnapshot,
  withDeletedSnapshot,
  withSavedSnapshot,
  withSeededSnapshot,
  withUnknownBalances,
} from './snapshots'

// The schema's conditional-requirement messages are translations, and one is
// formatted the moment a check fails.
init({ fallbackLocale: 'en', initialLocale: 'en' })

const PROFILE: Profile = {
  name: 'Alice',
  email: 'a@example.com',
  cash_amount: 15_000,
  investments: [
    { id: 'inv1', name: 'ETF', balance: 100_000, apy: 5 },
    { id: 'inv2', name: 'Bonds', balance: 78_000, apy: 2 },
  ],
  tangible_assets: [
    { id: 't1', name: 'Car', value: 20_000, status: 'fully_owned' },
    {
      id: 't2',
      name: 'House',
      value: 170_000,
      status: 'financed',
      outstanding_balance: 80_000,
      installment_frequency: 'monthly',
      annual_rate: 3,
      installment_amount: 700,
      remaining_term: 20,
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
  incomes: [
    {
      id: 'i1',
      name: 'Salary',
      amount: 4_000,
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
      amount: 2_000,
      schedule: 'recurring',
      frequency: 'monthly',
      start: 'immediately',
      end: 'never',
      change_over_time: 'none',
    },
  ],
}

describe('captureSnapshot', () => {
  test('records every balance that makes up net worth', () => {
    expect(captureSnapshot(PROFILE, '2026-04-27')).toEqual({
      date: '2026-04-27',
      cash_amount: 15_000,
      investments: [
        { id: 'inv1', balance: 100_000 },
        { id: 'inv2', balance: 78_000 },
      ],
      tangible_assets: [
        { id: 't1', value: 20_000, outstanding_balance: undefined, remaining_term: undefined },
        { id: 't2', value: 170_000, outstanding_balance: 80_000, remaining_term: 20 },
      ],
      // The term is recorded with the balance it moves with.
      liabilities: [{ id: 'l1', outstanding_balance: 6_000, remaining_term: 3 }],
      incomes: [{ id: 'i1', amount: 4_000, frequency: 'monthly' }],
      expenses: [{ id: 'e1', amount: 2_000, frequency: 'monthly' }],
    })
  })

  test('records how often a flow repeats and restores it', () => {
    const quarterly: Profile = {
      ...PROFILE,
      incomes: PROFILE.incomes?.map((i) => ({ ...i, repeat_every: 3 })),
    }
    const snapshot = captureSnapshot(quarterly, '2026-04-27')
    expect(snapshot.incomes).toEqual([
      { id: 'i1', amount: 4_000, frequency: 'monthly', repeat_every: 3 },
    ])
    // The profile has since gone back to every month; the snapshot has not.
    expect(profileAtSnapshot(PROFILE, snapshot).incomes?.[0].repeat_every).toBe(3)
  })

  test('records the unit a loan term is stated in beside the term', () => {
    // 36 read in years is not 36 months: a term restored without its unit
    // would be reinterpreted in whatever unit the loan is stated in by then.
    const inMonths: Profile = {
      ...PROFILE,
      tangible_assets: PROFILE.tangible_assets?.map((a) =>
        a.id === 't2' ? { ...a, remaining_term: 240, remaining_term_unit: 'months' as const } : a,
      ),
      liabilities: PROFILE.liabilities?.map((l) => ({
        ...l,
        remaining_term: 36,
        remaining_term_unit: 'months' as const,
      })),
    }
    const snapshot = captureSnapshot(inMonths, '2026-04-27')
    expect(snapshot.tangible_assets?.[1]).toMatchObject({
      remaining_term: 240,
      remaining_term_unit: 'months',
    })
    expect(snapshot.liabilities?.[0]).toMatchObject({
      remaining_term: 36,
      remaining_term_unit: 'months',
    })
  })

  test('captures an empty profile as zero cash and empty lists', () => {
    expect(captureSnapshot({ name: '', email: '' }, '2026-04-27')).toEqual({
      date: '2026-04-27',
      cash_amount: 0,
      investments: [],
      tangible_assets: [],
      liabilities: [],
      incomes: [],
      expenses: [],
    })
  })
})

describe('snapshotNetWorth', () => {
  test('sums assets and subtracts both standalone and financed-asset debt', () => {
    // 15,000 + 178,000 + 190,000 − (6,000 + 80,000)
    expect(snapshotNetWorth(captureSnapshot(PROFILE, '2026-04-27'))).toBe(297_000)
  })

  test('is zero for a snapshot with no balances', () => {
    expect(snapshotNetWorth({})).toBe(0)
  })

  test('sums decimal figures exactly', () => {
    expect(
      snapshotNetWorth({ cash_amount: 0.1, investments: [{ id: 'inv1', balance: 0.2 }] }),
    ).toBe(0.3)
  })
})

describe('upsertSnapshot', () => {
  const a: Snapshot = { date: '2026-01-01', cash_amount: 100 }
  const b: Snapshot = { date: '2026-03-01', cash_amount: 300 }

  test('appends a new date and keeps the list sorted by date', () => {
    const result = upsertSnapshot([b, a], { date: '2026-02-01', cash_amount: 200 })
    expect(result.map((s) => s.date)).toEqual(['2026-01-01', '2026-02-01', '2026-03-01'])
  })

  test('replaces an existing snapshot with the same date', () => {
    const result = upsertSnapshot([a, b], { date: '2026-03-01', cash_amount: 999 })
    expect(result).toHaveLength(2)
    expect(result[1]).toEqual({ date: '2026-03-01', cash_amount: 999 })
  })

  test('treats a missing list as empty', () => {
    expect(upsertSnapshot(undefined, a)).toEqual([a])
  })

  test('does not mutate the input list', () => {
    const input = [a]
    upsertSnapshot(input, b)
    expect(input).toEqual([a])
  })
})

describe('latestSnapshot', () => {
  test('returns the snapshot with the most recent date', () => {
    const snapshots: Snapshot[] = [
      { date: '2026-01-01' },
      { date: '2026-03-01' },
      { date: '2026-02-01' },
    ]
    expect(latestSnapshot(snapshots)?.date).toBe('2026-03-01')
  })

  test('returns undefined when there are no snapshots', () => {
    expect(latestSnapshot(undefined)).toBeUndefined()
    expect(latestSnapshot([])).toBeUndefined()
  })
})

describe('staleSince', () => {
  const snapshots: Snapshot[] = [{ date: '2026-01-01' }, { date: '2026-03-01' }]

  test('names the date the figures were last recorded on', () => {
    expect(staleSince(snapshots, '2026-06-15')).toBe('2026-03-01')
  })

  test('is undefined when the newest snapshot is today', () => {
    expect(staleSince(snapshots, '2026-03-01')).toBeUndefined()
  })

  test('is undefined when nothing was ever recorded', () => {
    expect(staleSince(undefined, '2026-06-15')).toBeUndefined()
    expect(staleSince([], '2026-06-15')).toBeUndefined()
  })
})

describe('hasSameBalances', () => {
  test('ignores the date when comparing', () => {
    const one = captureSnapshot(PROFILE, '2026-01-01')
    const two = captureSnapshot(PROFILE, '2026-06-01')
    expect(hasSameBalances(one, two)).toBe(true)
  })

  test('detects a changed balance', () => {
    const one = captureSnapshot(PROFILE, '2026-01-01')
    const two = captureSnapshot({ ...PROFILE, cash_amount: 15_001 }, '2026-01-01')
    expect(hasSameBalances(one, two)).toBe(false)
  })

  test('detects an added item', () => {
    const one = captureSnapshot(PROFILE, '2026-01-01')
    const two = captureSnapshot(
      {
        ...PROFILE,
        investments: [
          ...(PROFILE.investments ?? []),
          { id: 'inv3', name: 'x', balance: 1, apy: 0 },
        ],
      },
      '2026-01-01',
    )
    expect(hasSameBalances(one, two)).toBe(false)
  })

  test('reads a snapshot stored before cash flows were recorded as unchanged', () => {
    const legacy: Snapshot = {
      date: '2020-01-01',
      cash_amount: 15_000,
      investments: [
        { id: 'inv1', balance: 100_000 },
        { id: 'inv2', balance: 78_000 },
      ],
      tangible_assets: [
        { id: 't1', value: 20_000, outstanding_balance: undefined },
        { id: 't2', value: 170_000, outstanding_balance: 80_000 },
      ],
      liabilities: [{ id: 'l1', outstanding_balance: 6_000 }],
    }
    expect(hasSameBalances(legacy, captureSnapshot(PROFILE, '2026-06-15'))).toBe(true)
  })

  test('still detects a balance that moved since a legacy snapshot', () => {
    const legacy: Snapshot = { date: '2020-01-01', cash_amount: 15_000 }
    const moved = captureSnapshot({ ...PROFILE, cash_amount: 16_000 }, '2026-06-15')
    expect(hasSameBalances(legacy, moved)).toBe(false)
  })

  test('treats a missing snapshot as different', () => {
    expect(hasSameBalances(undefined, captureSnapshot(PROFILE, '2026-01-01'))).toBe(false)
  })

  // A snapshot restored from a backup only has to satisfy the schema, which
  // makes every balance field optional. Comparing the raw shapes reported such a
  // snapshot as changed, so a mere profile rename recorded a new snapshot and
  // ran carry-forward over the balances.
  test('treats omitted balance fields as the defaults captureSnapshot emits', () => {
    const sparse: Snapshot = { date: '2026-01-01', cash_amount: 15_000 }
    const captured = captureSnapshot(
      { name: 'Alice', email: 'a@example.com', cash_amount: 15_000 },
      '2026-01-01',
    )
    expect(hasSameBalances(sparse, captured)).toBe(true)
  })

  test('treats an omitted list as different from one holding a balance', () => {
    const sparse: Snapshot = { date: '2026-01-01', cash_amount: 15_000 }
    expect(hasSameBalances(sparse, captureSnapshot(PROFILE, '2026-01-01'))).toBe(false)
  })

  test("treats a financed asset's missing debt as zero", () => {
    const one: Snapshot = { date: '2026-01-01', tangible_assets: [{ id: 't1', value: 100 }] }
    const two: Snapshot = {
      date: '2026-01-01',
      tangible_assets: [{ id: 't1', value: 100, outstanding_balance: 0 }],
    }
    expect(hasSameBalances(one, two)).toBe(true)
  })

  test('ignores a cash flow whose amount moved', () => {
    // A raise moves no balance. Reading it as a change would re-date the
    // projection baseline: every untouched balance replaced by its projection,
    // today stamped onto them, and the staleness banner gone — all because the
    // user corrected their salary.
    const one = captureSnapshot(PROFILE, '2026-01-01')
    const raised = { ...(PROFILE.incomes ?? [])[0], amount: 4_500 }
    const two = captureSnapshot({ ...PROFILE, incomes: [raised] }, '2026-01-01')
    expect(hasSameBalances(one, two)).toBe(true)
  })

  test('ignores a cash flow the profile gained or lost', () => {
    const none = captureSnapshot({ ...PROFILE, incomes: [] }, '2026-01-01')
    expect(hasSameBalances(none, captureSnapshot(PROFILE, '2026-01-01'))).toBe(true)
  })

  test("ignores a loan's term, which moves with the balance it is compared beside", () => {
    const one = captureSnapshot(PROFILE, '2026-01-01')
    const two: Snapshot = {
      ...one,
      liabilities: [{ id: 'l1', outstanding_balance: 6_000, remaining_term: 2 }],
    }
    expect(hasSameBalances(one, two)).toBe(true)
  })

  test('ignores the order the items are stored in', () => {
    // Reordering a profile's lists moves no money. Reading it as a change
    // would record a snapshot and re-date the projection baseline.
    const one = captureSnapshot(PROFILE, '2026-01-01')
    const reordered = captureSnapshot(
      { ...PROFILE, investments: [...(PROFILE.investments ?? [])].reverse() },
      '2026-01-01',
    )
    expect(hasSameBalances(one, reordered)).toBe(true)
  })

  test('detects an item swapped for another with the same balance', () => {
    // Matching by id, not by position: same length, same figures, different
    // holdings.
    const one = captureSnapshot(PROFILE, '2026-01-01')
    const swapped: Snapshot = {
      ...one,
      investments: [
        { id: 'inv1', balance: 100_000 },
        { id: 'inv3', balance: 78_000 },
      ],
    }
    expect(hasSameBalances(one, swapped)).toBe(false)
  })
})

describe('withSeededSnapshot', () => {
  const asOf = new Date(2026, 3, 27) // 2026-04-27

  test('gives a profile with no history a baseline dated asOf', () => {
    const seeded = withSeededSnapshot(PROFILE, asOf)
    expect(seeded.snapshots).toEqual([captureSnapshot(PROFILE, '2026-04-27')])
  })

  test('leaves an existing history untouched', () => {
    const profile: Profile = { ...PROFILE, snapshots: [{ date: '2020-01-01' }] }
    expect(withSeededSnapshot(profile, asOf)).toBe(profile)
  })

  test('records nothing for a profile with no balances', () => {
    const profile: Profile = { name: '', email: '' }
    expect(withSeededSnapshot(profile, asOf).snapshots).toBeUndefined()
  })

  test('seeds a profile whose snapshot list is empty', () => {
    // An empty list means the same as no list: balances with no date attached.
    const profile: Profile = { ...PROFILE, snapshots: [] }
    expect(withSeededSnapshot(profile, asOf).snapshots).toEqual([
      captureSnapshot(PROFILE, '2026-04-27'),
    ])
  })
})

describe('captureSnapshot and one-time cash flows', () => {
  test('records only the recurring flows, as a snapshot the profile can store', () => {
    // A one-time expense is an event, not a rate: the savings rate and FI %
    // leave it out, and it has no frequency to record. An entry without one
    // is one the schema rejects, and a rejected snapshot fails the whole
    // dataset the next time it loads.
    const withTrip: Profile = {
      ...PROFILE,
      expenses: [
        ...PROFILE.expenses!,
        {
          id: 'trip',
          name: 'Trip',
          amount: 3_000,
          schedule: 'one_time',
          transaction_year: 2026,
          transaction_month: 8,
        },
      ],
    }
    const snapshot = captureSnapshot(withTrip, '2026-04-27')
    expect(snapshot.expenses).toEqual([{ id: 'e1', amount: 2_000, frequency: 'monthly' }])
    expect(profileSchema.safeParse({ ...PROFILE, snapshots: [snapshot] }).success).toBe(true)
  })
})

describe('removeSnapshot', () => {
  const a: Snapshot = { date: '2026-01-01', cash_amount: 100 }
  const b: Snapshot = { date: '2026-03-01', cash_amount: 300 }

  test('drops the snapshot with the given date', () => {
    expect(removeSnapshot([a, b], '2026-01-01')).toEqual([b])
  })

  test('leaves the list alone when no snapshot has that date', () => {
    expect(removeSnapshot([a, b], '2026-02-01')).toEqual([a, b])
  })

  test('treats a missing list as empty', () => {
    expect(removeSnapshot(undefined, '2026-01-01')).toEqual([])
  })

  test('does not mutate the input list', () => {
    const input = [a, b]
    removeSnapshot(input, '2026-01-01')
    expect(input).toEqual([a, b])
  })
})

describe('profileAtSnapshot', () => {
  const snapshot = captureSnapshot(PROFILE, '2026-04-27')

  test('round-trips a snapshot captured from the profile', () => {
    const at = profileAtSnapshot(PROFILE, snapshot)
    expect(at.cash_amount).toBe(15_000)
    expect(at.investments).toEqual(PROFILE.investments)
    expect(at.tangible_assets).toEqual(PROFILE.tangible_assets)
    expect(at.liabilities).toEqual(PROFILE.liabilities)
    expect(at.incomes).toEqual(PROFILE.incomes)
    expect(at.expenses).toEqual(PROFILE.expenses)
  })

  test('restores the recorded values over the profile ones', () => {
    const at = profileAtSnapshot(PROFILE, {
      ...snapshot,
      cash_amount: 1_000,
      investments: [{ id: 'inv1', balance: 50_000 }],
      incomes: [{ id: 'i1', amount: 3_000, frequency: 'monthly' }],
    })
    expect(at.cash_amount).toBe(1_000)
    // Only the recorded investment survives — inv2 did not exist on that date.
    expect(at.investments).toEqual([{ id: 'inv1', name: 'ETF', balance: 50_000, apy: 5 }])
    // Everything but the amount comes from the profile item.
    expect(at.incomes?.[0]).toMatchObject({ name: 'Salary', amount: 3_000, end: 'never' })
  })

  test('keeps its net worth equal to the snapshot it was built from', () => {
    expect(getNetWorth(profileAtSnapshot(PROFILE, snapshot))).toBe(snapshotNetWorth(snapshot))
  })

  test("follows the snapshot's financing status, not the profile's", () => {
    // The house was paid off since; the snapshot still records its debt, so
    // net worth on that date has to keep counting it.
    const paidOff: Profile = {
      ...PROFILE,
      tangible_assets: [
        { id: 't1', name: 'Car', value: 20_000, status: 'fully_owned' },
        { id: 't2', name: 'House', value: 170_000, status: 'fully_owned' },
      ],
    }
    const at = profileAtSnapshot(paidOff, snapshot)
    expect(at.tangible_assets?.[1]).toMatchObject({
      status: 'financed',
      outstanding_balance: 80_000,
    })
    expect(getNetWorth(at)).toBe(snapshotNetWorth(snapshot))
  })

  test('reads a missing cash-flow list the way it reads a missing balance', () => {
    // Undefined means "none recorded" in every section.
    const legacy: Snapshot = { ...snapshot, incomes: undefined, expenses: undefined }
    const at = profileAtSnapshot(PROFILE, legacy)
    expect(at.incomes).toEqual([])
    expect(at.expenses).toEqual([])
  })

  test('reads a recorded but empty cash-flow list as no cash flow', () => {
    const at = profileAtSnapshot(PROFILE, { ...snapshot, incomes: [], expenses: [] })
    expect(at.incomes).toEqual([])
    expect(at.expenses).toEqual([])
  })

  test("restores a loan's recorded term alongside its balance", () => {
    const at = profileAtSnapshot(PROFILE, {
      ...snapshot,
      liabilities: [{ id: 'l1', outstanding_balance: 6_000, remaining_term: 12 }],
    })
    expect(at.liabilities?.[0]).toMatchObject({ outstanding_balance: 6_000, remaining_term: 12 })
  })

  test('restores a loan recorded without a term as one without a term', () => {
    const at = profileAtSnapshot(PROFILE, {
      ...snapshot,
      tangible_assets: [
        { id: 't1', value: 20_000 },
        { id: 't2', value: 170_000, outstanding_balance: 90_000 },
      ],
      liabilities: [{ id: 'l1', outstanding_balance: 7_000 }],
    })
    expect(at.liabilities?.[0].outstanding_balance).toBe(7_000)
    expect(at.liabilities?.[0].remaining_term).toBeUndefined()
    expect(at.tangible_assets?.[1].outstanding_balance).toBe(90_000)
    expect(at.tangible_assets?.[1].remaining_term).toBeUndefined()
  })

  test('still reads a missing balance list as nothing owned', () => {
    // Balances get no such fallback: `snapshotNetWorth` counts a missing list
    // as zero, and the two have to agree.
    const bare: Snapshot = { date: '2026-04-27', cash_amount: 5 }
    expect(getNetWorth(profileAtSnapshot(PROFILE, bare))).toBe(snapshotNetWorth(bare))
  })

  test('keeps a recorded item the profile no longer has', () => {
    const withoutInvestments: Profile = { ...PROFILE, investments: [] }
    const at = profileAtSnapshot(withoutInvestments, snapshot)
    expect(at.investments).toHaveLength(2)
    expect(getNetWorth(at)).toBe(snapshotNetWorth(snapshot))
  })
})

describe('withSavedSnapshot', () => {
  const JAN = captureSnapshot({ ...PROFILE, cash_amount: 1_000 }, '2026-01-01')
  const JUN = captureSnapshot({ ...PROFILE, cash_amount: 9_000 }, '2026-06-01')
  const HISTORY: Profile = { ...PROFILE, cash_amount: 9_000, snapshots: [JAN, JUN] }

  test('adds a snapshot and keeps the list date-ascending', () => {
    const saved = withSavedSnapshot(HISTORY, { ...JAN, date: '2026-03-01', cash_amount: 5_000 })
    expect(saved.snapshots?.map((s) => s.date)).toEqual(['2026-01-01', '2026-03-01', '2026-06-01'])
  })

  test('re-dates a snapshot, leaving nothing behind at the old date', () => {
    const saved = withSavedSnapshot(HISTORY, { ...JAN, date: '2026-02-01' }, '2026-01-01')
    expect(saved.snapshots?.map((s) => s.date)).toEqual(['2026-02-01', '2026-06-01'])
  })

  test("carries the latest snapshot's figures onto the profile", () => {
    // The profile holds the balances as of its newest snapshot, so editing
    // that snapshot has to move the profile with it — otherwise the dashboard
    // keeps projecting from the value the user just replaced.
    const saved = withSavedSnapshot(HISTORY, { ...JUN, cash_amount: 12_345 })
    expect(saved.cash_amount).toBe(12_345)
  })

  test('leaves the profile alone when an older snapshot is edited', () => {
    const saved = withSavedSnapshot(HISTORY, { ...JAN, cash_amount: 2 })
    expect(saved.cash_amount).toBe(9_000)
  })

  test('re-baselines the profile when the new snapshot becomes the latest', () => {
    const saved = withSavedSnapshot(HISTORY, { ...JUN, date: '2026-08-01', cash_amount: 20_000 })
    expect(saved.cash_amount).toBe(20_000)
  })

  test('keeps a profile item the snapshot never recorded', () => {
    // An investment added after the snapshot was taken has no recorded value
    // in it. Re-baselining must not delete it from the profile.
    const extra = { id: 'inv3', name: 'Gold', balance: 500, apy: 1 }
    const withExtra: Profile = { ...HISTORY, investments: [...(PROFILE.investments ?? []), extra] }
    const saved = withSavedSnapshot(withExtra, { ...JUN, cash_amount: 1 })
    expect(saved.investments).toContainEqual(extra)
    // And records it in that snapshot, which the profile now projects from —
    // otherwise the dashboard would count Gold and the snapshot would not.
    const newest = latestSnapshot(saved.snapshots)
    expect(newest?.investments).toContainEqual({ id: 'inv3', balance: 500 })
    expect(getNetWorth(saved)).toBe(snapshotNetWorth(newest ?? JUN))
  })

  test('writes the cash flows of the latest snapshot onto the profile', () => {
    const corrected: Snapshot = {
      ...JUN,
      incomes: [{ id: 'i1', amount: 4_500, frequency: 'monthly' }],
    }
    const saved = withSavedSnapshot(HISTORY, corrected)
    expect(saved.incomes?.[0]).toEqual({ ...PROFILE.incomes![0], amount: 4_500 })
    expect(saved.expenses).toEqual(PROFILE.expenses)
  })

  test('writes the cash flows of a new latest snapshot onto the profile', () => {
    const added: Snapshot = {
      ...JUN,
      date: '2026-08-01',
      expenses: [{ id: 'e1', amount: 2_400, frequency: 'monthly' }],
    }
    expect(withSavedSnapshot(HISTORY, added).expenses?.[0]).toEqual({
      ...PROFILE.expenses![0],
      amount: 2_400,
    })
  })

  test('writes the cash flows of an older snapshot re-dated past the latest onto the profile', () => {
    const redated: Snapshot = {
      ...JAN,
      date: '2026-08-01',
      incomes: [{ id: 'i1', amount: 4_100, frequency: 'monthly' }],
    }
    const saved = withSavedSnapshot(HISTORY, redated, '2026-01-01')
    expect(saved.snapshots?.map((s) => s.date)).toEqual(['2026-06-01', '2026-08-01'])
    expect(saved.incomes?.[0]).toEqual({ ...PROFILE.incomes![0], amount: 4_100 })
  })

  test('leaves the cash flows alone when an older snapshot is saved', () => {
    const corrected: Snapshot = {
      ...JAN,
      incomes: [{ id: 'i1', amount: 3_000, frequency: 'monthly' }],
    }
    expect(withSavedSnapshot(HISTORY, corrected).incomes).toEqual(PROFILE.incomes)
  })

  test('leaves a cash flow since changed to one-time alone', () => {
    // June recorded the bonus while it was recurring. A snapshot records no
    // one-time flow, so its stale entry has no field in the dialog and is
    // carried through every save of the row.
    const bonus = { ...PROFILE.incomes![0], id: 'b1', name: 'Bonus' }
    const oneTime = { ...bonus, amount: 5_000, schedule: 'one_time' as const, frequency: undefined }
    const recorded: Snapshot = {
      ...JUN,
      incomes: [...(JUN.incomes ?? []), { id: 'b1', amount: 1_000, frequency: 'yearly' }],
    }
    const profile: Profile = {
      ...HISTORY,
      incomes: [...(PROFILE.incomes ?? []), oneTime],
      snapshots: [JAN, recorded],
    }
    const saved = withSavedSnapshot(profile, { ...recorded, cash_amount: 12_345 })
    expect(saved.cash_amount).toBe(12_345)
    expect(saved.incomes).toEqual(profile.incomes)
  })

  test('leaves a cash flow the latest snapshot has no entry for alone', () => {
    const bare: Snapshot = { ...JUN, incomes: [] }
    expect(withSavedSnapshot(HISTORY, bare).incomes).toEqual(PROFILE.incomes)
  })

  test('keeps the profile cash when the newest snapshot records it as unknown', () => {
    const bare: Snapshot = { date: '2026-08-01', investments: [{ id: 'inv1', balance: 1 }] }
    expect(withSavedSnapshot(HISTORY, bare).cash_amount).toBe(9_000)
  })
})

describe('withDeletedSnapshot', () => {
  const JAN = captureSnapshot({ ...PROFILE, cash_amount: 1_000 }, '2026-01-01')
  const JUN = captureSnapshot({ ...PROFILE, cash_amount: 9_000 }, '2026-06-01')
  const HISTORY: Profile = { ...PROFILE, cash_amount: 9_000, snapshots: [JAN, JUN] }

  test('drops the snapshot', () => {
    expect(withDeletedSnapshot(HISTORY, '2026-01-01').snapshots?.map((s) => s.date)).toEqual([
      '2026-06-01',
    ])
  })

  test('rewinds the profile to the snapshot that becomes the latest', () => {
    expect(withDeletedSnapshot(HISTORY, '2026-06-01').cash_amount).toBe(1_000)
  })

  test('leaves the profile alone when an older snapshot goes', () => {
    expect(withDeletedSnapshot(HISTORY, '2026-01-01').cash_amount).toBe(9_000)
  })

  test("leaves the profile's cash flows alone on a rewind", () => {
    const jan = { ...JAN, incomes: [{ id: 'i1', amount: 3_000, frequency: 'monthly' as const }] }
    const deleted = withDeletedSnapshot({ ...HISTORY, snapshots: [jan, JUN] }, '2026-06-01')
    expect(deleted.incomes).toEqual(PROFILE.incomes)
  })

  test('records a holding the older snapshot never recorded at the figure the profile keeps', () => {
    // Gold was opened after JAN and recorded in JUN. Rewinding onto JAN keeps
    // it — deleting a snapshot must not delete an investment — so JAN has to
    // record it too. Otherwise the profile holds more than the baseline it now
    // projects from: the dashboard counts Gold, the History chart's last
    // recorded point does not, and the next rename reads as a balance moving.
    const gold = { id: 'inv3', name: 'Gold', balance: 500, apy: 0 }
    const withGold: Profile = { ...PROFILE, investments: [...(PROFILE.investments ?? []), gold] }
    const jun = captureSnapshot(withGold, '2026-06-01')
    const deleted = withDeletedSnapshot({ ...withGold, snapshots: [JAN, jun] }, '2026-06-01')

    expect(deleted.investments).toContainEqual(gold)
    const newest = latestSnapshot(deleted.snapshots)
    expect(newest?.date).toBe('2026-01-01')
    expect(newest?.investments).toContainEqual({ id: 'inv3', balance: 500 })
    expect(getNetWorth(deleted)).toBe(snapshotNetWorth(newest ?? JAN))
  })

  test('restores a recorded term in the unit it was recorded in', () => {
    // JAN recorded the car loan's three years; the loan has been restated in
    // months since. Rewinding restores the recorded figure — three years, not
    // three months, which would settle the loan on a balloon payment.
    const inYears: Profile = {
      ...PROFILE,
      liabilities: PROFILE.liabilities?.map((l) => ({
        ...l,
        remaining_term_unit: 'years' as const,
      })),
    }
    const inMonths: Profile = {
      ...PROFILE,
      liabilities: PROFILE.liabilities?.map((l) => ({
        ...l,
        remaining_term: 30,
        remaining_term_unit: 'months' as const,
      })),
    }
    const jan = captureSnapshot(inYears, '2026-01-01')
    const jun = captureSnapshot(inMonths, '2026-06-01')
    const deleted = withDeletedSnapshot({ ...inMonths, snapshots: [jan, jun] }, '2026-06-01')
    expect(deleted.liabilities?.[0]).toMatchObject({
      remaining_term: 3,
      remaining_term_unit: 'years',
    })
  })

  test('rewinds a loan onto a snapshot from before it had a term', () => {
    // 5,000 at 50 a month with no term on 2023-01-01; a three-year term was
    // added by 2026-06-01, 41 installments on.
    const loan = {
      id: 'l1',
      name: 'Loan',
      outstanding_balance: 2_950,
      installment_frequency: 'monthly' as const,
      annual_rate: 0,
      installment_amount: 50,
      remaining_term: 3,
    }
    const profile: Profile = {
      name: 'T',
      email: 't@example.com',
      cash_amount: 0,
      liabilities: [loan],
      snapshots: [
        {
          date: '2023-01-01',
          cash_amount: 0,
          liabilities: [{ id: 'l1', outstanding_balance: 5_000 }],
        },
        {
          date: '2026-06-01',
          cash_amount: 0,
          liabilities: [{ id: 'l1', outstanding_balance: 2_950, remaining_term: 3 }],
        },
      ],
    }
    const rewound = withDeletedSnapshot(profile, '2026-06-01')
    expect(rewound.liabilities?.[0].outstanding_balance).toBe(5_000)
    expect(rewound.liabilities?.[0].remaining_term).toBeUndefined()
    // 47 installments fell due between 2023-01-01 and 2026-12-09.
    const today = getCurrentProfile(rewound, new Date(2026, 11, 9))
    expect(today.liabilities?.[0].outstanding_balance).toBe(2_650)
  })

  test('leaves the profile alone when the last snapshot goes', () => {
    const only: Profile = { ...PROFILE, snapshots: [JUN] }
    const deleted = withDeletedSnapshot(only, '2026-06-01')
    expect(deleted.snapshots).toEqual([])
    expect(deleted.cash_amount).toBe(PROFILE.cash_amount)
  })

  test("drops a financed asset's debt when the older snapshot recorded none", () => {
    // The house was fully owned when JAN was taken and financed since.
    // Rewinding onto JAN restores that state: keeping today's mortgage against
    // January's value would leave the profile disagreeing with the very
    // snapshot it was just re-baselined onto, so the dashboard would report a
    // net worth the History chart never plots. Financing fields left on the
    // item are harmless — the schema only requires them while it is financed.
    const ownedOutright = PROFILE.tangible_assets?.map((a) =>
      a.id === 't2' ? { ...a, status: 'fully_owned' as const, outstanding_balance: undefined } : a,
    )
    const jan = captureSnapshot({ ...PROFILE, tangible_assets: ownedOutright }, '2026-01-01')
    const deleted = withDeletedSnapshot({ ...PROFILE, snapshots: [jan, JUN] }, '2026-06-01')
    const house = deleted.tangible_assets?.find((a) => a.id === 't2')
    expect(house?.status).toBe('fully_owned')
    expect(house?.outstanding_balance).toBeUndefined()
    // Which leaves the profile matching its newest snapshot again.
    expect(getNetWorth(deleted)).toBe(snapshotNetWorth(jan))
  })

  test('keeps a recorded debt on an asset paid off and cleared since', () => {
    // The mirror case: the house was financed when JAN was taken and has been
    // paid off since, which the financial-data form records by clearing every
    // financing field. Rewinding onto JAN has to restore the debt — and leave
    // behind a profile the schema accepts, which requires terms on a financed
    // asset. With nothing on the profile to restore them from, the least it can
    // say is no interest and no installment.
    const paidOff: Profile = {
      ...PROFILE,
      tangible_assets: [
        { id: 't1', name: 'Car', value: 20_000, status: 'fully_owned' },
        { id: 't2', name: 'House', value: 170_000, status: 'fully_owned' },
      ],
    }
    const jun = captureSnapshot(paidOff, '2026-06-01')
    const deleted = withDeletedSnapshot({ ...paidOff, snapshots: [JAN, jun] }, '2026-06-01')
    expect(deleted.tangible_assets?.[1]).toMatchObject({
      status: 'financed',
      outstanding_balance: 80_000,
      installment_frequency: 'monthly',
      annual_rate: 0,
      installment_amount: 0,
      remaining_term: 20,
    })
    expect(profileSchema.safeParse(deleted).success).toBe(true)
    expect(getNetWorth(deleted)).toBe(snapshotNetWorth(JAN))
  })
})

describe('resolveSnapshots', () => {
  const investment = { id: 'inv1', name: 'ETF', balance: 3_000, apy: 5 }
  const base: Profile = { name: 'Alice', email: 'a@example.com', cash_amount: 2_200 }

  test('interpolates an unknown figure linearly by date between its known neighbours', () => {
    const resolved = resolveSnapshots({
      ...base,
      snapshots: [
        { date: '2026-01-01', cash_amount: 1_000 },
        { date: '2026-03-01' },
        { date: '2026-05-01', cash_amount: 2_200 },
      ],
    })
    expect(resolved.map((s) => s.cash_amount)).toEqual([1_000, 1_590, 2_200])
  })

  test('takes an unknown figure on the newest snapshot from the profile', () => {
    const resolved = resolveSnapshots({
      ...base,
      investments: [investment],
      snapshots: [
        { date: '2026-01-01', cash_amount: 1_000, investments: [{ id: 'inv1', balance: 1_000 }] },
        { date: '2026-03-01', investments: [{ id: 'inv1' }] },
        { date: '2026-05-01', investments: [{ id: 'inv1' }] },
      ],
    })
    expect(resolved.map((s) => s.cash_amount)).toEqual([1_000, 1_590, 2_200])
    expect(resolved.map((s) => s.investments?.[0].balance)).toEqual([1_000, 1_983, 3_000])
  })

  test('counts an unknown figure with no earlier value as zero', () => {
    const resolved = resolveSnapshots({
      ...base,
      snapshots: [{ date: '2026-01-01' }, { date: '2026-03-01', cash_amount: 2_200 }],
    })
    expect(resolved[0].cash_amount).toBe(0)
  })

  test('holds the last known value up to the date an investment is no longer held', () => {
    const resolved = resolveSnapshots({
      ...base,
      snapshots: [
        { date: '2026-01-15', cash_amount: 10_000, investments: [{ id: 'inv1', balance: 50_000 }] },
        { date: '2026-03-15', cash_amount: 10_000, investments: [{ id: 'inv1' }] },
        { date: '2026-05-15', cash_amount: 10_000, investments: [{ id: 'inv1' }] },
        { date: '2026-07-15', cash_amount: 60_000, investments: [] },
      ],
    })
    expect(resolved.map((s) => s.investments?.[0]?.balance)).toEqual([
      50_000,
      50_000,
      50_000,
      undefined,
    ])
    expect(resolved.map(snapshotNetWorth)).toEqual([60_000, 60_000, 60_000, 60_000])
  })

  test('counts an unknown figure right after a date it was not held as zero', () => {
    const resolved = resolveSnapshots({
      ...base,
      investments: [investment],
      snapshots: [
        { date: '2026-01-01', cash_amount: 0, investments: [] },
        { date: '2026-03-01', cash_amount: 0, investments: [{ id: 'inv1' }] },
        { date: '2026-05-01', cash_amount: 0, investments: [{ id: 'inv1', balance: 1_200 }] },
      ],
    })
    expect(resolved[1].investments).toEqual([{ id: 'inv1', balance: 0 }])
  })

  test('holds the last known value when the profile no longer has the investment', () => {
    const resolved = resolveSnapshots({
      ...base,
      snapshots: [
        { date: '2026-01-01', cash_amount: 0, investments: [{ id: 'inv1', balance: 1_200 }] },
        { date: '2026-03-01', cash_amount: 0, investments: [{ id: 'inv1' }] },
      ],
    })
    expect(resolved[1].investments).toEqual([{ id: 'inv1', balance: 1_200 }])
  })

  test('leaves known figures as recorded', () => {
    const snapshots: Snapshot[] = [
      { date: '2026-01-01', cash_amount: 1, investments: [{ id: 'inv1', balance: 2 }] },
    ]
    expect(resolveSnapshots({ ...base, snapshots })).toEqual(snapshots)
  })
})

describe('withUnknownBalances', () => {
  const snapshot: Snapshot = {
    date: '2026-05-01',
    cash_amount: 100,
    investments: [
      { id: 'inv1', balance: 200 },
      { id: 'inv2', balance: 300 },
    ],
    liabilities: [{ id: 'l1', outstanding_balance: 50 }],
  }

  test('drops every cash and investment figure that was not entered', () => {
    expect(withUnknownBalances(snapshot, { investmentIds: new Set(['inv2']) })).toEqual({
      date: '2026-05-01',
      investments: [{ id: 'inv1' }, { id: 'inv2', balance: 300 }],
      liabilities: [{ id: 'l1', outstanding_balance: 50 }],
    })
  })

  test('keeps entered cash', () => {
    expect(withUnknownBalances(snapshot, { cash: true }).cash_amount).toBe(100)
  })
})

describe('unknown figures in the history', () => {
  const JAN: Snapshot = { date: '2026-01-01', cash_amount: 1_000 }
  const MAR: Snapshot = { date: '2026-03-01' }
  const MAY: Snapshot = { date: '2026-05-01', cash_amount: 2_200 }
  const profile: Profile = {
    name: 'Alice',
    email: 'a@example.com',
    cash_amount: 2_200,
    snapshots: [JAN, MAR, MAY],
  }

  test('rewinding onto an unknown figure takes its calculated value', () => {
    expect(withDeletedSnapshot(profile, MAY.date).cash_amount).toBe(1_590)
  })

  test('keeps the figure unknown after a rewind', () => {
    expect(withDeletedSnapshot(profile, MAY.date).snapshots?.at(-1)).toEqual(MAR)
  })

  test('rewinding onto unknown cash with no number before it keeps the profile cash', () => {
    const history = { ...profile, snapshots: [MAR, MAY] }
    expect(withDeletedSnapshot(history, MAY.date).cash_amount).toBe(2_200)
  })

  test('rewinding onto an unknown balance with no number before it keeps the profile balance', () => {
    const history: Profile = {
      ...profile,
      investments: [{ id: 'inv1', name: 'ETF', balance: 3_000, apy: 5 }],
      snapshots: [
        { date: '2026-03-01', cash_amount: 2_200, investments: [{ id: 'inv1' }] },
        { date: '2026-05-01', cash_amount: 2_200, investments: [{ id: 'inv1', balance: 3_000 }] },
      ],
    }
    expect(withDeletedSnapshot(history, '2026-05-01').investments?.[0].balance).toBe(3_000)
  })

  test('rewinding onto a balance unknown right after a date it was not held keeps the profile balance', () => {
    const history: Profile = {
      ...profile,
      investments: [{ id: 'inv1', name: 'ETF', balance: 3_000, apy: 5 }],
      snapshots: [
        { date: '2026-01-01', cash_amount: 2_200, investments: [] },
        { date: '2026-03-01', cash_amount: 2_200, investments: [{ id: 'inv1' }] },
        { date: '2026-05-01', cash_amount: 2_200, investments: [{ id: 'inv1', balance: 3_000 }] },
      ],
    }
    expect(withDeletedSnapshot(history, '2026-05-01').investments?.[0].balance).toBe(3_000)
  })

  test('saving an older snapshot keeps the profile on an unknown newest figure', () => {
    const unknownNewest = { ...profile, snapshots: [JAN, MAR] }
    expect(withSavedSnapshot(unknownNewest, { ...JAN, cash_amount: 500 }).cash_amount).toBe(2_200)
  })
})

describe('unknownCategories', () => {
  test('names each category that holds a figure as unknown', () => {
    expect(
      unknownCategories({
        investments: [{ id: 'inv1', balance: 100_000 }, { id: 'inv2' }],
        tangible_assets: [{ id: 't1' }],
        liabilities: [{ id: 'l1', outstanding_balance: 6_000 }],
      }),
    ).toEqual(['cash', 'investments', 'tangibleAssets'])
  })

  test('is empty when every figure is a number', () => {
    expect(unknownCategories(captureSnapshot(PROFILE, '2026-04-27'))).toEqual([])
  })

  test('a category with no entry holds nothing unknown', () => {
    expect(unknownCategories({ cash_amount: 0 })).toEqual([])
  })
})

describe('resolveSnapshots with an unknown asset value', () => {
  const flat = { id: 't1', name: 'Flat', value: 112_000, status: 'fully_owned' as const }
  const base: Profile = { name: 'Alice', email: 'a@example.com', cash_amount: 0 }
  const valuesOf = (snapshots: Snapshot[]) => snapshots.map((s) => s.tangible_assets?.[0]?.value)

  test('interpolates it linearly by date between its known neighbours', () => {
    const resolved = resolveSnapshots({
      ...base,
      tangible_assets: [flat],
      snapshots: [
        { date: '2026-01-01', cash_amount: 0, tangible_assets: [{ id: 't1', value: 100_000 }] },
        { date: '2026-03-01', cash_amount: 0, tangible_assets: [{ id: 't1' }] },
        { date: '2026-05-01', cash_amount: 0, tangible_assets: [{ id: 't1', value: 112_000 }] },
      ],
    })
    expect(valuesOf(resolved)).toEqual([100_000, 105_900, 112_000])
    expect(resolved.map(snapshotNetWorth)).toEqual([100_000, 105_900, 112_000])
  })

  test('takes it on the newest snapshot from the profile', () => {
    const resolved = resolveSnapshots({
      ...base,
      tangible_assets: [flat],
      snapshots: [
        { date: '2026-01-01', cash_amount: 0, tangible_assets: [{ id: 't1', value: 100_000 }] },
        { date: '2026-03-01', cash_amount: 0, tangible_assets: [{ id: 't1' }] },
        { date: '2026-05-01', cash_amount: 0, tangible_assets: [{ id: 't1' }] },
      ],
    })
    expect(valuesOf(resolved)).toEqual([100_000, 105_900, 112_000])
  })

  test('takes the next known value when no earlier one is known', () => {
    const resolved = resolveSnapshots({
      ...base,
      tangible_assets: [flat],
      snapshots: [
        { date: '2026-01-01', cash_amount: 0, tangible_assets: [] },
        { date: '2026-02-01', cash_amount: 0, tangible_assets: [{ id: 't1' }] },
        { date: '2026-03-01', cash_amount: 0, tangible_assets: [{ id: 't1' }] },
        { date: '2026-05-01', cash_amount: 0, tangible_assets: [{ id: 't1', value: 112_000 }] },
      ],
    })
    expect(valuesOf(resolved)).toEqual([undefined, 112_000, 112_000, 112_000])
  })

  test('holds the last known value up to the date the asset is no longer held', () => {
    const resolved = resolveSnapshots({
      ...base,
      snapshots: [
        { date: '2026-01-15', cash_amount: 0, tangible_assets: [{ id: 't1', value: 20_000 }] },
        { date: '2026-03-15', cash_amount: 0, tangible_assets: [{ id: 't1' }] },
        { date: '2026-05-15', cash_amount: 20_000, tangible_assets: [] },
      ],
    })
    expect(valuesOf(resolved)).toEqual([20_000, 20_000, undefined])
  })

  test('counts a value that is known on no date as zero', () => {
    const resolved = resolveSnapshots({
      ...base,
      snapshots: [
        { date: '2026-01-15', cash_amount: 0, tangible_assets: [{ id: 't1' }] },
        { date: '2026-03-15', cash_amount: 0, tangible_assets: [] },
      ],
    })
    expect(valuesOf(resolved)).toEqual([0, undefined])
  })

  test('keeps the debt and term recorded beside it', () => {
    const resolved = resolveSnapshots({
      ...base,
      snapshots: [
        {
          date: '2026-01-01',
          cash_amount: 0,
          tangible_assets: [{ id: 't2', value: 170_000, outstanding_balance: 80_000 }],
        },
        {
          date: '2026-03-01',
          cash_amount: 0,
          tangible_assets: [
            {
              id: 't2',
              outstanding_balance: 79_000,
              remaining_term: 19,
              remaining_term_unit: 'years',
            },
          ],
        },
        {
          date: '2026-05-01',
          cash_amount: 0,
          tangible_assets: [{ id: 't2', value: 182_000, outstanding_balance: 78_000 }],
        },
      ],
    })
    expect(resolved[1].tangible_assets).toEqual([
      {
        id: 't2',
        value: 175_900,
        outstanding_balance: 79_000,
        remaining_term: 19,
        remaining_term_unit: 'years',
      },
    ])
    expect(snapshotNetWorth(resolved[1])).toBe(96_900)
  })
})

describe('unknown asset values in the history', () => {
  const JAN: Snapshot = {
    date: '2026-01-01',
    cash_amount: 0,
    tangible_assets: [{ id: 't1', value: 100_000 }],
  }
  const MAR: Snapshot = { date: '2026-03-01', cash_amount: 0, tangible_assets: [{ id: 't1' }] }
  const MAY: Snapshot = {
    date: '2026-05-01',
    cash_amount: 0,
    tangible_assets: [{ id: 't1', value: 112_000 }],
  }
  const profile: Profile = {
    name: 'Alice',
    email: 'a@example.com',
    cash_amount: 0,
    tangible_assets: [{ id: 't1', name: 'Flat', value: 112_000, status: 'fully_owned' }],
    snapshots: [JAN, MAR, MAY],
  }

  test('a snapshot with an unknown asset value is one the profile can store', () => {
    expect(profileSchema.parse(profile).snapshots?.[1]).toEqual(MAR)
  })

  test('reads an unknown value that was not calculated as nothing', () => {
    expect(snapshotNetWorth(MAR)).toBe(0)
  })

  test('rewinding onto an unknown value takes its calculated value', () => {
    expect(withDeletedSnapshot(profile, MAY.date).tangible_assets?.[0].value).toBe(105_900)
  })

  test('keeps the value unknown after a rewind', () => {
    expect(withDeletedSnapshot(profile, MAY.date).snapshots?.at(-1)).toEqual(MAR)
  })

  test('saving an older snapshot keeps the profile on an unknown newest value', () => {
    const unknownNewest = { ...profile, snapshots: [JAN, MAR] }
    const saved = withSavedSnapshot(unknownNewest, { ...JAN, cash_amount: 500 })
    expect(saved.tangible_assets?.[0].value).toBe(112_000)
  })

  test('reports the calculated value for the date', () => {
    const resolved = resolveSnapshots(profile)
    expect(profileAtSnapshot(profile, resolved[1]).tangible_assets?.[0].value).toBe(105_900)
  })
})
