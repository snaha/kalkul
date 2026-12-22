import { init } from 'svelte-i18n'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { track } from '$lib/analytics'
import { getCurrentProfile } from '$lib/current-values'
import { createPlan } from '$lib/plan-defaults'
import type { Profile, StoredData } from '$lib/schemas'
import { buildSnapshotSections, seedSnapshotOn, snapshotFromFields } from '$lib/snapshot-form'
import { asLastRecorded } from '$lib/snapshots'
import storageKeys from '$lib/storage-keys'
import { toDateOnlyString } from '$lib/utils'

import { type DataChange, appStore } from './app.svelte'

vi.mock('$lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/analytics')>()),
  track: vi.fn(),
}))

// The schema's conditional-requirement messages are translations, and one is
// formatted the moment a check fails.
init({ fallbackLocale: 'en', initialLocale: 'en' })

// The store stamps snapshots with its own `new Date()`, so a suite that read
// the real clock could straddle midnight between the two reads and compare
// against yesterday's date. Freezing it removes that race entirely.
const NOW = new Date(2026, 5, 15, 12, 0, 0)
const TODAY = toDateOnlyString(NOW)

let backing: Map<string, string>

function stubLocalStorage(): void {
  backing = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => (backing.has(key) ? backing.get(key) : undefined),
    setItem: (key: string, value: string) => {
      backing.set(key, value)
    },
    removeItem: (key: string) => {
      backing.delete(key)
    },
  })
}

describe('appStore.clear', () => {
  beforeEach(stubLocalStorage)

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('wipes in-memory data, persisted storage, and clears the loading flag', () => {
    appStore.importBackup(
      JSON.stringify({ profile: { name: 'Jane Doe', email: '' }, portfolios: [] }),
    )
    expect(appStore.profile.name).toBe('Jane Doe')
    expect(backing.has(storageKeys.DATA)).toBe(true)

    appStore.clear()

    expect(appStore.profile.name).toBe('')
    expect(appStore.portfolios).toEqual([])
    expect(appStore.loading).toBe(false)
    expect(backing.has(storageKeys.DATA)).toBe(false)
  })
})

describe('appStore.hasData', () => {
  beforeEach(stubLocalStorage)

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is false without a profile name and true once one is stored', () => {
    appStore.clear()
    expect(appStore.hasData).toBe(false)

    appStore.importBackup(
      JSON.stringify({ profile: { name: 'Jane Doe', email: '' }, portfolios: [] }),
    )
    expect(appStore.hasData).toBe(true)
  })
})

describe('appStore.startSync', () => {
  // Node has no `window`; an EventTarget delivers the storage events.
  let tab: EventTarget
  let stopSync: () => void

  // What the browser delivers to every other tab when one of them writes
  // `key`. `newValue` is the DOM's `null` when the key was removed.
  function storageEvent(key: string, newValue: string | null): Event {
    return Object.assign(new Event('storage'), { key, newValue })
  }

  beforeEach(() => {
    stubLocalStorage()
    tab = new EventTarget()
    vi.stubGlobal('window', tab)
    appStore.importBackup(
      JSON.stringify({
        profile: { name: 'Jane Doe', email: '', cash_amount: 1_000 },
        portfolios: [
          {
            id: 'plan-1',
            name: 'Plan',
            start_date: '2026-01-01',
            end_date: '2060-01-01',
            inflation_rate: 2,
          },
        ],
      }),
    )
    stopSync = appStore.startSync()
  })

  afterEach(() => {
    stopSync()
    appStore.clear()
    vi.unstubAllGlobals()
  })

  it('empties this tab when another tab erases the data', () => {
    backing.delete(storageKeys.DATA)
    tab.dispatchEvent(storageEvent(storageKeys.DATA, null))

    expect(appStore.hasData).toBe(false)
    expect(appStore.profile.toJSON()).toEqual({ name: '', email: '' })
    expect(appStore.portfolios).toEqual([])
    expect(appStore.lastUpdated).toBe(0)

    appStore.updateProfile({ name: 'John Doe' })
    const stored: StoredData = JSON.parse(backing.get(storageKeys.DATA) ?? '{}')
    expect(stored.profile).toEqual({ name: 'John Doe', email: '' })
    expect(stored.portfolios).toEqual([])
  })

  it('adopts the data another tab saved', () => {
    const saved = {
      lastUpdated: 42,
      profile: { name: 'John Doe', email: '' },
      portfolios: [],
    }
    tab.dispatchEvent(storageEvent(storageKeys.DATA, JSON.stringify(saved)))

    expect(appStore.profile.name).toBe('John Doe')
    expect(appStore.portfolios).toEqual([])
    expect(appStore.lastUpdated).toBe(42)
  })

  it('ignores another key being removed', () => {
    tab.dispatchEvent(storageEvent(storageKeys.THEME, null))

    expect(appStore.profile.name).toBe('Jane Doe')
    expect(appStore.portfolios.map((p) => p.id)).toEqual(['plan-1'])
  })

  it('stops listening once stopped', () => {
    stopSync()
    tab.dispatchEvent(storageEvent(storageKeys.DATA, null))

    expect(appStore.profile.name).toBe('Jane Doe')
  })
})

