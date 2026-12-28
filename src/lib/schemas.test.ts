import { addMessages, init } from 'svelte-i18n'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import en from './locales/en.json'
import { isPlanOutdated } from './plan-base'
import {
  ageRangeEmpty,
  expenseSchema,
  incomeSchema,
  profileInvestmentSchema,
  profileLiabilitySchema,
  profileSchema,
  profileTangibleAssetSchema,
  remainingTermUnitSchema,
  repairStoredData,
  snapshotSchema,
  storedDataSchema,
  timingComplete,
  transferSchema,
} from './schemas'
import type { CashFlowEnd, CashFlowStart, Expense, Income, Transfer } from './schemas'

// The temporal refinement resolves its error messages through svelte-i18n at
// parse time, so the locale must be initialized before any failing parse.
addMessages('en', en)
init({ fallbackLocale: 'en', initialLocale: 'en' })

interface TimingVariant<M> {
  mode: M
  year?: number
  month?: number
  age?: number
}

const startVariants: TimingVariant<CashFlowStart>[] = [
  { mode: 'immediately' },
  { mode: 'at_specific_date', year: 2030, month: 6 },
  { mode: 'at_specific_date', year: 2030 },
  { mode: 'at_specific_date', month: 6 },
  { mode: 'at_specific_date' },
  { mode: 'when_age_is', age: 40 },
  { mode: 'when_age_is' },
]

const endVariants: TimingVariant<CashFlowEnd>[] = [
  { mode: 'never' },
  { mode: 'at_specific_date', year: 2040, month: 12 },
  { mode: 'at_specific_date', year: 2040 },
  { mode: 'at_specific_date', month: 12 },
  { mode: 'at_specific_date' },
  { mode: 'when_age_is', age: 60 },
  { mode: 'when_age_is' },
]

function label(variant: TimingVariant<CashFlowStart | CashFlowEnd>): string {
  const fields = [
    variant.year !== undefined ? 'year' : undefined,
    variant.month !== undefined ? 'month' : undefined,
    variant.age !== undefined ? 'age' : undefined,
  ].filter((f) => f !== undefined)
  return `${variant.mode}(${fields.join('+') || 'no fields'})`
}

describe('timingComplete', () => {
  it('requires year and month for at_specific_date', () => {
    expect(timingComplete('at_specific_date', 2030, 6, undefined)).toBe(true)
    expect(timingComplete('at_specific_date', 2030, undefined, undefined)).toBe(false)
    expect(timingComplete('at_specific_date', undefined, 6, undefined)).toBe(false)
    expect(timingComplete('at_specific_date', undefined, undefined, undefined)).toBe(false)
  })

  it('requires age for when_age_is', () => {
    expect(timingComplete('when_age_is', undefined, undefined, 40)).toBe(true)
    expect(timingComplete('when_age_is', undefined, undefined, undefined)).toBe(false)
  })

  it('is always complete for modes without extra fields', () => {
    expect(timingComplete('immediately', undefined, undefined, undefined)).toBe(true)
    expect(timingComplete('never', undefined, undefined, undefined)).toBe(true)
  })

  describe('matches the cashFlowTemporalRefinement accept/reject behavior', () => {
    for (const start of startVariants) {
      for (const end of endVariants) {
        it(`start=${label(start)} end=${label(end)}`, () => {
          const income = {
            id: 'income-1',
            name: 'Salary',
            amount: 1000,
            frequency: 'monthly' as const,
            change_over_time: 'none' as const,
            start: start.mode,
            start_year: start.year,
            start_month: start.month,
            start_age: start.age,
            end: end.mode,
            end_year: end.year,
            end_month: end.month,
            end_age: end.age,
          }
          const expected =
            timingComplete(start.mode, start.year, start.month, start.age) &&
            timingComplete(end.mode, end.year, end.month, end.age)
          expect(incomeSchema.safeParse(income).success).toBe(expected)
        })
      }
    }
  })
})

const baseIncome: Income = {
  id: 'income-1',
  name: 'Salary',
  amount: 1000,
  schedule: 'recurring',
  frequency: 'monthly',
  start: 'immediately',
  end: 'never',
  change_over_time: 'none',
}

const baseExpense: Expense = {
  id: 'expense-1',
  name: 'Rent',
  amount: 500,
  schedule: 'recurring',
  frequency: 'monthly',
  start: 'immediately',
  end: 'never',
  change_over_time: 'none',
}

const baseTransfer: Transfer = {
  id: 'transfer-1',
  name: 'Monthly savings',
  from_asset_id: 'cash',
  to_asset_id: 'investment-1',
  amount: 200,
  schedule: 'recurring',
  frequency: 'monthly',
  start: 'immediately',
  end: 'never',
  change_over_time: 'none',
}

interface TemporalFields {
  start?: Income['start']
  start_year?: number
  start_month?: number
  end?: Income['end']
  end_year?: number
  end_month?: number
}

const sameYearInverted: TemporalFields = {
  start: 'at_specific_date',
  start_year: 2030,
  start_month: 8,
  end: 'at_specific_date',
  end_year: 2030,
  end_month: 3,
}

describe('repeat_every on a recurring cash flow', () => {
  it.each([
    [1, true],
    [3, true],
    [0, false],
    [1.5, false],
    [-2, false],
  ])('%s is valid: %s', (repeat_every, expected) => {
    expect(incomeSchema.safeParse({ ...baseIncome, repeat_every }).success).toBe(expected)
    expect(expenseSchema.safeParse({ ...baseExpense, repeat_every }).success).toBe(expected)
    expect(transferSchema.safeParse({ ...baseTransfer, repeat_every }).success).toBe(expected)
    const incomes = [{ id: 'i1', amount: 1, frequency: 'monthly', repeat_every }]
    expect(snapshotSchema.safeParse({ date: '2026-07-02', incomes }).success).toBe(expected)
  })
})

describe('cash flow month order validation', () => {
  it('rejects an income with start month after end month in the same year', () => {
    const result = incomeSchema.safeParse({ ...baseIncome, ...sameYearInverted })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues).toHaveLength(1)
      expect(result.error.issues[0].path).toEqual(['end_month'])
      expect(result.error.issues[0].message).toBe(
        'End month must not be before start month in the same year',
      )
    }
  })

  it('rejects an expense with start month after end month in the same year', () => {
    const result = expenseSchema.safeParse({ ...baseExpense, ...sameYearInverted })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0].path).toEqual(['end_month'])
    }
  })

  it('rejects a recurring transfer with start month after end month in the same year', () => {
    const result = transferSchema.safeParse({ ...baseTransfer, ...sameYearInverted })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0].path).toEqual(['end_month'])
    }
  })

  it('accepts a same-year range with start month before end month', () => {
    const result = incomeSchema.safeParse({
      ...baseIncome,
      ...sameYearInverted,
      start_month: 3,
      end_month: 8,
    })
    expect(result.success).toBe(true)
  })

  it('accepts a same-year range starting and ending in the same month', () => {
    const result = incomeSchema.safeParse({
      ...baseIncome,
      ...sameYearInverted,
      start_month: 6,
      end_month: 6,
    })
    expect(result.success).toBe(true)
  })

  it('accepts a later start month when the end year is later', () => {
    const result = incomeSchema.safeParse({
      ...baseIncome,
      ...sameYearInverted,
      end_year: 2031,
    })
    expect(result.success).toBe(true)
  })

  it('accepts an open-ended cash flow regardless of start month', () => {
    const result = incomeSchema.safeParse({
      ...baseIncome,
      start: 'at_specific_date',
      start_year: 2030,
      start_month: 12,
      end: 'never',
    })
    expect(result.success).toBe(true)
  })

  it('accepts an age-based end regardless of start month', () => {
    const result = incomeSchema.safeParse({
      ...baseIncome,
      start: 'at_specific_date',
      start_year: 2030,
      start_month: 12,
      end: 'when_age_is',
      end_age: 65,
    })
    expect(result.success).toBe(true)
  })
})

