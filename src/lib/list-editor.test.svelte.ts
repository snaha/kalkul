// @vitest-environment happy-dom
// The default node environment transforms modules in SSR mode, where the
// Svelte compiler replaces $effect.root with a no-op — a DOM environment
// switches this file to web transforms so the client runtime (real effects)
// is exercised.
import { flushSync } from 'svelte'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { settleLoansOfOwnedAssets } from './edited-loans'
import { type ListEditor, createListEditor } from './list-editor.svelte'
import { loanAnchors, rederiveLoanPair } from './loan-pair'
import type { Profile, ProfileInvestment, ProfileLiability, ProfileTangibleAsset } from './schemas'
import storageKeys from './storage-keys'
import { appStore } from './stores/app.svelte'
import { type TangibleAssetUI, toStoredTangibleAsset } from './tangible-asset-form'

interface StoredThing {
  id: string
  name: string
  value: number
  /** Never rendered by the fake editor — stands in for a plan-dialog-only field. */
  note?: string
}

interface ThingUI {
  id: string
  name: string
  value: number | undefined
  editing: boolean
}

function setup(options?: {
  initial?: StoredThing[]
  persist?: (items: StoredThing[]) => void
  seedBlank?: boolean
  isComplete?: (item: ThingUI) => boolean
}): {
  editor: ListEditor<ThingUI>
  persisted: StoredThing[][]
  cleanup: () => void
} {
  const persisted: StoredThing[][] = []
  let stored = options?.initial ?? []
  let editor!: ListEditor<ThingUI>
  // $effect.root provides the effect context the factory's autosave $effect
  // needs outside a component.
  const cleanup = $effect.root(() => {
    editor = createListEditor<StoredThing, ThingUI>({
      load: () => stored,
      toUI: (s) => ({
        id: s.id,
        name: s.name,
        value: s.value > 0 ? s.value : undefined,
        editing: false,
      }),
      makeBlank: (index) => ({
        id: `new-${index}`,
        name: `Item ${index}`,
        value: undefined,
        editing: true,
      }),
      copyName: (name) => `${name} copy`,
      hasValue: (i) => (i.value ?? 0) > 0,
      toStored: (i, stored) => ({ ...stored, id: i.id, name: i.name, value: i.value ?? 0 }),
      persist: (items) => {
        if (options?.persist) options.persist(items)
        else persisted.push(items)
        stored = items
      },
      // Nothing changes elsewhere in these tests; see setupShared for that.
      onChange: () => () => {},
      seedBlank: options?.seedBlank,
      isComplete: options?.isComplete,
    })
  })
  flushSync()
  return { editor, persisted, cleanup }
}

