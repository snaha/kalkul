import bence from '$examples/bence-toth-hu-25yo.kalkul.json'
import claire from '$examples/claire-moreau-fr-41yo.kalkul.json'
import jan from '$examples/jan-dvorak-cz-56yo.kalkul.json'
import peter from '$examples/peter-kovac-sk-29yo.kalkul.json'
import tereza from '$examples/tereza-svobodova-cz-20yo.kalkul.json'
import { describe, expect, test } from 'vitest'

import { buildCurrentProjectionPlan } from '$lib/current-projection'
import { type YearlyProjection, projectPlan } from '$lib/plan-projection'
import { storedDataSchema } from '$lib/schemas'

/**
 * The shipped sample profiles have to project cleanly: the landing page draws
 * Claire's projection as the product's own screenshot, and every sample is
 * offered as "Try the demo" or a dev preset. A sample whose current finances
 * run out of money is a broken advertisement, not a realistic persona.
 *
 * A fixed date so the run is deterministic; the same reference date as the dev
 * preset tests.
 */
const TODAY = new Date(2026, 7, 12) // 2026-08-12

const SAMPLES = { tereza, bence, peter, claire, jan }

/**
 * Examples whose current projection runs out by design, with the first year it
 * does. Tereza: a flat café wage against rent rising 5% a year, with 500 CZK a
 * month still going into her ETF.
 */
const CURRENT_PROJECTION_RUNS_DRY: Record<string, number> = { tereza: 2031 }

function parse(json: unknown) {
  return storedDataSchema.pick({ profile: true, portfolios: true }).parse(json)
}

/**
 * The years of a projection that skips what it cannot pay for and carries on,
 * as the landing page draws its sample: the years after a tight one are what
 * tell a plan that recovers from one that never does.
 */
const carryingOn = (
  ...args: [Parameters<typeof projectPlan>[0], Parameters<typeof projectPlan>[1]]
) => projectPlan(...args, { stopAtFirstError: false }).years

const unfundedYears = (years: YearlyProjection[]): number[] =>
  years
    .filter(
      (year) =>
        year.insufficientFundTransferIds.length > 0 ||
        year.insufficientFundAssetIds.length > 0 ||
        year.insufficientFundExpenseIds.length > 0,
    )
    .map((year) => year.year)

describe.each(Object.entries(SAMPLES))('example profile: %s', (name, json) => {
  test('the current projection pays for every year, unless it is meant to run out', () => {
    const { profile } = parse(json)
    const years = carryingOn(buildCurrentProjectionPlan(profile, TODAY), profile)

    expect(years.length).toBeGreaterThan(0)
    const runsDry = CURRENT_PROJECTION_RUNS_DRY[name]
    if (runsDry !== undefined) {
      expect(unfundedYears(years)[0]).toBe(runsDry)
      return
    }
    expect(unfundedYears(years)).toEqual([])
    expect(years.filter((year) => year.cash <= 0).map((year) => year.year)).toEqual([])
  })

  test('saved plans run to their end without an error', () => {
    const { profile, portfolios } = parse(json)

    for (const plan of portfolios) {
      const { years, error } = projectPlan(plan, profile)
      expect(years.length).toBeGreaterThan(0)
      expect({ [plan.id]: error }).toEqual({ [plan.id]: undefined })
    }
  })
})

// The plans keep their money invested: cash is what the months ahead need, not
// where the savings pile up. A ceiling per sample, in its own currency.
const MOST_CASH: Record<string, number> = {
  tereza: 1_000_000,
  bence: 12_000_000,
  peter: 30_000,
  claire: 60_000,
  jan: 1_000_000,
}

test.each(Object.entries(SAMPLES))('the plans of %s hold little cash', (name, json) => {
  const { profile, portfolios } = parse(json)
  expect(portfolios.length).toBeGreaterThan(0)
  for (const plan of portfolios) {
    const cash = projectPlan(plan, profile).years.map((year) => Math.round(year.cash))
    expect(Math.max(...cash)).toBeLessThan(MOST_CASH[name])
  }
})

test("the landing sample's plans", () => {
  expect(parse(claire).portfolios.map((plan) => plan.name)).toEqual([
    'Buy a holiday home in 2030',
    'Retire at 50',
  ])
})
