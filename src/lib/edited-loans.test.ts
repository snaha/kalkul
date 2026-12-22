import { describe, expect, it } from 'vitest'

import { withEditedLoansSettled } from '$lib/edited-loans'
import type { Profile, ProfileLiability, ProfileTangibleAsset } from '$lib/schemas'

const TODAY = new Date(2026, 1, 1)

const loan: ProfileLiability = {
  id: 'l',
  name: 'Loan',
  outstanding_balance: 2000,
  installment_frequency: 'yearly',
  annual_rate: 0,
  installment_amount: 500,
  remaining_term: 4,
  remaining_term_unit: 'years',
}

const profile = (liability: ProfileLiability, recorded = '2025-01-01'): Profile => ({
  name: 'Test',
  email: '',
  cash_amount: 9000,
  liabilities: [liability],
  snapshots: [
    {
      date: recorded,
      cash_amount: 9000,
      liabilities: [
        { id: 'l', outstanding_balance: 2000, remaining_term: 4, remaining_term_unit: 'years' },
      ],
    },
  ],
})

/** The loan as saved after `edit`, one installment having fallen due. */
function settle(
  edit: Partial<ProfileLiability>,
  anchor: 'amount' | 'term',
  stored: ProfileLiability = loan,
) {
  const { profile: next, loanIds } = withEditedLoansSettled(
    profile(stored),
    { ...profile(stored), liabilities: [{ ...stored, ...edit }] },
    TODAY,
    { l: anchor },
  )
  const { outstanding_balance, installment_amount, remaining_term } = next.liabilities![0]
  return { saved: [outstanding_balance, installment_amount, remaining_term], ids: [...loanIds] }
}

describe('withEditedLoansSettled', () => {
  it('spreads an edited balance over the term left today', () => {
    expect(settle({ outstanding_balance: 1800, installment_amount: 450 }, 'term')).toEqual({
      saved: [1800, 600, 3],
      ids: ['l'],
    })
  })

  it('derives the installment of an edited rate from the balance and term today', () => {
    // 1,500 over 3 years at 10%.
    expect(settle({ annual_rate: 10, installment_amount: 630.94 }, 'term').saved).toEqual([
      1500, 603.17, 3,
    ])
  })

  it('derives the installment of an edited frequency from the balance and term today', () => {
    expect(
      settle({ installment_frequency: 'monthly', installment_amount: 41.67 }, 'term').saved,
    ).toEqual([1500, 41.67, 3])
  })

  it.each([
    ['monthly', '2025-04-01', 12, 1500, 750],
    ['weekly', '2025-02-25', 52, 1500, 375],
  ] as const)(
    'spreads a %s loan over the whole installments left',
    (installment_frequency, recorded, periods, balance, installment) => {
      const stored: ProfileLiability = {
        ...loan,
        installment_frequency,
        outstanding_balance: periods * 100,
        installment_amount: 100,
        remaining_term: 1,
      }
      const next = { ...stored, outstanding_balance: balance }
      const { profile: saved } = withEditedLoansSettled(
        profile(stored, recorded),
        { ...profile(stored, recorded), liabilities: [next] },
        TODAY,
        { l: 'term' },
      )
      expect(saved.liabilities?.[0].installment_amount).toBe(installment)
    },
  )

  it('derives the term from a typed installment and the balance today', () => {
    expect(settle({ installment_amount: 750, remaining_term: 2.67 }, 'amount').saved).toEqual([
      1500, 750, 2,
    ])
  })

  it('keeps a typed term and derives the installment from the balance today', () => {
    expect(settle({ remaining_term: 5, installment_amount: 400 }, 'term').saved).toEqual([
      1500, 300, 5,
    ])
  })

  it('reads the same number in another unit as a typed term', () => {
    expect(
      settle({ remaining_term_unit: 'months', remaining_term: 4, installment_amount: 2000 }, 'term')
        .saved[2],
    ).toBe(4)
  })

  it('leaves a loan the user did not touch alone', () => {
    const uneven = { ...loan, installment_amount: 450 }
    expect(settle({ name: 'Renamed' }, 'term', uneven)).toEqual({ saved: [2000, 450, 4], ids: [] })
  })

  it('reads a missing interest type as simple when looking for an edit', () => {
    expect(settle({ interest_type: 'simple' }, 'term').ids).toEqual([])
  })

  it('leaves a loan with no installment due since the record alone', () => {
    const stored = profile(loan, '2026-01-01')
    const next = { ...stored, liabilities: [{ ...loan, remaining_term: 5 }] }
    const result = withEditedLoansSettled(stored, next, TODAY, { l: 'term' })
    expect(result.profile).toEqual(next)
    expect(result.loanIds.size).toBe(0)
  })

  it('leaves loans alone without anchors', () => {
    const next = { ...profile(loan), liabilities: [{ ...loan, outstanding_balance: 1800 }] }
    expect(withEditedLoansSettled(profile(loan), next, TODAY, undefined).profile).toBe(next)
  })

  describe('for a financed asset', () => {
    const { id: _id, name: _name, ...terms } = loan
    const asset: ProfileTangibleAsset = {
      id: 'l',
      name: 'Car',
      value: 5000,
      status: 'financed',
      ...terms,
    }
    const stored: Profile = {
      ...profile(loan),
      liabilities: undefined,
      tangible_assets: [asset],
    }
    const save = (edited: ProfileTangibleAsset) =>
      withEditedLoansSettled(stored, { ...stored, tangible_assets: [edited] }, TODAY, {
        l: 'term',
      })

    it('settles its loan the same way', () => {
      const edited = { ...asset, outstanding_balance: 1800, installment_amount: 450 }
      expect(save(edited).profile.tangible_assets).toEqual([
        { ...asset, outstanding_balance: 1800, installment_amount: 600, remaining_term: 3 },
      ])
    })

    it('leaves the loan alone when only the value changed', () => {
      expect(save({ ...asset, value: 6000 }).loanIds.size).toBe(0)
    })

    it('leaves an asset that is no longer financed alone', () => {
      const owned: ProfileTangibleAsset = {
        id: 'l',
        name: 'Car',
        value: 5000,
        status: 'fully_owned',
      }
      expect(save(owned).profile.tangible_assets).toEqual([owned])
    })
  })
})