describe('age range validation', () => {
  const sameAge = { start: 'when_age_is', start_age: 45, end: 'when_age_is', end_age: 45 }

  it('rejects a range from an age to the same or an earlier age, which has no month to run', () => {
    for (const end_age of [45, 44]) {
      const result = incomeSchema.safeParse({ ...baseIncome, ...sameAge, end_age })
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.error.issues).toHaveLength(1)
        expect(result.error.issues[0].path).toEqual(['end_age'])
        expect(result.error.issues[0].message).toBe('End age must be after the start age')
      }
    }
    expect(transferSchema.safeParse({ ...baseTransfer, ...sameAge }).success).toBe(false)
  })

  it('accepts an end age after the start age', () => {
    expect(incomeSchema.safeParse({ ...baseIncome, ...sameAge, end_age: 46 }).success).toBe(true)
  })

  it('says when a range of ages is empty', () => {
    expect(ageRangeEmpty('when_age_is', 45, 'when_age_is', 45)).toBe(true)
    expect(ageRangeEmpty('when_age_is', 45, 'when_age_is', 44)).toBe(true)
    expect(ageRangeEmpty('when_age_is', 45, 'when_age_is', 46)).toBe(false)
    expect(ageRangeEmpty('when_age_is', 45, 'never', undefined)).toBe(false)
    expect(ageRangeEmpty('when_age_is', undefined, 'when_age_is', 45)).toBe(false)
    expect(ageRangeEmpty('immediately', 45, 'when_age_is', 45)).toBe(false)
  })
})

describe('profileSchema birth date', () => {
  it('accepts a month and year as a date', () => {
    expect(
      profileSchema.safeParse({ name: 'A', email: 'a@b.c', birth_date: '1965-06-01' }).success,
    ).toBe(true)
  })

  it('rejects a bare year or a month out of range', () => {
    for (const birth_date of ['1965', '1965-13-01', '1965-00-01', '06/1965']) {
      const result = profileSchema.safeParse({ name: 'A', email: 'a@b.c', birth_date })
      expect(result.success).toBe(false)
      if (!result.success)
        expect(result.error.issues.map((i) => i.path)).toContainEqual(['birth_date'])
    }
  })
})

describe('repairStoredData: entry fee types from before Fixed / Percentage', () => {
  it('reads an old payment type as a percentage, in a profile, a plan and its base', () => {
    const fund = (type: string) => ({
      id: 'i1',
      name: 'Fund',
      balance: 0,
      apy: 5,
      entry_fee: 2,
      entry_fee_type: type,
    })
    const stored = {
      profile: { investments: [fund('upfront')] },
      portfolios: [
        { investments: [fund('forty-sixty')], base: { investments: [fund('ongoing')] } },
      ],
    }
    repairStoredData(stored)
    expect(stored.profile.investments[0].entry_fee_type).toBe('percentage')
    expect(stored.portfolios[0].investments[0].entry_fee_type).toBe('percentage')
    expect(stored.portfolios[0].base.investments[0].entry_fee_type).toBe('percentage')
  })
})

describe('repairStoredData: a start of now', () => {
  it('starts when the projection starts, in a profile, a plan and its base', () => {
    const items = () => ({
      incomes: [{ ...baseIncome, start: 'now' }],
      investments: [{ id: 'i1', name: 'Fund', balance: 0, apy: 5, start: 'now' }],
      tangible_assets: [
        { id: 't1', name: 'Car', value: 1, status: 'fully_owned', purchase: 'now' },
      ],
    })
    const stored = { profile: items(), portfolios: [{ ...items(), base: items() }] }
    repairStoredData(stored)
    for (const owner of [stored.profile, stored.portfolios[0], stored.portfolios[0].base]) {
      expect(owner.incomes[0].start).toBe('immediately')
      expect(owner.investments[0].start).toBe('immediately')
      expect(owner.tangible_assets[0].purchase).toBe('immediately')
    }
  })

  it('is not a start the schema accepts', () => {
    expect(incomeSchema.safeParse({ ...baseIncome, start: 'now' }).success).toBe(false)
  })
})

describe('repairStoredData: property tax stored as a rate', () => {
  it('becomes the yearly amount that rate was, in a profile, a plan and its base', () => {
    const house = (): Record<string, unknown> => ({
      id: 't1',
      name: 'House',
      value: 200_000,
      status: 'fully_owned',
      property_tax_rate: 0.5,
    })
    const stored = {
      profile: { tangible_assets: [house()] },
      portfolios: [{ tangible_assets: [house()], base: { tangible_assets: [house()] } }],
    }
    repairStoredData(stored)
    const expected = {
      id: 't1',
      name: 'House',
      value: 200_000,
      status: 'fully_owned',
      property_tax: 1000,
    }
    expect(stored.profile.tangible_assets[0]).toEqual(expected)
    expect(stored.portfolios[0].tangible_assets[0]).toEqual(expected)
    expect(stored.portfolios[0].base.tangible_assets[0]).toEqual(expected)
  })
})

describe('repairStoredData: a loan term stored as 0', () => {
  const loan = {
    id: 'liab-1',
    name: 'Loan',
    outstanding_balance: 1000,
    installment_frequency: 'monthly',
    annual_rate: 0,
    installment_amount: 100,
    remaining_term: 0,
  }
  const flat = {
    id: 'asset-1',
    name: 'Flat',
    value: 5000,
    status: 'financed',
    outstanding_balance: 1000,
    installment_frequency: 'monthly',
    annual_rate: 0,
    installment_amount: 100,
    remaining_term: 0,
  }
  const financialData = () => ({
    cash_amount: 0,
    investments: [],
    incomes: [],
    expenses: [],
    transfers: [],
    liabilities: [{ ...loan }],
    tangible_assets: [{ ...flat }],
  })

  it('drops it from financial data, plans, their bases and snapshots', () => {
    const stored = {
      lastUpdated: 1,
      profile: {
        name: 'Test',
        email: '',
        ...financialData(),
        snapshots: [
          {
            date: '2026-01-01',
            liabilities: [{ id: 'liab-1', outstanding_balance: 1000, remaining_term: 0 }],
            tangible_assets: [
              { id: 'asset-1', value: 5000, outstanding_balance: 1000, remaining_term: 0 },
            ],
            incomes: [],
            expenses: [],
          },
        ],
      },
      portfolios: [
        {
          id: 'portfolio-1',
          name: 'Plan',
          start_date: '2026-01-01',
          end_date: '2060-01-01',
          inflation_rate: 2,
          ...financialData(),
          base: financialData(),
        },
      ],
    }
    const repaired = storedDataSchema.parse(repairStoredData(stored))
    const plan = repaired.portfolios[0]
    const snapshot = repaired.profile.snapshots?.[0]
    expect(repaired.profile.liabilities?.[0].remaining_term).toBeUndefined()
    expect(repaired.profile.tangible_assets?.[0].remaining_term).toBeUndefined()
    expect(plan.liabilities?.[0].remaining_term).toBeUndefined()
    expect(plan.tangible_assets?.[0].remaining_term).toBeUndefined()
    expect(plan.base.liabilities?.[0].remaining_term).toBeUndefined()
    expect(plan.base.tangible_assets?.[0].remaining_term).toBeUndefined()
    expect(snapshot?.liabilities?.[0].remaining_term).toBeUndefined()
    expect(snapshot?.tangible_assets?.[0].remaining_term).toBeUndefined()
  })

  it('leaves a real term alone', () => {
    const stored = {
      lastUpdated: 1,
      profile: { name: 'Test', email: '', liabilities: [{ ...loan, remaining_term: 4 }] },
      portfolios: [],
    }
    const repaired = storedDataSchema.parse(repairStoredData(stored))
    expect(repaired.profile.liabilities?.[0].remaining_term).toBe(4)
  })
})

