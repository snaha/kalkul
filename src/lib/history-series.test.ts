import { describe, expect, test } from 'vitest'

import {
  type HistoryPoint,
  buildHistorySeries,
  hasHistoryToShow,
  isGiven,
  stackCategories,
} from './history-series'
import type { Profile, Snapshot } from './schemas'
import { captureSnapshot } from './snapshots'

// Snapshot on 2026-01-01, read on 2026-07-02 — 182 elapsed days.
const TODAY = new Date(2026, 6, 2)

/** Growth from investments alone, so the tail is a clean compounding curve. */
const GROWING: Profile = {
  name: 'Alice',
  email: 'a@example.com',
  cash_amount: 10_000,
  investments: [{ id: 'inv1', name: 'ETF', balance: 100_000, apy: 10 }],
  snapshots: [
    {
      date: '2026-01-01',
      cash_amount: 10_000,
      investments: [{ id: 'inv1', balance: 100_000 }],
      tangible_assets: [],
      liabilities: [],
    },
  ],
}

describe('buildHistorySeries', () => {
  test('samples the projection between the last snapshot and today', () => {
    const series = buildHistorySeries(GROWING, TODAY)

    // One recorded point, then the tail: 8 samples ending on today.
    expect(series[0]).toEqual({
      date: '2026-01-01',
      netWorth: 110_000,
      cash: 10_000,
      investments: 100_000,
      tangibleAssets: 0,
      liabilities: 0,
      projected: false,
    })
    expect(series).toHaveLength(9)
    expect(series.slice(1).every((point) => point.projected)).toBe(true)
    expect(series.at(-1)?.date).toBe('2026-07-02')
  })

  test('each sample compounds from the recorded baseline', () => {
    // 100,000 × 1.1^(days/365.25) + 10,000 cash, rounded to the cent.
    const series = buildHistorySeries(GROWING, TODAY)
    expect(series.map((point) => point.netWorth)).toEqual([
      110_000, 110_602, 111_208, 111_790, 112_403, 113_019, 113_640, 114_236, 114_864,
    ])
  })

  test('the tail curves rather than running straight to the endpoint', () => {
    // A straight line between the tail's ends would sit above a compounding
    // curve at every point in between — that gap is the whole reason for
    // sampling instead of drawing one segment.
    const series = buildHistorySeries(GROWING, TODAY)
    const start = series[0].netWorth
    const end = series[series.length - 1].netWorth
    const middle = series[4].netWorth

    expect(middle).toBeLessThan((start + end) / 2)
    expect(middle).toBeGreaterThan(start)
  })

  test('dates advance evenly and stay within the window', () => {
    const dates = buildHistorySeries(GROWING, TODAY).map((point) => point.date)
    expect(dates).toEqual([
      '2026-01-01',
      '2026-01-24',
      '2026-02-16',
      '2026-03-10',
      '2026-04-02',
      '2026-04-25',
      '2026-05-18',
      '2026-06-09',
      '2026-07-02',
    ])
  })

  test('records a flat tail when nothing grows or accrues', () => {
    const idle: Profile = {
      name: 'Bob',
      email: 'b@example.com',
      cash_amount: 1_000,
      snapshots: [{ date: '2026-01-01', cash_amount: 1_000 }],
    }
    const series = buildHistorySeries(idle, TODAY)
    expect(new Set(series.map((point) => point.netWorth))).toEqual(new Set([1_000]))
  })

  test('never samples more often than once a day', () => {
    const profile: Profile = {
      ...GROWING,
      snapshots: [{ ...GROWING.snapshots![0], date: '2026-06-30' }],
    }
    // Two elapsed days cannot carry eight samples.
    const series = buildHistorySeries(profile, TODAY)
    expect(series.map((point) => point.date)).toEqual(['2026-06-30', '2026-07-01', '2026-07-02'])
  })

  test('plots one point per recorded snapshot before the tail', () => {
    const profile: Profile = {
      ...GROWING,
      snapshots: [
        { date: '2026-01-01', cash_amount: 10_000 },
        { date: '2026-03-01', cash_amount: 12_000 },
      ],
    }
    const series = buildHistorySeries(profile, TODAY)
    expect(series.filter((point) => !point.projected).map((point) => point.netWorth)).toEqual([
      10_000, 12_000,
    ])
  })

  test('plots an unsorted history in date order', () => {
    // Only the schema sorts what it stores, so a hand-edited backup can arrive
    // out of order. The last point is the baseline the tail projects from, and
    // the chart draws the points in the order it gets them.
    const profile: Profile = {
      ...GROWING,
      snapshots: [
        { date: '2026-03-01', cash_amount: 12_000 },
        { date: '2026-01-01', cash_amount: 10_000 },
      ],
    }
    const recorded = buildHistorySeries(profile, TODAY).filter((point) => !point.projected)
    expect(recorded.map((point) => [point.date, point.netWorth])).toEqual([
      ['2026-01-01', 10_000],
      ['2026-03-01', 12_000],
    ])
  })

  test('does not project when the last snapshot is today', () => {
    const profile: Profile = { ...GROWING, snapshots: [{ date: '2026-07-02', cash_amount: 500 }] }
    expect(buildHistorySeries(profile, TODAY)).toEqual([
      {
        date: '2026-07-02',
        netWorth: 500,
        cash: 500,
        investments: 0,
        tangibleAssets: 0,
        liabilities: 0,
        projected: false,
      },
    ])
  })

  test('returns a single actual point when there are no snapshots yet', () => {
    const { snapshots: _snapshots, ...noHistory } = GROWING
    expect(buildHistorySeries(noHistory, TODAY)).toEqual([
      {
        date: '2026-07-02',
        netWorth: 110_000,
        cash: 10_000,
        investments: 100_000,
        tangibleAssets: 0,
        liabilities: 0,
        projected: false,
      },
    ])
  })

  test('returns nothing for a profile with no financial data', () => {
    expect(buildHistorySeries({ name: '', email: '' }, TODAY)).toEqual([])
  })
})

