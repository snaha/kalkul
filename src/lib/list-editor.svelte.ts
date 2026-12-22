import { z } from 'zod'

export interface ListEditorItem {
  id: string
  name: string
  editing: boolean
}

export interface ListEditorConfig<TStored extends { id: string }, TUI extends ListEditorItem> {
  /** Current stored items (the profile is loaded before render, see +layout.ts). */
  load: () => TStored[] | undefined
  /** Map one stored item into its editable UI shape. */
  toUI: (stored: TStored) => TUI
  /** Fresh UI item for the Add button; `index` is 1-based for default names. */
  makeBlank: (index: number) => TUI
  /** Localized copy name for duplicated items. */
  copyName: (name: string) => string
  /** Whether the item carries a meaningful value (gates persistence of the seeded blank). */
  hasValue: (item: TUI) => boolean
  /**
   * Whether the item is far enough along to be stored at all (default: yes).
   * An incomplete item stays in the list but out of every persist, so the
   * schema never sees it. Filter here rather than inside `persist`: Zod issue
   * paths index the array `persist` receives, and `errors` maps them back
   * onto that same array.
   */
  isComplete?: (item: TUI) => boolean
  /**
   * Map one UI item back to its stored shape. `stored` is the item as it was
   * loaded (or the source item for a duplicate), so an editor can spread it
   * and only override the fields its card actually renders — otherwise every
   * save would wipe the fields that live in the plan dialogs.
   */
  toStored: (item: TUI, stored: TStored | undefined) => TStored
  /**
   * Persist the mapped items — usually a single appStore.updateProfile call.
   * `ui` holds the same items in their UI shape.
   */
  persist: (items: TStored[], ui: TUI[]) => void
  /**
   * Whether an empty list opens with one blank card (default true). Off for
   * lists most people have nothing to put in, so the page doesn't imply one.
   */
  seedBlank?: boolean
  /**
   * Subscribes to changes of the stored data; returns the unsubscribe —
   * usually `appStore.onDataChange`. The editor reloads its list on every
   * change it did not save itself (another tab, an MCP tool, a dialog), so
   * its next save does not write its old copy back over that change. An edit
   * still waiting to be saved wins instead: the editor keeps it and saves it.
   */
  onChange: (listener: () => void) => () => void
}

export interface ListEditor<TUI extends ListEditorItem> {
  readonly items: TUI[]
  /** Localized validation messages per item id from the last failed save. */
  readonly errors: Record<string, string[]>
  add(): void
  duplicate(item: TUI): void
  remove(item: TUI): void
  /** Cancel the pending debounce and save now. Call from onDestroy. */
  flushSave(): void
}

/**
 * Shared state + persistence scaffolding for the five profile list editors
 * (investments, tangible assets, liabilities, incomes, expenses). Owns the
 * item list, add/duplicate/remove, and the debounced autosave, so the fix for
 * any of those lives in one place. The category-specific parts — UI shape,
 * stored mapping, blank defaults, markup — stay in the editor components.
 *
 * Must be called during component initialization (it registers an autosave
 * `$effect`); pair it with `onDestroy(editor.flushSave)` in the component so
 * pending edits are saved on navigation.
 */