describe('repairStoredData: inverted cash-flow months', () => {
  function storedWithInverted() {
    return {
      lastUpdated: 1,
      profile: { name: 'Test', email: '' },
      portfolios: [
        {
          id: 'portfolio-1',
          name: 'Plan',
          start_date: '2026-01-01',
          end_date: '2060-01-01',
          inflation_rate: 2,
          incomes: [{ ...baseIncome, ...sameYearInverted }],
          expenses: [{ ...baseExpense, ...sameYearInverted }],
          transfers: [{ ...baseTransfer, ...sameYearInverted }],
        },
      ],
    }
  }

  it('swaps inverted same-year months everywhere so stored data still parses', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const repaired = storedDataSchema.parse(repairStoredData(storedWithInverted()))
    const plan = repaired.portfolios[0]
    expect(plan.incomes?.[0]).toMatchObject({ start_month: 3, end_month: 8 })
    expect(plan.expenses?.[0]).toMatchObject({ start_month: 3, end_month: 8 })
    expect(plan.transfers?.[0]).toMatchObject({ start_month: 3, end_month: 8 })
    expect(warn).toHaveBeenCalledTimes(3)
    warn.mockRestore()
  })

  it('leaves an ordered same-year range untouched', () => {
    const stored = storedWithInverted()
    stored.portfolios[0].incomes[0].start_month = 3
    stored.portfolios[0].incomes[0].end_month = 8
    repairStoredData(stored)
    expect(stored.portfolios[0].incomes[0]).toMatchObject({ start_month: 3, end_month: 8 })
  })

  it('leaves months in different years untouched', () => {
    const stored = storedWithInverted()
    stored.portfolios[0].incomes[0].end_year = 2031
    repairStoredData(stored)
    expect(stored.portfolios[0].incomes[0]).toMatchObject({ start_month: 8, end_month: 3 })
  })

  it('passes through data that is not a stored-data object', () => {
    expect(repairStoredData(undefined)).toBe(undefined)
    expect(repairStoredData('not an object')).toBe('not an object')
    expect(repairStoredData({ profile: 'malformed', portfolios: 42 })).toEqual({
      profile: 'malformed',
      portfolios: 42,
    })
  })
})

describe('repairStoredData: unfinished transfers', () => {
  it('drops transfers with an empty endpoint so stored data still parses (#305)', () => {
    const stored = {
      lastUpdated: 1,
      profile: {
        name: 'Test',
        email: '',
        transfers: [baseTransfer, { ...baseTransfer, id: 'unfinished', to_asset_id: '' }],
      },
      portfolios: [],
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const repaired = storedDataSchema.parse(repairStoredData(stored))
    expect(repaired.profile.transfers?.map((t) => t.id)).toEqual([baseTransfer.id])
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})

describe('repairStoredData: snapshots', () => {
  it('leaves cash flows a snapshot never recorded unrecorded', () => {
    const repaired = storedDataSchema.parse(
      repairStoredData({
        lastUpdated: 1,
        profile: {
          name: 'Test',
          email: '',
          incomes: [{ ...baseIncome, amount: 4_000, frequency: 'monthly' }],
          expenses: [{ ...baseExpense, amount: 1_000, frequency: 'monthly' }],
          snapshots: [{ date: '2026-01-01', cash_amount: 1_000 }],
        },
        portfolios: [],
      }),
    )
    expect(repaired.profile.snapshots?.[0]).toEqual({ date: '2026-01-01', cash_amount: 1_000 })
  })
})

describe('planned timing refinement', () => {
  const investment = { id: 'i1', name: 'Fund', balance: 100, apy: 5 }
  const asset = { id: 't1', name: 'House', value: 100, status: 'fully_owned' as const }

  it('requires a year and month for an investment starting at a specific date', () => {
    const result = profileInvestmentSchema.safeParse({ ...investment, start: 'at_specific_date' })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.map((i) => i.path)).toContainEqual(['start_year'])
      expect(result.error.issues.map((i) => i.path)).toContainEqual(['start_month'])
    }
  })

  it('requires an age for an investment exiting when age is', () => {
    const result = profileInvestmentSchema.safeParse({ ...investment, exit: 'when_age_is' })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.map((i) => i.path)).toContainEqual(['exit_age'])
    }
  })

  it('accepts an investment with complete timing, and one with none at all', () => {
    expect(
      profileInvestmentSchema.safeParse({
        ...investment,
        start: 'at_specific_date',
        start_year: 2030,
        start_month: 5,
        exit: 'when_age_is',
        exit_age: 65,
      }).success,
    ).toBe(true)
    expect(profileInvestmentSchema.safeParse(investment).success).toBe(true)
  })

  it('requires a year and month for a purchase at a specific date', () => {
    const result = profileTangibleAssetSchema.safeParse({ ...asset, purchase: 'at_specific_date' })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.map((i) => i.path)).toContainEqual(['purchase_year'])
      expect(result.error.issues.map((i) => i.path)).toContainEqual(['purchase_month'])
    }
  })

  it('requires an age for a sale when age is', () => {
    const result = profileTangibleAssetSchema.safeParse({ ...asset, sale: 'when_age_is' })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.map((i) => i.path)).toContainEqual(['sale_age'])
    }
  })

  it('accepts a tangible asset with complete timing, and one with none at all', () => {
    expect(
      profileTangibleAssetSchema.safeParse({
        ...asset,
        purchase: 'at_specific_date',
        purchase_year: 2030,
        purchase_month: 5,
        sale: 'at_specific_date',
        sale_year: 2040,
        sale_month: 2,
      }).success,
    ).toBe(true)
    expect(profileTangibleAssetSchema.safeParse(asset).success).toBe(true)
  })

  it('rejects a negative property tax, which would pay cash in', () => {
    const house = { id: 't1', name: 'House', value: 1000, status: 'fully_owned' }
    expect(profileTangibleAssetSchema.safeParse({ ...house, property_tax: -20 }).success).toBe(
      false,
    )
    expect(profileTangibleAssetSchema.safeParse({ ...house, property_tax: 0 }).success).toBe(true)
  })
})

describe('profileTangibleAssetSchema financed refinement', () => {
  const financed = {
    id: 'asset-1',
    name: 'House',
    value: 1_000_000,
    status: 'financed' as const,
    outstanding_balance: 500_000,
    installment_frequency: 'monthly' as const,
    annual_rate: 4.5,
    installment_amount: 2_500,
    remaining_term: 25,
  }

  it('accepts a fully populated financed asset', () => {
    expect(profileTangibleAssetSchema.safeParse(financed).success).toBe(true)
  })

  it('accepts a fully-owned asset without any financing fields', () => {
    const result = profileTangibleAssetSchema.safeParse({
      id: 'asset-2',
      name: 'Car',
      value: 15_000,
      status: 'fully_owned',
    })
    expect(result.success).toBe(true)
  })

  const requiredWhenFinanced = [
    'outstanding_balance',
    'installment_frequency',
    'annual_rate',
    'installment_amount',
  ] as const

  for (const field of requiredWhenFinanced) {
    it(`requires ${field} when financed`, () => {
      const { [field]: _omitted, ...withoutField } = financed
      const result = profileTangibleAssetSchema.safeParse(withoutField)
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.error.issues.map((i) => i.path)).toContainEqual([field])
      }
    })
  }

  it('accepts a financed asset without a term', () => {
    const { remaining_term: _omitted, ...withoutTerm } = financed
    expect(profileTangibleAssetSchema.safeParse(withoutTerm).success).toBe(true)
  })

  it('rejects a term of 0 on a financed asset', () => {
    const result = profileTangibleAssetSchema.safeParse({ ...financed, remaining_term: 0 })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.map((i) => i.path)).toContainEqual(['remaining_term'])
    }
  })
})

