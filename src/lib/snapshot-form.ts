import { getCurrentProfile } from '$lib/current-values'
import type { Frequency, Profile, RemainingTermUnit, Snapshot } from '$lib/schemas'
import {
  byId,
  captureSnapshot,
  countedCashFlows,
  profileAtSnapshot,
  recordsDebt,
  resolveSnapshots,
  withMissingEntries,
  withSavedSnapshot,
} from '$lib/snapshots'
import { parseDateOnly } from '$lib/utils'

/** The six groups the snapshot dialog is laid out in, in the design's order. */
export type SnapshotSectionId =
  'cash' | 'investments' | 'tangible_assets' | 'liabilities' | 'incomes' | 'expenses'

/** What a field holds, which decides its label wording and its sign. */
export type SnapshotFieldKind = 'cash' | 'balance' | 'value' | 'debt' | 'amount'

export interface SnapshotField {
  /** Unique across the dialog; also the key edits are stored under. */
  key: string
  /** Id of the profile item this field records a figure for. */
  itemId: string
  /** The item's name. Empty for cash, which the section heading names. */
  label: string
  kind: SnapshotFieldKind
  /**
   * Carried through untouched for a cash flow. The dialog edits amounts only —
   * the design draws no frequency control — but a snapshot records both, so the
   * frequency has to survive the round trip.
   */
  frequency?: Frequency
  repeatEvery?: number
  /**
   * Carried through untouched for a debt, the same way: the design draws no
   * term control, but a snapshot records the term beside the balance, and
   * restoring the one without the other would restart the loan's clock.
   */
  remaining_term?: number
  remaining_term_unit?: RemainingTermUnit
  /** Figure the field opens with, and what it falls back to when cleared. */
  value: number
  /** The snapshot records this figure as unknown; it stays so unless edited. */
  unknown?: boolean
}

export interface SnapshotSection {
  id: SnapshotSectionId
  fields: SnapshotField[]
  /**
   * Set when a save records every field of the section, typed or not: the
   * cash flows of a row saved as the newest, whose fields hold the profile's
   * figures and are written onto it.
   */
  recordsEveryField?: boolean
}

type DebtTerm = Pick<SnapshotField, 'remaining_term' | 'remaining_term_unit'>

/**
 * The term a debt field carries: the one recorded beside the debt, which may be
 * none, or the loan's own where `entry` records nothing owed.
 */
function debtTerm(
  entry: (DebtTerm & { outstanding_balance?: number }) | undefined,
  loan: DebtTerm,
): DebtTerm {
  const { remaining_term, remaining_term_unit } = entry?.outstanding_balance ? entry : loan
  return { remaining_term, remaining_term_unit }
}

/**
 * The dialog's fields for editing `source` on `date`, one per figure the
 * snapshot can record.
 *
 * The *profile* decides which items appear — those are the ones the user can
 * name and reason about — while `source` supplies the figures. Only what the
 * profile holds on `date` is offered: every field is written back into the
 * snapshot, and the newest snapshot is overlaid onto the profile, so a field
 * for a position that only starts in 2030 would let an untouched Confirm zero
 * it. Nor is anything a snapshot never records: an item a plan owns, or a
 * one-time cash flow (`countedCashFlows`). An entry recorded for an item the
 * profile has since deleted gets no field, and `snapshotFromFields` carries it
 * through untouched rather than dropping it.
 *
 * A figure `source` never recorded opens at the app's estimate for `date`
 * (`seedSnapshotOn`) rather than at zero. For a snapshot moved past the newest
 * one — a Duplicate, or a re-dated row — that is the item carried forward from
 * the profile: the copy becomes the baseline, and a zero would wipe a holding
 * opened since on an untouched Confirm. On an older snapshot's own date the
 * estimate is that snapshot itself, so an item it never recorded still opens
 * at zero — it did not exist yet as far as the history knows.
 *
 * Cash flows make one exception. A snapshot saved as the newest states the
 * flows running now and writes them onto the profile, so on a date that makes
 * it the newest each flow opens at the profile's figure and the section is
 * marked `recordsEveryField`. `originalDate` is the date of the row being
 * edited, which vacates that date when it moves.
 *
 * `estimateOn` is the date the unrecorded figures are estimated for, when it
 * is not `date`: see `editEstimateDate`.
 *
 * A figure `source` records as unknown opens at the value History calculates
 * for it once `source` is saved on `date`, off `originalDate`.
 */
