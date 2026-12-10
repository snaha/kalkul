import type { YearlyProjection } from './plan-projection'
import type { Portfolio } from './schemas'

/**
 * The years of a projection in which an item of the plan is active.
 *
 * A cash flow (an income, an expense or a transfer) is active in the years
 * the engine lists it in: a one-time flow has the one year it fires in, a
 * flow that never runs within the plan has none.
 *
 * An investment, a tangible asset or a loan is always listed, at 0 when it
 * is not there, so it is active in the years it is worth or owes something:
 * at the end of the year or of the one before (a sale or a last installment
 * closes the year at 0), and a loan also in the years it is paid in. What
 * the plan opens with counts as the end of the year before its first, so an
 * asset sold or emptied within the first year is active in that year.
 */
export function activeYearsOfItem(
  projection: YearlyProjection[],
  id: string,
  plan?: Pick<Portfolio, 'investments' | 'tangible_assets' | 'liabilities'>,
): Set<number> {
  // Held from the start: no purchase or start still to come.
  const fromStart = (timing: string | undefined) =>
    timing === undefined || timing === 'immediately' || timing === 'now'
  const opensWith =
    (plan?.investments ?? []).some((i) => i.id === id && i.balance > 0) ||
    (plan?.tangible_assets ?? []).some(
      (a) => a.id === id && a.value > 0 && fromStart(a.purchase),
    ) ||
    (plan?.liabilities ?? []).some(
      (l) => l.id === id && l.outstanding_balance > 0 && fromStart(l.start),
    )
  const has = (items: { id: string; value: number }[], held = false) =>
    items.some((item) => item.id === id && (!held || item.value > 0))
  const holds = (p: YearlyProjection | undefined) =>
    p !== undefined &&
    [p.investmentsByItem, p.tangibleAssetsByItem, p.liabilitiesByItem].some((items) =>
      has(items, true),
    )
  return new Set(
    projection
      .filter(
        (p, i) =>
          [p.incomesByItem, p.expensesByItem, p.transfersByItem, p.installmentsByItem].some(
            (items) => has(items),
          ) ||
          holds(p) ||
          (i === 0 ? opensWith : holds(projection[i - 1])),
      )
      .map((p) => p.year),
  )
}

export type HoldingCategory = 'cash' | 'investments' | 'tangibleAssets' | 'liabilities'

/** Per category, the part (0 to 1) of its bar to keep coloured in each year. */
export type HoldingShares = Partial<Record<HoldingCategory, Map<number, number>>>

/**
 * What a held item (cash, an investment, a tangible asset or a loan) is of
 * its category's total at the end of each year, 0 to 1: the part of that
 * category's bar the chart keeps coloured while the item is hovered. Cash is
 * the whole of its category. A financed tangible asset brings the loan behind
 * it, as its part of the liabilities. Undefined for anything else (a cash
 * flow).
 */
export function holdingShareOfItem(
  projection: YearlyProjection[],
  id: string,
): HoldingShares | undefined {
  if (id === 'cash') return { cash: new Map(projection.map((p) => [p.year, 1])) }
  const lists = {
    investments: 'investmentsByItem',
    tangibleAssets: 'tangibleAssetsByItem',
    liabilities: 'liabilitiesByItem',
  } as const
  const shares: HoldingShares = {}
  for (const category of ['investments', 'tangibleAssets', 'liabilities'] as const) {
    // A loan is the hovered one, or the one behind the hovered asset.
    const mine = (item: { id: string; assetId?: string }) => item.id === id || item.assetId === id
    if (!projection.some((p) => p[lists[category]].some(mine))) continue
    shares[category] = new Map(
      projection.map((p) => {
        const value = p[lists[category]].filter(mine).reduce((sum, item) => sum + item.value, 0)
        return [p.year, p[category] > 0 ? Math.min(1, value / p[category]) : 0]
      }),
    )
  }
  return Object.keys(shares).length > 0 ? shares : undefined
}