const one: StoredThing = { id: 'a', name: 'Existing', value: 10 }

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('createListEditor', () => {
  it('seeds items from load() through toUI()', () => {
    const { editor, cleanup } = setup({ initial: [one] })
    expect(editor.items).toEqual([{ id: 'a', name: 'Existing', value: 10, editing: false }])
    cleanup()
  })

  it('seeds one editing blank when there is nothing stored, so the user can type without pressing Add', () => {
    const { editor, cleanup } = setup()
    expect(editor.items).toEqual([{ id: 'new-1', name: 'Item 1', value: undefined, editing: true }])
    cleanup()
  })

  it('opens empty with seedBlank: false, and numbers the first added item from 1', () => {
    const { editor, cleanup } = setup({ seedBlank: false })
    expect(editor.items).toEqual([])
    editor.add()
    expect(editor.items.map((i) => i.name)).toEqual(['Item 1'])
    cleanup()
  })

  it('does not seed a blank when items already exist', () => {
    const { editor, cleanup } = setup({ initial: [one] })
    expect(editor.items).toHaveLength(1)
    cleanup()
  })

  it('numbers the first added item after the seeded blank', () => {
    const { editor, cleanup } = setup()
    editor.add()
    expect(editor.items.map((i) => i.name)).toEqual(['Item 1', 'Item 2'])
    cleanup()
  })

  it('does not persist the seeded blank until it has a value', () => {
    const { editor, persisted, cleanup } = setup()
    editor.items[0].editing = false
    flushSync()
    vi.advanceTimersByTime(300)
    expect(persisted).toEqual([])
    editor.items[0].value = 5
    flushSync()
    vi.advanceTimersByTime(300)
    expect(persisted.at(-1)).toEqual([{ id: 'new-1', name: 'Item 1', value: 5 }])
    cleanup()
  })

  it('persists the seeded blank once it is renamed, so a typed name survives a remount', () => {
    const { editor, persisted, cleanup } = setup()
    editor.items[0].name = 'My thing'
    flushSync()
    vi.advanceTimersByTime(300)
    expect(persisted.at(-1)).toEqual([{ id: 'new-1', name: 'My thing', value: 0 }])
    cleanup()
  })

  it('carries stored fields the UI never renders through toStored()', () => {
    const { editor, persisted, cleanup } = setup({
      initial: [{ id: 'a', name: 'Existing', value: 10, note: 'set in the plan dialog' }],
    })
    editor.items[0].value = 20
    flushSync()
    vi.advanceTimersByTime(300)
    expect(persisted.at(-1)).toEqual([
      { id: 'a', name: 'Existing', value: 20, note: 'set in the plan dialog' },
    ])
    cleanup()
  })

  it('carries those fields into a duplicate too', () => {
    const { editor, persisted, cleanup } = setup({
      initial: [{ id: 'a', name: 'Existing', value: 10, note: 'set in the plan dialog' }],
    })
    editor.duplicate(editor.items[0])
    flushSync()
    vi.advanceTimersByTime(300)
    expect(persisted.at(-1)?.[1]).toMatchObject({
      name: 'Existing copy',
      value: 10,
      note: 'set in the plan dialog',
    })
    cleanup()
  })

  it('does not persist on mount — merely viewing must not rewrite the profile', () => {
    const { persisted, cleanup } = setup({ initial: [one] })
    vi.advanceTimersByTime(1000)
    expect(persisted).toEqual([])
    cleanup()
  })

  it('saves nothing when a card is expanded or collapsed', () => {
    const { editor, persisted, cleanup } = setup({ initial: [one] })
    for (const editing of [true, false]) {
      editor.items[0].editing = editing
      flushSync()
      vi.advanceTimersByTime(300)
    }
    editor.flushSave()
    expect(persisted).toEqual([])
    cleanup()
  })

  it('saves an edit made after a card was expanded', () => {
    const { editor, persisted, cleanup } = setup({ initial: [one] })
    editor.items[0].editing = true
    flushSync()
    editor.items[0].value = 42
    flushSync()
    vi.advanceTimersByTime(300)
    expect(persisted).toEqual([[{ id: 'a', name: 'Existing', value: 42 }]])
    cleanup()
  })

  it('keeps a pending edit when a card is collapsed before the save', () => {
    const { editor, persisted, cleanup } = setup({ initial: [one] })
    editor.items[0].value = 42
    flushSync()
    editor.items[0].editing = true
    flushSync()
    vi.advanceTimersByTime(300)
    expect(persisted).toEqual([[{ id: 'a', name: 'Existing', value: 42 }]])
    cleanup()
  })

  it('flushSave() is a no-op without edits — the components call it from onDestroy, so navigating away from a page that was only viewed must not rewrite the profile', () => {
    const { editor, persisted, cleanup } = setup({ initial: [one] })
    editor.flushSave()
    expect(persisted).toEqual([])
    cleanup()
  })

  it('retries on flushSave() when the debounced write was rejected', () => {
    let failNext = true
    const attempts: StoredThing[][] = []
    const { editor, cleanup } = setup({
      initial: [one],
      persist: (items) => {
        attempts.push(items)
        if (failNext) throw new Error('quota exceeded')
      },
    })
    editor.items[0].value = 42
    flushSync()
    vi.advanceTimersByTime(300)
    expect(attempts).toHaveLength(1) // rejected, so the edit is still unsaved
    failNext = false
    editor.flushSave()
    expect(attempts).toHaveLength(2)
    expect(attempts[1]).toEqual([{ id: 'a', name: 'Existing', value: 42 }])
    cleanup()
  })

  it('flushSave() does not persist a second time once the debounce already saved', () => {
    const { editor, persisted, cleanup } = setup({ initial: [one] })
    editor.items[0].value = 42
    flushSync()
    vi.advanceTimersByTime(300)
    expect(persisted).toHaveLength(1)
    editor.flushSave()
    expect(persisted).toHaveLength(1)
    cleanup()
  })

  it('debounces edits into a single persist with the mapped stored shape', () => {
    const { editor, persisted, cleanup } = setup({ initial: [one] })
    editor.items[0].value = 42
    flushSync()
    editor.items[0].value = 43
    flushSync()
    expect(persisted).toEqual([])
    vi.advanceTimersByTime(300)
    expect(persisted).toEqual([[{ id: 'a', name: 'Existing', value: 43 }]])
    cleanup()
  })

  it('filters out items with no name and no value', () => {
    const { editor, persisted, cleanup } = setup({ initial: [one] })
    editor.add()
    flushSync()
    vi.advanceTimersByTime(300)
    // The blank has a default name, so it persists; blank the name to drop it.
    editor.items[1].name = '  '
    flushSync()
    vi.advanceTimersByTime(300)
    expect(persisted.at(-1)).toEqual([{ id: 'a', name: 'Existing', value: 10 }])
    cleanup()
  })

  it('leaves incomplete items out of persist, and maps issues onto the array persist saw', () => {
    let failNext = true
    const persisted: StoredThing[][] = []
    const { editor, cleanup } = setup({
      initial: [one, { id: 'b', name: 'Other', value: 5 }],
      // The first item is "unfinished": it stays in the list but is not stored.
      isComplete: (i) => i.id !== 'a',
      persist: (items) => {
        if (failNext) {
          throw new z.ZodError([
            { code: 'custom', path: ['things', 0, 'value'], message: 'bad', input: undefined },
          ])
        }
        persisted.push(items)
      },
    })

    editor.items[1].value = 7
    flushSync()
    vi.advanceTimersByTime(300)
    // Index 0 of the persisted array is 'b', not the skipped 'a'.
    expect(editor.errors).toEqual({ b: ['bad'] })

    failNext = false
    editor.items[1].value = 8
    flushSync()
    vi.advanceTimersByTime(300)
    expect(persisted.at(-1)).toEqual([{ id: 'b', name: 'Other', value: 8 }])
    cleanup()
  })

  it('add() closes other items and appends an editing blank', () => {
    const { editor, cleanup } = setup({ initial: [one] })
    editor.items[0].editing = true
    editor.add()
    expect(editor.items[0].editing).toBe(false)
    expect(editor.items[1]).toEqual({
      id: 'new-2',
      name: 'Item 2',
      value: undefined,
      editing: true,
    })
    cleanup()
  })

  it('duplicate() inserts a renamed copy right after the original', () => {
    const { editor, cleanup } = setup({ initial: [one] })
    editor.add()
    editor.duplicate(editor.items[0])
    expect(editor.items.map((i) => i.name)).toEqual(['Existing', 'Existing copy', 'Item 2'])
    expect(editor.items[1].id).not.toBe('a')
    cleanup()
  })

  it('remove() deletes the item', () => {
    const { editor, cleanup } = setup({ initial: [one] })
    editor.remove(editor.items[0])
    expect(editor.items).toEqual([])
    cleanup()
  })

  it('duplicate() ignores an item that is not in the list rather than inserting at the head', () => {
    const { editor, cleanup } = setup({ initial: [one] })
    const stale: ThingUI = { id: 'gone', name: 'Stale', value: 1, editing: false }
    editor.duplicate(stale)
    expect(editor.items.map((i) => i.name)).toEqual(['Existing'])
    cleanup()
  })

  it('flushSave() cancels the debounce and saves immediately (onDestroy path)', () => {
    const { editor, persisted, cleanup } = setup({ initial: [one] })
    editor.items[0].value = 99
    flushSync()
    editor.flushSave()
    expect(persisted).toEqual([[{ id: 'a', name: 'Existing', value: 99 }]])
    vi.advanceTimersByTime(1000)
    expect(persisted).toHaveLength(1)
    cleanup()
  })

  it('maps ZodError issues onto the offending item and clears them on success', () => {
    let failNext = true
    const persisted: StoredThing[][] = []
    const { editor, cleanup } = setup({
      initial: [one, { id: 'b', name: 'Other', value: 5 }],
      persist: (items) => {
        if (failNext) {
          throw new z.ZodError([
            {
              code: 'custom',
              path: ['things', 1, 'value'],
              message: 'value_is_required',
              input: undefined,
            },
            {
              code: 'custom',
              path: ['things', 1, 'value'],
              message: 'value_is_required',
              input: undefined,
            },
          ])
        }
        persisted.push(items)
      },
    })

    editor.items[1].value = 7
    flushSync()
    vi.advanceTimersByTime(300)
    // Issues land on the second persisted item ('b'), deduplicated.
    expect(editor.errors).toEqual({ b: ['value_is_required'] })

    failNext = false
    editor.items[1].value = 8
    flushSync()
    vi.advanceTimersByTime(300)
    expect(editor.errors).toEqual({})
    expect(persisted).toHaveLength(1)
    cleanup()
  })

  it('swallows non-Zod persist failures without breaking the editor', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { editor, cleanup } = setup({
      initial: [one],
      persist: () => {
        throw new Error('unexpected')
      },
    })
    editor.items[0].value = 1
    flushSync()
    vi.advanceTimersByTime(300)
    expect(editor.errors).toEqual({})
    expect(consoleError).toHaveBeenCalled()
    consoleError.mockRestore()
    cleanup()
  })
})

