import { describe, expect, it } from 'vitest'

import { planRangeOf } from '$lib/plan-range'
import {
  type TangibleAssetTiming,
  type TangibleAssetUI,
  financedAmount,
  loanPayOffBeforePurchase,
  loanPayOffValid,
  seededDownPayment,
  storedPurchase,
  tangibleAssetComplete,
  tangibleAssetTimingValid,
  toStoredTangibleAsset,
} from '$lib/tangible-asset-form'

const base: TangibleAssetUI = {
  id: 't1',
  name: 'House',
  value: 1000,
  status: 'fully_owned',
  outstanding_balance: undefined,
  balance_date: undefined,
  installment_frequency: 'monthly',
  annual_rate: undefined,
  installment_amount: undefined,
  remaining_term: undefined,
  remaining_term_unit: 'years',
  value_over_time: 'appreciate',
  value_rate: undefined,
  property_tax: undefined,
  showAdvanced: false,
  editing: false,
  derivedFrom: 'term',
}

describe('toStoredTangibleAsset', () => {
  it('leaves value_over_time unset when no rate was entered', () => {
    expect(toStoredTangibleAsset(base, undefined).value_over_time).toBeUndefined()
  })

  it('keeps value_over_time once a rate is set', () => {
    const stored = toStoredTangibleAsset({ ...base, value_rate: 3 }, undefined)
    expect(stored.value_over_time).toBe('appreciate')
    expect(stored.value_rate).toBe(3)
  })

  it('carries plan-dialog-only fields through from the stored asset', () => {
    const prev = {
      ...toStoredTangibleAsset(base, undefined),
      purchase: 'at_specific_date' as const,
    }
    expect(toStoredTangibleAsset(base, prev).purchase).toBe('at_specific_date')
  })

  it('clears the loan interest settings when the asset is no longer financed', () => {
    const prev = {
      ...toStoredTangibleAsset(base, undefined),
      interest_type: 'simple' as const,
      compounding_frequency: 'monthly' as const,
    }
    const stored = toStoredTangibleAsset({ ...base, status: 'fully_owned' }, prev)
    expect(stored.interest_type).toBeUndefined()
    expect(stored.compounding_frequency).toBeUndefined()
  })
})

describe('financedAmount', () => {
  it('finances the whole price when nothing is paid down', () => {
    expect(financedAmount(400_000, undefined)).toBe(400_000)
  })

  it('finances the price less the down payment', () => {
    expect(financedAmount(400_000, 50_000)).toBe(350_000)
    expect(financedAmount(1000.3, 0.1)).toBe(1000.2)
  })

  it('never goes below zero, so a price retyped digit by digit cannot flip it', () => {
    expect(financedAmount(4, 50_000)).toBe(0)
    expect(financedAmount(undefined, 50_000)).toBe(0)
  })
})

describe('seededDownPayment', () => {
  const financed = { status: 'financed' as const, value: 420_000, outstanding_balance: 235_000 }

  it('keeps the down payment the dialog saved', () => {
    expect(seededDownPayment({ ...financed, down_payment: 10 })).toBe(10)
    expect(seededDownPayment({ ...financed, down_payment: 0 })).toBe(0)
  })

  it('reads the price less the balance owed when none was saved', () => {
    expect(seededDownPayment(financed)).toBe(185_000)
  })

  it('opens a paid-off loan at the full price', () => {
    expect(seededDownPayment({ ...financed, outstanding_balance: 0 })).toBe(420_000)
  })

  it('reads owing more than the price as nothing paid', () => {
    expect(seededDownPayment({ ...financed, value: 90_000, outstanding_balance: 98_000 })).toBe(0)
  })

  it('has none for an asset imported from financial data', () => {
    expect(seededDownPayment(financed, true)).toBeUndefined()
    expect(seededDownPayment({ ...financed, down_payment: 10 }, true)).toBeUndefined()
  })

  it('has none for an asset that is not financed or has no loan yet', () => {
    expect(seededDownPayment({ ...financed, status: 'fully_owned' })).toBeUndefined()
    expect(seededDownPayment({ ...financed, outstanding_balance: undefined })).toBeUndefined()
  })
})

describe('tangibleAssetComplete', () => {
  it('needs a value', () => {
    expect(tangibleAssetComplete({ ...base, value: undefined })).toBe(false)
    expect(tangibleAssetComplete({ ...base, value: 0 })).toBe(false)
    expect(tangibleAssetComplete({ ...base, value: 1000 })).toBe(true)
  })

  it('needs a balance owed when financed', () => {
    const financed = { ...base, status: 'financed' as const, remaining_term: 10 }
    expect(tangibleAssetComplete({ ...financed, outstanding_balance: undefined })).toBe(false)
    expect(tangibleAssetComplete({ ...financed, outstanding_balance: 0 })).toBe(false)
    expect(tangibleAssetComplete({ ...financed, outstanding_balance: 600 })).toBe(true)
  })

  // Without either the engine would never repay the loan.
  it('needs a term or an installment when financed', () => {
    const financed = { ...base, status: 'financed' as const, outstanding_balance: 600 }
    const none = { installment_amount: undefined, remaining_term: undefined }
    expect(tangibleAssetComplete({ ...financed, ...none })).toBe(false)
    expect(tangibleAssetComplete({ ...financed, installment_amount: 0, remaining_term: 0 })).toBe(
      false,
    )
    expect(tangibleAssetComplete({ ...financed, ...none, installment_amount: 50 })).toBe(true)
    expect(tangibleAssetComplete({ ...financed, ...none, remaining_term: 1 })).toBe(true)
    expect(tangibleAssetComplete({ ...base, ...none, value: 1000 })).toBe(true)
  })
})

