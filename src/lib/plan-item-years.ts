import type { YearlyProjection } from './plan-projection'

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
 * closes the year at 0), and a loan also in the years it is paid in.
 */
export function activeYearsOfItem(projection: YearlyProjection[], id: string): Set<number> {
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
          holds(projection[i - 1]),
      )
      .map((p) => p.year),
  )
}