/**
 * An editor over a list that can also change elsewhere (another tab, an MCP
 * tool): like appStore, the fake store tells subscribers about every change,
 * the editor's own saves included.
 */
function setupShared(initial: StoredThing[]) {
  let stored = initial
  let listeners: (() => void)[] = []
  const notify = () => listeners.forEach((listener) => listener())
  const persisted: StoredThing[][] = []
  let editor!: ListEditor<ThingUI>
  const cleanup = $effect.root(() => {
    editor = createListEditor<StoredThing, ThingUI>({
      load: () => stored,
      toUI: (s) => ({ id: s.id, name: s.name, value: s.value, editing: false }),
      makeBlank: (index) => ({
        id: `new-${index}`,
        name: `Item ${index}`,
        value: undefined,
        editing: true,
      }),
      copyName: (name) => `${name} copy`,
      hasValue: (i) => (i.value ?? 0) > 0,
      toStored: (i, original) => ({ ...original, id: i.id, name: i.name, value: i.value ?? 0 }),
      persist: (items) => {
        persisted.push(items)
        stored = items
        notify()
      },
      onChange: (listener) => {
        listeners = [...listeners, listener]
        return () => {
          listeners = listeners.filter((other) => other !== listener)
        }
      },
    })
  })
  flushSync()
  return {
    editor,
    persisted,
    cleanup,
    /** The list changes somewhere else. */
    changeElsewhere(next: StoredThing[]) {
      stored = next
      notify()
      flushSync()
    },
  }
}

