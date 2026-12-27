import { changedFields } from '$lib/changed-fields'
import type { PlanListKey, Portfolio } from '$lib/schemas'
import type { PortfolioStore } from '$lib/stores/portfolio.svelte'

/**
 * The only way a plan dialog or MCP tool changes a plan's items. A plan holds
 * its own copy of everything it projects (`portfolioSchema`), so every write
 * here goes to `plan.update`; financial data is never touched.
 */

export type PlanListItem<K extends PlanListKey> = Portfolio[K][number]

function list<K extends PlanListKey>(plan: Portfolio, key: K): PlanListItem<K>[] {
  return plan[key] as PlanListItem<K>[]
}

/**
 * The item was copied from financial data when the plan was created, as
 * opposed to added in the plan: its id is in the plan's `base`. The plan
 * dialogs show such an item as a local override of what the user has.
 */
export function isImportedPlanItem(
  plan: Portfolio,
  key: PlanListKey,
  id: string | undefined,
): boolean {
  return plan.base[key].some((it) => it.id === id)
}

/** Save an item edited or created inside a plan: replaced in place by id, else appended. */
export function upsertPlanItem<K extends PlanListKey>(
  key: K,
  item: PlanListItem<K>,
  plan: PortfolioStore,
): void {
  const own = list(plan, key)
  const idx = own.findIndex((it) => it.id === item.id)
  const next = idx === -1 ? [...own, item] : own.map((it, i) => (i === idx ? item : it))
  // Computed keys widen to an index signature, so the update is asserted back.
  plan.update({ [key]: next } as Partial<Omit<Portfolio, 'id'>>)
}

/** The plan no longer has the item. */
export function removePlanItem(key: PlanListKey, id: string, plan: PortfolioStore): void {
  const next = list(plan, key).filter((it) => it.id !== id)
  plan.update({ [key]: next } as Partial<Omit<Portfolio, 'id'>>)
}

/** A timing and the fields that place it: `start` with `start_year`, `start_month`, `start_age`. */
const timing = (name: string): string[] => [name, `${name}_year`, `${name}_month`, `${name}_age`]

/**
 * Fields a dialog works out together, so one is only right beside the others
 * it was saved with. A name an item's type lacks is simply absent on it.
 */
const FIELD_GROUPS: readonly (readonly string[])[] = [
  // A loan's terms, on a liability or a financed tangible asset: the dialog
  // re-derives the installment or the term from the rest, and an asset's
  // balance owed from its price less the down payment.
  [
    'status',
    'value',
    'down_payment',
    'outstanding_balance',
    'annual_rate',
    'installment_frequency',
    'interest_type',
    'compounding_frequency',
    'remaining_term',
    'remaining_term_unit',
    'installment_amount',
  ],
  timing('start'),
  timing('end'),
  timing('exit'),
  timing('purchase'),
  timing('sale'),
  timing('pay_off'),
  ['taken_out_year', 'taken_out_month'],
  ['transaction_year', 'transaction_month'],
  ['entry_fee', 'entry_fee_type'],
  ['exit_fee', 'exit_fee_type'],
]

/**
 * Save an item a plan dialog edited. `opened` is the item as stored when the
 * dialog opened (undefined for a new item). Only the fields where `edited`
 * differs from it are applied onto the item as stored now, so a change made
 * meanwhile elsewhere (another tab, an MCP tool) to a field the dialog left
 * alone is kept. Fields that belong together (`FIELD_GROUPS`: a loan's terms,
 * a timing and its year, month and age, a fee and its type) are written as a group: when the
 * dialog changed any of them, all of them are taken from `edited`, so the
 * item never mixes a group from both sides. That also writes a field the
 * dialog merely normalises (a legacy term in months shown in years) with the
 * edited one beside it.
 */
export function saveEditedPlanItem<K extends PlanListKey>(
  key: K,
  edited: PlanListItem<K>,
  opened: PlanListItem<K> | undefined,
  plan: PortfolioStore,
): void {
  const stored = list(plan, key).find((it) => it.id === edited.id)
  if (stored === undefined || opened === undefined) {
    upsertPlanItem(key, edited, plan)
    return
  }
  const changed: Record<string, unknown> = changedFields(opened, edited)
  const from: Record<string, unknown> = edited
  const item: Record<string, unknown> = { ...stored, ...changed }
  for (const group of FIELD_GROUPS) {
    if (!group.some((field) => field in changed)) continue
    for (const field of group) {
      if (field in from) item[field] = from[field]
      else delete item[field]
    }
  }
  upsertPlanItem(key, item as PlanListItem<K>, plan)
}