export function buildSnapshotSections(
  profile: Profile,
  source: Snapshot,
  date: string,
  originalDate?: string,
  estimateOn = date,
): SnapshotSection[] {
  const estimate = seedSnapshotOn(profile, estimateOn)
  const savedAsNewest = (profile.snapshots ?? []).every(
    (snapshot) => snapshot.date === originalDate || snapshot.date < date,
  )

  /** An item's entry in `source`, or in the estimate when `source` has none. */
  const lookup = <T extends { id: string }>(
    recorded: T[] | undefined,
    estimated: T[] | undefined,
  ) => {
    const inSource = byId(recorded)
    const inEstimate = byId(estimated)
    return (id: string) => inSource.get(id) ?? inEstimate.get(id)
  }
  const calculated = resolveSnapshots(
    withSavedSnapshot(profile, { ...source, date }, originalDate),
  ).find((snapshot) => snapshot.date === date)
  const sourceInvestments = byId(source.investments)
  const investmentEntry = lookup(source.investments, estimate.investments)
  const calculatedEntry = lookup(calculated?.investments, estimate.investments)
  const sourceAssets = byId(source.tangible_assets)
  const assetEntry = lookup(source.tangible_assets, estimate.tangible_assets)
  const calculatedAsset = lookup(calculated?.tangible_assets, estimate.tangible_assets)
  const liabilityEntry = lookup(source.liabilities, estimate.liabilities)

  // Incomes and expenses are the same shape and the same rules; one section
  // builder covers both.
  const cashFlowSection = (id: 'incomes' | 'expenses'): SnapshotSection => {
    const entryOf = lookup(source[id], estimate[id])
    return {
      id,
      recordsEveryField: savedAsNewest,
      fields: countedCashFlows(profile[id]).map((flow) => {
        const entry = savedAsNewest ? flow : entryOf(flow.id)
        return {
          key: `${id}:${flow.id}`,
          itemId: flow.id,
          label: flow.name,
          kind: 'amount' as const,
          frequency: entry?.frequency ?? flow.frequency,
          repeatEvery: entry ? entry.repeat_every : flow.repeat_every,
          value: entry?.amount ?? 0,
        }
      }),
    }
  }

  const tangibleFields = (profile.tangible_assets ?? []).flatMap((asset): SnapshotField[] => {
    const entry = assetEntry(asset.id)
    const recorded = sourceAssets.get(asset.id)
    const value: SnapshotField = {
      key: `tangible_assets:${asset.id}`,
      itemId: asset.id,
      label: asset.name,
      kind: 'value',
      value: entry?.value ?? calculatedAsset(asset.id)?.value ?? 0,
      unknown: recorded !== undefined && recorded.value === undefined,
    }
    // A snapshot that recorded debt keeps its field even once the asset is paid
    // off, so the figure stays the user's to correct instead of disappearing on
    // the next confirm.
    const financed = asset.status === 'financed' || (entry !== undefined && recordsDebt(entry))
    if (!financed) return [value]
    return [
      value,
      {
        key: `tangible_assets:${asset.id}:debt`,
        itemId: asset.id,
        label: asset.name,
        kind: 'debt',
        ...debtTerm(entry, asset),
        value: entry?.outstanding_balance ?? 0,
      },
    ]
  })

  return [
    {
      id: 'cash',
      fields: [
        {
          key: 'cash',
          itemId: 'cash',
          label: '',
          kind: 'cash',
          value: source.cash_amount ?? calculated?.cash_amount ?? estimate.cash_amount ?? 0,
          unknown: source.cash_amount === undefined,
        },
      ],
    },
    {
      id: 'investments',
      fields: (profile.investments ?? []).map((investment) => {
        const recorded = sourceInvestments.get(investment.id)
        return {
          key: `investments:${investment.id}`,
          itemId: investment.id,
          label: investment.name,
          kind: 'balance',
          value:
            investmentEntry(investment.id)?.balance ?? calculatedEntry(investment.id)?.balance ?? 0,
          unknown: recorded !== undefined && recorded.balance === undefined,
        }
      }),
    },
    { id: 'tangible_assets', fields: tangibleFields },
    {
      id: 'liabilities',
      fields: (profile.liabilities ?? []).map((liability) => {
        const entry = liabilityEntry(liability.id)
        return {
          key: `liabilities:${liability.id}`,
          itemId: liability.id,
          label: liability.name,
          kind: 'debt',
          ...debtTerm(entry, liability),
          value: entry?.outstanding_balance ?? 0,
        }
      }),
    },
    cashFlowSection('incomes'),
    cashFlowSection('expenses'),
  ]
}