describe('createListEditor with changes made elsewhere', () => {
  const two: StoredThing = { id: 'b', name: 'Second', value: 20 }

  it('reloads the list, and saves nothing for it', () => {
    const { editor, persisted, changeElsewhere, cleanup } = setupShared([one])
    changeElsewhere([{ ...one, value: 11 }, two])
    expect(editor.items.map((i) => [i.id, i.value])).toEqual([
      ['a', 11],
      ['b', 20],
    ])
    vi.advanceTimersByTime(300)
    editor.flushSave()
    expect(persisted).toEqual([])
    cleanup()
  })

  it('keeps which cards are open', () => {
    const { editor, changeElsewhere, cleanup } = setupShared([one, two])
    editor.items[1].editing = true
    flushSync()
    vi.advanceTimersByTime(300)
    changeElsewhere([{ ...one, value: 11 }, two])
    expect(editor.items.map((i) => i.editing)).toEqual([false, true])
    cleanup()
  })

  it('carries fields changed elsewhere through its next save', () => {
    const { editor, persisted, changeElsewhere, cleanup } = setupShared([one])
    changeElsewhere([{ ...one, note: 'set in the plan dialog' }])
    editor.items[0].value = 12
    flushSync()
    vi.advanceTimersByTime(300)
    expect(persisted.at(-1)).toEqual([
      { id: 'a', name: 'Existing', value: 12, note: 'set in the plan dialog' },
    ])
    cleanup()
  })

  it('lets a pending save win over a change made elsewhere', () => {
    const { editor, persisted, changeElsewhere, cleanup } = setupShared([one])
    editor.items[0].value = 12
    flushSync()
    changeElsewhere([{ ...one, value: 99 }, two])
    expect(editor.items.map((i) => i.value)).toEqual([12])
    vi.advanceTimersByTime(300)
    expect(persisted.at(-1)).toEqual([{ id: 'a', name: 'Existing', value: 12 }])
    cleanup()
  })

  it('does not reload after its own save', () => {
    const { editor, cleanup } = setupShared([])
    // The seeded blank stays out of storage until it has a value; a reload
    // after the save would drop it from the list.
    editor.add()
    editor.items[1].value = 5
    flushSync()
    vi.advanceTimersByTime(300)
    expect(editor.items.map((i) => i.id)).toEqual(['new-1', 'new-2'])
    cleanup()
  })

  it('keeps drafts that were never stored, after the stored items', () => {
    const { editor, changeElsewhere, cleanup } = setupShared([])
    expect(editor.items.map((i) => i.id)).toEqual(['new-1'])
    changeElsewhere([two])
    expect(editor.items.map((i) => i.id)).toEqual(['b', 'new-1'])
    cleanup()
  })

  it('drops an item deleted elsewhere', () => {
    const { editor, changeElsewhere, cleanup } = setupShared([one, two])
    changeElsewhere([two])
    expect(editor.items.map((i) => i.id)).toEqual(['b'])
    cleanup()
  })

  it('stops listening once destroyed', () => {
    const { editor, changeElsewhere, cleanup } = setupShared([one])
    cleanup()
    changeElsewhere([two])
    expect(editor.items.map((i) => i.id)).toEqual(['a'])
  })
})