describe('buildHistorySeries figures', () => {
  const JANUARY: Snapshot = {
    date: '2026-01-01',
    cash_amount: 10_000,
    investments: [{ id: 'inv1', balance: 100_000 }],
    tangible_assets: [],
    liabilities: [],
    incomes: [{ id: 'inc1', amount: 4_000, frequency: 'monthly' }],
    expenses: [{ id: 'exp1', amount: 3_000, frequency: 'monthly' }],
  }
  const APRIL: Snapshot = {
    ...JANUARY,
    date: '2026-04-01',
    cash_amount: 12_000,
    investments: [{ id: 'inv1', balance: 105_000 }],
    expenses: [{ id: 'exp1', amount: 3_400, frequency: 'monthly' }],
  }
  /** Stored as of April; 0 % APY so nothing moves between readings. */
  const PROFILE: Profile = {
    name: 'Alice',
    email: 'a@example.com',
    cash_amount: 12_000,
    investments: [{ id: 'inv1', name: 'ETF', balance: 105_000, apy: 0 }],
    incomes: [
      { id: 'inc1', name: 'Salary', amount: 4_000, schedule: 'recurring', frequency: 'monthly' },
    ],
    expenses: [
      { id: 'exp1', name: 'Rent', amount: 3_400, schedule: 'recurring', frequency: 'monthly' },
    ],
    snapshots: [JANUARY, APRIL],
  }
  const APRIL_FIRST = new Date(2026, 3, 1)

  test('each recorded point carries its net worth, runway and FI', () => {
    const [january, april] = buildHistorySeries(PROFILE, APRIL_FIRST)
    expect(january).toEqual({
      date: '2026-01-01',
      netWorth: 110_000,
      cash: 10_000,
      investments: 100_000,
      tangibleAssets: 0,
      liabilities: 0,
      // 110,000 / 3,000 a month = 36.7 months
      runwayYears: expect.closeTo(3.06, 2),
      // FI number 3,000 × 12 / 4 % = 900,000; cash + investments 110,000 of it
      fiPercent: expect.closeTo(12.22, 2),
      projected: false,
    })
    expect(april).toEqual({
      date: '2026-04-01',
      netWorth: 117_000,
      cash: 12_000,
      investments: 105_000,
      tangibleAssets: 0,
      liabilities: 0,
      // 117,000 / 3,400 a month = 34.4 months
      runwayYears: expect.closeTo(2.87, 2),
      // 3,400 × 12 / 4 % = 1,020,000; 117,000 of it
      fiPercent: expect.closeTo(11.47, 2),
      projected: false,
    })
  })

  describe('with a loan as the only other outflow', () => {
    const INDEBTED: Profile = {
      ...PROFILE,
      liabilities: [
        {
          id: 'l1',
          name: 'Card',
          outstanding_balance: 5_000,
          installment_frequency: 'monthly',
          annual_rate: 15,
          installment_amount: 250,
          remaining_term: 2,
        },
      ],
    }
    const RECORDED = captureSnapshot(INDEBTED, '2026-04-01')

    test('leaves runway and FI undefined on a point whose expenses were never recorded', () => {
      const { expenses: _expenses, ...unrecorded } = RECORDED
      const [april] = buildHistorySeries({ ...INDEBTED, snapshots: [unrecorded] }, APRIL_FIRST)
      expect(april.runwayYears).toBeUndefined()
      expect(april.fiPercent).toBeUndefined()
    })

    test('states runway and FI on a point that recorded no expenses as running', () => {
      const snapshot = { ...RECORDED, expenses: [] }
      const [april] = buildHistorySeries({ ...INDEBTED, snapshots: [snapshot] }, APRIL_FIRST)
      // 117,000 outlasts the loan's 24 installments of 250
      expect(april.runwayYears).toBe(Infinity)
      // FI number 250 × 12 / 4 % = 75,000; 117,000 less the 5,000 loan of it
      expect(april.fiPercent).toBeCloseTo(149.33, 2)
    })
  })
})

