import { describe, expect, test } from 'vitest'

import {
  firstRecordedDate,
  investmentPerformance,
  recordedBalances,
} from './investment-performance'
import type {
  InvestmentOpening,
  PastBalance,
  PastInvestment,
  PastTransfer,
  Profile,
  Snapshot,
} from './schemas'

type RecordedTransfer = NonNullable<Snapshot['transfers']>[number]

const SAVING: RecordedTransfer = {
  id: 'saving',
  from_asset_id: 'cash',
  to_asset_id: 'etf',
  amount: 950,
  frequency: 'monthly',
}

/** A snapshot recording the ETF alone, with the recurring transfers running on the date. */
const etfAt = (date: string, balance: number, transfers: RecordedTransfer[] = []): Snapshot => ({
  date,
  investments: [{ id: 'etf', balance }],
  transfers,
})

const transfer = (
  date: string,
  amount: number,
  from_asset_id = 'cash',
  to_asset_id = 'etf',
): PastTransfer => ({ id: `${date}:${amount}`, date, from_asset_id, to_asset_id, amount })

const stated = (date: string, balance: number, investment_id = 'etf'): PastBalance => ({
  id: `${investment_id}:${date}`,
  investment_id,
  date,
  balance,
})

const profileWith = (snapshots: Snapshot[], past_transfers: PastTransfer[] = []): Profile => ({
  name: 'Claire',
  email: '',
  investments: [
    { id: 'etf', name: 'ETF', balance: snapshots.at(-1)?.investments?.[0].balance ?? 0, apy: 7 },
  ],
  snapshots,
  past_transfers,
})

