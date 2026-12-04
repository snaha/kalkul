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
 * Plans that are *meant* to run out, with the first year they do. The landing
 * page's comparison shows one deliberately tight plan so the warning marker and
 * the caption naming that year have something real to point at; pinning the
 * year here stops the copy and the data drifting apart.
 */
const DELIBERATELY_TIGHT: Record<string, { firstUnfundedYear: number; maxUnfundedYears: number }> =
  {
    // A shortfall is carried, so 2030's is still being repaid early in 2031.
    'plan-2': { firstUnfundedYear: 2030, maxUnfundedYears: 2 },
  }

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

  test('saved plans pay for every year, bar the deliberately tight one', () => {
    const { profile, portfolios } = parse(json)

    for (const plan of portfolios) {
      const years = carryingOn(plan, profile)
      expect(years.length).toBeGreaterThan(0)

      const tight = DELIBERATELY_TIGHT[plan.id]
      const unfunded = unfundedYears(years)
      if (!tight) {
        expect({ [plan.id]: unfunded }).toEqual({ [plan.id]: [] })
        continue
      }
      // Tight on purpose, but only just: one named year the landing points at
      // and the year it recovers in, not a plan that never recovers.
      expect(unfunded[0]).toBe(tight.firstUnfundedYear)
      expect(unfunded.length).toBeLessThanOrEqual(tight.maxUnfundedYears)
    }
  })
})