/** A store that changes other fields of the list while saving it. */
function setupAdjusting(initial: StoredThing[], adjust: (items: StoredThing[]) => StoredThing[]) {
  let stored = initial
  const persisted: StoredThing[][] = []
  let editor!: ListEditor<ThingUI>
  const cleanup = $effect.root(() => {
    editor = createListEditor<StoredThing, ThingUI>({
      load: () => stored,
      toUI: (s) => ({
        id: s.id,
        name: s.name,
        value: s.value > 0 ? s.value : undefined,
        editing: false,
      }),
      makeBlank: (index) => ({
        id: `new-${index}`,
        name: `Item ${index}`,
        value: undefined,
        editing: true,
      }),
      copyName: (name) => `${name} copy`,
      hasValue: (i) => (i.value ?? 0) > 0,
      toStored: (i, original) => ({ ...original, id: i.id, name: i.name, value: i.value ?? 0 }),
      isComplete: (i) => i.name !== 'incomplete',
      persist: (items) => {
        persisted.push(items)
        stored = adjust(items)
      },
      onChange: () => () => {},
    })
  })
  flushSync()
  const settle = () => {
    flushSync()
    vi.advanceTimersByTime(300)
    flushSync()
    vi.advanceTimersByTime(300)
  }
  return { editor, persisted, settle, cleanup }
}

