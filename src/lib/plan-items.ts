import { changedFields } from '$lib/changed-fields'
import { planLoanLinks } from '$lib/plan-projection'
import type { PlanListKey, Portfolio, Profile, ProfileLiability } from '$lib/schemas'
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

/**
 * The liability of a plan that repays the loan with this id: a liability's id,
 * or a financed asset's for the loan behind it.
 */
export function loanRepaying(plan: Portfolio, id: string): ProfileLiability | undefined {
  return plan.liabilities.find((l) => l.id !== id && l.repays_ids?.includes(id))
}

/** What becomes of the loan that repays a loan removed from a plan. */
export interface RepayingLoan {
  /**
   * 'remove': it goes too, and so does the loan that repays it in turn.
   * 'keep': it stays, repaying the other loans it names, or with none left as
   * an ordinary loan of what it borrowed, on the terms it ran on.
   */
  then: 'remove' | 'keep'
  /** For the birth date a loan timed by an age is resolved with. */
  profile: Profile
}

/**
 * The plan no longer has the item. A removed liability or financed asset may
 * be a loan another repays: `repaying` says what becomes of that one. Without
 * it that one is left naming a loan the plan does not have.
 */
export function removePlanItem(
  key: PlanListKey,
  id: string,
  plan: PortfolioStore,
  repaying?: RepayingLoan,
): void {
  const next = list(plan, key).filter((it) => it.id !== id)
  const loanGone = key === 'liabilities' || key === 'tangible_assets'
  if (!loanGone || repaying === undefined || loanRepaying(plan, id) === undefined) {
    plan.update({ [key]: next } as Partial<Omit<Portfolio, 'id'>>)
    return
  }
  const liabilities = key === 'liabilities' ? (next as ProfileLiability[]) : plan.liabilities
  let kept: ProfileLiability[]
  if (repaying.then === 'remove') {
    const gone = new Set([id])
    for (let before = 0; before !== gone.size;) {
      before = gone.size
      for (const l of liabilities)
        if (l.repays_ids?.some((repaid) => gone.has(repaid))) gone.add(l.id)
    }
    kept = liabilities.filter((l) => !gone.has(l.id))
  } else {
    // The terms it ran on while the removed loan was still there.
    const { terms } = planLoanLinks(plan, repaying.profile)
    const withoutRemoved = (ids: string[] | undefined) => ids?.filter((other) => other !== id)
    kept = liabilities.map((l) => {
      if (!l.repays_ids?.includes(id)) return l
      const repays_ids = withoutRemoved(l.repays_ids)
      if (repays_ids?.length)
        return {
          ...l,
          repays_ids,
          ...(l.secured_by && { secured_by: withoutRemoved(l.secured_by) }),
        }
      const ordinary = { ...(terms.get(l.id) ?? l) }
      delete ordinary.repays_ids
      delete ordinary.repays_principal
      delete ordinary.repays_keeps
      const securities = withoutRemoved(ordinary.secured_by)
      if (securities?.length) ordinary.secured_by = securities
      else delete ordinary.secured_by
      return ordinary
    })
  }
  plan.update({
    ...(key === 'tangible_assets' && { tangible_assets: next }),
    liabilities: kept,
  } as Partial<Omit<Portfolio, 'id'>>)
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
    'remaining_term',
    'remaining_term_unit',
    'repayment_type',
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