/** How often a cash-flow field repeats: its frequency and the count of periods. */
export type FieldFrequency = Required<Pick<SnapshotField, 'frequency'>> &
  Pick<SnapshotField, 'repeatEvery'>

/** How often `field` repeats, when it is a cash flow. */
export function frequencyOf(field: SnapshotField): FieldFrequency | undefined {
  return field.frequency && { frequency: field.frequency, repeatEvery: field.repeatEvery }
}

/**
 * `sections` with each typed cash flow at the frequency it was typed under.
 *
 * How often a cash-flow field repeats follows the date: the profile's
 * frequency and count of periods on a row saved as the newest, the recorded
 * ones on any other. A typed amount survives a re-date, and it was typed as
 * so much a month, every 2 months or a year, so `typed` holds what each typed
 * field showed (`frequencyOf`), keyed by field key, and the field keeps it.
 * Otherwise 3,100 typed a month would be saved as 3,100 a year.
 */
export function withTypedFrequencies(
  sections: SnapshotSection[],
  typed: Record<string, FieldFrequency | undefined>,
): SnapshotSection[] {
  return sections.map((section) => ({
    ...section,
    fields: section.fields.map((field) => {
      const pinned = field.frequency && typed[field.key]
      return pinned
        ? { ...field, frequency: pinned.frequency, repeatEvery: pinned.repeatEvery }
        : field
    }),
  }))
}

/**
 * The snapshot the dialog would save: `base` with every field's figure written
 * back under `date`.
 *
 * `edits` holds only what the user typed, keyed by field key. A key that is
 * missing or cleared falls back to the field's seeded value — an empty box
 * means "I have not said", the same convention Quick update uses. Recording a
 * balance of zero therefore takes a typed `0`; clearing the box does not do it.
 * An unknown cash, investment or asset value figure stays unknown unless the
 * user typed one.
 */