describe('transferSchema refinement', () => {
  const oneTime: Transfer = {
    id: 'transfer-1',
    name: 'Deposit',
    from_asset_id: 'cash',
    to_asset_id: 'inv-1',
    amount: 1000,
    schedule: 'one_time',
    transaction_year: 2030,
    transaction_month: 6,
  }

  it('accepts a valid one-time transfer', () => {
    expect(transferSchema.safeParse(oneTime).success).toBe(true)
  })

  it('rejects empty endpoints', () => {
    for (const field of ['from_asset_id', 'to_asset_id'] as const) {
      const result = transferSchema.safeParse({ ...oneTime, [field]: '' })
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.error.issues.map((i) => i.path)).toContainEqual([field])
        // Localized like every other refinement, not Zod's default English.
        expect(result.error.issues[0].message).toBe('From and To must both be chosen')
      }
    }
  })

  it('requires a tax rate once the transfer deducts tax', () => {
    const result = transferSchema.safeParse({ ...oneTime, deduct_tax: true })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.map((i) => i.path)).toContainEqual(['tax_rate'])
    }
    expect(transferSchema.safeParse({ ...oneTime, deduct_tax: true, tax_rate: 15 }).success).toBe(
      true,
    )
  })

  it('rejects identical endpoints', () => {
    const result = transferSchema.safeParse({ ...oneTime, to_asset_id: 'cash' })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.map((i) => i.path)).toContainEqual(['to_asset_id'])
    }
  })

  it('requires transaction year and month for one-time transfers', () => {
    const { transaction_year: _y, transaction_month: _m, ...bare } = oneTime
    const result = transferSchema.safeParse(bare)
    expect(result.success).toBe(false)
    if (!result.success) {
      const paths = result.error.issues.map((i) => i.path)
      expect(paths).toContainEqual(['transaction_year'])
      expect(paths).toContainEqual(['transaction_month'])
    }
  })

  it('requires frequency, start, end, and change_over_time for recurring transfers', () => {
    const result = transferSchema.safeParse({
      id: 'transfer-2',
      name: 'Savings',
      from_asset_id: 'cash',
      to_asset_id: 'inv-1',
      amount: 100,
      schedule: 'recurring',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      const paths = result.error.issues.map((i) => i.path)
      for (const field of ['frequency', 'start', 'end', 'change_over_time']) {
        expect(paths).toContainEqual([field])
      }
    }
  })

  it('re-checks the nested temporal refinement for recurring transfers', () => {
    const result = transferSchema.safeParse({
      id: 'transfer-3',
      name: 'Savings',
      from_asset_id: 'cash',
      to_asset_id: 'inv-1',
      amount: 100,
      schedule: 'recurring',
      frequency: 'monthly',
      start: 'at_specific_date',
      end: 'never',
      change_over_time: 'none',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      const paths = result.error.issues.map((i) => i.path)
      expect(paths).toContainEqual(['start_year'])
      expect(paths).toContainEqual(['start_month'])
    }
  })
})

describe('cashFlowSchema schedule refinement', () => {
  const oneTime: Expense = {
    id: 'expense-1',
    name: 'New car',
    amount: 30_000,
    schedule: 'one_time',
    transaction_year: 2030,
    transaction_month: 4,
  }

  it('accepts a valid one-time expense and income', () => {
    expect(expenseSchema.safeParse(oneTime).success).toBe(true)
    expect(incomeSchema.safeParse({ ...oneTime, name: 'Bonus' }).success).toBe(true)
  })

  it('requires transaction year and month for one-time cash flows', () => {
    const { transaction_year: _y, transaction_month: _m, ...bare } = oneTime
    const result = expenseSchema.safeParse(bare)
    expect(result.success).toBe(false)
    if (!result.success) {
      const paths = result.error.issues.map((i) => i.path)
      expect(paths).toContainEqual(['transaction_year'])
      expect(paths).toContainEqual(['transaction_month'])
    }
  })

  it('requires frequency, start, end, and change_over_time for recurring cash flows', () => {
    const result = incomeSchema.safeParse({
      id: 'income-1',
      name: 'Salary',
      amount: 1000,
      schedule: 'recurring',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      const paths = result.error.issues.map((i) => i.path)
      for (const field of ['frequency', 'start', 'end', 'change_over_time']) {
        expect(paths).toContainEqual([field])
      }
    }
  })

  it('re-checks the nested temporal refinement for recurring cash flows', () => {
    const result = expenseSchema.safeParse({
      id: 'expense-1',
      name: 'Rent',
      amount: 500,
      schedule: 'recurring',
      frequency: 'monthly',
      start: 'at_specific_date',
      end: 'never',
      change_over_time: 'none',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      const paths = result.error.issues.map((i) => i.path)
      expect(paths).toContainEqual(['start_year'])
      expect(paths).toContainEqual(['start_month'])
    }
  })

  it('defaults a missing schedule to recurring so stored data keeps parsing', () => {
    const result = expenseSchema.safeParse({
      id: 'expense-1',
      name: 'Rent',
      amount: 500,
      frequency: 'monthly',
      start: 'immediately',
      end: 'never',
      change_over_time: 'none',
    })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.schedule).toBe('recurring')
  })

  it('rejects an unknown schedule', () => {
    expect(expenseSchema.safeParse({ ...oneTime, schedule: 'sometimes' }).success).toBe(false)
  })
})

describe('remainingTermUnitSchema', () => {
  it('accepts years and months', () => {
    expect(remainingTermUnitSchema.safeParse('years').success).toBe(true)
    expect(remainingTermUnitSchema.safeParse('months').success).toBe(true)
  })

  it('rejects anything else', () => {
    expect(remainingTermUnitSchema.safeParse('fortnights').success).toBe(false)
    expect(remainingTermUnitSchema.safeParse(undefined).success).toBe(false)
  })

  it('accepts an explicit unit on a financed tangible asset', () => {
    expect(
      profileTangibleAssetSchema.safeParse({
        id: 'asset-1',
        name: 'House',
        value: 1_000_000,
        status: 'financed',
        outstanding_balance: 500_000,
        installment_frequency: 'monthly',
        annual_rate: 4.5,
        installment_amount: 2_500,
        remaining_term: 180,
        remaining_term_unit: 'months',
      }).success,
    ).toBe(true)
  })

  it('accepts an explicit unit on a liability', () => {
    expect(
      profileLiabilitySchema.safeParse({
        id: 'liab-1',
        name: 'Car loan',
        outstanding_balance: 20_000,
        installment_frequency: 'monthly',
        annual_rate: 6,
        installment_amount: 400,
        remaining_term: 48,
        remaining_term_unit: 'months',
      }).success,
    ).toBe(true)
  })

  it('treats an absent unit as valid (defaults to years for back-compat)', () => {
    expect(
      profileLiabilitySchema.safeParse({
        id: 'liab-1',
        name: 'Car loan',
        outstanding_balance: 20_000,
        installment_frequency: 'monthly',
        annual_rate: 6,
        installment_amount: 400,
        remaining_term: 4,
      }).success,
    ).toBe(true)
  })

  it('rejects an invalid unit on a financed tangible asset', () => {
    const result = profileTangibleAssetSchema.safeParse({
      id: 'asset-1',
      name: 'House',
      value: 1_000_000,
      status: 'financed',
      outstanding_balance: 500_000,
      installment_frequency: 'monthly',
      annual_rate: 4.5,
      installment_amount: 2_500,
      remaining_term: 180,
      remaining_term_unit: 'fortnights',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.map((i) => i.path)).toContainEqual(['remaining_term_unit'])
    }
  })
})

describe('profileLiabilitySchema timing', () => {
  const base = {
    id: 'liab-1',
    name: 'Car loan',
    outstanding_balance: 20_000,
    installment_frequency: 'monthly' as const,
    annual_rate: 6,
    installment_amount: 400,
    remaining_term: 4,
  }

  it('accepts a liability with no planned timing', () => {
    expect(profileLiabilitySchema.safeParse(base).success).toBe(true)
  })

  it('accepts a liability without a term', () => {
    const { remaining_term: _omitted, ...withoutTerm } = base
    expect(profileLiabilitySchema.safeParse(withoutTerm).success).toBe(true)
  })

  it('rejects a term of 0 or less', () => {
    for (const remaining_term of [0, -1]) {
      const result = profileLiabilitySchema.safeParse({ ...base, remaining_term })
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.error.issues.map((i) => i.path)).toContainEqual(['remaining_term'])
      }
    }
  })

  it('requires a year and month when starting at a specific date', () => {
    const result = profileLiabilitySchema.safeParse({ ...base, start: 'at_specific_date' })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.map((i) => i.path)).toContainEqual(['start_year'])
    }
  })

  it('requires a date when paying off at a specific date', () => {
    const result = profileLiabilitySchema.safeParse({ ...base, pay_off: 'at_specific_date' })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.map((i) => i.path)).toContainEqual(['pay_off_year'])
    }
  })

  it('accepts complete start and pay-off timing', () => {
    expect(
      profileLiabilitySchema.safeParse({
        ...base,
        start: 'at_specific_date',
        start_year: 2027,
        start_month: 1,
        pay_off: 'at_specific_date',
        pay_off_year: 2028,
        pay_off_month: 2,
      }).success,
    ).toBe(true)
  })
})

