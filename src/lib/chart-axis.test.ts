import { describe, expect, test } from 'vitest'

import { labelsWithYear, monthTicks, niceAxisBounds, yearTicks } from './chart-axis'

describe('niceAxisBounds', () => {
  test('rounds the top of the axis up to a round step above the data', () => {
    // The dashboard case: a ~297K peak reads against 0–400K in 100K steps.
    expect(niceAxisBounds([15_000, 120_000, 297_000])).toEqual({
      min: 0,
      max: 400_000,
      ticks: [0, 100_000, 200_000, 300_000, 400_000],
    })
  })

  test('always returns the requested number of ticks', () => {
    expect(niceAxisBounds([0, 42], 5).ticks).toHaveLength(5)
    expect(niceAxisBounds([0, 42], 3).ticks).toHaveLength(3)
  })

  test('anchors the axis at zero so the area reads from the baseline', () => {
    expect(niceAxisBounds([80_000, 90_000]).min).toBe(0)
  })

  test('extends below zero for negative net worth and keeps zero on a tick', () => {
    const bounds = niceAxisBounds([-50_000, 100_000])
    expect(bounds.min).toBe(-50_000)
    expect(bounds.max).toBe(150_000)
    expect(bounds.ticks).toContain(0)
  })

  test('keeps the highest value inside the axis', () => {
    const bounds = niceAxisBounds([-30_000, 260_000])
    expect(bounds.max).toBeGreaterThanOrEqual(260_000)
    expect(bounds.min).toBeLessThanOrEqual(-30_000)
    expect(bounds.ticks).toContain(0)
  })

  test('falls back to a unit axis for an all-zero series', () => {
    expect(niceAxisBounds([0, 0])).toEqual({
      min: 0,
      max: 1,
      ticks: [0, 0.25, 0.5, 0.75, 1],
    })
  })

  test('falls back to a unit axis for an empty series', () => {
    expect(niceAxisBounds([]).max).toBe(1)
  })
})

describe('monthTicks', () => {
  test('returns the first of each month within the range', () => {
    expect(monthTicks('2025-12-15', '2026-03-04')).toEqual([
      '2026-01-01',
      '2026-02-01',
      '2026-03-01',
    ])
  })

  test('includes a month start that coincides with the range start', () => {
    expect(monthTicks('2026-01-01', '2026-02-10')).toEqual(['2026-01-01', '2026-02-01'])
  })

  test('returns nothing when the range spans no month boundary', () => {
    expect(monthTicks('2026-01-05', '2026-01-28')).toEqual([])
  })

  test('crosses a year boundary', () => {
    expect(monthTicks('2025-11-20', '2026-01-10')).toEqual(['2025-12-01', '2026-01-01'])
  })

  test('returns nothing when the range is inverted', () => {
    expect(monthTicks('2026-03-01', '2026-01-01')).toEqual([])
  })
})

describe('yearTicks', () => {
  test('lists the first of January of each year inside the range', () => {
    expect(yearTicks('2017-04-01', '2020-10-01')).toEqual([
      '2018-01-01',
      '2019-01-01',
      '2020-01-01',
    ])
  })

  test('includes a range that starts or ends on the first of January', () => {
    expect(yearTicks('2024-01-01', '2026-01-01')).toEqual([
      '2024-01-01',
      '2025-01-01',
      '2026-01-01',
    ])
  })

  test('is empty inside a single year, or for an inverted range', () => {
    expect(yearTicks('2025-02-01', '2025-11-30')).toEqual([])
    expect(yearTicks('2026-01-01', '2024-01-01')).toEqual([])
  })
})

describe('labelsWithYear', () => {
  test('a short chart carries the year on the leading label only', () => {
    expect(labelsWithYear(['2025-12-01', '2026-01-01', '2026-02-01'], false)).toEqual([
      true,
      false,
      false,
    ])
  })

  test('a long chart repeats the year on the first label of each new year', () => {
    // Thinned ticks: the first label of 2022 is March, and it still gets the year.
    expect(
      labelsWithYear(['2020-09-01', '2021-02-01', '2021-07-01', '2022-03-01', '2022-08-01'], true),
    ).toEqual([true, true, false, true, false])
  })

  test('handles an empty list', () => {
    expect(labelsWithYear([], true)).toEqual([])
  })
})
