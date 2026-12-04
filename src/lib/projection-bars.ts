import type { BarData } from '$lib/components/stacked-bar-chart.svelte'
import type { YearlyProjection } from '$lib/plan-projection'

/**
 * The chart's bars for a projection: one per year it has, and an empty one
 * for every later year up to `endYear` (from `startYear` when it has none), so
 * a projection that stopped at an error still spans the whole plan.
 */
export function projectionBars(
  years: YearlyProjection[],
  startYear?: number,
  endYear?: number,
): BarData[] {
  const bars: BarData[] = years.map((year) => ({
    year: year.year,
    cash: year.cash,
    investments: year.investments,
    tangibleAssets: year.tangibleAssets,
    liabilities: year.liabilities,
  }))
  if (startYear === undefined || endYear === undefined) return bars
  const next = years.length > 0 ? years[years.length - 1].year + 1 : startYear
  for (let year = next; year <= endYear; year++) {
    bars.push({ year, cash: 0, investments: 0, tangibleAssets: 0, liabilities: 0 })
  }
  return bars
}