export function snapshotFromFields(
  base: Snapshot,
  sections: SnapshotSection[],
  edits: Record<string, number | undefined>,
  date: string,
): Snapshot {
  const fieldsOf = (id: SnapshotSectionId) =>
    sections.find((section) => section.id === id)?.fields ?? []
  const valueOf = (field: SnapshotField) => edits[field.key] ?? field.value
  const figureOf = (field: SnapshotField) => (field.unknown ? edits[field.key] : valueOf(field))

  // The dialog edits no loan terms — the design draws none — so each debt is
  // written back with the term its field carried (`debtTerm`). Dropping it would restart the loan's clock
  // the next time the profile is re-baselined onto this snapshot.
  const tangibleFields = fieldsOf('tangible_assets')
  const tangible = tangibleFields
    .filter((field) => field.kind === 'value')
    .map((field) => {
      const debt = tangibleFields.find(
        (other) => other.itemId === field.itemId && other.kind === 'debt',
      )
      const value = figureOf(field)
      return {
        id: field.itemId,
        ...(value === undefined ? {} : { value }),
        outstanding_balance: debt ? valueOf(debt) : undefined,
        remaining_term: debt?.remaining_term,
        remaining_term_unit: debt?.remaining_term_unit,
      }
    })

  // A list `base` never recorded stays unrecorded while its section says
  // nothing: every field untyped and open at zero.
  const cashFlows = (id: 'incomes' | 'expenses') => {
    const fields = fieldsOf(id)
    const silent = fields.every((field) => edits[field.key] === undefined && field.value === 0)
    if (base[id] === undefined && silent) return undefined
    return withMissingEntries(
      fields.map((field) => ({
        id: field.itemId,
        amount: valueOf(field),
        // Every cash-flow field carries one; the fallback only satisfies the type.
        frequency: field.frequency ?? 'monthly',
        repeat_every: field.repeatEvery,
      })),
      base[id],
    )
  }

  const cashField = fieldsOf('cash')[0]

  // Entries the dialog wrote, followed by the ones from `base` it never covered.
  return {
    date,
    cash_amount: cashField ? figureOf(cashField) : base.cash_amount,
    investments: withMissingEntries(
      fieldsOf('investments').map((field) => {
        const balance = figureOf(field)
        return balance === undefined ? { id: field.itemId } : { id: field.itemId, balance }
      }),
      base.investments,
    ),
    tangible_assets: withMissingEntries(tangible, base.tangible_assets),
    liabilities: withMissingEntries(
      fieldsOf('liabilities').map((field) => ({
        id: field.itemId,
        outstanding_balance: valueOf(field),
        remaining_term: field.remaining_term,
        remaining_term_unit: field.remaining_term_unit,
      })),
      base.liabilities,
    ),
    incomes: cashFlows('incomes'),
    expenses: cashFlows('expenses'),
  }
}

/**
 * The figures a fresh snapshot opens at for `date`: the app's own estimate of
 * how the finances stood that day, so the user corrects a plausible starting
 * point instead of retyping everything.
 *
 * The newest snapshot on or before the date is carried forward to it, by the
 * same model the dashboard carries the latest one to today. An item that
 * snapshot never recorded is left out, so it opens at zero — it did not exist
 * yet. A date before the first snapshot opens at that snapshot's figures, there
 * being nothing earlier to wind back from; a profile with no history opens at
 * its own.
 *
 * On or after the newest snapshot the profile itself is the baseline: it holds
 * that snapshot's balances by construction, and — unlike the snapshot — the
 * cash flows running now, which may have changed since without recording
 * anything. That is exactly what the dashboard projects from, so the seed
 * agrees with the figures the user sees there.
 */
export function seedSnapshotOn(profile: Profile, date: string): Snapshot {
  const snapshots = resolveSnapshots(profile)
  const latest = snapshots.at(-1)
  if (!latest || date >= latest.date) {
    return captureSnapshot(getCurrentProfile(profile, parseDateOnly(date)), date)
  }
  const base = snapshots.findLast((snapshot) => snapshot.date <= date) ?? snapshots[0]
  const asOfBase: Profile = { ...profileAtSnapshot(profile, base), snapshots: [base] }
  return captureSnapshot(getCurrentProfile(asOfBase, parseDateOnly(date)), date)
}

/**
 * The date the dialog opens with. A seeded date that already has a snapshot —
 * today, when the user confirmed one earlier today — opens the field blank and
 * asks for a date, rather than opening on an error the user did nothing to
 * cause. A snapshot being edited keeps its own date, taken or not.
 */
export function openingDate(seeded: string, takenDates: string[], originalDate?: string): string {
  if (seeded === originalDate) return seeded
  return takenDates.includes(seeded) ? '' : seeded
}

