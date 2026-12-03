import { describe, expect, test } from 'vitest'

import {
  type PastTransferFields,
  canSavePastTransfer,
  pastTransferFromFields,
  pastTransferToFields,
  transferEndpoints,
  transfersOfInvestment,
  withSavedPastTransfer,
  withoutPastTransfer,
} from './past-transfers'
import type { PastTransfer, Profile } from './schemas'

const march: PastTransfer = {
  id: 'a',
  date: '2026-03-10',
  from_asset_id: 'cash',
  to_asset_id: 'etf',
  amount: 5_000,
}
const june: PastTransfer = { ...march, id: 'b', date: '2026-06-01', amount: 60_000 }

describe('withSavedPastTransfer', () => {
  test('adds a transfer, keeping the list in date order', () => {
    expect(withSavedPastTransfer([june], march)).toEqual([march, june])
    expect(withSavedPastTransfer(undefined, march)).toEqual([march])
  })

  test('replaces the transfer with the same id, moving it when its date changed', () => {
    const moved = { ...march, date: '2026-07-15', amount: 7_000 }
    expect(withSavedPastTransfer([march, june], moved)).toEqual([june, moved])
  })

  test('keeps transfers of one date in the order they were entered', () => {
    const sameDay = { ...june, id: 'c', amount: 1_000 }
    expect(withSavedPastTransfer([march, june], sameDay)).toEqual([march, june, sameDay])
  })
})

describe('withoutPastTransfer', () => {
  test('drops the transfer with the id and leaves the rest', () => {
    expect(withoutPastTransfer([march, june], 'a')).toEqual([june])
    expect(withoutPastTransfer([march], 'missing')).toEqual([march])
    expect(withoutPastTransfer(undefined, 'a')).toEqual([])
  })
})

describe('canSavePastTransfer', () => {
  const fields: PastTransferFields = {
    date: '2026-06-01',
    from_asset_id: 'cash',
    to_asset_id: 'etf',
    amount: 60_000,
    name: '',
  }
  const today = '2026-06-15'

  test('accepts a dated amount between two different balances', () => {
    expect(canSavePastTransfer(fields, today)).toBe(true)
    expect(canSavePastTransfer({ ...fields, date: today }, today)).toBe(true)
  })

  test('rejects a missing or future date', () => {
    expect(canSavePastTransfer({ ...fields, date: '' }, today)).toBe(false)
    expect(canSavePastTransfer({ ...fields, date: '2026-06-16' }, today)).toBe(false)
  })

  test('rejects a missing endpoint or the same one twice', () => {
    expect(canSavePastTransfer({ ...fields, to_asset_id: '' }, today)).toBe(false)
    expect(canSavePastTransfer({ ...fields, from_asset_id: '' }, today)).toBe(false)
    expect(canSavePastTransfer({ ...fields, to_asset_id: 'cash' }, today)).toBe(false)
  })

  test('rejects an amount that is missing, zero or negative', () => {
    expect(canSavePastTransfer({ ...fields, amount: undefined }, today)).toBe(false)
    expect(canSavePastTransfer({ ...fields, amount: 0 }, today)).toBe(false)
    expect(canSavePastTransfer({ ...fields, amount: -5 }, today)).toBe(false)
  })
})

describe('pastTransferFromFields', () => {
  test('builds the stored transfer, leaving an empty name out', () => {
    const fields: PastTransferFields = {
      date: '2026-06-01',
      from_asset_id: 'cash',
      to_asset_id: 'etf',
      amount: 60_000,
      name: '  ',
    }
    expect(pastTransferFromFields('b', fields)).toEqual({
      id: 'b',
      date: '2026-06-01',
      from_asset_id: 'cash',
      to_asset_id: 'etf',
      amount: 60_000,
    })
    expect(pastTransferFromFields('b', { ...fields, name: ' Bonus ' }).name).toBe('Bonus')
  })

  test('round-trips through the dialog fields', () => {
    const named = { ...june, name: 'Bonus' }
    expect(pastTransferFromFields(named.id, pastTransferToFields(named))).toEqual(named)
  })
})

describe('transfersOfInvestment', () => {
  const sold: PastTransfer = {
    id: 'c',
    date: '2026-09-01',
    from_asset_id: 'etf',
    to_asset_id: 'bonds',
    amount: 20_000,
  }
  const unrelated: PastTransfer = { ...march, id: 'd', to_asset_id: 'bonds' }

  test('lists what moved into and out of the investment, newest first', () => {
    expect(transfersOfInvestment([march, june, sold, unrelated], 'etf')).toEqual([
      { transfer: sold, signedAmount: -20_000, otherEnd: 'bonds' },
      { transfer: june, signedAmount: 60_000, otherEnd: 'cash' },
      { transfer: march, signedAmount: 5_000, otherEnd: 'cash' },
    ])
  })

  test('sees the same transfer from its other end', () => {
    expect(transfersOfInvestment([sold], 'bonds')).toEqual([
      { transfer: sold, signedAmount: 20_000, otherEnd: 'etf' },
    ])
  })

  test('is empty for an investment no transfer names', () => {
    expect(transfersOfInvestment([march], 'gold')).toEqual([])
    expect(transfersOfInvestment(undefined, 'etf')).toEqual([])
  })
})

describe('transferEndpoints', () => {
  const profile: Profile = {
    name: '',
    email: '',
    investments: [
      { id: 'etf', name: 'ETF', balance: 100, apy: 7 },
      { id: 'bonds', name: 'Bonds', balance: 50, apy: 2 },
    ],
    past_investments: [
      { id: 'old', name: 'Old broker', closed_on: '2023-01-01' },
      // Held again under the same id: listed once, as the held one.
      { id: 'etf', name: 'Stale', closed_on: '2022-01-01' },
    ],
  }

  test('lists cash, the investments held, then the past ones', () => {
    expect(transferEndpoints(profile, 'Cash')).toEqual([
      { id: 'cash', name: 'Cash' },
      { id: 'etf', name: 'ETF' },
      { id: 'bonds', name: 'Bonds' },
      { id: 'old', name: 'Old broker' },
    ])
  })

  test('is cash alone for a profile without investments', () => {
    expect(transferEndpoints({ name: '', email: '' }, 'Cash')).toEqual([
      { id: 'cash', name: 'Cash' },
    ])
  })
})