export function createListEditor<TStored extends { id: string }, TUI extends ListEditorItem>(
  config: ListEditorConfig<TStored, TUI>,
): ListEditor<TUI> {
  const stored = config.load() ?? []
  // An empty list opens with one expanded card so the user can start typing
  // without pressing "Add" first. It stays out of the profile until it has a
  // value — see the `placeholderId` check in save().
  const initial =
    stored.length > 0 || config.seedBlank === false
      ? stored.map(config.toUI)
      : [config.makeBlank(1)]
  // Stored shape by id, so toStored can carry through the fields no card
  // renders (a transfer's schedule, a financed asset's interest type).
  // A plain record rather than a Map: nothing reads it reactively.
  const originals: Record<string, TStored> = Object.fromEntries(
    stored.map((item) => [item.id, item]),
  )
  const placeholderId = stored.length > 0 || initial.length === 0 ? undefined : initial[0].id
  // The seeded card only stays out of the profile while it is untouched:
  // naming it is enough to make it worth keeping across a remount.
  const placeholderName = placeholderId === undefined ? undefined : initial[0].name
  const items = $state<TUI[]>(initial)
  /** Ids in storage as of the last load or save; anything else is a draft. */
  let storedIds = stored.map((item) => item.id)
  let counter = $state(initial.length)
  let errors = $state<Record<string, string[]>>({})

  /** The items that belong in storage: named or valued, and complete. */
  function storable(): TUI[] {
    return items.filter(
      (item) =>
        (item.id !== placeholderId || config.hasValue(item) || item.name !== placeholderName) &&
        (item.name.trim().length > 0 || config.hasValue(item)) &&
        (config.isComplete?.(item) ?? true),
    )
  }

  const toStored = (item: TUI): TStored => config.toStored(item, originals[item.id])

  /** The list as a save would store it, serialized. UI-only fields are not in it. */
  const serialize = (): string => JSON.stringify(storable().map(toStored))

  /** `serialize()` as of the last load, save or edit seen by the autosave effect. */
  let serialized = serialize()

  /**
   * Takes over what the store changed in the `sent` items while saving them,
   * such as balances carried forward to today. Every other field keeps its
   * value, and drafts stay as they are.
   */
  function takeStored(sent: TStored[]): void {
    const stored = config.load() ?? []
    storedIds = stored.map((item) => item.id)
    for (const next of stored) {
      originals[next.id] = next
      const item = items.find((candidate) => candidate.id === next.id)
      const before = sent.find((candidate) => candidate.id === next.id)
      if (!item || !before) continue
      const ui = config.toUI(next)
      for (const key of Object.keys(ui) as (keyof TStored & keyof TUI)[]) {
        if (next[key] !== before[key]) item[key] = ui[key]
      }
    }
    serialized = serialize()
  }

  /** Returns whether the write actually landed, so callers can retry later. */
  function save(): boolean {
    const persisted = storable()
    const sent = persisted.map(toStored)
    try {
      saving = true
      config.persist(sent, persisted)
      takeStored(sent)
      errors = {}
      return true
    } catch (e) {
      if (e instanceof z.ZodError) {
        // The write was rejected as a whole and nothing was persisted. Show
        // the localized schema messages next to the items that caused them:
        // issue paths look like ['incomes', <index into persisted>, <field>].
        const next: Record<string, string[]> = {}
        for (const issue of e.issues) {
          const index = issue.path[1]
          const item = typeof index === 'number' ? persisted[index] : undefined
          if (!item) continue
          const messages = (next[item.id] ??= [])
          if (!messages.includes(issue.message)) messages.push(issue.message)
        }
        errors = next
      } else {
        console.error('Failed to save editor changes', e)
      }
      return false
    } finally {
      saving = false
    }
  }

  /** The editor's own save is running: the change it causes is not news. */
  let saving = false

  /**
   * Takes the list as stored now. Drafts that were never stored (the seeded
   * blank, an item without a name or value yet) stay at the end; which cards
   * are open stays as it was.
   */
  function reload(): void {
    const next = config.load() ?? []
    const open = items.filter((item) => item.editing).map((item) => item.id)
    const drafts = items.filter((item) => !storedIds.includes(item.id))
    for (const id of Object.keys(originals)) delete originals[id]
    for (const item of next) originals[item.id] = item
    storedIds = next.map((item) => item.id)
    errors = {}
    items.splice(
      0,
      items.length,
      ...next.map((item) => ({ ...config.toUI(item), editing: open.includes(item.id) })),
      ...drafts,
    )
    serialized = serialize()
  }

  // Auto-save on any edit that changes what is stored, debounced so rapid
  // typing does one schema-parse + localStorage write instead of one per
  // keystroke.
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  // Set when an edit schedules a save, cleared once that save runs. Without it
  // `onDestroy(editor.flushSave)` would persist on a page the user only
  // viewed, rewriting the profile and bumping "last updated" with no actual
  // change.
  let pendingSave = false
  function flushSave(): void {
    if (saveTimer !== undefined) {
      clearTimeout(saveTimer)
      saveTimer = undefined
    }
    if (!pendingSave) return
    // Stay pending when the write was rejected, so the onDestroy flush still
    // gets a chance to persist edits that a transient failure held back.
    if (save()) pendingSave = false
  }
  $effect(() => {
    const current = serialize() // tracks every stored field
    if (current === serialized) return
    serialized = current
    if (saveTimer !== undefined) clearTimeout(saveTimer)
    pendingSave = true
    saveTimer = setTimeout(flushSave, 300)
  })

  $effect(() =>
    config.onChange(() => {
      if (saving || pendingSave) return
      reload()
    }),
  )

  return {
    get items() {
      return items
    },
    get errors() {
      return errors
    },
    add() {
      counter++
      for (const item of items) item.editing = false
      items.push(config.makeBlank(counter))
    },
    duplicate(item: TUI) {
      // Guard like remove() does: a stale item reference would otherwise make
      // splice(-1 + 1, ...) insert the copy at the head of the list.
      const idx = items.indexOf(item)
      if (idx === -1) return
      counter++
      const id = crypto.randomUUID()
      // Carry the source's stored shape too, so the copy keeps the fields the
      // card does not render instead of falling back to the blank defaults.
      const source = originals[item.id]
      if (source !== undefined) originals[id] = { ...source, id }
      items.splice(idx + 1, 0, {
        ...item,
        id,
        name: config.copyName(item.name),
        editing: true,
      })
    },
    remove(item: TUI) {
      const idx = items.indexOf(item)
      if (idx !== -1) items.splice(idx, 1)
    },
    flushSave,
  }
}
