import { EVENTS, track } from '$lib/analytics'
import {
  type ExplicitBalances,
  getCurrentProfile,
  withBalancesCarriedForward,
} from '$lib/current-values'
import { hasAnyFinancialData } from '$lib/financial-totals'
import {
  type Portfolio,
  type Profile,
  type StoredData,
  profileSchema,
  repairStoredData,
  storedDataSchema,
} from '$lib/schemas'
import type { Snapshot } from '$lib/schemas'
import {
  canDeleteSnapshot,
  captureSnapshot,
  hasSameBalances,
  latestSnapshot,
  resolveSnapshots,
  upsertSnapshot,
  withDeletedSnapshot,
  withLoansDated,
  withLoansOn,
  withOwnDebts,
  withSavedSnapshot,
  withSeededSnapshot,
  withUnknownBalances,
} from '$lib/snapshots'
import storageKeys from '$lib/storage-keys'
import {
  DEFAULT_CURRENCY,
  formatCompactCurrency,
  formatCurrency,
  formatCurrencyCode,
  formatLastUpdated,
  formatNumber,
  formatPercent,
  getFormattingLocale,
  parseDateOnly,
  toDateOnlyString,
} from '$lib/utils'

import type { PortfolioStore } from './portfolio.svelte'
import { withPortfolioStore } from './portfolio.svelte'
import { storageErrorStore } from './storage-error.svelte'

export type ProfileStore = Profile & {
  readonly birthDate: Date | undefined
  readonly currencyOrDefault: string
  toJSON: () => Profile
}

function enrichProfile({
  name,
  email,
  birth_date,
  location,
  currency,
  language,
  terms_accepted,
  cash_amount,
  has_investments,
  has_tangible_assets,
  has_liabilities,
  investments,
  tangible_assets,
  liabilities,
  incomes,
  expenses,
  transfers,
  fi_withdrawal_rate,
  runway_withdraw_investments,
  runway_investment_growth,
  runway_investment_tax_rate,
  runway_include_income,
  runway_sell_tangible_assets,
  runway_tangible_asset_growth,
  runway_tangible_asset_tax_rate,
  snapshots,
}: Profile): ProfileStore {
  return {
    name,
    email,
    birth_date,
    location,
    currency,
    language,
    terms_accepted,
    cash_amount,
    has_investments,
    has_tangible_assets,
    has_liabilities,
    investments,
    tangible_assets,
    liabilities,
    incomes,
    expenses,
    transfers,
    fi_withdrawal_rate,
    runway_withdraw_investments,
    runway_investment_growth,
    runway_investment_tax_rate,
    runway_include_income,
    runway_sell_tangible_assets,
    runway_tangible_asset_growth,
    runway_tangible_asset_tax_rate,
    snapshots,
    get birthDate() {
      return birth_date ? parseDateOnly(birth_date) : undefined
    },
    get currencyOrDefault() {
      return currency ?? DEFAULT_CURRENCY
    },
    toJSON(): Profile {
      return {
        name,
        email,
        birth_date,
        location,
        currency,
        language,
        terms_accepted,
        cash_amount,
        has_investments,
        has_tangible_assets,
        has_liabilities,
        investments,
        tangible_assets,
        liabilities,
        incomes,
        expenses,
        transfers,
        fi_withdrawal_rate,
        runway_withdraw_investments,
        runway_investment_growth,
        runway_investment_tax_rate,
        runway_include_income,
        runway_sell_tangible_assets,
        runway_tangible_asset_growth,
        runway_tangible_asset_tax_rate,
        snapshots,
      }
    },
  }
}

/**
 * Whether saving `profile` should record its balances as today's snapshot.
 *
 * Snapshots are the baseline the dashboard projects "today" from, so every
 * confirmed change to a balance has to re-date that baseline — otherwise the
 * projection keeps compounding from a value the user has already replaced.
 * Edits that leave every balance alone (a rename, a new expense, a raise)
 * record nothing, keeping the History chart to points that actually moved and
 * leaving the staleness banner up until the user confirms it away.
 *
 * `force` overrides that skip for an explicit confirmation ("these balances are
 * correct today", i.e. Quick update's Confirm): the point of the action is the
 * new date, so it has to record even when every balance matches — otherwise a
 * profile whose values legitimately did not move can never clear the staleness
 * banner.
 */
