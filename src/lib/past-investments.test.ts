import { describe, expect, test } from 'vitest'

import {
  type PastInvestmentFields,
  canSavePastInvestment,
  pastInvestmentFromFields,
  pastInvestmentToFields,
  withSavedPastInvestment,
  withoutPastInvestment,
} from './past-investments'
import type { PastInvestment } from './schemas'

const broker: PastInvestment = { id: 'old', name: 'Old broker', closed_on: '2023-01-01' }
const fund: PastInvestment = {
  id: 'fund',
  name: 'Fund',
  closed_on: '2024-06-30',
  closing_balance: 50,
}

describe('withSavedPastInvestment', () => {
  test('adds a past investment or replaces the one with its id', () => {
    expect(withSavedPastInvestment(undefined, broker)).toEqual([broker])
    expect(withSavedPastInvestment([broker], fund)).toEqual([broker, fund])
    const renamed = { ...broker, name: 'Broker' }
    expect(withSavedPastInvestment([broker, fund], renamed)).toEqual([renamed, fund])
  })
})

describe('withoutPastInvestment', () => {
  test('drops the past investment with the id', () => {
    expect(withoutPastInvestment([broker, fund], 'old')).toEqual([fund])
    expect(withoutPastInvestment(undefined, 'old')).toEqual([])
  })
})

describe('canSavePastInvestment', () => {
  const fields: PastInvestmentFields = {
    name: 'Old broker',
    opened_on: '2020-01-01',
    opening_balance: undefined,
    closed_on: '2023-01-01',
    closing_balance: undefined,
  }
  const today = '2026-11-26'

  test('accepts a name with an opening before a closing that is not in the future', () => {
    expect(canSavePastInvestment(fields, undefined, today)).toBe(true)
    expect(canSavePastInvestment({ ...fields, closed_on: today }, undefined, today)).toBe(true)
  })

  test('rejects a missing name or date', () => {
    expect(canSavePastInvestment({ ...fields, name: '  ' }, undefined, today)).toBe(false)
    expect(canSavePastInvestment({ ...fields, opened_on: '' }, undefined, today)).toBe(false)
    expect(canSavePastInvestment({ ...fields, closed_on: '' }, undefined, today)).toBe(false)
  })

  test('rejects a closing on or before the opening, or in the future', () => {
    expect(canSavePastInvestment({ ...fields, closed_on: '2020-01-01' }, undefined, today)).toBe(
      false,
    )
    expect(canSavePastInvestment({ ...fields, closed_on: '2019-12-31' }, undefined, today)).toBe(
      false,
    )
    expect(canSavePastInvestment({ ...fields, closed_on: '2026-11-27' }, undefined, today)).toBe(
      false,
    )
  })

  test('rejects an opening that is not before the first snapshot that holds it', () => {
    expect(canSavePastInvestment(fields, '2020-01-01', today)).toBe(false)
    expect(canSavePastInvestment(fields, '2020-06-01', today)).toBe(true)
  })

  test('rejects a negative balance', () => {
    expect(canSavePastInvestment({ ...fields, opening_balance: -1 }, undefined, today)).toBe(false)
    expect(canSavePastInvestment({ ...fields, closing_balance: -1 }, undefined, today)).toBe(false)
  })
})

describe('pastInvestmentFromFields', () => {
  const fields: PastInvestmentFields = {
    name: ' Old broker ',
    opened_on: '2020-01-01',
    opening_balance: undefined,
    closed_on: '2023-01-01',
    closing_balance: undefined,
  }

  test('builds the past investment and its opening, an empty balance as zero', () => {
    expect(pastInvestmentFromFields('old', fields)).toEqual({
      investment: { id: 'old', name: 'Old broker', closed_on: '2023-01-01' },
      opening: { id: 'old', date: '2020-01-01', balance: 0 },
    })
    expect(
      pastInvestmentFromFields('old', { ...fields, opening_balance: 300, closing_balance: 50 }),
    ).toEqual({
      investment: { id: 'old', name: 'Old broker', closed_on: '2023-01-01', closing_balance: 50 },
      opening: { id: 'old', date: '2020-01-01', balance: 300 },
    })
  })

  test('round-trips through the dialog fields', () => {
    const opening = { id: 'fund', date: '2021-03-01', balance: 300 }
    expect(pastInvestmentFromFields('fund', pastInvestmentToFields(fund, opening))).toEqual({
      investment: fund,
      opening,
    })
  })

  test('opens the dialog without dates for a past investment that has no opening', () => {
    expect(pastInvestmentToFields(broker, undefined)).toEqual({
      name: 'Old broker',
      opened_on: '',
      opening_balance: undefined,
      closed_on: '2023-01-01',
      closing_balance: undefined,
    })
  })
})