describe('buildHistorySeries categories', () => {
  const loan = {
    installment_frequency: 'monthly' as const,
    annual_rate: 0,
    remaining_term: 20,
  }
  const HOUSEHOLD: Profile = {
    name: 'Alice',
    email: 'a@example.com',
    cash_amount: 100_000,
    investments: [
      { id: 'inv1', name: 'ETF', balance: 300_000, apy: 0 },
      { id: 'inv2', name: 'Bonds', balance: 100_000, apy: 0 },
    ],
    tangible_assets: [
      {
        ...loan,
        id: 't1',
        name: 'House',
        value: 5_000_000,
        status: 'financed',
        outstanding_balance: 3_000_000,
        installment_amount: 12_500,
      },
    ],
    liabilities: [
      { ...loan, id: 'l1', name: 'Car loan', outstanding_balance: 50_000, installment_amount: 500 },
    ],
  }

  test('a recorded point carries each category, the mortgage under liabilities', () => {
    const profile = { ...HOUSEHOLD, snapshots: [captureSnapshot(HOUSEHOLD, '2026-07-02')] }
    const [point] = buildHistorySeries(profile, TODAY)
    expect(point).toMatchObject({
      netWorth: 2_450_000,
      cash: 100_000,
      investments: 400_000,
      tangibleAssets: 5_000_000,
      liabilities: 3_050_000,
    })
  })

  test('every sample of the projected tail carries them too', () => {
    const series = buildHistorySeries(GROWING, TODAY)
    expect(series.map((point) => point.cash)).toEqual(Array(9).fill(10_000))
    expect(series.map((point) => point.investments)).toEqual([
      100_000, 100_602, 101_208, 101_790, 102_403, 103_019, 103_640, 104_236, 104_864,
    ])
    expect(series.map((point) => point.tangibleAssets + point.liabilities)).toEqual(
      Array(9).fill(0),
    )
  })

  test('an unknown figure counts in its category at its calculated value', () => {
    const series = buildHistorySeries(
      {
        ...GROWING,
        cash_amount: 2_200,
        snapshots: [
          {
            date: '2026-01-01',
            cash_amount: 1_000,
            investments: [{ id: 'inv1', balance: 50_000 }],
          },
          { date: '2026-03-01', investments: [{ id: 'inv1' }] },
          {
            date: '2026-05-01',
            cash_amount: 2_200,
            investments: [{ id: 'inv1', balance: 100_000 }],
          },
        ],
      },
      new Date('2026-05-01T12:00:00'),
    )
    // 59 of the 120 days: 1,000 + 1,200 x 59 / 120 and 50,000 + 50,000 x 59 / 120
    expect(series.map((point) => point.cash)).toEqual([1_000, 1_590, 2_200])
    expect(series.map((point) => point.investments)).toEqual([50_000, 74_583, 100_000])
  })
})

describe('stackCategories', () => {
  const TOTALS = {
    cash: 100_000,
    investments: 400_000,
    tangibleAssets: 5_000_000,
    liabilities: 3_050_000,
  }

  test('stacks the assets up from zero and runs liabilities down from it', () => {
    expect(
      stackCategories(TOTALS, ['cash', 'investments', 'tangibleAssets', 'liabilities']),
    ).toEqual([
      { key: 'tangibleAssets', from: 0, to: 5_000_000 },
      { key: 'investments', from: 5_000_000, to: 5_400_000 },
      { key: 'cash', from: 5_400_000, to: 5_500_000 },
      { key: 'liabilities', from: 0, to: -3_050_000 },
    ])
  })

  test('a category left out takes no room, so the ones above it sit lower', () => {
    expect(stackCategories(TOTALS, ['cash', 'investments'])).toEqual([
      { key: 'investments', from: 0, to: 400_000 },
      { key: 'cash', from: 400_000, to: 500_000 },
    ])
  })

  test('with no debt the liabilities band has no depth', () => {
    expect(stackCategories({ ...TOTALS, liabilities: 0 }, ['liabilities'])).toEqual([
      { key: 'liabilities', from: 0, to: 0 },
    ])
  })
})