describe('an imported asset has no purchase', () => {
  // A plan from September 2026 to 2040, for someone born in March 1980.
  const range = planRangeOf(
    { start_date: '2026-09-01', end_date: '2040-01-01' },
    new Date(1980, 2, 15),
  )
  const timing = (overrides: Partial<TangibleAssetTiming> = {}): TangibleAssetTiming => ({
    purchase: 'immediately',
    purchase_year: undefined,
    purchase_month: undefined,
    purchase_age: undefined,
    sale: 'never',
    sale_year: undefined,
    sale_month: undefined,
    sale_age: undefined,
    ...overrides,
  })
  // A purchase stored on an imported asset, after the plan's last year.
  const stale = timing({ purchase: 'at_specific_date', purchase_year: 2090, purchase_month: 1 })

  it('a purchase left on an imported asset does not block saving', () => {
    expect(tangibleAssetTimingValid(range, stale)).toBe(false)
    expect(tangibleAssetTimingValid(range, stale, true)).toBe(true)
    expect(tangibleAssetTimingValid(range, timing({ purchase: 'when_age_is' }), true)).toBe(true)
  })

  it('an asset added in the plan needs a complete purchase within the plan', () => {
    expect(tangibleAssetTimingValid(range, timing())).toBe(true)
    expect(tangibleAssetTimingValid(range, timing({ purchase: 'at_specific_date' }))).toBe(false)
    const in2030 = timing({ purchase: 'at_specific_date', purchase_year: 2030, purchase_month: 6 })
    expect(tangibleAssetTimingValid(range, in2030)).toBe(true)
  })

  it('the sale of an imported asset is checked', () => {
    expect(tangibleAssetTimingValid(range, timing({ sale: 'at_specific_date' }), true)).toBe(false)
    const before = timing({ sale: 'at_specific_date', sale_year: 2020, sale_month: 1 })
    expect(tangibleAssetTimingValid(range, before, true)).toBe(false)
    const in2030 = timing({ sale: 'at_specific_date', sale_year: 2030, sale_month: 6 })
    expect(tangibleAssetTimingValid(range, in2030, true)).toBe(true)
  })

  it('saving an imported asset drops a purchase it still carries', () => {
    expect(storedPurchase(stale, true)).toEqual({})
  })

  it('an asset added in the plan stores its purchase', () => {
    expect(storedPurchase(stale, false)).toEqual({
      purchase: 'at_specific_date',
      purchase_year: 2090,
      purchase_month: 1,
      purchase_age: undefined,
    })
    expect(storedPurchase(timing({ purchase: 'when_age_is', purchase_age: 50 }), false)).toEqual({
      purchase: 'when_age_is',
      purchase_year: undefined,
      purchase_month: undefined,
      purchase_age: 50,
    })
    expect(storedPurchase(timing(), false)).toEqual({})
  })
})

describe("the pay-off of a financed asset's loan", () => {
  const range = planRangeOf(
    { start_date: '2026-09-01', end_date: '2040-01-01' },
    new Date(1980, 2, 15),
  )
  const loan = (overrides: Partial<Parameters<typeof loanPayOffValid>[1]> = {}) => ({
    purchase: 'at_specific_date' as const,
    purchase_year: 2028,
    purchase_month: 6,
    purchase_age: undefined,
    pay_off: 'at_specific_date' as const,
    pay_off_year: 2028,
    pay_off_month: 6,
    ...overrides,
  })

  it('may fall in the purchase month, not before it', () => {
    expect(loanPayOffValid(range, loan(), false)).toBe(true)
    const early = loan({ pay_off_month: 5 })
    expect(loanPayOffBeforePurchase(range, early, false)).toBe(true)
    expect(loanPayOffValid(range, early, false)).toBe(false)
  })

  it('is checked against the birthday month of a purchase age', () => {
    // 50 in March 2030.
    const at50 = { purchase: 'when_age_is' as const, purchase_age: 50, pay_off_year: 2030 }
    expect(loanPayOffValid(range, loan({ ...at50, pay_off_month: 3 }), false)).toBe(true)
    expect(loanPayOffValid(range, loan({ ...at50, pay_off_month: 2 }), false)).toBe(false)
  })

  it('ignores a purchase left on an imported asset', () => {
    expect(loanPayOffValid(range, loan({ pay_off_month: 5 }), true)).toBe(true)
  })

  it('needs its year and month, in or after the first month of the plan', () => {
    expect(loanPayOffValid(range, loan({ pay_off_month: undefined }), false)).toBe(false)
    const before = loan({ purchase: 'immediately', pay_off_year: 2026, pay_off_month: 8 })
    expect(loanPayOffValid(range, before, false)).toBe(false)
    expect(loanPayOffValid(range, { ...before, pay_off_month: 9 }, false)).toBe(true)
  })

  it('needs no date at term', () => {
    expect(loanPayOffValid(range, loan({ pay_off: 'at_term', pay_off_month: 1 }), false)).toBe(true)
  })
})