describe('investmentPerformance', () => {
  test('reads growth between two recorded balances as gain when nothing was paid in', () => {
    const profile = profileWith([etfAt('2024-01-01', 100_000), etfAt('2026-01-01', 121_000)])
    expect(investmentPerformance(profile)).toEqual([
      {
        id: 'etf',
        name: 'ETF',
        from: '2024-01-01',
        to: '2026-01-01',
        recordedTo: '2026-01-01',
        opening: 100_000,
        closing: 121_000,
        costBasis: 100_000,
        paidIn: 0,
        gain: 21_000,
        returnPercent: 9.99,
        annualized: true,
        recurringRecorded: true,
        fromOpening: false,
        closed: false,
      },
    ])
  })

  test('takes a past transfer into the investment out of the gain', () => {
    const profile = profileWith(
      [etfAt('2025-01-01', 100_000), etfAt('2026-01-01', 110_000)],
      [transfer('2025-07-02', 6_000)],
    )
    expect(investmentPerformance(profile)[0]).toMatchObject({
      paidIn: 6_000,
      gain: 4_000,
      returnPercent: 3.89,
      annualized: true,
    })
  })

  test('counts a past transfer out of the investment as money taken out', () => {
    const profile = profileWith(
      [etfAt('2025-01-01', 100_000), etfAt('2026-01-01', 85_000)],
      [transfer('2025-07-02', 20_000, 'etf', 'cash')],
    )
    expect(investmentPerformance(profile)[0]).toMatchObject({
      paidIn: -20_000,
      gain: 5_000,
      returnPercent: 5.55,
    })
  })

  test('spreads the recurring transfers a snapshot records over the period it closes', () => {
    // 950 a month is 11,400 a year; 181 days of it is 5,649.28.
    const profile = profileWith([
      etfAt('2025-01-01', 400_000),
      etfAt('2025-07-01', 431_000, [SAVING]),
    ])
    expect(investmentPerformance(profile)[0]).toMatchObject({
      paidIn: 5_649.28,
      gain: 25_350.72,
      returnPercent: 6.29,
      // Under a year, so the return is the window's own, not a yearly rate.
      annualized: false,
    })
  })

  test('combines recurring and past transfers across several snapshots', () => {
    const snapshots = [
      etfAt('2025-01-01', 400_000),
      etfAt('2025-07-01', 431_000, [SAVING]),
      etfAt('2026-01-01', 520_000, [SAVING]),
      etfAt('2026-11-26', 571_000, [SAVING]),
    ]
    const withLumpSum = profileWith(snapshots, [transfer('2025-10-15', 60_000)])
    expect(investmentPerformance(withLumpSum)[0]).toMatchObject({
      from: '2025-01-01',
      to: '2026-11-26',
      paidIn: 81_660.78,
      gain: 89_339.22,
      returnPercent: 10.12,
      annualized: true,
    })
    // The same balances without the lump sum on record read it as gain.
    expect(investmentPerformance(profileWith(snapshots))[0]).toMatchObject({
      paidIn: 21_660.78,
      gain: 149_339.22,
      returnPercent: 17.75,
    })
  })

  test('reports a loss as a negative gain and return', () => {
    const profile = profileWith([etfAt('2025-01-01', 100_000), etfAt('2026-07-01', 90_000)])
    expect(investmentPerformance(profile)[0]).toMatchObject({
      gain: -10_000,
      returnPercent: -6.81,
    })
  })

  test('reports a balance gone to nothing as a total loss', () => {
    const profile = profileWith([etfAt('2025-01-01', 100_000), etfAt('2026-01-01', 0)])
    expect(investmentPerformance(profile)[0]).toMatchObject({
      gain: -100_000,
      returnPercent: -100,
    })
  })

  test('counts a transfer between two investments out of one and into the other', () => {
    const moving: RecordedTransfer = {
      id: 'rebalance',
      from_asset_id: 'bonds',
      to_asset_id: 'etf',
      amount: 500,
      frequency: 'monthly',
    }
    const profile: Profile = {
      name: 'Claire',
      email: '',
      investments: [
        { id: 'bonds', name: 'Bonds', balance: 46_000, apy: 2 },
        { id: 'etf', name: 'ETF', balance: 16_500, apy: 7 },
      ],
      snapshots: [
        {
          date: '2025-01-01',
          investments: [
            { id: 'bonds', balance: 50_000 },
            { id: 'etf', balance: 10_000 },
          ],
          transfers: [],
        },
        {
          date: '2026-01-01',
          investments: [
            { id: 'bonds', balance: 46_000 },
            { id: 'etf', balance: 16_500 },
          ],
          transfers: [moving],
        },
      ],
    }
    const [bonds, etf] = investmentPerformance(profile)
    // 6,000 a year over 365 days.
    expect(bonds).toMatchObject({ id: 'bonds', paidIn: -5_995.89, gain: 1_995.89 })
    expect(etf).toMatchObject({ id: 'etf', paidIn: 5_995.89, gain: 504.11 })
  })

  test('leaves out transfers dated outside the recorded balances', () => {
    const profile = profileWith(
      [etfAt('2025-01-01', 100_000), etfAt('2026-01-01', 110_000)],
      [
        // Already in the opening balance.
        transfer('2024-06-01', 30_000),
        transfer('2025-01-01', 5_000),
        // Not in any recorded balance yet.
        transfer('2026-02-01', 9_000),
      ],
    )
    expect(investmentPerformance(profile)[0]).toMatchObject({ paidIn: 0, gain: 10_000 })
  })

  test('counts a transfer dated on a later snapshot in the period that snapshot closes', () => {
    const profile = profileWith(
      [etfAt('2025-01-01', 100_000), etfAt('2026-01-01', 110_000)],
      [transfer('2026-01-01', 4_000)],
    )
    expect(investmentPerformance(profile)[0]).toMatchObject({ paidIn: 4_000, gain: 6_000 })
  })

  test('measures an investment from the first snapshot that records it', () => {
    const profile: Profile = {
      ...profileWith([
        { date: '2025-01-01', cash_amount: 50_000 },
        etfAt('2025-06-01', 20_000),
        etfAt('2026-06-01', 23_000),
      ]),
    }
    expect(investmentPerformance(profile)[0]).toMatchObject({
      from: '2025-06-01',
      to: '2026-06-01',
      opening: 20_000,
      gain: 3_000,
    })
  })

  test('lists nothing for an investment recorded on a single date', () => {
    expect(investmentPerformance(profileWith([etfAt('2026-01-01', 100_000)]))).toEqual([])
    expect(investmentPerformance({ name: '', email: '' })).toEqual([])
  })

  test('says when a snapshot in the window recorded no recurring transfers', () => {
    const unrecorded: Snapshot = {
      date: '2026-01-01',
      investments: [{ id: 'etf', balance: 110_000 }],
    }
    const profile = profileWith([etfAt('2025-01-01', 100_000), unrecorded])
    expect(investmentPerformance(profile)[0]).toMatchObject({
      paidIn: 0,
      gain: 10_000,
      recurringRecorded: false,
    })
  })

  test('starts at the first balance above zero', () => {
    // An older snapshot edited since records the investment at zero; that is
    // not an opening balance, and the jump to 20,000 is not a gain.
    const profile = profileWith([
      etfAt('2025-01-01', 0),
      etfAt('2025-06-01', 20_000),
      etfAt('2026-06-01', 23_000),
    ])
    expect(investmentPerformance(profile)[0]).toMatchObject({
      from: '2025-06-01',
      opening: 20_000,
      paidIn: 0,
      gain: 3_000,
    })
    expect(
      investmentPerformance(profileWith([etfAt('2025-01-01', 0), etfAt('2026-01-01', 5_000)])),
    ).toEqual([])
  })

  test('has no return when more arrived on the last day than the balance holds', () => {
    const profile = profileWith(
      [etfAt('2025-01-01', 100), etfAt('2026-01-01', 50)],
      [transfer('2026-01-01', 80)],
    )
    expect(investmentPerformance(profile)[0]).toMatchObject({
      paidIn: 80,
      gain: -130,
      returnPercent: undefined,
    })
  })

  describe('with an opening balance', () => {
    const opened = (date: string, balance = 0): InvestmentOpening => ({ id: 'etf', date, balance })

    test('measures from the opening when it is before the first snapshot', () => {
      // One snapshot is enough once the opening gives a second point.
      const profile: Profile = {
        ...profileWith(
          [etfAt('2026-01-01', 60_000)],
          [transfer('2022-01-01', 20_000), transfer('2024-01-01', 20_000)],
        ),
        investment_openings: [opened('2022-01-01')],
      }
      expect(investmentPerformance(profile)).toEqual([
        {
          id: 'etf',
          name: 'ETF',
          from: '2022-01-01',
          to: '2026-01-01',
          recordedTo: '2026-01-01',
          opening: 0,
          closing: 60_000,
          costBasis: 40_000,
          // The transfer dated on the opening date counts: the opening is the
          // balance at the start of that day.
          paidIn: 40_000,
          gain: 20_000,
          returnPercent: 14.14,
          annualized: true,
          recurringRecorded: true,
          fromOpening: true,
          closed: false,
        },
      ])
    })

    test('opens at the stated balance', () => {
      const profile: Profile = {
        ...profileWith([etfAt('2026-01-01', 50_000)], [transfer('2025-01-01', 12_000)]),
        investment_openings: [opened('2024-01-01', 30_000)],
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({
        from: '2024-01-01',
        opening: 30_000,
        paidIn: 12_000,
        gain: 8_000,
        returnPercent: 10.63,
      })
    })

    test('counts no recurring transfers before the first snapshot', () => {
      // The first snapshot's recurring transfers would otherwise be spread
      // over the whole stretch back to the opening.
      const profile: Profile = {
        ...profileWith(
          [etfAt('2025-01-01', 26_000, [SAVING]), etfAt('2026-01-01', 40_000, [SAVING])],
          [transfer('2024-01-01', 25_000)],
        ),
        investment_openings: [opened('2024-01-01')],
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({
        from: '2024-01-01',
        paidIn: 36_392.2,
        gain: 3_607.8,
        returnPercent: 6.31,
        recurringRecorded: true,
        fromOpening: true,
      })
    })

    test('leaves out transfers dated before the opening', () => {
      const profile: Profile = {
        ...profileWith(
          [etfAt('2026-01-01', 50_000)],
          [transfer('2023-06-01', 9_000), transfer('2025-01-01', 12_000)],
        ),
        investment_openings: [opened('2024-01-01', 30_000)],
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({ paidIn: 12_000, gain: 8_000 })
    })

    test('ignores an opening that is not before the first snapshot', () => {
      const snapshots = [etfAt('2025-01-01', 100_000), etfAt('2026-01-01', 110_000)]
      const sameDay: Profile = {
        ...profileWith(snapshots),
        investment_openings: [opened('2025-01-01', 5_000)],
      }
      const later: Profile = {
        ...profileWith(snapshots),
        investment_openings: [opened('2025-06-01', 5_000)],
      }
      for (const profile of [sameDay, later]) {
        expect(investmentPerformance(profile)[0]).toMatchObject({
          from: '2025-01-01',
          opening: 100_000,
          gain: 10_000,
          fromOpening: false,
        })
      }
    })

    test('ignores an opening stated for another investment', () => {
      const profile: Profile = {
        ...profileWith([etfAt('2025-01-01', 100_000), etfAt('2026-01-01', 110_000)]),
        investment_openings: [{ id: 'bonds', date: '2020-01-01', balance: 0 }],
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({ from: '2025-01-01' })
    })
  })

  describe('with past transfers stated complete to a date', () => {
    // 950 on the 15th of each month, entered payment by payment, and the same
    // standing order recorded by the snapshot that closes the half-year.
    const payments = ['01', '02', '03', '04', '05', '06'].map((month) =>
      transfer(`2025-${month}-15`, 950),
    )
    const halfYear = [etfAt('2025-01-01', 400_000), etfAt('2025-07-01', 431_000, [SAVING])]
    const completeTo = (date: string) => [{ id: 'etf', date }]

    test('counts entered and recurring transfers both while nothing is stated', () => {
      expect(investmentPerformance(profileWith(halfYear, payments))[0]).toMatchObject({
        paidIn: 11_349.28,
        gain: 19_650.72,
      })
    })

    test('assumes no recurring transfers up to that date', () => {
      const profile: Profile = {
        ...profileWith(halfYear, payments),
        past_transfers_complete_to: completeTo('2025-07-01'),
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({
        paidIn: 5_700,
        gain: 25_300,
        returnPercent: 6.28,
      })
    })

    test('assumes them for the part of a period after that date', () => {
      // Three payments entered to 1 April; the 91 days after it take 11,400 a
      // year: 2,840.25.
      const profile: Profile = {
        ...profileWith(halfYear, payments.slice(0, 3)),
        past_transfers_complete_to: completeTo('2025-04-01'),
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({
        paidIn: 5_690.25,
        gain: 25_309.75,
        returnPercent: 6.28,
      })
    })

    test('changes nothing when the date is before the period', () => {
      const profile: Profile = {
        ...profileWith(halfYear),
        past_transfers_complete_to: completeTo('2024-12-31'),
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({ paidIn: 5_649.28 })
    })

    test('still counts a past transfer entered after that date', () => {
      const profile: Profile = {
        ...profileWith(halfYear, [transfer('2025-05-20', 10_000)]),
        past_transfers_complete_to: completeTo('2025-04-01'),
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({ paidIn: 12_840.25 })
    })

    test('does not call recurring transfers unrecorded where past transfers are complete', () => {
      const unrecorded: Snapshot = {
        date: '2025-07-01',
        investments: [{ id: 'etf', balance: 431_000 }],
      }
      const snapshots = [etfAt('2025-01-01', 400_000), unrecorded]
      expect(investmentPerformance(profileWith(snapshots))[0].recurringRecorded).toBe(false)
      const profile: Profile = {
        ...profileWith(snapshots, payments),
        past_transfers_complete_to: completeTo('2025-07-01'),
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({
        paidIn: 5_700,
        recurringRecorded: true,
      })
    })

    test('ignores a date stated for another investment', () => {
      const profile: Profile = {
        ...profileWith(halfYear),
        past_transfers_complete_to: [{ id: 'bonds', date: '2025-07-01' }],
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({ paidIn: 5_649.28 })
    })

    describe('and later snapshots that recorded no recurring transfers', () => {
      const unrecorded = (date: string, balance: number): Snapshot => ({
        date,
        investments: [{ id: 'etf', balance }],
      })
      const year = [
        unrecorded('2025-01-01', 400_000),
        unrecorded('2025-07-01', 431_000),
        unrecorded('2026-01-01', 470_000),
      ]

      test('ends at the last balance its transfers are known to', () => {
        const profile: Profile = {
          ...profileWith(year, payments),
          past_transfers_complete_to: completeTo('2025-07-01'),
        }
        expect(investmentPerformance(profile)[0]).toMatchObject({
          from: '2025-01-01',
          to: '2025-07-01',
          recordedTo: '2026-01-01',
          closing: 431_000,
          paidIn: 5_700,
          gain: 25_300,
          returnPercent: 6.28,
          annualized: false,
          recurringRecorded: true,
        })
      })

      test('ends before the period the date falls in', () => {
        const later = [transfer('2025-07-15', 950), transfer('2025-08-15', 950)]
        const profile: Profile = {
          ...profileWith(year, [...payments, ...later]),
          past_transfers_complete_to: completeTo('2025-08-20'),
        }
        expect(investmentPerformance(profile)[0]).toMatchObject({
          to: '2025-07-01',
          recordedTo: '2026-01-01',
          paidIn: 5_700,
          gain: 25_300,
        })
      })

      test('runs on through a period whose snapshot did record them', () => {
        // The 184 days after 1 July take 11,400 a year: 5,742.92.
        const snapshots = [
          ...year.slice(0, 2),
          etfAt('2026-01-01', 470_000, [SAVING]),
          unrecorded('2026-07-01', 500_000),
        ]
        const profile: Profile = {
          ...profileWith(snapshots, payments),
          past_transfers_complete_to: completeTo('2025-07-01'),
        }
        expect(investmentPerformance(profile)[0]).toMatchObject({
          to: '2026-01-01',
          recordedTo: '2026-07-01',
          paidIn: 11_442.92,
          gain: 58_557.08,
          recurringRecorded: true,
        })
      })

      test('is measured to its last balance when the date reaches it', () => {
        const profile: Profile = {
          ...profileWith(year, payments),
          past_transfers_complete_to: completeTo('2026-01-01'),
        }
        expect(investmentPerformance(profile)[0]).toMatchObject({
          to: '2026-01-01',
          recordedTo: '2026-01-01',
          paidIn: 5_700,
          gain: 64_300,
          recurringRecorded: true,
        })
      })

      test('is measured over all its balances when not even the first period is known', () => {
        const profile: Profile = {
          ...profileWith(year, payments),
          past_transfers_complete_to: completeTo('2024-12-31'),
        }
        expect(investmentPerformance(profile)[0]).toMatchObject({
          to: '2026-01-01',
          recordedTo: '2026-01-01',
          paidIn: 5_700,
          recurringRecorded: false,
        })
      })

      test('gives no figures for a balance past the last one its transfers are known to', () => {
        const profile: Profile = {
          ...profileWith(year, payments),
          past_transfers_complete_to: completeTo('2025-07-01'),
        }
        expect(
          recordedBalances(profile, 'etf').map(({ date, costBasis, since }) => ({
            date,
            costBasis,
            since,
          })),
        ).toEqual([
          { date: '2025-01-01', costBasis: 400_000, since: undefined },
          {
            date: '2025-07-01',
            costBasis: 405_700,
            since: { paidIn: 5_700, gain: 25_300, returnPercent: 6.28, annualized: false },
          },
          { date: '2026-01-01', costBasis: undefined, since: undefined },
        ])
      })
    })
  })

  describe('a past investment', () => {
    const sold: PastInvestment = { id: 'old', name: 'Old broker', closed_on: '2023-01-01' }
    const history = (extra: Partial<Profile>): Profile => ({ name: '', email: '', ...extra })

    test('is measured from its opening to its closing', () => {
      const profile = history({
        past_investments: [sold],
        investment_openings: [{ id: 'old', date: '2020-01-01', balance: 0 }],
        past_transfers: [
          transfer('2020-01-01', 100_000, 'cash', 'old'),
          // The sale that emptied it, dated on the closing day, counts.
          transfer('2023-01-01', 150_000, 'old', 'cash'),
        ],
      })
      expect(investmentPerformance(profile)).toEqual([
        {
          id: 'old',
          name: 'Old broker',
          from: '2020-01-01',
          to: '2023-01-01',
          recordedTo: '2023-01-01',
          opening: 0,
          closing: 0,
          costBasis: 0,
          paidIn: -50_000,
          gain: 50_000,
          returnPercent: 14.47,
          annualized: true,
          recurringRecorded: true,
          fromOpening: true,
          closed: true,
        },
      ])
    })

    test('counts a balance left in it at closing', () => {
      const profile = history({
        past_investments: [{ ...sold, closing_balance: 5_000 }],
        investment_openings: [{ id: 'old', date: '2020-01-01', balance: 0 }],
        past_transfers: [
          transfer('2020-01-01', 100_000, 'cash', 'old'),
          transfer('2023-01-01', 145_000, 'old', 'cash'),
        ],
      })
      expect(investmentPerformance(profile)[0]).toMatchObject({
        closing: 5_000,
        paidIn: -45_000,
        gain: 50_000,
        returnPercent: 14.47,
      })
    })

    test('is followed through the snapshots that recorded it', () => {
      const tracked = (date: string, balance: number, transfers: RecordedTransfer[] = []) => ({
        date,
        investments: [{ id: 'old', balance }],
        transfers,
      })
      const profile = history({
        past_investments: [{ ...sold, closed_on: '2025-10-01' }],
        snapshots: [tracked('2025-01-01', 100_000), tracked('2025-07-01', 104_000)],
        past_transfers: [transfer('2025-10-01', 106_000, 'old', 'cash')],
      })
      expect(investmentPerformance(profile)[0]).toMatchObject({
        from: '2025-01-01',
        to: '2025-10-01',
        opening: 100_000,
        closing: 0,
        paidIn: -106_000,
        gain: 6_000,
        returnPercent: 6,
        annualized: false,
        fromOpening: false,
        closed: true,
      })
    })

    test('counts recurring transfers between its snapshots, none up to the closing', () => {
      const saving: RecordedTransfer = { ...SAVING, to_asset_id: 'old' }
      const profile = history({
        past_investments: [{ ...sold, closed_on: '2025-10-01' }],
        snapshots: [
          { date: '2025-01-01', investments: [{ id: 'old', balance: 100_000 }], transfers: [] },
          {
            date: '2025-07-01',
            investments: [{ id: 'old', balance: 110_000 }],
            transfers: [saving],
          },
        ],
        past_transfers: [transfer('2025-10-01', 112_000, 'old', 'cash')],
      })
      // 5,649.28 of saving in the first half of the year; nothing assumed after July.
      expect(investmentPerformance(profile)[0]).toMatchObject({
        paidIn: -106_350.72,
        gain: 6_350.72,
        returnPercent: 6.12,
      })
    })

    test('leaves out snapshots and transfers after its closing', () => {
      const profile = history({
        past_investments: [sold],
        investment_openings: [{ id: 'old', date: '2020-01-01', balance: 0 }],
        snapshots: [
          { date: '2024-01-01', investments: [{ id: 'old', balance: 999 }], transfers: [] },
        ],
        past_transfers: [
          transfer('2020-01-01', 100_000, 'cash', 'old'),
          transfer('2023-01-01', 150_000, 'old', 'cash'),
          transfer('2023-06-01', 7_000, 'cash', 'old'),
        ],
      })
      expect(investmentPerformance(profile)[0]).toMatchObject({
        to: '2023-01-01',
        closing: 0,
        paidIn: -50_000,
        gain: 50_000,
      })
    })

    test('is not listed without an opening or a snapshot to start from', () => {
      const profile = history({
        past_investments: [sold],
        past_transfers: [transfer('2020-01-01', 100_000, 'cash', 'old')],
      })
      expect(investmentPerformance(profile)).toEqual([])
    })

    test('comes after the investments held, and gives way to one held under its id', () => {
      const profile: Profile = {
        ...profileWith([etfAt('2025-01-01', 100_000), etfAt('2026-01-01', 110_000)]),
        past_investments: [sold, { id: 'etf', name: 'Stale', closed_on: '2025-06-01' }],
        investment_openings: [{ id: 'old', date: '2020-01-01', balance: 0 }],
        past_transfers: [
          transfer('2020-01-01', 100_000, 'cash', 'old'),
          transfer('2023-01-01', 150_000, 'old', 'cash'),
        ],
      }
      expect(investmentPerformance(profile).map((row) => [row.id, row.closed])).toEqual([
        ['etf', false],
        ['old', true],
      ])
    })
  })

  describe('with past balances', () => {
    // Opened with 20,000, topped up with 20,000 two years on, 60,000 by the
    // first snapshot; statements give the two year ends in between.
    const pension: Profile = {
      ...profileWith(
        [etfAt('2026-01-01', 60_000)],
        [transfer('2022-01-01', 20_000), transfer('2024-01-01', 20_000)],
      ),
      investment_openings: [{ id: 'etf', date: '2022-01-01', balance: 0 }],
      past_balances: [stated('2023-01-01', 22_000), stated('2024-01-01', 45_000)],
    }
    const halfYear = [etfAt('2025-01-01', 400_000), etfAt('2025-07-01', 431_000, [SAVING])]
    const payments = ['01', '02', '03'].map((month) => transfer(`2025-${month}-15`, 950))

    test('measures from a past balance dated before the first snapshot', () => {
      const profile: Profile = {
        ...profileWith([etfAt('2026-01-01', 121_000)]),
        past_balances: [stated('2024-01-01', 100_000)],
      }
      expect(investmentPerformance(profile)).toEqual([
        {
          id: 'etf',
          name: 'ETF',
          from: '2024-01-01',
          to: '2026-01-01',
          recordedTo: '2026-01-01',
          opening: 100_000,
          closing: 121_000,
          costBasis: 100_000,
          paidIn: 0,
          gain: 21_000,
          returnPercent: 9.99,
          annualized: true,
          recurringRecorded: true,
          fromOpening: false,
          closed: false,
        },
      ])
    })

    test('takes a transfer dated on a past balance as already in it', () => {
      const profile: Profile = {
        ...profileWith([etfAt('2026-01-01', 121_000)], [transfer('2024-01-01', 5_000)]),
        past_balances: [stated('2024-01-01', 100_000)],
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({ paidIn: 0, gain: 21_000 })
    })

    test('leaves the whole measurement as it was when they lie inside it', () => {
      expect(investmentPerformance(pension)[0]).toMatchObject({
        from: '2022-01-01',
        to: '2026-01-01',
        paidIn: 40_000,
        gain: 20_000,
        returnPercent: 14.14,
        fromOpening: true,
      })
    })

    test('splits the recurring transfers of a period at a past balance inside it', () => {
      // 90 days of 11,400 a year, then 91: 2,809.03 + 2,840.25.
      const profile: Profile = {
        ...profileWith(halfYear),
        past_balances: [stated('2025-04-01', 410_000)],
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({
        paidIn: 5_649.28,
        gain: 25_350.72,
        returnPercent: 6.29,
        recurringRecorded: true,
      })
    })

    test('assumes recurring transfers in each part only after past transfers are complete', () => {
      const whole: Profile = {
        ...profileWith(halfYear, payments),
        past_balances: [stated('2025-04-01', 410_000)],
        past_transfers_complete_to: [{ id: 'etf', date: '2025-04-01' }],
      }
      expect(investmentPerformance(whole)[0]).toMatchObject({
        paidIn: 5_690.25,
        gain: 25_309.75,
        returnPercent: 6.28,
      })
      // Complete to 15 February: 45 days of the first part are assumed, 1,404.52.
      const partly: Profile = {
        ...profileWith(halfYear, payments.slice(0, 1)),
        past_balances: [stated('2025-04-01', 410_000)],
        past_transfers_complete_to: [{ id: 'etf', date: '2025-02-15' }],
      }
      expect(investmentPerformance(partly)[0]).toMatchObject({
        paidIn: 5_194.76,
        gain: 25_805.24,
        returnPercent: 6.41,
      })
    })

    test('says so when the snapshot closing a split period recorded no recurring transfers', () => {
      const unrecorded: Snapshot = {
        date: '2025-07-01',
        investments: [{ id: 'etf', balance: 431_000 }],
      }
      const profile: Profile = {
        ...profileWith([etfAt('2025-01-01', 400_000), unrecorded]),
        past_balances: [stated('2025-04-01', 410_000)],
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({
        paidIn: 0,
        recurringRecorded: false,
      })
    })

    test('assumes no recurring transfers between a past balance and the first snapshot', () => {
      const profile: Profile = {
        ...profileWith([
          etfAt('2025-01-01', 26_000, [SAVING]),
          etfAt('2026-01-01', 40_000, [SAVING]),
        ]),
        past_balances: [stated('2024-01-01', 25_000)],
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({
        from: '2024-01-01',
        opening: 25_000,
        paidIn: 11_392.2,
        gain: 3_607.8,
      })
    })

    test('measures on to a past balance dated after the newest snapshot', () => {
      const snapshots = [etfAt('2025-01-01', 100_000), etfAt('2026-01-01', 110_000, [SAVING])]
      const profile: Profile = {
        ...profileWith(snapshots, [transfer('2026-02-01', 3_000)]),
        past_balances: [stated('2026-03-01', 115_000)],
      }
      // The recurring 11,392.20 of 2025 counts; nothing is assumed after the snapshot.
      expect(investmentPerformance(profile)[0]).toMatchObject({
        from: '2025-01-01',
        to: '2026-03-01',
        closing: 115_000,
        paidIn: 14_392.2,
        gain: 607.8,
      })
    })

    test('gives way to a snapshot that records the investment on the same date', () => {
      const profile: Profile = {
        ...profileWith([etfAt('2025-01-01', 100_000), etfAt('2026-01-01', 110_000)]),
        past_balances: [stated('2025-01-01', 5), stated('2026-01-01', 999)],
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({
        from: '2025-01-01',
        to: '2026-01-01',
        opening: 100_000,
        closing: 110_000,
      })
    })

    test('counts on the date of a snapshot from before the investment was held', () => {
      const profile: Profile = {
        ...profileWith([etfAt('2025-01-01', 0), etfAt('2026-01-01', 110_000)]),
        past_balances: [stated('2025-01-01', 100_000)],
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({
        from: '2025-01-01',
        opening: 100_000,
        gain: 10_000,
      })
    })

    test('ignores an opening that is not before the first past balance', () => {
      for (const date of ['2024-01-01', '2024-06-01']) {
        const profile: Profile = {
          ...profileWith([etfAt('2026-01-01', 121_000)]),
          investment_openings: [{ id: 'etf', date, balance: 5_000 }],
          past_balances: [stated('2024-01-01', 100_000)],
        }
        expect(investmentPerformance(profile)[0]).toMatchObject({
          from: '2024-01-01',
          opening: 100_000,
          gain: 21_000,
          fromOpening: false,
        })
      }
    })

    test('ignores a past balance of another investment', () => {
      const profile: Profile = {
        ...profileWith([etfAt('2025-01-01', 100_000), etfAt('2026-01-01', 110_000)]),
        past_balances: [stated('2020-01-01', 1_000, 'bonds')],
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({ from: '2025-01-01' })
    })

    test('leaves out a past balance on or after the closing of a past investment', () => {
      const profile: Profile = {
        name: '',
        email: '',
        past_investments: [{ id: 'old', name: 'Old broker', closed_on: '2023-01-01' }],
        investment_openings: [{ id: 'old', date: '2020-01-01', balance: 0 }],
        past_transfers: [
          transfer('2020-01-01', 100_000, 'cash', 'old'),
          transfer('2023-01-01', 150_000, 'old', 'cash'),
        ],
        past_balances: [
          stated('2021-01-01', 110_000, 'old'),
          stated('2023-01-01', 999, 'old'),
          stated('2023-06-01', 999, 'old'),
        ],
      }
      expect(investmentPerformance(profile)[0]).toMatchObject({
        to: '2023-01-01',
        closing: 0,
        paidIn: -50_000,
        gain: 50_000,
        returnPercent: 14.47,
      })
    })
  })

  describe('with a figure a snapshot holds as unknown', () => {
    // The ETF is listed with no balance: the user did not give the figure.
    const unknownAt = (date: string, transfers?: RecordedTransfer[]): Snapshot => ({
      date,
      investments: [{ id: 'etf' }],
      transfers,
    })

    test('does not take the snapshot as a recorded balance', () => {
      const profile = profileWith([
        etfAt('2025-01-01', 100_000),
        unknownAt('2025-07-01', []),
        etfAt('2026-01-01', 110_000),
      ])
      expect(investmentPerformance(profile)[0]).toMatchObject({
        from: '2025-01-01',
        to: '2026-01-01',
        paidIn: 0,
        gain: 10_000,
      })
      expect(recordedBalances(profile, 'etf').map((recorded) => recorded.date)).toEqual([
        '2025-01-01',
        '2026-01-01',
      ])
    })

    test('ends at the last figure given when the newest snapshot holds it as unknown', () => {
      const profile = profileWith([
        etfAt('2025-01-01', 100_000),
        etfAt('2026-01-01', 110_000),
        unknownAt('2026-07-01', []),
      ])
      expect(investmentPerformance(profile)[0]).toMatchObject({
        to: '2026-01-01',
        closing: 110_000,
        gain: 10_000,
      })
    })

    test('does not start at it', () => {
      const profile = profileWith([
        unknownAt('2025-01-01', []),
        etfAt('2025-06-01', 20_000),
        etfAt('2026-06-01', 23_000),
      ])
      expect(investmentPerformance(profile)[0]).toMatchObject({
        from: '2025-06-01',
        opening: 20_000,
        gain: 3_000,
      })
      expect(firstRecordedDate(profile, 'etf')).toBe('2025-06-01')
    })

    test('still closes the period of the recurring transfers that snapshot records', () => {
      // Nothing recurring ran up to April; 950 a month from then to July: 91
      // days of 11,400 a year.
      const profile = profileWith([
        etfAt('2025-01-01', 400_000),
        unknownAt('2025-04-01', []),
        etfAt('2025-07-01', 431_000, [SAVING]),
      ])
      expect(investmentPerformance(profile)[0]).toMatchObject({
        paidIn: 2_840.25,
        gain: 28_159.75,
        recurringRecorded: true,
      })
      // The other way round: 90 days of it up to April, none after.
      const stopped = profileWith([
        etfAt('2025-01-01', 400_000),
        unknownAt('2025-04-01', [SAVING]),
        etfAt('2025-07-01', 431_000, []),
      ])
      expect(investmentPerformance(stopped)[0]).toMatchObject({
        paidIn: 2_809.03,
        gain: 28_190.97,
      })
    })

    test('says so when that snapshot recorded no recurring transfers', () => {
      const profile = profileWith([
        etfAt('2025-01-01', 400_000),
        unknownAt('2025-04-01'),
        etfAt('2025-07-01', 431_000, [SAVING]),
      ])
      expect(investmentPerformance(profile)[0]).toMatchObject({
        paidIn: 2_840.25,
        recurringRecorded: false,
      })
    })

    test('counts a past balance stated for its date', () => {
      const profile: Profile = {
        ...profileWith([
          etfAt('2025-01-01', 100_000),
          unknownAt('2025-07-01', []),
          etfAt('2026-01-01', 110_000),
        ]),
        past_balances: [stated('2025-07-01', 104_000)],
      }
      expect(
        recordedBalances(profile, 'etf').map((recorded) => [recorded.date, recorded.source]),
      ).toEqual([
        ['2025-01-01', 'snapshot'],
        ['2025-07-01', 'balance'],
        ['2026-01-01', 'snapshot'],
      ])
    })
  })

  describe('recordedBalances', () => {
    const halfYear = [etfAt('2025-01-01', 400_000), etfAt('2025-07-01', 431_000, [SAVING])]

    test('lists each recorded balance with what happened since the one before', () => {
      const profile: Profile = {
        ...profileWith(
          [etfAt('2026-01-01', 60_000)],
          [transfer('2022-01-01', 20_000), transfer('2024-01-01', 20_000)],
        ),
        investment_openings: [{ id: 'etf', date: '2022-01-01', balance: 0 }],
        past_balances: [stated('2024-01-01', 45_000), stated('2023-01-01', 22_000)],
      }
      expect(recordedBalances(profile, 'etf')).toEqual([
        {
          date: '2022-01-01',
          balance: 0,
          source: 'opening',
          balanceId: undefined,
          invested: 0,
          costBasis: 0,
          since: undefined,
        },
        {
          date: '2023-01-01',
          balance: 22_000,
          source: 'balance',
          balanceId: 'etf:2023-01-01',
          invested: 20_000,
          costBasis: 20_000,
          // The transfer dated on the opening counts from that day.
          since: { paidIn: 20_000, gain: 2_000, returnPercent: 10.01, annualized: true },
        },
        {
          date: '2024-01-01',
          balance: 45_000,
          source: 'balance',
          balanceId: 'etf:2024-01-01',
          invested: 40_000,
          costBasis: 40_000,
          // The transfer dated on the balance is in it.
          since: { paidIn: 20_000, gain: 3_000, returnPercent: 13.65, annualized: true },
        },
        {
          date: '2026-01-01',
          balance: 60_000,
          source: 'snapshot',
          balanceId: undefined,
          invested: 40_000,
          costBasis: 40_000,
          since: { paidIn: 0, gain: 15_000, returnPercent: 15.46, annualized: true },
        },
      ])
    })

    test('gives each part of a split period its share of the recurring transfers', () => {
      const profile: Profile = {
        ...profileWith(halfYear),
        past_balances: [stated('2025-04-01', 410_000)],
      }
      expect(recordedBalances(profile, 'etf')).toMatchObject([
        { date: '2025-01-01', source: 'snapshot', costBasis: 400_000, since: undefined },
        {
          date: '2025-04-01',
          source: 'balance',
          costBasis: 402_809.03,
          since: { paidIn: 2_809.03, gain: 7_190.97, returnPercent: 1.79, annualized: false },
        },
        {
          date: '2025-07-01',
          source: 'snapshot',
          costBasis: 405_649.28,
          since: { paidIn: 2_840.25, gain: 18_159.75, returnPercent: 4.41, annualized: false },
        },
      ])
    })

    test('counts only entered transfers in a part the past transfers are complete to', () => {
      const payments = ['01', '02', '03'].map((month) => transfer(`2025-${month}-15`, 950))
      const profile: Profile = {
        ...profileWith(halfYear, payments),
        past_balances: [stated('2025-04-01', 410_000)],
        past_transfers_complete_to: [{ id: 'etf', date: '2025-04-01' }],
      }
      expect(recordedBalances(profile, 'etf').map((recorded) => recorded.since)).toEqual([
        undefined,
        { paidIn: 2_850, gain: 7_150, returnPercent: 1.78, annualized: false },
        { paidIn: 2_840.25, gain: 18_159.75, returnPercent: 4.41, annualized: false },
      ])
    })

    test('follows a past investment year by year to its closing', () => {
      const profile: Profile = {
        name: '',
        email: '',
        past_investments: [{ id: 'old', name: 'Old broker', closed_on: '2023-01-01' }],
        investment_openings: [{ id: 'old', date: '2020-01-01', balance: 0 }],
        past_transfers: [
          transfer('2020-01-01', 100_000, 'cash', 'old'),
          transfer('2023-01-01', 150_000, 'old', 'cash'),
        ],
        past_balances: [stated('2021-01-01', 110_000, 'old'), stated('2022-01-01', 130_000, 'old')],
      }
      expect(recordedBalances(profile, 'old')).toMatchObject([
        { date: '2020-01-01', balance: 0, source: 'opening', costBasis: 0 },
        {
          date: '2021-01-01',
          balance: 110_000,
          source: 'balance',
          costBasis: 100_000,
          since: { paidIn: 100_000, gain: 10_000, returnPercent: 9.98, annualized: true },
        },
        {
          date: '2022-01-01',
          balance: 130_000,
          source: 'balance',
          costBasis: 100_000,
          since: { paidIn: 0, gain: 20_000, returnPercent: 18.2, annualized: true },
        },
        {
          date: '2023-01-01',
          balance: 0,
          source: 'closing',
          // The withdrawal took the whole balance, and the whole basis with it.
          costBasis: 0,
          invested: -50_000,
          since: { paidIn: -150_000, gain: 20_000, returnPercent: 15.4, annualized: true },
        },
      ])
    })

    test('takes the share of the cost basis a withdrawal takes of the balance', () => {
      // 100 000 doubles in a year, then half of it is sold: half the basis goes.
      const profile = profileWith(
        [etfAt('2024-01-01', 100_000), etfAt('2025-01-01', 200_000), etfAt('2026-01-01', 100_000)],
        [transfer('2025-01-02', 100_000, 'etf', 'cash')],
      )
      expect(recordedBalances(profile, 'etf').map((recorded) => recorded.costBasis)).toEqual([
        100_000, 100_000, 50_000,
      ])
      expect(investmentPerformance(profile)[0]).toMatchObject({
        paidIn: -100_000,
        gain: 100_000,
        costBasis: 50_000,
      })
    })

    test('adds money paid in after a withdrawal to the cost basis at its amount', () => {
      const profile = profileWith(
        [etfAt('2024-01-01', 100_000), etfAt('2025-01-01', 200_000), etfAt('2026-01-01', 130_000)],
        [transfer('2025-01-02', 100_000, 'etf', 'cash'), transfer('2026-01-01', 30_000)],
      )
      expect(recordedBalances(profile, 'etf').at(-1)?.costBasis).toBe(80_000)
    })

    test('has no return for a period whose only money arrived on its last day', () => {
      const profile: Profile = {
        ...profileWith([etfAt('2026-01-01', 21_000)], [transfer('2025-01-01', 20_000)]),
        investment_openings: [{ id: 'etf', date: '2024-01-01', balance: 0 }],
        past_balances: [stated('2025-01-01', 20_000)],
      }
      expect(recordedBalances(profile, 'etf')[1].since).toEqual({
        paidIn: 20_000,
        gain: 0,
        returnPercent: undefined,
        annualized: true,
      })
    })

    test('lists a single recorded balance without figures', () => {
      expect(recordedBalances(profileWith([etfAt('2026-01-01', 100_000)]), 'etf')).toEqual([
        {
          date: '2026-01-01',
          balance: 100_000,
          source: 'snapshot',
          balanceId: undefined,
          invested: 100_000,
          costBasis: 100_000,
          since: undefined,
        },
      ])
    })

    test('lists nothing for an investment without a recorded balance, or one it does not know', () => {
      const profile = profileWith([etfAt('2025-01-01', 0)])
      expect(recordedBalances(profile, 'etf')).toEqual([])
      expect(recordedBalances(profile, 'bonds')).toEqual([])
    })
  })

  describe('firstRecordedDate', () => {
    const snapshots = [
      { date: '2025-01-01', cash_amount: 50_000 },
      etfAt('2025-03-01', 0),
      etfAt('2025-06-01', 20_000),
      etfAt('2026-06-01', 23_000),
    ]

    test('is the date of the first snapshot with a balance above zero', () => {
      expect(firstRecordedDate(profileWith(snapshots), 'etf')).toBe('2025-06-01')
    })

    test('is the date of a past balance that is earlier', () => {
      const profile: Profile = {
        ...profileWith(snapshots),
        past_balances: [
          stated('2024-07-01', 9_000),
          stated('2024-01-01', 8_000),
          stated('2020-01-01', 1_000, 'bonds'),
        ],
      }
      expect(firstRecordedDate(profile, 'etf')).toBe('2024-01-01')
      const later: Profile = {
        ...profileWith(snapshots),
        past_balances: [stated('2025-09-01', 21_000)],
      }
      expect(firstRecordedDate(later, 'etf')).toBe('2025-06-01')
    })

    test('is undefined for an investment nothing records', () => {
      expect(firstRecordedDate(profileWith([etfAt('2025-01-01', 0)]), 'etf')).toBeUndefined()
      expect(firstRecordedDate({ name: '', email: '' }, 'etf')).toBeUndefined()
    })
  })

  test('lists only the investments the profile holds', () => {
    const profile: Profile = {
      ...profileWith([etfAt('2025-01-01', 100_000), etfAt('2026-01-01', 110_000)]),
      investments: [],
    }
    expect(investmentPerformance(profile)).toEqual([])
  })
})