describe('createListEditor after its own save', () => {
  const two: StoredThing = { id: 'b', name: 'Second', value: 20 }
  const lowerSecond = (items: StoredThing[]) =>
    items.map((i) => (i.id === 'b' && i.value === 20 ? { ...i, value: 15, note: 'carried' } : i))

  it('shows what was stored, and saves nothing for it', () => {
    const { editor, persisted, settle, cleanup } = setupAdjusting([one, two], lowerSecond)
    editor.items[0].value = 11
    settle()
    expect(editor.items.map((i) => i.value)).toEqual([11, 15])
    expect(persisted).toHaveLength(1)
    cleanup()
  })

  it('sends the stored values, rendered or not, with the next edit', () => {
    const { editor, persisted, settle, cleanup } = setupAdjusting([one, two], lowerSecond)
    editor.items[0].value = 11
    settle()
    editor.items[0].value = 12
    settle()
    expect(persisted.at(-1)).toEqual([
      { id: 'a', name: 'Existing', value: 12 },
      { id: 'b', name: 'Second', value: 15, note: 'carried' },
    ])
    cleanup()
  })

  it('keeps the item objects, open cards and drafts', () => {
    const { editor, settle, cleanup } = setupAdjusting([one, two], lowerSecond)
    editor.items[1].editing = true
    editor.items.push({ id: 'draft', name: 'incomplete', value: 5, editing: true })
    const before = [...editor.items]
    editor.items[0].value = 11
    settle()
    expect(editor.items).toHaveLength(3)
    expect(editor.items.every((item, i) => item === before[i])).toBe(true)
    expect(editor.items.map((i) => i.editing)).toEqual([false, true, true])
    cleanup()
  })

  it('leaves a field alone when the store kept what was sent', () => {
    const { editor, settle, cleanup } = setupAdjusting([one, two], lowerSecond)
    editor.items[0].value = 0
    settle()
    expect(editor.items[0].value).toBe(0)
    cleanup()
  })
})