describe('appStore.updateProfile snapshot recording', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    stubLocalStorage()
    appStore.clear()
  })

  afterEach(() => {
    appStore.clear()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('records nothing while the profile has no financial data', () => {
    appStore.updateProfile({ name: 'Jane Doe' })
    expect(appStore.profile.snapshots).toBeUndefined()
  })

  it('records a snapshot dated today the first time balances are saved', () => {
    appStore.updateProfile({ name: 'Jane Doe', cash_amount: 15_000 })
    expect(appStore.profile.snapshots).toEqual([
      {
        date: TODAY,
        cash_amount: 15_000,
        investments: [],
        tangible_assets: [],
        liabilities: [],
        incomes: [],
        expenses: [],
      },
    ])
  })

  it("replaces today's snapshot rather than appending a second one", () => {
    appStore.updateProfile({ cash_amount: 15_000 })
    appStore.updateProfile({ cash_amount: 16_000 })
    expect(appStore.profile.snapshots).toHaveLength(1)
    expect(appStore.profile.snapshots?.[0].cash_amount).toBe(16_000)
  })

  it('leaves history alone when an edit does not touch a balance', () => {
    appStore.updateProfile({ cash_amount: 15_000 })
    const recorded = appStore.profile.snapshots
    appStore.updateProfile({ name: 'Renamed' })
    expect(appStore.profile.snapshots).toEqual(recorded)
  })

  it('records the drop to zero once a profile that had balances spends them', () => {
    appStore.updateProfile({
      cash_amount: 15_000,
      snapshots: [{ date: '2020-01-01', cash_amount: 15_000 }],
    })
    appStore.updateProfile({ cash_amount: 0 })
    expect(appStore.profile.snapshots).toEqual([
      { date: '2020-01-01', cash_amount: 15_000 },
      {
        date: TODAY,
        cash_amount: 0,
        investments: [],
        tangible_assets: [],
        liabilities: [],
        incomes: [],
        expenses: [],
      },
    ])
  })

  it('keeps an older snapshot when a new balance is saved on a later date', () => {
    appStore.updateProfile({
      cash_amount: 15_000,
      snapshots: [{ date: '2020-01-01', cash_amount: 1 }],
    })
    expect(appStore.profile.snapshots?.map((s) => s.date)).toEqual(['2020-01-01', TODAY])
  })
})

