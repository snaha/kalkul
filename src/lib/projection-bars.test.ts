import { describe, expect, test } from 'vitest'

import type { YearlyProjection } from './plan-projection'
import { projectionBars } from './projection-bars'

const year = (y: number): YearlyProjection =>
  ({ year: y, cash: 1, investments: 2, tangibleAssets: 3, liabilities: 4 }) as YearlyProjection

describe('projectionBars', () => {
  test('draws one bar per projected year', () => {
    expect(projectionBars([year(2025), year(2026)])).toEqual([
      { year: 2025, cash: 1, investments: 2, tangibleAssets: 3, liabilities: 4 },
      { year: 2026, cash: 1, investments: 2, tangibleAssets: 3, liabilities: 4 },
    ])
  })

  test('adds an empty bar for each year a stopped projection did not reach', () => {
    expect(projectionBars([year(2025)], 2025, 2027)).toEqual([
      { year: 2025, cash: 1, investments: 2, tangibleAssets: 3, liabilities: 4 },
      { year: 2026, cash: 0, investments: 0, tangibleAssets: 0, liabilities: 0 },
      { year: 2027, cash: 0, investments: 0, tangibleAssets: 0, liabilities: 0 },
    ])
  })

  test('spans the plan with empty bars when it stopped in its first year', () => {
    expect(projectionBars([], 2025, 2026).map((bar) => bar.year)).toEqual([2025, 2026])
  })
})