function shouldRecordSnapshot(stored: Profile, profile: Profile, force: boolean): boolean {
  // Nothing to record for a profile that has never held a balance — that gate
  // is there to keep all-zero snapshots out of an empty profile's history. Once
  // a baseline exists, though, going to zero is a real move (the user spent
  // their cash and owns nothing else) and has to be recorded like any other.
  if (!hasAnyFinancialData(profile) && (profile.snapshots ?? []).length === 0) return false
  if (force) return true
  const baseline = resolveSnapshots({ ...stored, snapshots: profile.snapshots }).at(-1)
  if (!baseline) return true
  // Loans are compared by what they owed on the baseline's date.
  const { date } = baseline
  return !hasSameBalances(
    withOwnDebts(baseline, withLoansOn(stored, date)),
    captureSnapshot(withLoansOn(profile, date), date),
  )
}

const DEFAULT_PROFILE: Profile = {
  name: '',
  email: '',
}

/**
 * Parses stored data, from this tab's storage or another tab's write. Repairs
 * before parsing: data stored before stricter validation rules must keep
 * loading, otherwise the whole dataset falls back to the empty default and gets
 * overwritten on the next persist. It also keeps a tab still running an older
 * app version from breaking cross-tab sync with since-invalidated data.
 */
function parseStoredData(json: string): StoredData {
  return storedDataSchema.parse(repairStoredData(JSON.parse(json)))
}

/**
 * Reads the stored data. `unreadable` is the stored text when there is some
 * but it is not JSON or fails the schema (written by another app version, or
 * damaged); the data is then the empty default.
 */
function loadData(): { data: StoredData; unreadable: string | undefined } {
  const empty = { lastUpdated: 0, profile: { ...DEFAULT_PROFILE }, portfolios: [] }
  let raw: string | undefined
  try {
    raw = localStorage.getItem(storageKeys.DATA) ?? undefined
    if (raw) return { data: parseStoredData(raw), unreadable: undefined }
  } catch (e) {
    console.error('Failed to load data from localStorage', e)
    return { data: empty, unreadable: raw }
  }
  return { data: empty, unreadable: undefined }
}

/**
 * A change to the stored data, as `onDataChange` reports it.
 *
 * - `edit`: this tab saved a change (any edit, an import).
 * - `other-tab`: another tab saved or cleared, and this tab took its data.
 * - `load`: the data was loaded or cleared wholesale.
 */
export interface DataChange {
  lastUpdated: number
  source: 'edit' | 'other-tab' | 'load'
}