describe('profileLiabilitySchema interest type', () => {
  const base = {
    id: 'liab-1',
    name: 'Car loan',
    outstanding_balance: 20_000,
    installment_frequency: 'monthly' as const,
    annual_rate: 6,
    installment_amount: 400,
    remaining_term: 4,
  }

  it('accepts simple interest without a compounding frequency', () => {
    expect(profileLiabilitySchema.safeParse({ ...base, interest_type: 'simple' }).success).toBe(
      true,
    )
  })

  it('requires a compounding frequency for compound interest', () => {
    const result = profileLiabilitySchema.safeParse({ ...base, interest_type: 'compound' })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.map((i) => i.path)).toContainEqual(['compounding_frequency'])
    }
  })

  it('accepts compound interest with a compounding frequency', () => {
    expect(
      profileLiabilitySchema.safeParse({
        ...base,
        interest_type: 'compound',
        compounding_frequency: 'daily',
      }).success,
    ).toBe(true)
  })
})

describe('profileSchema language', () => {
  it('accepts a supported language', () => {
    expect(profileSchema.safeParse({ name: 'A', email: 'a@b.c', language: 'cs' }).success).toBe(
      true,
    )
    expect(profileSchema.safeParse({ name: 'A', email: 'a@b.c', language: 'en' }).success).toBe(
      true,
    )
  })

  it('rejects an unsupported language', () => {
    const result = profileSchema.safeParse({ name: 'A', email: 'a@b.c', language: 'hu' })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.map((i) => i.path)).toContainEqual(['language'])
    }
  })

  it('does not require a language (browser auto-detect remains the fallback)', () => {
    expect(profileSchema.safeParse({ name: 'A', email: 'a@b.c' }).success).toBe(true)
  })
})

describe('snapshotSchema date', () => {
  it('accepts a date-only ISO string', () => {
    expect(snapshotSchema.parse({ date: '2026-07-02' }).date).toBe('2026-07-02')
  })

  // Snapshot ordering, staleness and day counts all compare these strings
  // lexicographically, which only holds for zero-padded YYYY-MM-DD.
  it('rejects anything that is not a zero-padded YYYY-MM-DD', () => {
    expect(snapshotSchema.safeParse({ date: '2026-7-2' }).success).toBe(false)
    expect(snapshotSchema.safeParse({ date: '2026-07-02T10:00:00.000Z' }).success).toBe(false)
    expect(snapshotSchema.safeParse({ date: '02/07/2026' }).success).toBe(false)
    expect(snapshotSchema.safeParse({ date: '' }).success).toBe(false)
  })

  // A well-shaped but impossible date would sort past December lexicographically
  // and roll into a different month once parsed, silently shifting history.
  it('rejects a well-formed string that is not a real calendar date', () => {
    expect(snapshotSchema.safeParse({ date: '2026-13-40' }).success).toBe(false)
    expect(snapshotSchema.safeParse({ date: '2026-00-10' }).success).toBe(false)
    expect(snapshotSchema.safeParse({ date: '2026-02-30' }).success).toBe(false)
    expect(snapshotSchema.safeParse({ date: '2025-02-29' }).success).toBe(false)
  })

  it('accepts a leap day in a leap year', () => {
    expect(snapshotSchema.parse({ date: '2024-02-29' }).date).toBe('2024-02-29')
  })
})

// Everything downstream of the profile treats the snapshot list as sorted and
// one-entry-per-date: the history series takes the last point as the projection
// baseline, and the chart keys its dots by date. Only the write path used to
// normalize, so a hand-edited or imported backup could break both.
describe('profileSchema snapshot normalization', () => {
  const profile = { name: 'Alice', email: 'a@example.com' }

  it('sorts snapshots by date ascending', () => {
    const parsed = profileSchema.parse({
      ...profile,
      snapshots: [
        { date: '2026-03-01', cash_amount: 300 },
        { date: '2026-01-01', cash_amount: 100 },
        { date: '2026-02-01', cash_amount: 200 },
      ],
    })
    expect(parsed.snapshots?.map((s) => s.date)).toEqual(['2026-01-01', '2026-02-01', '2026-03-01'])
  })

  it('keeps the last of several snapshots sharing a date', () => {
    const parsed = profileSchema.parse({
      ...profile,
      snapshots: [
        { date: '2026-01-01', cash_amount: 100 },
        { date: '2026-01-01', cash_amount: 999 },
      ],
    })
    expect(parsed.snapshots).toEqual([{ date: '2026-01-01', cash_amount: 999 }])
  })

  it('normalizes the profile inside a stored payload too', () => {
    const parsed = storedDataSchema.parse({
      lastUpdated: 1,
      profile: {
        ...profile,
        snapshots: [
          { date: '2026-02-01', cash_amount: 2 },
          { date: '2026-01-01', cash_amount: 1 },
          { date: '2026-02-01', cash_amount: 3 },
        ],
      },
      portfolios: [],
    })
    expect(parsed.profile.snapshots).toEqual([
      { date: '2026-01-01', cash_amount: 1 },
      { date: '2026-02-01', cash_amount: 3 },
    ])
  })

  it('leaves a profile without snapshots alone', () => {
    expect(profileSchema.parse(profile).snapshots).toBeUndefined()
  })
})