describe('createListEditor over appStore', () => {
  const loan = {
    outstanding_balance: 1000,
    installment_frequency: 'yearly',
    annual_rate: 0,
    installment_amount: 250,
    remaining_term: 4,
    remaining_term_unit: 'years',
  } as const
  const liability: ProfileLiability = { id: 'l', name: 'Loan', ...loan }
  const asset: ProfileTangibleAsset = {
    id: 't',
    name: 'Car',
    value: 5000,
    status: 'financed',
    ...loan,
  }
  const investment: ProfileInvestment = { id: 'i', name: 'ETF', balance: 1000, apy: 10 }

  function store(profile: Partial<Profile>): void {
    localStorage.setItem(
      storageKeys.DATA,
      JSON.stringify({
        lastUpdated: new Date(2025, 0, 1).getTime(),
        profile: { name: 'Test', email: '', cash_amount: 9000, ...profile },
        portfolios: [],
      }),
    )
    appStore.load()
  }

  /** An editor over one list of the profile, its items edited in their stored shape. */
  function edit<T extends { id: string; name: string }>(
    load: () => T[] | undefined,
    persist: (items: T[]) => void,
  ) {
    let editor!: ListEditor<T & { editing: boolean }>
    const cleanup = $effect.root(() => {
      editor = createListEditor<T, T & { editing: boolean }>({
        load,
        toUI: (s) => ({ ...s, editing: false }),
        makeBlank: () => {
          throw new Error('not used')
        },
        copyName: (name) => name,
        hasValue: () => true,
        toStored: ({ editing: _editing, ...item }, prev) => ({ ...prev, ...item }) as unknown as T,
        persist,
        onChange: (listener) => appStore.onDataChange(listener),
      })
    })
    flushSync()
    const settle = () => {
      flushSync()
      vi.advanceTimersByTime(300)
      flushSync()
    }
    return { editor, settle, cleanup }
  }

  const editLiabilities = () =>
    edit(
      () => appStore.profile.liabilities,
      (liabilities) => appStore.updateProfile({ liabilities }),
    )
  const editAssets = () =>
    edit(
      () => appStore.profile.tangible_assets,
      (tangible_assets) => appStore.updateProfile({ tangible_assets }),
    )
  const editInvestments = () =>
    edit(
      () => appStore.profile.investments,
      (investments) => appStore.updateProfile({ investments }),
    )

  beforeEach(() => {
    vi.setSystemTime(new Date(2026, 1, 1))
  })

  afterEach(() => {
    appStore.clear()
  })

  it('leaves storage alone when a card is expanded', () => {
    store({ liabilities: [liability] })
    const before = localStorage.getItem(storageKeys.DATA)
    const { editor, settle, cleanup } = editLiabilities()
    editor.items[0].editing = true
    settle()
    expect(localStorage.getItem(storageKeys.DATA)).toBe(before)
    cleanup()
  })

  it('keeps the repaid balance of a liability through a second edit', () => {
    const other: ProfileLiability = { ...liability, id: 'm', name: 'Other' }
    store({ liabilities: [liability, other] })
    const { editor, settle, cleanup } = editLiabilities()
    editor.items[1].outstanding_balance = 600
    settle()
    expect(editor.items[0]).toMatchObject({ outstanding_balance: 750, remaining_term: 3 })
    editor.items[0].name = 'Renamed'
    settle()
    expect(appStore.profile.liabilities?.[0]).toMatchObject({
      name: 'Renamed',
      outstanding_balance: 750,
      remaining_term: 3,
    })
    cleanup()
  })

  it('keeps the repaid balance of a financed asset through a second edit', () => {
    store({ tangible_assets: [asset] })
    const { editor, settle, cleanup } = editAssets()
    editor.items[0].value = 6000
    settle()
    expect(editor.items[0]).toMatchObject({ outstanding_balance: 750, remaining_term: 3 })
    editor.items[0].value = 7000
    settle()
    expect(appStore.profile.tangible_assets?.[0]).toMatchObject({
      value: 7000,
      outstanding_balance: 750,
      remaining_term: 3,
    })
    cleanup()
  })

  it('keeps the grown balance of an investment through a second edit', () => {
    const other: ProfileInvestment = { ...investment, id: 'j', name: 'Other' }
    store({ investments: [investment, other] })
    const { editor, settle, cleanup } = editInvestments()
    editor.items[1].balance = 2000
    settle()
    const grown = appStore.profile.investments?.[0].balance
    expect(grown).toBeGreaterThan(1100)
    expect(editor.items[0].balance).toBe(grown)
    editor.items[0].name = 'Renamed'
    settle()
    expect(appStore.profile.investments?.[0]).toMatchObject({ name: 'Renamed', balance: grown })
    cleanup()
  })

  describe('with an asset switched to fully owned and back', () => {
    function editCars() {
      let editor!: ListEditor<TangibleAssetUI>
      const cleanup = $effect.root(() => {
        editor = createListEditor<ProfileTangibleAsset, TangibleAssetUI>({
          load: () => appStore.profile.tangible_assets,
          toUI: (a) => ({
            ...a,
            outstanding_balance: a.outstanding_balance,
            installment_frequency: a.installment_frequency ?? 'monthly',
            annual_rate: a.annual_rate || undefined,
            installment_amount: a.installment_amount,
            remaining_term: a.remaining_term,
            remaining_term_unit: a.remaining_term_unit ?? 'years',
            value_over_time: 'appreciate',
            value_rate: undefined,
            property_tax: undefined,
            showAdvanced: false,
            editing: false,
            derivedFrom: 'term',
          }),
          makeBlank: () => {
            throw new Error('not used')
          },
          copyName: (name) => name,
          hasValue: () => true,
          toStored: toStoredTangibleAsset,
          persist: (tangible_assets, ui) => {
            const before = appStore.profile.toJSON()
            appStore.updateProfile({ tangible_assets }, loanAnchors(ui))
            settleLoansOfOwnedAssets(before, ui, new Date())
          },
          onChange: (listener) => appStore.onDataChange(listener),
        })
      })
      flushSync()
      const settle = () => {
        flushSync()
        vi.advanceTimersByTime(300)
        flushSync()
      }
      return { editor, settle, cleanup }
    }

    it('keeps the loan as it stands today, and its installment', () => {
      store({ tangible_assets: [{ ...asset, installment_amount: 200 }] })
      const { editor, settle, cleanup } = editCars()
      editor.items[0].status = 'fully_owned'
      settle()
      expect(appStore.profile.tangible_assets?.[0].outstanding_balance).toBeUndefined()
      editor.items[0].status = 'financed'
      settle()
      expect(appStore.profile.tangible_assets?.[0]).toMatchObject({
        outstanding_balance: 800,
        installment_amount: 200,
        remaining_term: 3,
      })
      cleanup()
    })

    it('keeps a balance typed just before the switch', () => {
      store({ tangible_assets: [asset] })
      const { editor, settle, cleanup } = editCars()
      editor.items[0].outstanding_balance = 900
      editor.items[0].status = 'fully_owned'
      settle()
      editor.items[0].status = 'financed'
      settle()
      expect(appStore.profile.tangible_assets?.[0]).toMatchObject({
        outstanding_balance: 900,
        installment_amount: 300,
        remaining_term: 3,
      })
      cleanup()
    })
  })

  describe('with edited loans', () => {
    type LoanUI = ProfileLiability & { editing: boolean; derivedFrom: 'amount' | 'term' }

    function editLoans() {
      let editor!: ListEditor<LoanUI>
      const cleanup = $effect.root(() => {
        editor = createListEditor<ProfileLiability, LoanUI>({
          load: () => appStore.profile.liabilities,
          toUI: (l) => ({ ...l, editing: false, derivedFrom: 'term' }),
          makeBlank: () => ({ ...liability, editing: true, derivedFrom: 'term' }),
          copyName: (name) => name,
          hasValue: () => true,
          toStored: ({ editing: _editing, derivedFrom: _derivedFrom, ...l }) => l,
          persist: (liabilities, ui) => appStore.updateProfile({ liabilities }, loanAnchors(ui)),
          onChange: (listener) => appStore.onDataChange(listener),
        })
      })
      flushSync()
      const change = (index: number, fields: Partial<LoanUI>) => {
        Object.assign(editor.items[index], fields)
        rederiveLoanPair(editor.items[index], editor.items[index].derivedFrom)
        flushSync()
        vi.advanceTimersByTime(300)
        flushSync()
      }
      return { editor, change, cleanup }
    }

    const two: ProfileLiability = {
      ...liability,
      outstanding_balance: 2000,
      installment_amount: 500,
    }

    it('stores and shows 600 a year for 3 years when 2,000 becomes 1,800', () => {
      store({ liabilities: [two] })
      const { editor, change, cleanup } = editLoans()
      change(0, { outstanding_balance: 1800 })
      const expected = { outstanding_balance: 1800, installment_amount: 600, remaining_term: 3 }
      expect(appStore.profile.liabilities?.[0]).toMatchObject(expected)
      expect(editor.items[0]).toMatchObject(expected)
      cleanup()
    })

    it('records the balances of today when only the term is typed', () => {
      store({ liabilities: [two] })
      const { change, cleanup } = editLoans()
      change(0, { remaining_term: 5 })
      expect(appStore.profile.liabilities?.[0]).toMatchObject({
        outstanding_balance: 1500,
        installment_amount: 300,
        remaining_term: 5,
      })
      expect(appStore.profile.snapshots?.at(-1)?.date).toBe('2026-02-01')
      cleanup()
    })

    it('keeps a term derived back to the stored number', () => {
      store({ liabilities: [two] })
      const { change, cleanup } = editLoans()
      // 1,500 at 375 a year takes 4 years, the term as stored.
      change(0, { installment_amount: 375, derivedFrom: 'amount' })
      expect(appStore.profile.liabilities?.[0]).toMatchObject({
        outstanding_balance: 1500,
        installment_amount: 375,
        remaining_term: 4,
      })
      cleanup()
    })

    it('keeps the installment of the other loans', () => {
      store({ liabilities: [two, { ...two, id: 'm', installment_amount: 450 }] })
      const { change, cleanup } = editLoans()
      change(0, { outstanding_balance: 1800 })
      expect(appStore.profile.liabilities?.[1]).toMatchObject({
        outstanding_balance: 1550,
        installment_amount: 450,
        remaining_term: 3,
      })
      cleanup()
    })
  })
})