function withAppStore() {
  let browserLocale = $state<string | undefined>(undefined)
  let profile = $state<ProfileStore>(enrichProfile({ ...DEFAULT_PROFILE }))
  let portfolios = $state<PortfolioStore[]>([])
  let loading = $state(true)
  let lastUpdated = $state(0)
  // Stored text this tab could not read. Saves are held back while it is set,
  // so the only copy of the user's data is not overwritten before they have
  // downloaded or discarded it.
  let unreadableData = $state<string | undefined>(undefined)
  let dataListeners: ((change: DataChange) => void)[] = []

  function emitChange(source: DataChange['source']): void {
    const change = { lastUpdated, source }
    for (const listener of dataListeners) listener(change)
  }

  function loadFromStorage(): void {
    const { data, unreadable } = loadData()
    unreadableData = unreadable
    // Data saved before snapshots existed gets its baseline from the last
    // write. Derived on every load rather than written back, so opening the
    // app never mutates stored data on its own.
    profile = enrichProfile(
      data.lastUpdated > 0
        ? withSeededSnapshot(data.profile, new Date(data.lastUpdated))
        : data.profile,
    )
    portfolios = enrichAll(data.portfolios)
    lastUpdated = data.lastUpdated
    loading = false
    emitChange('load')
  }

  /** Empties the in-memory state; storage is untouched. */
  function reset(): void {
    profile = enrichProfile({ ...DEFAULT_PROFILE })
    portfolios = []
    lastUpdated = 0
    loading = false
  }

  // Demo mode: a sample persona held in memory. Nothing is persisted or
  // counted as usage while it is on.
  let demo = $state(false)

  function trackUsage(...args: Parameters<typeof track>): void {
    if (!demo) track(...args)
  }

  function persist(): void {
    if (demo || unreadableData !== undefined) return
    const now = Date.now()
    const stored: StoredData = {
      lastUpdated: now,
      profile: profile.toJSON(),
      portfolios: portfolios.map((p) => p.toJSON()),
    }
    try {
      localStorage.setItem(storageKeys.DATA, JSON.stringify(stored))
      lastUpdated = now
      storageErrorStore.clear()
      emitChange('edit')
    } catch (e) {
      console.error('Failed to save data to localStorage', e)
      storageErrorStore.setError()
    }
    // Trigger reactivity: $state reassignment
    portfolios = [...portfolios]
  }

  /**
   * How a write treats history. 'auto' records today's figures when they moved,
   * 'confirm' always records them, and 'manage' leaves history exactly as the
   * caller supplied it — the History page settles the snapshot list itself, and
   * an automatic entry for today would fight every edit it makes.
   */
  type HistoryMode = 'auto' | 'confirm' | 'manage'

  function writeProfile(
    updates: Partial<Profile>,
    history: HistoryMode,
    entered?: ExplicitBalances,
  ): void {
    const today = new Date()
    const todayDate = toDateOnlyString(today)
    // Undated loans, from before loans had a date, count from the snapshot the
    // stored balances are from; dated before that snapshot can move.
    const held = profile.toJSON()
    const recordedOn = latestSnapshot(held.snapshots)?.date
    const stored = recordedOn ? withLoansDated(held, held, recordedOn) : held
    const next = { ...stored, ...updates }

    // The History page hands over a profile whose snapshots it has already
    // settled, balances re-baselined and all. Nothing to record, and nothing to
    // carry forward — the figures it supplies are the ones to keep.
    if (history === 'manage') {
      profile = enrichProfile(profileSchema.parse(withLoansDated(stored, next, todayDate)))
      persist()
      return
    }

    // Asked against the stored balances, which the latest snapshot matches by
    // construction — so the only differences it can see are the ones `updates`
    // introduces.
    const recording = shouldRecordSnapshot(
      stored,
      withLoansDated(stored, next, todayDate),
      history === 'confirm',
    )
    // A loan that comes with the snapshot it is recorded in is from that date.
    const enteredOn = recording ? todayDate : (latestSnapshot(next.snapshots)?.date ?? todayDate)
    const dated = withLoansDated(stored, next, enteredOn)

    // Recording re-dates the baseline the dashboard projects from, so balances
    // the edit left alone have to reach today before that happens. An edit that
    // records nothing keeps the old baseline, and so has to keep the stored
    // balances matching it.
    const validated = profileSchema.parse(
      recording ? withBalancesCarriedForward(stored, dated, today, entered) : dated,
    )

    const captured = captureSnapshot(withLoansOn(validated, todayDate), todayDate)
    profile = enrichProfile(
      recording
        ? {
            ...validated,
            snapshots: upsertSnapshot(
              validated.snapshots,
              entered ? withUnknownBalances(captured, entered) : captured,
            ),
          }
        : validated,
    )
    persist()

    // The two funnel steps a profile write can complete: onboarding naming the
    // profile, and the first balances or cash flows going in.
    if (!stored.name && validated.name) trackUsage(EVENTS.PROFILE_CREATED)
    if (!hasAnyFinancialData(stored) && hasAnyFinancialData(validated)) {
      trackUsage(EVENTS.FINANCES_SAVED)
    }
  }

  function deletePortfolio(id: string): void {
    const idx = portfolios.findIndex((p) => p.id === id)
    if (idx !== -1) portfolios.splice(idx, 1)
    persist()
  }

  const appParent = {
    persist,
    deletePortfolio,
  }

  function enrichAll(rawPortfolios: Portfolio[]): PortfolioStore[] {
    return rawPortfolios.map((p) => withPortfolioStore(p, appParent))
  }

  return {
    set browserLocale(value: string | undefined) {
      browserLocale = value
    },
    get lastUpdated() {
      return lastUpdated
    },
    get profile() {
      return profile
    },
    get portfolios() {
      return portfolios
    },
    get loading() {
      return loading
    },
    /** Whether the user has set up a profile, as opposed to an empty app. */
    get hasData() {
      return !loading && !!profile.name
    },
    /**
     * The stored text this tab could not read, kept until the user downloads
     * or discards it; undefined when the data loaded or none was stored.
     */
    get unreadableData() {
      return unreadableData
    },
    /** Deletes the data this tab could not read and lets saves through again. */
    discardUnreadableData() {
      unreadableData = undefined
      try {
        localStorage.removeItem(storageKeys.DATA)
      } catch (e) {
        console.error('Failed to clear data from localStorage', e)
        storageErrorStore.setError()
      }
    },
    clear() {
      demo = false
      unreadableData = undefined
      reset()
      try {
        localStorage.removeItem(storageKeys.DATA)
        storageErrorStore.clear()
      } catch (e) {
        console.error('Failed to clear data from localStorage', e)
        storageErrorStore.setError()
      }
      emitChange('load')
    },

    persist,
    deletePortfolio,

    // --- Formatting ---

    formatNumber(value: number) {
      const loc = getFormattingLocale(profile.location, browserLocale)
      return formatNumber(value, loc)
    },
    formatCurrency(value: number) {
      const loc = getFormattingLocale(profile.location, browserLocale)
      return formatCurrency(value, profile.currencyOrDefault, loc)
    },
    formatCompactCurrency(value: number) {
      const loc = getFormattingLocale(profile.location, browserLocale)
      return formatCompactCurrency(value, profile.currencyOrDefault, loc)
    },
    formatCurrencyCode(value: number) {
      const loc = getFormattingLocale(profile.location, browserLocale)
      return formatCurrencyCode(value, profile.currencyOrDefault, loc)
    },
    // Dates shown next to formatted numbers resolve the same formatting
    // locale (profile location → browser), NOT the svelte-i18n UI language —
    // otherwise a Czech user with an English UI sees '1 234 567 Kč' next to
    // '7/7/2026' on one screen.
    formatDate(ms: number) {
      const loc = getFormattingLocale(profile.location, browserLocale)
      return new Date(ms).toLocaleDateString(loc)
    },
    /** Same, for a date-only ISO string (`YYYY-MM-DD`) such as a snapshot date. */
    formatDateOnly(dateOnly: string) {
      const loc = getFormattingLocale(profile.location, browserLocale)
      return parseDateOnly(dateOnly).toLocaleDateString(loc)
    },
    /** Same, spelled with a short month name ("27 Apr 2026"). */
    formatDateOnlyMedium(dateOnly: string) {
      const loc = getFormattingLocale(profile.location, browserLocale)
      return parseDateOnly(dateOnly).toLocaleDateString(loc, { dateStyle: 'medium' })
    },
    formatPercent(value: number, digits = 1, signed = false) {
      const loc = getFormattingLocale(profile.location, browserLocale)
      return formatPercent(value, digits, loc, signed)
    },
    /** Formatted lastUpdated date, or undefined when nothing was saved yet. */
    formatLastUpdated(): string | undefined {
      const loc = getFormattingLocale(profile.location, browserLocale)
      return formatLastUpdated(lastUpdated, loc)
    },

    // --- Profile ---

    updateProfile(updates: Partial<Profile>) {
      writeProfile(updates, 'auto')
    },

    /**
     * Same as `updateProfile`, but for an explicit "these are my balances as of
     * today" confirmation (Quick update's Confirm). Always stamps a snapshot
     * dated today, even when the confirmed values equal the stored ones — the
     * date is the whole point of the action. Cash and investment figures not in
     * `entered` are carried forward and recorded as unknown.
     */
    confirmBalances(updates: Partial<Profile>, entered: ExplicitBalances) {
      writeProfile(updates, 'confirm', entered)
      trackUsage(EVENTS.BALANCES_CONFIRMED)
    },

    // --- History ---

    /**
     * Adds or replaces a snapshot from the History page. Pass `originalDate`
     * when editing one whose date the user changed, so the entry does not
     * survive at both dates.
     */
    saveSnapshot(snapshot: Snapshot, originalDate?: string) {
      // A snapshot dated after the baseline moves the baseline forward, so the
      // profile is carried to that date first — the way the dashboard and
      // Quick update reach it. A planned sale in between otherwise reaches cash
      // through the snapshot's figures while the sold position keeps its
      // balance, and the plan sells it a second time. Carried to a date that
      // is not later, nothing has elapsed and the profile is unchanged.
      // Loans are not carried: they count from their own date.
      const stored = profile.toJSON()
      const { cash_amount, investments } = getCurrentProfile(stored, parseDateOnly(snapshot.date))
      writeProfile(
        withSavedSnapshot({ ...stored, cash_amount, investments }, snapshot, originalDate),
        'manage',
      )
    },

    /** Deletes the snapshot dated `date`, unless `canDeleteSnapshot` refuses. */
    deleteSnapshot(date: string) {
      const stored = profile.toJSON()
      if (!canDeleteSnapshot(stored, date)) return
      writeProfile(withDeletedSnapshot(stored, date), 'manage')
    },

    // --- Portfolios ---

    addPortfolio(data: Omit<Portfolio, 'id'>): string {
      const portId = crypto.randomUUID()
      const newPortfolio: Portfolio = { ...data, id: portId }
      const enrichedPortf = withPortfolioStore(newPortfolio, appParent)
      portfolios.push(enrichedPortf)
      persist()
      trackUsage(EVENTS.PLAN_CREATED)
      if (portfolios.length === 1) trackUsage(EVENTS.FIRST_PLAN_CREATED)
      return portId
    },

    // --- Load ---

    load: loadFromStorage,

    startSync(): () => void {
      function onStorage(event: StorageEvent): void {
        if (demo || event.key !== storageKeys.DATA) return
        // Another tab removed the data.
        if (!event.newValue) {
          unreadableData = undefined
          reset()
          emitChange('other-tab')
          return
        }

        try {
          const data = parseStoredData(event.newValue)
          if (data.lastUpdated === lastUpdated) return

          profile = enrichProfile(data.profile)
          portfolios = enrichAll(data.portfolios)
          lastUpdated = data.lastUpdated
          // The other tab has already replaced what this one could not read.
          unreadableData = undefined
          emitChange('other-tab')
        } catch {
          // Data this tab cannot read. While it already holds some, it follows
          // the newer text, so what the user downloads, and then discards, is
          // what storage holds now. Otherwise it is ignored.
          if (unreadableData !== undefined) unreadableData = event.newValue
        }
      }

      window.addEventListener('storage', onStorage)
      return () => window.removeEventListener('storage', onStorage)
    },

    /**
     * Calls `listener` after every change to the stored data, whatever made
     * it — an edit or import in this tab, another tab's save, a load or a
     * clear. Returns the unsubscribe.
     */
    onDataChange(listener: (change: DataChange) => void): () => void {
      dataListeners = [...dataListeners, listener]
      return () => {
        dataListeners = dataListeners.filter((other) => other !== listener)
      }
    },

    // --- Backup / Restore ---

    exportBackup(): string {
      return JSON.stringify(
        { profile: profile.toJSON(), portfolios: portfolios.map((p) => p.toJSON()) },
        undefined,
        2,
      )
    },

    importBackup(json: string): void {
      // Repaired like loadData so backups exported before stricter
      // validation rules stay restorable.
      const parsed: unknown = repairStoredData(JSON.parse(json))
      const validated = storedDataSchema.pick({ profile: true, portfolios: true }).parse(parsed)
      // A backup taken before snapshots existed carries no history; treat the
      // restored balances as confirmed now rather than as indefinitely stale.
      profile = enrichProfile(withSeededSnapshot(validated.profile, new Date()))
      portfolios = enrichAll(validated.portfolios)
      loading = false
      // Importing is a deliberate replacement of the stored data, readable or not.
      unreadableData = undefined
      persist()
    },

    // --- Demo ---

    get demo() {
      return demo
    },

    /** Replaces the in-memory data with a demo persona; see `demo`. */
    loadDemo(data: { profile: Profile; portfolios: Portfolio[] }, today: Date): void {
      demo = true
      profile = enrichProfile(withSeededSnapshot(data.profile, today))
      portfolios = enrichAll(data.portfolios)
      loading = false
    },

    /** Leaves demo mode and reloads whatever storage holds now. */
    exitDemo(): void {
      demo = false
      loadFromStorage()
    },
  }
}

export const appStore = withAppStore()