// The cheap regression guard against schema changes invalidating existing
// localStorage: a realistic fully-populated payload must always parse. If a
// stricter rule is ever added, this fixture fails first — BEFORE real users
// hit the salvage path on load. (Valid data never resolves refinement
// messages, so no locale lookup happens on this path — though this suite
// initializes svelte-i18n above, so it does not prove that on its own.)
describe('storedDataSchema golden fixture', () => {
  it('parses a realistic fully-populated payload', () => {
    const golden = {
      lastUpdated: 1_784_000_000_000,
      profile: {
        name: 'Jane Doe',
        email: 'jane@example.com',
        birth_date: '1990-06-01',
        location: 'CZ',
        currency: 'CZK',
        cash_amount: 250_000,
        has_investments: true,
        has_tangible_assets: true,
        has_liabilities: true,
        investments: [
          {
            id: 'inv-1',
            name: 'ETF portfolio',
            balance: 800_000,
            apy: 7,
            ter: 0.2,
            entry_fee: 1,
            entry_fee_type: 'fixed',
            exit_fee: 0.5,
            exit_fee_type: 'percentage',
          },
        ],
        tangible_assets: [
          {
            id: 'asset-1',
            name: 'Apartment',
            value: 6_500_000,
            status: 'financed',
            outstanding_balance: 3_200_000,
            installment_frequency: 'monthly',
            annual_rate: 4.79,
            installment_amount: 18_500,
            remaining_term: 22,
            interest_type: 'compound',
            compounding_frequency: 'monthly',
            value_over_time: 'appreciate',
            value_rate: 1.5,
            property_tax: 900,
          },
          { id: 'asset-2', name: 'Car', value: 250_000, status: 'fully_owned' },
        ],
        liabilities: [
          {
            id: 'liab-1',
            name: 'Student loan',
            outstanding_balance: 120_000,
            installment_frequency: 'monthly',
            annual_rate: 3.5,
            installment_amount: 2_000,
            remaining_term: 6,
            interest_type: 'compound',
            compounding_frequency: 'monthly',
          },
        ],
        incomes: [
          {
            id: 'income-1',
            name: 'Salary',
            amount: 65_000,
            frequency: 'monthly',
            start: 'immediately',
            end: 'never',
            inflation_adjusted: true,
            change_over_time: 'increase_yearly',
            change_percentage: 2,
          },
        ],
        expenses: [
          {
            id: 'expense-1',
            name: 'Living costs',
            amount: 35_000,
            frequency: 'monthly',
            start: 'immediately',
            end: 'never',
            inflation_adjusted: true,
            change_over_time: 'none',
          },
        ],
        transfers: [
          {
            id: 'transfer-1',
            name: 'Monthly investing',
            from_asset_id: 'cash',
            to_asset_id: 'inv-1',
            amount: 10_000,
            schedule: 'recurring',
            frequency: 'monthly',
            start: 'immediately',
            end: 'never',
            inflation_adjusted: true,
            change_over_time: 'none',
          },
        ],
      },
      portfolios: [
        {
          id: 'portfolio-1',
          name: 'Retirement',
          notes: 'Base scenario',
          start_date: '2026-07-01',
          end_date: '2055-06-01',
          inflation_rate: 0.02,
          cash_amount: 200_000,
          // The plan's copies of financial data, planned timing included.
          investments: [
            {
              id: 'inv-1',
              name: 'ETF portfolio',
              balance: 800_000,
              apy: 7,
              start: 'at_specific_date',
              start_year: 2030,
              start_month: 5,
              exit: 'when_age_is',
              exit_age: 65,
            },
          ],
          tangible_assets: [
            {
              id: 'asset-1',
              name: 'Apartment',
              value: 6_500_000,
              status: 'financed',
              outstanding_balance: 3_200_000,
              installment_frequency: 'monthly',
              annual_rate: 4.79,
              installment_amount: 18_500,
              remaining_term: 22,
              interest_type: 'compound',
              compounding_frequency: 'monthly',
              purchase: 'at_specific_date',
              purchase_year: 2029,
              purchase_month: 3,
              sale: 'when_age_is',
              sale_age: 70,
              value_over_time: 'appreciate',
              value_rate: 1.5,
              property_tax: 900,
            },
          ],
          incomes: [
            {
              id: 'income-1',
              name: 'Salary',
              amount: 65_000,
              frequency: 'monthly',
              start: 'immediately',
              end: 'when_age_is',
              end_age: 65,
              change_over_time: 'increase_yearly',
              change_percentage: 2,
            },
          ],
          transfers: [
            {
              id: 'transfer-2',
              name: 'Sell the car',
              from_asset_id: 'asset-2',
              to_asset_id: 'cash',
              amount: 0,
              transfer_all: true,
              schedule: 'one_time',
              transaction_year: 2032,
              transaction_month: 6,
            },
          ],
          liabilities: [],
          expenses: [],
          base: {
            cash_amount: 200_000,
            investments: [{ id: 'inv-1', name: 'ETF portfolio', balance: 800_000, apy: 7 }],
            tangible_assets: [],
            liabilities: [],
            incomes: [],
            expenses: [],
            transfers: [],
          },
        },
      ],
    }
    const result = storedDataSchema.safeParse(golden)
    expect(result.success).toBe(true)
    // Zod strips unknown keys, so parse success alone would not catch a field
    // missing from the schema — assert the financing interest options survive.
    expect(result.data?.profile.tangible_assets?.[0]).toMatchObject({
      interest_type: 'compound',
      compounding_frequency: 'monthly',
      value_over_time: 'appreciate',
      value_rate: 1.5,
      property_tax: 900,
    })
    expect(result.data?.portfolios[0].tangible_assets?.[0]).toMatchObject({
      purchase: 'at_specific_date',
      purchase_year: 2029,
      sale: 'when_age_is',
      sale_age: 70,
    })
    expect(result.data?.portfolios[0].investments?.[0]).toMatchObject({
      start: 'at_specific_date',
      start_year: 2030,
      exit: 'when_age_is',
      exit_age: 65,
    })
  })
})

describe('profileSchema FI withdrawal rate', () => {
  const base = { name: 'Test', email: '' }

  it('accepts a rate above 0 up to 100', () => {
    expect(profileSchema.parse({ ...base, fi_withdrawal_rate: 4.4 }).fi_withdrawal_rate).toBe(4.4)
    expect(profileSchema.parse({ ...base, fi_withdrawal_rate: 100 }).fi_withdrawal_rate).toBe(100)
  })

  it('rejects zero, a negative rate and a rate above 100', () => {
    expect(() => profileSchema.parse({ ...base, fi_withdrawal_rate: 0 })).toThrow()
    expect(() => profileSchema.parse({ ...base, fi_withdrawal_rate: -1 })).toThrow()
    expect(() => profileSchema.parse({ ...base, fi_withdrawal_rate: 1000 })).toThrow()
  })
})

describe('profileSchema: financial data has no planned timing', () => {
  const base = { name: 'Test', email: '' }

  it('accepts items that are already running', () => {
    const profile = {
      ...base,
      incomes: [baseIncome, { ...baseIncome, id: 'immediately', start: 'immediately' }],
      investments: [{ id: 'i', name: 'ETF', balance: 1, apy: 1 }],
      liabilities: [
        {
          id: 'l',
          name: 'Loan',
          outstanding_balance: 1,
          installment_frequency: 'monthly',
          annual_rate: 1,
          installment_amount: 1,
          remaining_term: 1,
          pay_off: 'at_term',
        },
      ],
    }
    expect(profileSchema.safeParse(profile).success).toBe(true)
  })

  it.each([
    ['incomes', { ...baseIncome, end: 'when_age_is', end_age: 55 }, 'end'],
    [
      'expenses',
      { ...baseExpense, start: 'at_specific_date', start_year: 2030, start_month: 1 },
      'start',
    ],
    [
      'transfers',
      { ...baseTransfer, schedule: 'one_time', transaction_year: 2030, transaction_month: 1 },
      'schedule',
    ],
    [
      'investments',
      { id: 'i', name: 'ETF', balance: 1, apy: 1, exit: 'when_age_is', exit_age: 65 },
      'exit',
    ],
    [
      'tangible_assets',
      {
        id: 't',
        name: 'Flat',
        value: 1,
        status: 'fully_owned',
        sale: 'at_specific_date',
        sale_year: 2030,
        sale_month: 1,
      },
      'sale',
    ],
    [
      'liabilities',
      {
        id: 'l',
        name: 'Loan',
        outstanding_balance: 1,
        installment_frequency: 'monthly',
        annual_rate: 1,
        installment_amount: 1,
        remaining_term: 1,
        pay_off: 'at_specific_date',
        pay_off_year: 2030,
        pay_off_month: 1,
      },
      'pay_off',
    ],
  ])('rejects planned timing on %s', (list, item, field) => {
    const result = profileSchema.safeParse({ ...base, [list]: [item] })
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((i) => i.path)).toEqual([[list, 0, field]])
  })

  it('rejects a dated field even when the mode says already running', () => {
    const result = profileSchema.safeParse({ ...base, incomes: [{ ...baseIncome, end_age: 55 }] })
    expect(result.error?.issues.map((i) => i.path)).toEqual([['incomes', 0, 'end_age']])
  })

  it('rejects a down payment on a tangible asset', () => {
    const asset = {
      id: 't',
      name: 'House',
      value: 420000,
      status: 'financed',
      outstanding_balance: 235000,
      installment_frequency: 'monthly',
      annual_rate: 5,
      installment_amount: 1500,
      remaining_term: 20,
    }
    expect(profileSchema.safeParse({ ...base, tangible_assets: [asset] }).success).toBe(true)
    const result = profileSchema.safeParse({
      ...base,
      tangible_assets: [{ ...asset, down_payment: 185000 }],
    })
    expect(result.error?.issues.map((i) => i.path)).toEqual([
      ['tangible_assets', 0, 'down_payment'],
    ])
  })

  const mortgaged = {
    id: 't',
    name: 'House',
    value: 420000,
    status: 'financed',
    outstanding_balance: 235000,
    installment_frequency: 'yearly',
    annual_rate: 5,
    installment_amount: 20000,
    remaining_term: 20,
  }

  const yearlyLoan = {
    id: 'l',
    name: 'Family loan',
    outstanding_balance: 10000,
    installment_frequency: 'yearly',
    annual_rate: 0,
    installment_amount: 2000,
    remaining_term: 5,
  }
  it('accepts the month a loan was taken out, a date of its contract', () => {
    const result = profileSchema.safeParse({
      ...base,
      liabilities: [{ ...yearlyLoan, taken_out_year: 2021, taken_out_month: 5 }],
      tangible_assets: [{ ...mortgaged, taken_out_year: 2019, taken_out_month: 11 }],
    })
    expect(result.success).toBe(true)
  })

  it('rejects a taken-out year without its month, and a month without its year', () => {
    const result = profileSchema.safeParse({
      ...base,
      liabilities: [{ ...yearlyLoan, taken_out_year: 2021 }],
      tangible_assets: [{ ...mortgaged, taken_out_month: 11 }],
    })
    expect(result.error?.issues.map((i) => i.path)).toEqual([
      ['tangible_assets', 0, 'taken_out_year'],
      ['liabilities', 0, 'taken_out_month'],
    ])
  })

  it('rejects a taken-out month that is not a month', () => {
    const result = profileSchema.safeParse({
      ...base,
      liabilities: [{ ...yearlyLoan, taken_out_year: 2021, taken_out_month: 13 }],
    })
    expect(result.error?.issues.map((i) => i.path)).toEqual([['liabilities', 0, 'taken_out_month']])
  })

  it("rejects a planned pay-off of a financed asset's loan", () => {
    const result = profileSchema.safeParse({
      ...base,
      tangible_assets: [
        { ...mortgaged, pay_off: 'at_specific_date', pay_off_year: 2030, pay_off_month: 1 },
      ],
    })
    expect(result.error?.issues.map((i) => i.path)).toEqual([['tangible_assets', 0, 'pay_off']])
  })
})