describe('appStore.confirmBalances', () => {
  // A stale baseline whose balances still match the profile: the case where
  // `updateProfile` records nothing because no balance moved.
  const STALE = {
    date: '2020-01-01',
    cash_amount: 15_000,
    investments: [],
    tangible_assets: [],
    liabilities: [],
    incomes: [],
    expenses: [],
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    stubLocalStorage()
    appStore.clear()
  })

  afterEach(() => {
    appStore.clear()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('records figures that were not entered as unknown', () => {
    appStore.updateProfile({
      cash_amount: 15_000,
      investments: [{ id: 'inv1', name: 'ETF', balance: 100_000, apy: 10 }],
      snapshots: [{ ...STALE, investments: [{ id: 'inv1', balance: 100_000 }] }],
    })
    const stored = appStore.profile.toJSON()

    appStore.confirmBalances(
      { cash_amount: 16_000, investments: stored.investments },
      { cash: true, investmentIds: new Set() },
    )

    const recorded = appStore.profile.snapshots?.at(-1)
    expect(recorded?.cash_amount).toBe(16_000)
    expect(recorded?.investments).toEqual([{ id: 'inv1' }])
    expect(appStore.profile.investments?.[0].balance).toBe(184_974)
  })

  it('does not read an unknown baseline figure as a moved balance', () => {
    appStore.updateProfile({ cash_amount: 15_000, snapshots: [STALE] })
    appStore.confirmBalances({}, { cash: false, investmentIds: new Set() })
    const dates = appStore.profile.snapshots?.map((s) => s.date)
    expect(appStore.profile.snapshots?.at(-1)?.cash_amount).toBeUndefined()

    appStore.updateProfile({ name: 'Renamed' })

    expect(appStore.profile.snapshots?.map((s) => s.date)).toEqual(dates)
    expect(appStore.profile.snapshots?.at(-1)?.cash_amount).toBeUndefined()
  })

  it('re-dates the baseline to today even when no balance changed', () => {
    appStore.updateProfile({ cash_amount: 15_000, snapshots: [STALE] })
    // Nothing moved, so the plain update left the stale baseline alone.
    expect(appStore.profile.snapshots?.map((s) => s.date)).toEqual(['2020-01-01'])

    appStore.confirmBalances({ cash_amount: 15_000 }, { cash: true })

    expect(appStore.profile.snapshots).toEqual([STALE, { ...STALE, date: TODAY }])
  })

  it('records edited values under today, replacing an existing entry for today', () => {
    appStore.updateProfile({ cash_amount: 15_000, snapshots: [STALE] })
    appStore.confirmBalances({ cash_amount: 15_000 }, { cash: true })
    appStore.confirmBalances({ cash_amount: 16_000 }, { cash: true })

    expect(appStore.profile.snapshots).toEqual([
      STALE,
      { ...STALE, date: TODAY, cash_amount: 16_000 },
    ])
    expect(appStore.profile.cash_amount).toBe(16_000)
  })
})

describe('appStore.updateProfile on a stale profile', () => {
  // Balances confirmed on 2026-01-01 and untouched since, read on 2026-06-15:
  // 165 elapsed days for cash to accrue, the ETF to compound and five monthly
  // installments to come off the loan.
  const STALE_PROFILE: Profile = {
    name: 'Alice',
    email: 'a@example.com',
    cash_amount: 15_000,
    has_investments: true,
    investments: [{ id: 'inv1', name: 'ETF', balance: 100_000, apy: 10 }],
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
    snapshots: [
      {
        date: '2026-01-01',
        cash_amount: 15_000,
        investments: [{ id: 'inv1', balance: 100_000 }],
        tangible_assets: [],
        liabilities: [{ id: 'l1', outstanding_balance: 6_000 }],
        incomes: [{ id: 'i1', amount: 5_000, frequency: 'monthly' }],
        expenses: [{ id: 'e1', amount: 3_000, frequency: 'monthly' }],
      },
    ],
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    stubLocalStorage()
    appStore.clear()
    appStore.updateProfile(STALE_PROFILE)
  })

  afterEach(() => {
    appStore.clear()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('carries the balances an edit did not mention forward to today', () => {
    // Adding an investment re-dates the baseline to today. Cash and the existing
    // ETF have to arrive there as the dashboard was showing them. The loan keeps
    // its balance and the date it is from.
    appStore.updateProfile({
      investments: [
        ...(STALE_PROFILE.investments ?? []),
        { id: 'inv2', name: 'Bonds', balance: 5_000, apy: 3 },
      ],
    })

    expect(appStore.profile.cash_amount).toBe(24_842)
    expect(appStore.profile.investments?.[0].balance).toBe(104_400)
    expect(appStore.profile.investments?.[1].balance).toBe(5_000)
    expect(appStore.profile.liabilities?.[0]).toMatchObject({
      outstanding_balance: 6_000,
      balance_date: '2026-01-01',
    })
  })

  it('records the carried-forward balances in the new snapshot', () => {
    appStore.updateProfile({ cash_amount: 20_000 })

    expect(appStore.profile.snapshots?.at(-1)).toEqual({
      date: TODAY,
      // The edited value stands; everything else arrives projected to today.
      cash_amount: 20_000,
      investments: [{ id: 'inv1', balance: 104_400 }],
      tangible_assets: [],
      // The term comes off with the balance: five installments paid, so 2.58
      // of the loan's three years are left.
      liabilities: [{ id: 'l1', outstanding_balance: 5_118, remaining_term: 2.58 }],
      // Cash flows are recorded alongside the balances, untouched by the
      // carry-forward — they are rates, not values that accrue.
      incomes: [{ id: 'i1', amount: 5_000, frequency: 'monthly' }],
      expenses: [{ id: 'e1', amount: 3_000, frequency: 'monthly' }],
    })
  })

  it('persists a confirmed balance that matches the stored one', () => {
    // The user looked at the Quick update suggestion, decided their cash really
    // is still 15,000 and typed it back. That is a statement about today, so it
    // has to be persisted verbatim rather than replaced by the projection.
    appStore.confirmBalances(
      {
        cash_amount: 15_000,
        investments: [{ id: 'inv1', name: 'ETF', balance: 100_000, apy: 10 }],
      },
      { cash: true, investmentIds: new Set(['inv1']) },
    )

    expect(appStore.profile.cash_amount).toBe(15_000)
    expect(appStore.profile.investments?.[0].balance).toBe(100_000)
    expect(appStore.profile.snapshots?.at(-1)?.cash_amount).toBe(15_000)
  })

  it('leaves the baseline alone when only a cash flow changed', () => {
    // A new expense moves no balance, so there is nothing to re-date: recording
    // one would replace the untouched balances with their projections, stamp
    // today onto them and clear a staleness banner the user never confirmed
    // away. The flows are still captured into whatever snapshot is recorded
    // next.
    appStore.updateProfile({
      expenses: [
        ...(STALE_PROFILE.expenses ?? []),
        {
          id: 'e2',
          name: 'Gym',
          amount: 500,
          schedule: 'recurring',
          frequency: 'monthly',
          start: 'immediately',
          end: 'never',
          change_over_time: 'none',
        },
      ],
    })

    expect(appStore.profile.snapshots?.map((s) => s.date)).toEqual(['2026-01-01'])
    expect(appStore.profile.cash_amount).toBe(15_000)
    expect(appStore.profile.investments?.[0].balance).toBe(100_000)
  })

  it('leaves the baseline alone when a salary is restated', () => {
    appStore.updateProfile({
      incomes: [{ ...(STALE_PROFILE.incomes ?? [])[0], amount: 6_000 }],
    })

    expect(appStore.profile.snapshots?.map((s) => s.date)).toEqual(['2026-01-01'])
    expect(appStore.profile.cash_amount).toBe(15_000)
  })

  it('leaves the stored balances and the baseline alone when no balance moved', () => {
    // A rename records nothing, so the January baseline still stands — and the
    // stored balances have to keep matching it, or the dashboard would project
    // today's values forward a second time from a date they never applied to.
    appStore.updateProfile({ name: 'Renamed' })

    expect(appStore.profile.snapshots?.map((s) => s.date)).toEqual(['2026-01-01'])
    expect(appStore.profile.cash_amount).toBe(15_000)
    expect(appStore.profile.investments?.[0].balance).toBe(100_000)
  })
})

describe('appStore.updateProfile persistence', () => {
  beforeEach(stubLocalStorage)

  afterEach(() => {
    appStore.clear()
    vi.unstubAllGlobals()
  })

  it('keeps terms_accepted when persisting', () => {
    appStore.importBackup(JSON.stringify({ profile: { name: 'Jane', email: '' }, portfolios: [] }))
    appStore.updateProfile({ terms_accepted: true })

    const persisted = JSON.parse(backing.get(storageKeys.DATA) ?? '{}').profile
    expect(persisted.terms_accepted).toBe(true)
  })
})

describe('appStore with stored data it cannot read', () => {
  // Valid JSON in a shape the schema rejects, as an older or newer app version
  // would have written it.
  const UNREADABLE = JSON.stringify({ lastUpdated: 1, clients: [{ name: 'Jane' }] })

  beforeEach(() => {
    stubLocalStorage()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    backing.set(storageKeys.DATA, UNREADABLE)
    appStore.load()
  })

  afterEach(() => {
    appStore.clear()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('keeps the unreadable text and opens empty', () => {
    expect(appStore.unreadableData).toBe(UNREADABLE)
    expect(appStore.hasData).toBe(false)
  })

  it('reports text that is not JSON at all', () => {
    backing.set(storageKeys.DATA, '{"profile":')
    appStore.load()

    expect(appStore.unreadableData).toBe('{"profile":')
  })

  it('does not overwrite it while the user has not decided', () => {
    appStore.updateProfile({ name: 'John' })
    appStore.addPortfolio(
      createPlan(appStore.profile, {
        name: 'Plan',
        start_date: '2026-01-01',
        end_date: '2060-01-01',
        inflation_rate: 2,
      }),
    )

    expect(backing.get(storageKeys.DATA)).toBe(UNREADABLE)
  })

  it('removes it once discarded, and saves again', () => {
    appStore.discardUnreadableData()

    expect(appStore.unreadableData).toBeUndefined()
    expect(backing.has(storageKeys.DATA)).toBe(false)

    appStore.updateProfile({ name: 'John' })
    const stored: StoredData = JSON.parse(backing.get(storageKeys.DATA) ?? '{}')
    expect(stored.profile.name).toBe('John')
  })

  it('is replaced by an imported backup', () => {
    appStore.importBackup(JSON.stringify({ profile: { name: 'John', email: '' }, portfolios: [] }))

    expect(appStore.unreadableData).toBeUndefined()
    const stored: StoredData = JSON.parse(backing.get(storageKeys.DATA) ?? '{}')
    expect(stored.profile.name).toBe('John')
  })

  it('is forgotten once readable data loads', () => {
    backing.set(
      storageKeys.DATA,
      JSON.stringify({ lastUpdated: 5, profile: { name: 'John', email: '' }, portfolios: [] }),
    )
    appStore.load()

    expect(appStore.unreadableData).toBeUndefined()
    expect(appStore.profile.name).toBe('John')
  })

  it('is forgotten once another tab saves over it', () => {
    const tab = new EventTarget()
    vi.stubGlobal('window', tab)
    const stopSync = appStore.startSync()
    const saved = { lastUpdated: 42, profile: { name: 'John', email: '' }, portfolios: [] }
    tab.dispatchEvent(
      Object.assign(new Event('storage'), {
        key: storageKeys.DATA,
        newValue: JSON.stringify(saved),
      }),
    )
    stopSync()

    expect(appStore.unreadableData).toBeUndefined()
    expect(appStore.profile.name).toBe('John')
  })

  it('follows another tab that saves data this tab cannot read either', () => {
    const tab = new EventTarget()
    vi.stubGlobal('window', tab)
    const stopSync = appStore.startSync()
    const newer = JSON.stringify({ lastUpdated: 42, clients: [{ name: 'Jane Doe' }] })
    tab.dispatchEvent(
      Object.assign(new Event('storage'), { key: storageKeys.DATA, newValue: newer }),
    )
    stopSync()

    // What the user downloads, and then discards, is what storage holds now.
    expect(appStore.unreadableData).toBe(newer)
  })

  it('is not reported when nothing is stored', () => {
    backing.delete(storageKeys.DATA)
    appStore.load()

    expect(appStore.unreadableData).toBeUndefined()
  })
})

describe('appStore.addPortfolio analytics', () => {
  beforeEach(() => {
    stubLocalStorage()
    vi.mocked(track).mockClear()
    appStore.importBackup(JSON.stringify({ profile: { name: 'Jane', email: '' }, portfolios: [] }))
  })

  afterEach(() => {
    appStore.clear()
    vi.unstubAllGlobals()
  })

  const plan = () =>
    createPlan(appStore.profile, {
      name: 'Plan',
      start_date: '2026-01-01',
      end_date: '2060-01-01',
      inflation_rate: 2,
    })

  it('reports the first plan separately from later ones', () => {
    appStore.addPortfolio(plan())
    expect(vi.mocked(track).mock.calls).toEqual([['plan-created'], ['first-plan-created']])

    appStore.addPortfolio(plan())
    expect(vi.mocked(track).mock.calls.slice(2)).toEqual([['plan-created']])
  })
})

describe('appStore demo mode', () => {
  beforeEach(stubLocalStorage)

  afterEach(() => {
    appStore.clear()
    vi.unstubAllGlobals()
  })

  const DEMO = { profile: { name: 'Claire Moreau', email: '', cash_amount: 100 }, portfolios: [] }

  it('holds the persona in memory and never writes to storage', () => {
    appStore.loadDemo(DEMO, NOW)
    appStore.updateProfile({ cash_amount: 200 })

    expect(appStore.demo).toBe(true)
    expect(appStore.profile.cash_amount).toBe(200)
    expect(backing.has(storageKeys.DATA)).toBe(false)
  })

  it('exits to empty data and persists again afterwards', () => {
    appStore.loadDemo(DEMO, NOW)
    appStore.exitDemo()

    expect(appStore.demo).toBe(false)
    expect(appStore.profile.name).toBe('')
    expect(appStore.portfolios).toEqual([])

    appStore.updateProfile({ name: 'Jane' })
    expect(JSON.parse(backing.get(storageKeys.DATA) ?? '{}').profile.name).toBe('Jane')
  })

  it('exits to the data another tab stored meanwhile instead of over it', () => {
    appStore.loadDemo(DEMO, NOW)
    // Storage events are ignored during the demo, so the tab only sees this on exit.
    backing.set(
      storageKeys.DATA,
      JSON.stringify({ lastUpdated: 1, profile: { name: 'Jane', email: '' }, portfolios: [] }),
    )
    appStore.exitDemo()

    expect(appStore.profile.name).toBe('Jane')
    appStore.updateProfile({ cash_amount: 5 })
    expect(JSON.parse(backing.get(storageKeys.DATA) ?? '{}').profile.name).toBe('Jane')
  })

  it('counts nothing a demo visitor does as usage', () => {
    vi.mocked(track).mockClear()
    appStore.loadDemo(DEMO, NOW)
    appStore.updateProfile({ investments: [{ id: 'i', name: 'ETF', balance: 1, apy: 1 }] })
    appStore.addPortfolio(
      createPlan(DEMO.profile, {
        name: 'Plan',
        start_date: '2026-01-01',
        end_date: '2060-01-01',
        inflation_rate: 2,
      }),
    )
    expect(vi.mocked(track)).not.toHaveBeenCalled()
  })

  it('clear() leaves demo mode too', () => {
    appStore.loadDemo(DEMO, NOW)
    appStore.clear()
    expect(appStore.demo).toBe(false)
  })
})

describe('appStore.deletePortfolio', () => {
  beforeEach(stubLocalStorage)

  afterEach(() => {
    appStore.clear()
    vi.unstubAllGlobals()
  })

  it("takes the plan's own items with it and leaves financial data alone", () => {
    const transfer = {
      name: 'Buy',
      from_asset_id: 'cash',
      to_asset_id: 'inv1',
      amount: 100,
      schedule: 'recurring',
      frequency: 'monthly',
      start: 'immediately',
      end: 'never',
      change_over_time: 'none',
    }
    appStore.importBackup(
      JSON.stringify({
        profile: {
          name: 'Jane',
          email: '',
          investments: [{ id: 'inv1', name: 'ETF', balance: 0, apy: 0 }],
          transfers: [{ ...transfer, id: 'shared' }],
        },
        portfolios: [
          {
            id: 'plan-1',
            name: 'Plan',
            start_date: '2026-01-01',
            end_date: '2060-01-01',
            inflation_rate: 2,
            transfers: [{ ...transfer, id: 'owned' }],
          },
        ],
      }),
    )
    appStore.portfolios[0].delete()
    expect(appStore.portfolios).toEqual([])
    expect(appStore.profile.transfers?.map((t) => t.id)).toEqual(['shared'])
  })
})

describe('appStore snapshot editing', () => {
  const JAN = {
    date: '2026-01-01',
    cash_amount: 1_000,
    investments: [],
    tangible_assets: [],
    liabilities: [],
    incomes: [],
    expenses: [],
  }
  const JUN = { ...JAN, date: '2026-06-01', cash_amount: 9_000 }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    stubLocalStorage()
    appStore.clear()
    appStore.updateProfile({ cash_amount: 9_000, snapshots: [JAN, JUN] })
  })

  afterEach(() => {
    appStore.clear()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('saves an edited snapshot without stamping a second one for today', () => {
    appStore.saveSnapshot({ ...JAN, cash_amount: 2_000 })
    expect(appStore.profile.snapshots?.map((s) => s.date)).toEqual(['2026-01-01', '2026-06-01'])
    expect(appStore.profile.snapshots?.[0].cash_amount).toBe(2_000)
  })

  it('moves a snapshot to a new date', () => {
    appStore.saveSnapshot({ ...JAN, date: '2026-02-01' }, '2026-01-01')
    expect(appStore.profile.snapshots?.map((s) => s.date)).toEqual(['2026-02-01', '2026-06-01'])
  })

  it("carries the newest snapshot's figures onto the profile", () => {
    appStore.saveSnapshot({ ...JUN, cash_amount: 12_345 })
    expect(appStore.profile.cash_amount).toBe(12_345)
  })

  it('deletes a snapshot and rewinds the profile when it was the newest', () => {
    appStore.deleteSnapshot('2026-06-01')
    expect(appStore.profile.snapshots?.map((s) => s.date)).toEqual(['2026-01-01'])
    expect(appStore.profile.cash_amount).toBe(1_000)
  })

  it('rewinds the value of a financed asset and keeps its loan', () => {
    const house = {
      id: 't1',
      name: 'House',
      value: 300_000,
      status: 'financed' as const,
      outstanding_balance: 120_000,
      installment_frequency: 'monthly' as const,
      annual_rate: 3,
      installment_amount: 900,
      remaining_term: 20,
    }
    appStore.updateProfile({
      tangible_assets: [house],
      snapshots: [
        { ...JAN, tangible_assets: [{ id: 't1', value: 250_000 }] },
        { ...JUN, tangible_assets: [{ id: 't1', value: 300_000, outstanding_balance: 120_000 }] },
      ],
    })
    appStore.deleteSnapshot('2026-06-01')
    expect(appStore.profile.snapshots?.map((s) => s.date)).toEqual(['2026-01-01'])
    expect(appStore.profile.tangible_assets?.[0]).toMatchObject({
      value: 250_000,
      status: 'financed',
      outstanding_balance: 120_000,
    })

    // The debt January does not record is no edit: a rename records nothing.
    const rewound = appStore.profile.snapshots
    appStore.updateProfile({ name: 'Bob' })
    expect(appStore.profile.snapshots).toEqual(rewound)
  })

  it('leaves the only snapshot in place while anything is held', () => {
    appStore.deleteSnapshot('2026-01-01')
    const before = appStore.profile.toJSON()

    appStore.deleteSnapshot('2026-06-01')

    expect(appStore.profile.snapshots?.map((s) => s.date)).toEqual(['2026-06-01'])
    expect(appStore.profile.toJSON()).toEqual(before)
  })

  it('leaves an empty history empty for a profile with no balances', () => {
    appStore.updateProfile({ cash_amount: 0 })
    appStore.deleteSnapshot('2026-01-01')
    appStore.deleteSnapshot('2026-06-01')
    appStore.deleteSnapshot(TODAY)
    expect(appStore.profile.snapshots).toEqual([])
  })

  it('persists the edited history', () => {
    appStore.saveSnapshot({ ...JAN, cash_amount: 2_000 })
    const stored: unknown = JSON.parse(backing.get(storageKeys.DATA) ?? '{}')
    expect(
      (stored as { profile: { snapshots: { cash_amount: number }[] } }).profile.snapshots[0],
    ).toMatchObject({ cash_amount: 2_000 })
  })

  describe('with a holding opened between the two snapshots', () => {
    // Gold has no timing, so it counts as held on every date — January's
    // included — but only June recorded it.
    const GOLD = { id: 'gold', name: 'Gold', balance: 5_000, apy: 0 }

    beforeEach(() => {
      appStore.updateProfile({
        investments: [GOLD],
        snapshots: [JAN, { ...JUN, investments: [{ id: 'gold', balance: 5_000 }] }],
      })
    })

    it('records nothing on an unrelated edit after rewinding onto January', () => {
      // Deleting June keeps Gold on the profile. Unless January records it too,
      // the profile holds more than the baseline it projects from and a rename
      // reads as a balance moving: it stamps today onto January's figures and
      // clears a staleness banner the user never confirmed away.
      appStore.deleteSnapshot('2026-06-01')
      expect(appStore.profile.investments).toEqual([GOLD])

      const rewound = appStore.profile.snapshots
      appStore.updateProfile({ name: 'Renamed' })
      expect(appStore.profile.snapshots).toEqual(rewound)
    })

    it('keeps Gold when January is duplicated onto today and confirmed untouched', () => {
      // Duplicate opens dated today, so the copy becomes the newest snapshot
      // and the profile is re-baselined onto it. January never recorded Gold;
      // its field has to open at what Gold is worth today, not at zero.
      const stored = appStore.profile.toJSON()
      const copy = { ...JAN, date: TODAY }
      appStore.saveSnapshot(
        snapshotFromFields(copy, buildSnapshotSections(stored, copy, TODAY), {}, TODAY),
      )
      expect(appStore.profile.investments?.[0].balance).toBe(5_000)
    })
  })
})

describe('appStore keeping a loan term changed since the newest snapshot', () => {
  // Refinancing a mortgage, correcting its term or restating it in months moves
  // no balance, so it records no snapshot — and the newest one goes on stating
  // the old term. Every History-page save re-baselines the profile onto that
  // snapshot, so none of them may put the old term back.
  const MORTGAGE = {
    id: 'l1',
    name: 'Mortgage',
    outstanding_balance: 200_000,
    installment_frequency: 'monthly' as const,
    annual_rate: 4,
    installment_amount: 1_100,
    remaining_term: 25,
    remaining_term_unit: 'years' as const,
  }
  const JAN = {
    date: '2026-01-01',
    cash_amount: 4_000,
    investments: [],
    tangible_assets: [],
    liabilities: [],
    incomes: [],
    expenses: [],
  }

  /** What the History dialog confirms after the user retypes one cash figure. */
  function editCash(date: string, cash: number): void {
    const stored = appStore.profile.toJSON()
    const snapshot = stored.snapshots?.find((s) => s.date === date)
    if (!snapshot) throw new Error(`No snapshot dated ${date}`)
    appStore.saveSnapshot(
      snapshotFromFields(snapshot, buildSnapshotSections(stored, snapshot, date), { cash }, date),
    )
  }

  const loan = () => appStore.profile.liabilities?.[0]

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    stubLocalStorage()
    appStore.clear()
    // Records today's snapshot beside January's, the mortgage at 25 years.
    appStore.updateProfile({
      name: 'Alice',
      cash_amount: 5_000,
      liabilities: [MORTGAGE],
      snapshots: [JAN],
    })
  })

  afterEach(() => {
    appStore.clear()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('keeps a refinanced term through a save of the newest snapshot', () => {
    appStore.updateProfile({ liabilities: [{ ...MORTGAGE, remaining_term: 20 }] })
    expect(appStore.profile.snapshots?.map((s) => s.date)).toEqual(['2026-01-01', TODAY])

    editCash(TODAY, 6_000)
    expect(loan()?.remaining_term).toBe(20)
  })

  it('keeps it through a save of an older snapshot', () => {
    appStore.updateProfile({ liabilities: [{ ...MORTGAGE, remaining_term: 20 }] })
    editCash('2026-01-01', 4_500)
    expect(loan()?.remaining_term).toBe(20)
  })

  it('keeps a term restated in months', () => {
    // Left as it was, the snapshot's 25 would be read in the new unit: a
    // 25-year mortgage turned into a 25-month one.
    appStore.updateProfile({
      liabilities: [{ ...MORTGAGE, remaining_term: 300, remaining_term_unit: 'months' }],
    })
    editCash(TODAY, 6_000)
    expect(loan()).toMatchObject({ remaining_term: 300, remaining_term_unit: 'months' })
  })
})

describe('appStore saving a snapshot the History dialog produced', () => {
  // What the dialog does end to end: seed a fresh snapshot for a date, build
  // its fields, and confirm without touching one.
  function confirmUntouched(date: string): void {
    const stored = appStore.profile.toJSON()
    const seed = seedSnapshotOn(stored, date)
    appStore.saveSnapshot(
      snapshotFromFields(seed, buildSnapshotSections(stored, seed, date), {}, date),
    )
  }

  const HELD: Profile = {
    name: 'Alice',
    email: 'a@example.com',
    cash_amount: 10_000,
    investments: [{ id: 'inv1', name: 'ETF', balance: 20_000, apy: 0 }],
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    stubLocalStorage()
    appStore.clear()
    appStore.updateProfile(HELD)
  })

  afterEach(() => {
    appStore.clear()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('records a snapshot the next edit has nothing to add to', () => {
    // The saved snapshot has to be the one `captureSnapshot` would take of the
    // profile it leaves behind, or an unrelated rename reads as a change and
    // stamps a second snapshot on the same day.
    confirmUntouched(TODAY)
    const recorded = appStore.profile.snapshots
    appStore.updateProfile({ name: 'Renamed' })
    expect(appStore.profile.snapshots).toEqual(recorded)
  })
})

describe('appStore re-baselining a loan', () => {
  // 12 monthly installments of 1,000 against 12,000 at 0%: the balance and the
  // term come off together, one for one. Recorded on 2026-01-15 and read on
  // 2026-06-15 — 151 days, four whole installments.
  const LOAN_PROFILE: Profile = {
    name: 'Alice',
    email: 'a@example.com',
    cash_amount: 5_000,
    liabilities: [
      {
        id: 'l1',
        name: 'Car loan',
        outstanding_balance: 12_000,
        installment_frequency: 'monthly',
        annual_rate: 0,
        installment_amount: 1_000,
        remaining_term: 12,
        remaining_term_unit: 'months',
      },
    ],
    snapshots: [
      {
        date: '2026-01-15',
        cash_amount: 5_000,
        investments: [],
        tangible_assets: [],
        liabilities: [{ id: 'l1', outstanding_balance: 12_000, remaining_term: 12 }],
        incomes: [],
        expenses: [],
      },
    ],
  }

  const loan = () => appStore.profile.liabilities?.[0]

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    stubLocalStorage()
    appStore.clear()
    appStore.updateProfile(LOAN_PROFILE)
  })

  afterEach(() => {
    appStore.clear()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  /** What the loan owes today, as the dashboard shows it. */
  const owedToday = () =>
    getCurrentProfile(appStore.profile.toJSON(), new Date()).liabilities?.[0].outstanding_balance

  /** Saves a snapshot dated today with `debt` typed for the loan. */
  function saveToday(debt?: number): void {
    const stored = appStore.profile.toJSON()
    const seed = seedSnapshotOn(stored, TODAY)
    const typed = debt === undefined ? {} : { 'liabilities:l1': debt }
    appStore.saveSnapshot(
      snapshotFromFields(seed, buildSnapshotSections(stored, seed, TODAY), typed, TODAY),
    )
  }

  it('keeps the loan and records what it owes when Quick update confirms today', () => {
    appStore.confirmBalances({ cash_amount: 5_000 }, { cash: true })
    expect(loan()).toMatchObject({
      outstanding_balance: 12_000,
      remaining_term: 12,
      balance_date: '2026-01-15',
    })
    expect(appStore.profile.snapshots?.at(-1)?.liabilities).toEqual([
      { id: 'l1', outstanding_balance: 7_000, remaining_term: 7, remaining_term_unit: 'months' },
    ])
    expect(owedToday()).toBe(7_000)
  })

  it('repays the loan however often the balances are confirmed', () => {
    for (let days = 20; days <= 200; days += 20) {
      vi.setSystemTime(new Date(2026, 5, 15 + days))
      appStore.confirmBalances({ cash_amount: 5_000 }, { cash: true })
    }
    // 1 January 2027: eleven installments since 15 January 2026.
    expect(owedToday()).toBe(1_000)
  })

  it('keeps the loan when the History page saves a snapshot for today', () => {
    saveToday()
    expect(loan()).toMatchObject({ outstanding_balance: 12_000, balance_date: '2026-01-15' })
    expect(owedToday()).toBe(7_000)
  })

  it('records a debt typed in a snapshot without changing the loan', () => {
    saveToday(9_000)
    expect(appStore.profile.snapshots?.at(-1)?.liabilities?.[0].outstanding_balance).toBe(9_000)
    expect(owedToday()).toBe(7_000)
  })

  it('records no snapshot for a rename after a debt was typed in one', () => {
    saveToday(9_000)
    const recorded = appStore.profile.snapshots
    vi.setSystemTime(new Date(2026, 7, 20))
    appStore.updateProfile({ name: 'Renamed' })
    expect(appStore.profile.snapshots).toEqual(recorded)
  })

  it('keeps the loan when the newest snapshot is deleted', () => {
    appStore.confirmBalances({ cash_amount: 5_000 }, { cash: true })
    appStore.deleteSnapshot(TODAY)
    expect(loan()).toMatchObject({ outstanding_balance: 12_000, balance_date: '2026-01-15' })
    expect(owedToday()).toBe(7_000)
  })

  it('records no snapshot when a card saves a new rate', () => {
    appStore.confirmBalances({ cash_amount: 5_000 }, { cash: true })
    const recorded = appStore.profile.snapshots
    vi.setSystemTime(new Date(2026, 7, 20))
    // The card holds the loan as of the last record.
    const shown = asLastRecorded(appStore.profile.toJSON()).liabilities![0]
    appStore.updateProfile({ liabilities: [{ ...shown, annual_rate: 5 }] })
    expect(loan()).toMatchObject({ outstanding_balance: 7_000, annual_rate: 5 })
    expect(appStore.profile.snapshots).toEqual(recorded)
  })

  it('dates a new balance today, or on the day given with it', () => {
    const edited = { ...LOAN_PROFILE.liabilities![0], outstanding_balance: 7_500 }
    appStore.updateProfile({ liabilities: [edited] })
    expect(loan()?.balance_date).toBe(TODAY)
    appStore.updateProfile({ liabilities: [{ ...edited, balance_date: '2026-06-01' }] })
    expect(loan()?.balance_date).toBe('2026-06-01')
  })
})

describe('appStore.onDataChange', () => {
  const backup = (name: string) => JSON.stringify({ profile: { name, email: '' }, portfolios: [] })
  let changes: DataChange[]
  let unsubscribe: () => void

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    stubLocalStorage()
    appStore.clear()
    changes = []
    unsubscribe = appStore.onDataChange((change) => changes.push(change))
  })

  afterEach(() => {
    unsubscribe()
    appStore.clear()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('reports an edit and an import, each with the new lastUpdated', () => {
    appStore.updateProfile({ name: 'Jane' })
    vi.setSystemTime(NOW.getTime() + 1000)
    appStore.importBackup(backup('Eva'))
    expect(changes).toEqual([
      { lastUpdated: NOW.getTime(), source: 'edit' },
      { lastUpdated: NOW.getTime() + 1000, source: 'edit' },
    ])
  })

  it('reports nothing for an edit it rejected', () => {
    expect(() => appStore.updateProfile({ name: 42 } as unknown as Partial<Profile>)).toThrow()
    expect(changes).toEqual([])
  })

  it("reports another tab's save", () => {
    let onStorage: ((event: StorageEvent) => void) | undefined
    vi.stubGlobal('window', {
      addEventListener: (_type: string, handler: (event: StorageEvent) => void) => {
        onStorage = handler
      },
      removeEventListener: () => {},
    })
    const stop = appStore.startSync()
    const stored = { lastUpdated: 42, profile: { name: 'Jane', email: '' }, portfolios: [] }
    onStorage?.({ key: storageKeys.DATA, newValue: JSON.stringify(stored) } as StorageEvent)
    stop()
    expect(changes).toEqual([{ lastUpdated: 42, source: 'other-tab' }])
    expect(appStore.profile.name).toBe('Jane')
  })

  it('reports another tab erasing the data', () => {
    let onStorage: ((event: StorageEvent) => void) | undefined
    vi.stubGlobal('window', {
      addEventListener: (_type: string, handler: (event: StorageEvent) => void) => {
        onStorage = handler
      },
      removeEventListener: () => {},
    })
    appStore.updateProfile({ name: 'Jane' })
    changes = []
    const stop = appStore.startSync()
    onStorage?.({ key: storageKeys.DATA, newValue: null } as StorageEvent)
    stop()
    expect(changes).toEqual([{ lastUpdated: 0, source: 'other-tab' }])
    expect(appStore.profile.name).toBe('')
  })

  it('reports loading and clearing', () => {
    appStore.clear()
    appStore.load()
    expect(changes.map((change) => change.source)).toEqual(['load', 'load'])
  })

  it('stops reporting once unsubscribed', () => {
    unsubscribe()
    appStore.updateProfile({ name: 'Jane' })
    expect(changes).toEqual([])
  })
})

describe('formatDateOnlyMedium', () => {
  afterEach(() => {
    appStore.browserLocale = undefined
  })

  it('spells the month with a short name', () => {
    appStore.browserLocale = 'en-GB'
    expect(appStore.formatDateOnlyMedium('2026-04-27')).toBe('27 Apr 2026')
  })

  it('follows the locale where it writes dates in numbers', () => {
    appStore.browserLocale = 'cs-CZ'
    expect(appStore.formatDateOnlyMedium('2026-09-01')).toBe('1. 9. 2026')
  })
})
