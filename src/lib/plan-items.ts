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
 * The liabilities of a plan that name the loan with this id as one they repay:
 * a liability's id, or a financed asset's for the loan behind it.
 */
export function loansRepaying(plan: Portfolio, id: string): ProfileLiability[] {
  return plan.liabilities.filter((l) => l.id !== id && l.repays_ids?.includes(id))
}

/** What becomes of the loans that repay a loan removed from a plan. */
export interface RepayingLoans {
  /**
   * 'remove': they go with it, and so do the loans that repay them. 'keep':
   * they stay and no longer repay it; one left with nothing to repay becomes
   * an ordinary loan of what it borrowed, on the terms it ran on.
   */
  then: 'remove' | 'keep'
  /** For the birth date a loan timed by an age is resolved with. */
  profile: Profile
}

/**
 * The plan no longer has the item. A removed liability or financed asset may
 * be a loan others repay: `repaying` says what becomes of those. Without it
 * they are left naming a loan the plan does not have, and are never taken out.
 */
export function removePlanItem(
  key: PlanListKey,
  id: string,
  plan: PortfolioStore,
  repaying?: RepayingLoans,
): void {
  const next = list(plan, key).filter((it) => it.id !== id)
  const loanGone = key === 'liabilities' || key === 'tangible_assets'
  if (!loanGone || repaying === undefined || loansRepaying(plan, id).length === 0) {
    plan.update({ [key]: next } as Partial<Omit<Portfolio, 'id'>>)
    return
  }
  const liabilities = key === 'liabilities' ? (next as ProfileLiability[]) : plan.liabilities
  let kept: ProfileLiability[]
  if (repaying.then === 'remove') {
    const gone = new Set([id])
    for (let before = 0; before !== gone.size;) {
      before = gone.size
      for (const l of liabilities) if (l.repays_ids?.some((r) => gone.has(r))) gone.add(l.id)
    }
    kept = liabilities.filter((l) => !gone.has(l.id))
  } else {
    // The terms each ran on while the removed loan was still there.
    const { terms } = planLoanLinks(plan, repaying.profile)
    kept = liabilities.map((l) => {
      if (!l.repays_ids?.includes(id)) return l
      const rest = l.repays_ids.filter((r) => r !== id)
      if (rest.length > 0) return { ...l, repays_ids: rest }
      const ordinary = { ...(terms.get(l.id) ?? l) }
      delete ordinary.repays_ids
      delete ordinary.repays_principal
      delete ordinary.repays_keeps
      return ordinary
    })
  }
  plan.update({
    ...(key === 'tangible_assets' && { tangible_assets: next }),
    liabilities: kept,
  } as Partial<Omit<Portfolio, 'id'>>)
}

/**
 * Save an item a plan dialog edited. `opened` is the item as stored when the
 * dialog opened (undefined for a new item). Only the fields where `edited`
 * differs from it are applied onto the item as stored now, so a change made
 * meanwhile elsewhere (another tab, an MCP tool) to a field the dialog left
 * alone is kept. A field the dialog merely normalises (a legacy term in
 * months shown in years) differs too, so it is written together with the
 * fields that belong to it. Fields merge one by one, so when both sides
 * changed fields that depend on each other (a loan's balance, rate, term and
 * installment; a timing and its year, month and age), the result mixes them.
 */
export function saveEditedPlanItem<K extends PlanListKey>(
  key: K,
  edited: PlanListItem<K>,
  opened: PlanListItem<K> | undefined,
  plan: PortfolioStore,
): void {
  const stored = list(plan, key).find((it) => it.id === edited.id)
  const item =
    stored !== undefined && opened !== undefined
      ? { ...stored, ...changedFields(opened, edited) }
      : edited
  upsertPlanItem(key, item, plan)
}