describe("a planned pay-off of a financed asset's loan", () => {
  const house = {
    id: 't',
    name: 'House',
    value: 420000,
    status: 'financed',
    outstanding_balance: 235000,
    installment_frequency: 'monthly',
    annual_rate: 5,
    installment_amount: 1500,
    remaining_term: 20,
  }

  it('is accepted on the asset of a projection, with its year and month', () => {
    const result = profileTangibleAssetSchema.safeParse({
      ...house,
      pay_off: 'at_specific_date',
      pay_off_year: 2030,
      pay_off_month: 1,
    })
    expect(result.success).toBe(true)
  })

  it('needs its year and its month', () => {
    const result = profileTangibleAssetSchema.safeParse({ ...house, pay_off: 'at_specific_date' })
    expect(result.error?.issues.map((i) => i.path)).toEqual([['pay_off_year'], ['pay_off_month']])
  })

  it('rejects a month that is not a month, and a year that is not whole', () => {
    const paths = (year: number, month: number) =>
      profileTangibleAssetSchema
        .safeParse({
          ...house,
          pay_off: 'at_specific_date',
          pay_off_year: year,
          pay_off_month: month,
        })
        .error?.issues.map((i) => i.path)
    expect(paths(2030, 0)).toEqual([['pay_off_month']])
    expect(paths(2030, 13)).toEqual([['pay_off_month']])
    expect(paths(2030, 6.5)).toEqual([['pay_off_month']])
    expect(paths(2030.5, 6)).toEqual([['pay_off_year']])
  })
})

