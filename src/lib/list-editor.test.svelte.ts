// @vitest-environment happy-dom
// The default node environment transforms modules in SSR mode, where the
// Svelte compiler replaces $effect.root with a no-op — a DOM environment
// switches this file to web transforms so the client runtime (real effects)
// is exercised.
import { flushSync } from 'svelte'
import { init } from 'svelte-i18n'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import type { ProfileLiability } from '$lib/schemas'
import { appStore } from '$lib/stores/app.svelte'

import { type ListEditor, createListEditor } from './list-editor.svelte'

vi.mock('$lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/analytics')>()),
  track: vi.fn(),
}))

// The schema's conditional-requirement messages are translations.
init({ fallbackLocale: 'en', initialLocale: 'en' })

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
  // What a save hands over is what the store holds afterwards, unless the
  // write is rejected.
  let stored = options?.initial ?? []
  const persist = options?.persist ?? ((items: StoredThing[]) => persisted.push(items))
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
        persist(items)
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
    // Collapsing the untouched card is an edit that triggers autosave.
    editor.items[0].editing = false
    flushSync()
    vi.advanceTimersByTime(300)
    expect(persisted).toEqual([[]])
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
function setupShared(
  initial: StoredThing[],
  options?: {
    /** What the store keeps of a save, when that is not exactly what it was handed. */
    storeAs?: (items: StoredThing[]) => StoredThing[]
  },
) {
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
        stored = options?.storeAs?.(items) ?? items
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

  describe('when the store keeps something other than what was saved', () => {
    /**
     * Like appStore carrying the balances an edit left alone forward to today:
     * the first save moves the second item's value, later ones keep it.
     */
    function carryingStore() {
      let carried = false
      return (items: StoredThing[]): StoredThing[] => {
        if (carried) return items
        carried = true
        return items.map((item) => (item.id === 'b' ? { ...item, value: 25 } : item))
      }
    }

    it('shows what the store kept, and saves nothing more for it', () => {
      const { editor, persisted, cleanup } = setupShared([one, two], { storeAs: carryingStore() })
      editor.items[0].value = 12
      flushSync()
      vi.advanceTimersByTime(300)
      flushSync()
      expect(editor.items.map((i) => [i.id, i.value])).toEqual([
        ['a', 12],
        ['b', 25],
      ])
      vi.advanceTimersByTime(300)
      editor.flushSave()
      expect(persisted).toHaveLength(1)
      cleanup()
    })

    it('does not put the old value back with its next save', () => {
      const { editor, persisted, cleanup } = setupShared([one, two], { storeAs: carryingStore() })
      editor.items[0].value = 12
      flushSync()
      vi.advanceTimersByTime(300)
      flushSync()
      editor.items[0].name = 'Renamed'
      flushSync()
      vi.advanceTimersByTime(300)
      expect(persisted.at(-1)).toEqual([
        { id: 'a', name: 'Renamed', value: 12 },
        { id: 'b', name: 'Second', value: 25 },
      ])
      cleanup()
    })

    it('carries a field no card renders through its next save', () => {
      const { editor, persisted, cleanup } = setupShared([one], {
        storeAs: (items) => items.map((item) => ({ ...item, note: 'added by the store' })),
      })
      editor.items[0].value = 12
      flushSync()
      vi.advanceTimersByTime(300)
      flushSync()
      editor.items[0].value = 13
      flushSync()
      vi.advanceTimersByTime(300)
      expect(persisted.at(-1)).toEqual([
        { id: 'a', name: 'Existing', value: 13, note: 'added by the store' },
      ])
      cleanup()
    })

    it('leaves the rest of the form as the user has it', () => {
      const { editor, cleanup } = setupShared([one, two], { storeAs: carryingStore() })
      // An open card, and a draft that is not stored yet.
      editor.add()
      editor.items[2].name = ''
      editor.items[1].editing = true
      editor.items[0].value = 12
      flushSync()
      vi.advanceTimersByTime(300)
      flushSync()
      expect(editor.items).toEqual([
        { id: 'a', name: 'Existing', value: 12, editing: false },
        { id: 'b', name: 'Second', value: 25, editing: true },
        { id: 'new-3', name: '', value: undefined, editing: true },
      ])
      cleanup()
    })
  })
})

describe('createListEditor over appStore', () => {
  type LiabilityUI = ProfileLiability & { editing: boolean }

  const loan = (id: string, balance: number): ProfileLiability => ({
    id,
    name: id,
    outstanding_balance: balance,
    installment_frequency: 'monthly',
    annual_rate: 0,
    installment_amount: balance / 100,
    remaining_term: 100,
    remaining_term_unit: 'months',
    interest_type: 'simple',
  })

  beforeEach(() => {
    vi.setSystemTime(new Date(2026, 11, 18, 12, 0, 0))
    appStore.clear()
  })

  afterEach(() => {
    appStore.clear()
  })

  it('does not write a balance back over the one its earlier save carried forward', () => {
    const loans = [loan('a', 200_000), loan('b', 100_000)]
    appStore.importBackup(
      JSON.stringify({
        profile: {
          name: 'Jane Doe',
          email: '',
          liabilities: loans,
          // Recorded three months ago: two installments have fallen due since.
          snapshots: [
            {
              date: '2026-09-18',
              cash_amount: 0,
              investments: [],
              tangible_assets: [],
              liabilities: loans.map((l) => ({
                id: l.id,
                outstanding_balance: l.outstanding_balance,
                remaining_term: l.remaining_term,
                remaining_term_unit: l.remaining_term_unit,
              })),
              incomes: [],
              expenses: [],
            },
          ],
        },
        portfolios: [],
      }),
    )

    let editor!: ListEditor<LiabilityUI>
    const cleanup = $effect.root(() => {
      editor = createListEditor<ProfileLiability, LiabilityUI>({
        load: () => appStore.profile.liabilities ?? [],
        toUI: (l) => ({ ...l, editing: false }),
        makeBlank: (index) => ({ ...loan(`new-${index}`, 0), editing: true }),
        copyName: (name) => `${name} copy`,
        hasValue: (l) => l.outstanding_balance > 0,
        toStored: ({ editing: _editing, ...l }) => l,
        onChange: (listener) => appStore.onDataChange(listener),
        persist: (liabilities) => appStore.updateProfile({ liabilities }),
      })
    })
    flushSync()
    const stored = () =>
      (appStore.profile.liabilities ?? []).map((l) => [
        l.name,
        l.outstanding_balance,
        l.remaining_term,
      ])

    // Stating one balance records today's figures, so the other loan is
    // carried to today: two installments off the balance and off the term.
    editor.items[0].outstanding_balance = 190_000
    flushSync()
    vi.advanceTimersByTime(300)
    flushSync()
    expect(stored()).toEqual([
      ['a', 190_000, 98],
      ['b', 98_000, 98],
    ])

    editor.items[0].name = 'renamed'
    flushSync()
    vi.advanceTimersByTime(300)
    expect(stored()).toEqual([
      ['renamed', 190_000, 98],
      ['b', 98_000, 98],
    ])
    cleanup()
  })
})