/**
 * The date an edited snapshot's unrecorded figures are estimated for while it
 * is being re-dated to `date`. An edit saves only what was typed, so a field
 * has to open at what the saved snapshot will hold. Moved to another past
 * date, an item the snapshot never recorded stays unrecorded, so it reads as
 * on the snapshot's own date, at zero. Moved onto or past the newest date, it
 * becomes the baseline and the store fills its holdings in from the profile,
 * so the estimate for the new date is what it will read.
 */
export function editEstimateDate(
  sourceDate: string,
  date: string,
  takenDates: string[],
  originalDate?: string,
): string {
  const laterExists = takenDates.some((taken) => taken !== originalDate && taken > date)
  return laterExists ? sourceDate : date
}

/**
 * `snapshot` with only what the user typed written into it: the History
 * chart's edit dialog changes the figures it is told to and nothing else.
 *
 * Unlike `snapshotFromFields`, a field left alone is not written back, so an
 * item the snapshot never recorded stays unrecorded rather than taking the
 * field's seeded figure. An item's fields travel together: editing a financed
 * asset's value writes its debt beside it, as the snapshot recorded it, since
 * the two are one entry. A debt the snapshot never recorded is written only
 * when the user typed one: an asset recorded as owned outright stays so when
 * its value is edited, whatever the profile says of it today. Entries keep
 * their place; a newly recorded one is appended. As in `snapshotFromFields`,
 * a cleared field is not an edit.
 *
 * A section marked `recordsEveryField` is the exception: the cash flows of a
 * row saved as the newest are written whether typed or not. The store writes
 * that row's flows onto the profile, so left as recorded they would put a
 * figure the dialog never showed over the one it did.
 */
export function snapshotWithEdits(
  snapshot: Snapshot,
  sections: SnapshotSection[],
  edits: Record<string, number | undefined>,
): Snapshot {
  const itemKey = (section: SnapshotSection, field: SnapshotField) =>
    `${section.id}:${field.itemId}`
  const editedItems = new Set(
    sections.flatMap((section) =>
      section.fields
        .filter((field) => section.recordsEveryField || edits[field.key] !== undefined)
        .map((field) => itemKey(section, field)),
    ),
  )
  if (editedItems.size === 0) return snapshot

  const recordedDebtIds = new Set(
    (snapshot.tangible_assets ?? [])
      .filter((asset) => asset.outstanding_balance !== undefined)
      .map((asset) => asset.id),
  )
  const unrecordedDebt = (section: SnapshotSection, field: SnapshotField) =>
    section.id === 'tangible_assets' &&
    field.kind === 'debt' &&
    edits[field.key] === undefined &&
    !recordedDebtIds.has(field.itemId)
  const touched = sections.map((section) => ({
    ...section,
    fields: section.fields.filter(
      (field) => editedItems.has(itemKey(section, field)) && !unrecordedDebt(section, field),
    ),
  }))
  const patch = snapshotFromFields({ date: snapshot.date }, touched, edits, snapshot.date)

  const merge = <T extends { id: string }>(recorded: T[] | undefined, written: T[] | undefined) => {
    if (!written?.length) return recorded
    const writtenById = byId(written)
    const recordedIds = new Set((recorded ?? []).map((entry) => entry.id))
    return [
      ...(recorded ?? []).map((entry) => writtenById.get(entry.id) ?? entry),
      ...written.filter((entry) => !recordedIds.has(entry.id)),
    ]
  }

  return {
    ...snapshot,
    cash_amount: patch.cash_amount ?? snapshot.cash_amount,
    investments: merge(snapshot.investments, patch.investments),
    tangible_assets: merge(snapshot.tangible_assets, patch.tangible_assets),
    liabilities: merge(snapshot.liabilities, patch.liabilities),
    incomes: merge(snapshot.incomes, patch.incomes),
    expenses: merge(snapshot.expenses, patch.expenses),
  }
}