describe('repairStoredData: planned timing on financial data', () => {
  it('sets a dated item back to running and drops a one-time one, after every plan took its copy with the timing intact', () => {
    const stored = {
      lastUpdated: 1,
      profile: {
        name: 'Test',
        email: '',
        incomes: [{ ...baseIncome, end: 'when_age_is', end_age: 55 }],
        expenses: [
          {
            ...baseExpense,
            id: 'trip',
            schedule: 'one_time',
            transaction_year: 2030,
            transaction_month: 1,
          },
        ],
        investments: [
          {
            id: 'i',
            name: 'ETF',
            balance: 1,
            apy: 1,
            start: 'at_specific_date',
            start_year: 2030,
            start_month: 1,
            exit: 'when_age_is',
            exit_age: 65,
          },
        ],
        liabilities: [
          {
            id: 'l',
            name: 'Loan',
            outstanding_balance: 1,
            installment_frequency: 'monthly',
            annual_rate: 1,
            installment_amount: 1,
            remaining_term: 1,
            start: 'immediately',
            pay_off: 'at_specific_date',
            pay_off_year: 2030,
            pay_off_month: 1,
          },
        ],
      },
      portfolios: [
        {
          id: 'plan-1',
          name: 'Plan',
          start_date: '2026-01-01',
          end_date: '2060-01-01',
          inflation_rate: 0,
          incomes: [{ ...baseIncome, end: 'when_age_is', end_age: 55 }],
        },
      ],
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const repaired = storedDataSchema.parse(repairStoredData(stored, new Date('2026-10-22')))
    expect(repaired.profile.incomes).toEqual([baseIncome])
    expect(repaired.profile.expenses).toEqual([])
    // Bought in 2030: not something the user has today.
    expect(repaired.profile.investments).toEqual([])
    expect(repaired.profile.liabilities?.[0]).toMatchObject({ start: 'immediately' })
    expect(repaired.profile.liabilities?.[0]).not.toHaveProperty('pay_off')
    const [plan] = repaired.portfolios
    expect(plan.incomes[0]).toMatchObject({ end: 'when_age_is', end_age: 55 })
    expect(plan.expenses[0]).toMatchObject({ id: 'trip', schedule: 'one_time' })
    expect(plan.investments[0]).toMatchObject({ start: 'at_specific_date', exit_age: 65 })
    expect(plan.liabilities[0]).toMatchObject({ pay_off: 'at_specific_date' })
    expect(warn).toHaveBeenCalledTimes(4)
    warn.mockRestore()
  })

  // A factory: the repair edits the stored object in place.
  const datedProfile = () => ({
    name: 'Test',
    email: '',
    cash_amount: 10,
    incomes: [{ ...baseIncome, end: 'when_age_is', end_age: 55 }],
    expenses: [
      {
        ...baseExpense,
        id: 'trip',
        schedule: 'one_time',
        transaction_year: 2030,
        transaction_month: 1,
      },
    ],
  })
  const plan = () => ({
    id: 'plan-1',
    name: 'Plan',
    start_date: '2026-01-01',
    end_date: '2060-01-01',
    inflation_rate: 0,
  })

  it('leaves a plan that took its base during the repair not outdated', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const repaired = storedDataSchema.parse(
      repairStoredData({ lastUpdated: 1, profile: datedProfile(), portfolios: [plan()] }),
    )
    warn.mockRestore()
    expect(isPlanOutdated(repaired.portfolios[0], repaired.profile)).toBe(false)
  })

  it('strips the timing from a base taken while the profile still carried it', () => {
    const { incomes, expenses } = datedProfile()
    const base = {
      cash_amount: 10,
      investments: [],
      tangible_assets: [],
      liabilities: [],
      incomes,
      expenses,
      transfers: [],
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const repaired = storedDataSchema.parse(
      repairStoredData({
        lastUpdated: 1,
        profile: datedProfile(),
        portfolios: [{ ...plan(), ...base, base }],
      }),
    )
    expect(repaired.portfolios[0].base.incomes).toEqual([baseIncome])
    expect(repaired.portfolios[0].base.expenses).toEqual([])
    expect(isPlanOutdated(repaired.portfolios[0], repaired.profile)).toBe(false)
    // The profile's items are reported once; the base is stripped silently.
    expect(warn).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })

  it('keeps only the items running today: a future start or a past end leaves financial data', () => {
    const today = new Date('2026-10-22')
    const stored = {
      lastUpdated: 1,
      profile: {
        name: 'Test',
        email: '',
        birth_date: '1990-06-15',
        incomes: [
          {
            ...baseIncome,
            id: 'salary',
            start: 'at_specific_date',
            start_year: 2020,
            start_month: 3,
          },
          { ...baseIncome, id: 'pension', start: 'when_age_is', start_age: 50 },
          {
            ...baseIncome,
            id: 'this-month',
            start: 'at_specific_date',
            start_year: 2026,
            start_month: 10,
          },
          {
            ...baseIncome,
            id: 'next-month',
            start: 'at_specific_date',
            start_year: 2026,
            start_month: 11,
          },
        ],
        expenses: [
          {
            ...baseExpense,
            id: 'old-rent',
            end: 'at_specific_date',
            end_year: 2024,
            end_month: 12,
          },
          { ...baseExpense, id: 'rent', end: 'at_specific_date', end_year: 2026, end_month: 10 },
          { ...baseExpense, id: 'until-40', end: 'when_age_is', end_age: 40 },
          { ...baseExpense, id: 'until-30', end: 'when_age_is', end_age: 30 },
        ],
        investments: [
          {
            id: 'sold',
            name: 'ETF',
            balance: 1,
            apy: 1,
            exit: 'at_specific_date',
            exit_year: 2024,
            exit_month: 6,
          },
          {
            id: 'held',
            name: 'Bonds',
            balance: 1,
            apy: 1,
            exit: 'at_specific_date',
            exit_year: 2040,
            exit_month: 6,
          },
        ],
        tangible_assets: [
          {
            id: 'house',
            name: 'House',
            value: 1,
            status: 'fully_owned',
            purchase: 'at_specific_date',
            purchase_year: 2030,
            purchase_month: 1,
          },
        ],
        liabilities: [
          {
            id: 'paid',
            name: 'Old loan',
            outstanding_balance: 1,
            installment_frequency: 'monthly',
            annual_rate: 1,
            installment_amount: 1,
            remaining_term: 1,
            pay_off: 'at_specific_date',
            pay_off_year: 2025,
            pay_off_month: 1,
          },
          {
            id: 'future',
            name: 'Mortgage',
            outstanding_balance: 1,
            installment_frequency: 'monthly',
            annual_rate: 1,
            installment_amount: 1,
            remaining_term: 1,
            start: 'at_specific_date',
            start_year: 2030,
            start_month: 1,
          },
        ],
      },
      portfolios: [plan()],
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const repaired = storedDataSchema.parse(repairStoredData(stored, today))
    warn.mockRestore()
    const ids = (items: { id: string }[] | undefined) => (items ?? []).map((item) => item.id)
    expect(ids(repaired.profile.incomes)).toEqual(['salary', 'this-month'])
    expect(ids(repaired.profile.expenses)).toEqual(['rent', 'until-40'])
    expect(ids(repaired.profile.investments)).toEqual(['held'])
    expect(ids(repaired.profile.tangible_assets)).toEqual([])
    expect(ids(repaired.profile.liabilities)).toEqual([])
    // The plan took its copy of everything first, timing intact.
    expect(ids(repaired.portfolios[0].incomes)).toEqual([
      'salary',
      'pension',
      'this-month',
      'next-month',
    ])
    expect(repaired.portfolios[0].tangible_assets[0]).toMatchObject({
      purchase: 'at_specific_date',
    })
    expect(isPlanOutdated(repaired.portfolios[0], repaired.profile)).toBe(false)
  })
})

describe('repairStoredData: a plan without a base gets its copy of financial data', () => {
  const shared = { id: 'shared', name: 'ETF', balance: 1, apy: 1 }
  const other = { id: 'other', name: 'Bonds', balance: 2, apy: 1 }
  const own = { id: 'own', name: 'Own', balance: 3, apy: 1 }
  // The repair works in place, so every test gets its own copy.
  let stored: typeof fixture
  beforeEach(() => {
    stored = structuredClone(fixture)
  })
  const fixture = {
    lastUpdated: 1,
    profile: {
      name: 'Test',
      email: '',
      cash_amount: 700,
      investments: [
        shared,
        { ...own, plan_id: 'plan-1' },
        other,
        { ...own, id: 'orphan', plan_id: 'gone' },
      ],
      incomes: [{ ...baseIncome, id: 'own-income', plan_id: 'plan-1' }],
    },
    portfolios: [
      {
        id: 'plan-1',
        name: 'Plan',
        start_date: '2026-01-01',
        end_date: '2030-01-01',
        inflation_rate: 0,
        included_investment_ids: ['shared', 'own'],
        investments: [
          { ...own, id: 'already' },
          { ...shared, balance: 9 },
        ],
      },
      {
        id: 'plan-2',
        name: 'All',
        start_date: '2026-01-01',
        end_date: '2030-01-01',
        inflation_rate: 0,
        cash_amount: 5,
      },
    ],
  }

  it('copies the items the plan included and its own, without the tag, and drops those of a deleted plan', () => {
    const repaired = storedDataSchema.parse(repairStoredData(stored))
    expect(repaired.profile.investments).toEqual([shared, other])
    expect(repaired.profile.incomes).toEqual([])
    const [plan, all] = repaired.portfolios
    // The plan's edit of a financial-data item takes the copy's place.
    expect(plan.investments).toEqual([{ ...shared, balance: 9 }, own, { ...own, id: 'already' }])
    expect(plan.incomes.map((i) => i.id)).toEqual(['own-income'])
    expect(plan.tangible_assets).toEqual([])
    // No include list means every financial-data item.
    expect(all.investments).toEqual([shared, other])
    expect('included_investment_ids' in plan).toBe(false)
  })

  it("opens at the profile's cash unless the plan already had its own, and keeps the financial data of the moment as its base", () => {
    const repaired = storedDataSchema.parse(repairStoredData(stored))
    const [plan, all] = repaired.portfolios
    expect(plan.cash_amount).toBe(700)
    expect(all.cash_amount).toBe(5)
    expect(plan.base).toEqual({
      cash_amount: 700,
      investments: [shared, other],
      tangible_assets: [],
      liabilities: [],
      incomes: [],
      expenses: [],
      transfers: [],
    })
  })

  it("keeps the plan's own version of an item it had already edited (interim shape)", () => {
    const edited = { ...shared, balance: 999 }
    const interim = {
      ...stored,
      portfolios: [{ ...stored.portfolios[0], investments: [edited] }],
    }
    const repaired = storedDataSchema.parse(repairStoredData(interim))
    expect(repaired.portfolios[0].investments).toEqual([edited, own])
  })

  it('leaves a plan that has a base alone', () => {
    const once = repairStoredData(JSON.parse(JSON.stringify(stored)))
    const twice = repairStoredData(JSON.parse(JSON.stringify(once)))
    expect(twice).toEqual(once)
  })
})

describe('repairStoredData: zero-based months from the old timing selector', () => {
  it('bumps a stored month 0 to January (1) on every timing field', () => {
    const stored = {
      lastUpdated: 1,
      profile: { name: 'Test', email: '' },
      portfolios: [
        {
          id: 'plan-1',
          name: 'Plan',
          incomes: [{ ...baseIncome, start: 'at_specific_date', start_year: 2030, start_month: 0 }],
          transfers: [{ ...baseTransfer, end: 'at_specific_date', end_year: 2030, end_month: 0 }],
          investments: [{ id: 'i1', name: 'ETF', start_month: 0, exit_month: 0 }],
          tangible_assets: [{ id: 't1', name: 'Car', purchase_month: 0, sale_month: 0 }],
          liabilities: [{ id: 'l1', name: 'Loan', start_month: 0 }],
        },
      ],
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    repairStoredData(stored)
    const plan = stored.portfolios[0]
    expect(plan.incomes[0].start_month).toBe(1)
    expect(plan.transfers[0].end_month).toBe(1)
    expect(plan.investments[0]).toMatchObject({ start_month: 1, exit_month: 1 })
    expect(plan.tangible_assets[0]).toMatchObject({ purchase_month: 1, sale_month: 1 })
    expect(plan.liabilities[0].start_month).toBe(1)
    expect(warn).toHaveBeenCalledTimes(7)
    warn.mockRestore()
  })
})