describe('isGiven', () => {
  const POINT: HistoryPoint = {
    date: '2026-03-01',
    netWorth: 26_900,
    cash: 0,
    investments: 0,
    tangibleAssets: 105_900,
    liabilities: 79_000,
    projected: false,
  }
  const FLAT_UNKNOWN: HistoryPoint = { ...POINT, calculated: ['tangibleAssets'] }

  test('a figure on a recorded date with nothing calculated is given', () => {
    expect(isGiven(POINT, ['cash', 'investments', 'tangibleAssets', 'liabilities'])).toBe(true)
  })

  test('a figure resting on a calculated category is not', () => {
    expect(isGiven(FLAT_UNKNOWN, ['tangibleAssets'])).toBe(false)
    expect(isGiven(FLAT_UNKNOWN, ['cash', 'investments', 'tangibleAssets', 'liabilities'])).toBe(
      false,
    )
  })

  test('a figure resting only on the other categories still is', () => {
    expect(isGiven(FLAT_UNKNOWN, ['cash', 'investments'])).toBe(true)
    expect(isGiven(FLAT_UNKNOWN, ['liabilities'])).toBe(true)
  })

  test('nothing on a projected point is given', () => {
    expect(isGiven({ ...POINT, projected: true }, ['cash'])).toBe(false)
  })
})

describe('hasHistoryToShow', () => {
  const EMPTY: Profile = { name: 'Alice', email: 'a@example.com' }

  test('is true for a profile with balances', () => {
    expect(hasHistoryToShow({ ...EMPTY, cash_amount: 100 })).toBe(true)
  })

  test('is true for a spent-out profile that still has recorded snapshots', () => {
    // Going to zero is recorded deliberately, so the history has to stay
    // reachable — gating on balances alone hid the page the moment the last
    // one was spent.
    expect(
      hasHistoryToShow({ ...EMPTY, cash_amount: 0, snapshots: [{ date: '2026-01-01' }] }),
    ).toBe(true)
  })

  test('is false for a profile with neither', () => {
    expect(hasHistoryToShow(EMPTY)).toBe(false)
    expect(hasHistoryToShow({ ...EMPTY, snapshots: [] })).toBe(false)
  })
})

describe('buildHistorySeries with unknown figures', () => {
  test('plots an unknown figure at its calculated value', () => {
    const series = buildHistorySeries(
      {
        name: 'Alice',
        email: 'a@example.com',
        cash_amount: 2_200,
        snapshots: [
          { date: '2026-01-01', cash_amount: 1_000 },
          { date: '2026-03-01' },
          { date: '2026-05-01', cash_amount: 2_200 },
        ],
      },
      new Date('2026-05-01T12:00:00'),
    )
    expect(series.map((point) => point.netWorth)).toEqual([1_000, 1_590, 2_200])
  })

  test('names the categories a point calculated, and none where every figure was given', () => {
    const series = buildHistorySeries(
      {
        ...GROWING,
        cash_amount: 2_200,
        snapshots: [
          {
            date: '2026-01-01',
            cash_amount: 1_000,
            investments: [{ id: 'inv1', balance: 50_000 }],
          },
          { date: '2026-03-01', investments: [{ id: 'inv1' }] },
          {
            date: '2026-05-01',
            cash_amount: 2_200,
            investments: [{ id: 'inv1', balance: 100_000 }],
          },
        ],
      },
      new Date('2026-05-01T12:00:00'),
    )
    expect(series.map((point) => point.calculated)).toEqual([
      undefined,
      ['cash', 'investments'],
      undefined,
    ])
  })

  test('a figure left unknown on the newest date is calculated too', () => {
    const series = buildHistorySeries(
      {
        ...GROWING,
        snapshots: [
          {
            date: '2026-01-01',
            cash_amount: 10_000,
            investments: [{ id: 'inv1', balance: 90_000 }],
          },
          { date: '2026-07-02', cash_amount: 10_000, investments: [{ id: 'inv1' }] },
        ],
      },
      TODAY,
    )
    expect(series.map((point) => [point.investments, point.calculated])).toEqual([
      [90_000, undefined],
      [100_000, ['investments']],
    ])
  })
})
