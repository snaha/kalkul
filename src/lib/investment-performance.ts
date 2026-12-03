import Decimal from 'decimal.js'

import { DECIMAL_0, DECIMAL_1, daysBetween } from '$lib/@snaha/kalkul-maths'
import { DAYS_PER_YEAR } from '$lib/current-values'
import { annualizedAmount } from '$lib/plan-projection'
import type { Profile, Snapshot } from '$lib/schemas'

/** What an investment did between two of its recorded balances. */
export interface PeriodFigures {
  /** What was paid in less what was taken out between the two dates. */
  paidIn: number
  /** The change in balance the transfers do not explain. */
  gain: number
  /**
   * Money-weighted return in percent: a year when `annualized`, over the whole
   * window otherwise. Undefined when no rate turns what was paid in into the
   * closing balance.
   */
  returnPercent: number | undefined
  annualized: boolean
}

/**
 * What an investment did between the first of its recorded balances and the
 * last its transfers are known to, once the money moved in and out is taken
 * off the change in its balance (docs/product/past-transfers.md).
 */
export interface InvestmentPerformance extends PeriodFigures {
  id: string
  name: string
  /** Date-only ISO strings of the two dates measured between. */
  from: string
  to: string
  /**
   * Date of the last recorded balance. After `to` when the measurement stops
   * short of it, where the transfers are no longer known.
   */
  recordedTo: string
  opening: number
  closing: number
  /** What the balance on `to` cost, withdrawals taken off at average cost. */
  costBasis: number
  /** False when a snapshot in the window recorded no recurring transfers. */
  recurringRecorded: boolean
  /** Whether `from` is the stated opening. */
  fromOpening: boolean
  /** Whether the investment is a past one, measured to its closing. */
  closed: boolean
}

/** What states a recorded balance. */
export type BalanceSource = 'opening' | 'snapshot' | 'balance' | 'closing'

/** A balance an investment is known to have had on a date. */
export interface RecordedBalance {
  date: string
  balance: number
  source: BalanceSource
  /** Id of the past balance that states it. */
  balanceId: string | undefined
  /** The first recorded balance plus everything paid in up to this one. */
  invested: number
  /**
   * What the balance cost: the first recorded balance plus everything paid in
   * since, less the share each withdrawal took of the balance. None for a
   * balance the transfers are not known to.
   */
  costBasis: number | undefined
  /**
   * What happened since the recorded balance before it. None for the first,
   * nor for one the transfers are not known to.
   */
  since: PeriodFigures | undefined
}

const MONEY_DECIMALS = 2
const PERCENT_DECIMALS = 2
/** A window shorter than this is not turned into a yearly rate. */
const MIN_ANNUALIZED_DAYS = 365

/**
 * Money that reached (+) or left (−) the investment, `halfDay` half-days into
 * the window. Half-days keep the middle of a period a whole number.
 */
interface Flow {
  halfDay: number
  amount: Decimal
}

/** A flow of the whole measurement, with the point that closes its period. */
interface TimedFlow extends Flow {
  period: number
}

/** `amount` signed for the investment: in, out, or nothing when it is neither end. */
function signedFor(
  id: string,
  transfer: { from_asset_id: string; to_asset_id: string },
  amount: Decimal,
): Decimal | undefined {
  if (transfer.to_asset_id === id) return amount
  if (transfer.from_asset_id === id) return amount.negated()
  return undefined
}

const MAX_DOUBLINGS = 40
const MAX_ITERATIONS = 60
const GROWTH_TOLERANCE = new Decimal('1e-12')

/**
 * The factor the money grew by over the window: the `g` at which the opening
 * balance times `g`, plus each flow times `g` to the share of the window it
 * was invested for, comes to the closing balance. Undefined when no factor
 * does. Newton's method kept inside a bracket.
 */
function solveGrowth(
  opening: Decimal,
  closing: Decimal,
  flows: Flow[],
  days: number,
): Decimal | undefined {
  const halfDays = 2 * days
  // Half-days left to the closing date, with what was invested for that long.
  const invested = new Map<number, Decimal>([[halfDays, opening]])
  for (const flow of flows) {
    const left = halfDays - flow.halfDay
    invested.set(left, (invested.get(left) ?? DECIMAL_0).plus(flow.amount))
  }
  // Longest invested first, for Horner's rule below.
  const terms = [...invested].filter(([, amount]) => !amount.isZero()).sort(([a], [b]) => b - a)
  // Money that arrived on the closing date says nothing about growth.
  if (terms[0] === undefined || terms[0][0] === 0) return undefined

  // `g` to a share of the window is the half-day factor to a whole power, so
  // one evaluation takes a single fractional power. The sum over the terms and
  // its slope are built by Horner's rule on that factor.
  const halfDayShare = DECIMAL_1.div(halfDays)
  const at = (g: Decimal) => {
    const factor = g.pow(halfDayShare)
    const powers = new Map<number, Decimal>()
    const power = (exponent: number) => {
      let known = powers.get(exponent)
      if (known === undefined) {
        known = factor.pow(exponent)
        powers.set(exponent, known)
      }
      return known
    }
    let sum = DECIMAL_0
    let weighted = DECIMAL_0
    let reached = terms[0][0]
    for (const [left, amount] of terms) {
      const step = power(reached - left)
      sum = sum.mul(step).plus(amount)
      weighted = weighted.mul(step).plus(amount.mul(left))
      reached = left
    }
    const rest = power(reached)
    return {
      value: sum.mul(rest).minus(closing),
      slope: g.isZero() ? DECIMAL_0 : weighted.mul(rest).div(halfDays).div(g),
    }
  }

  let low = DECIMAL_0
  const atZero = at(low).value
  if (atZero.isZero()) return low
  if (atZero.greaterThan(0)) return undefined
  let high = new Decimal(2)
  for (let doubling = 0; at(high).value.lessThan(0); doubling++) {
    if (doubling === MAX_DOUBLINGS) return undefined
    low = high
    high = high.mul(2)
  }

  let g = low.lessThan(1) ? DECIMAL_1 : low.plus(high).div(2)
  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
    const { value, slope } = at(g)
    if (value.isZero()) return g
    if (value.lessThan(0)) low = g
    else high = g
    const newton = slope.greaterThan(0) ? g.minus(value.div(slope)) : undefined
    const next =
      newton !== undefined && newton.greaterThan(low) && newton.lessThan(high)
        ? newton
        : low.plus(high).div(2)
    if (next.minus(g).abs().lessThanOrEqualTo(GROWTH_TOLERANCE)) return next
    g = next
  }
  return g
}

/**
 * The balance the snapshot records for the investment: zero when it leaves the
 * investment out, none when it holds it as unknown.
 */
function balanceIn(snapshot: Snapshot, id: string): Decimal | undefined {
  const entry = snapshot.investments?.find((candidate) => candidate.id === id)
  if (entry === undefined) return DECIMAL_0
  return entry.balance === undefined ? undefined : new Decimal(entry.balance)
}

/**
 * Index of the first snapshot that records the investment above zero. Before
 * it the investment was not held, or not yet entered: nothing says which.
 */
const firstHeldIndex = (snapshots: Snapshot[], id: string) =>
  snapshots.findIndex((snapshot) => balanceIn(snapshot, id)?.greaterThan(0) ?? false)

/**
 * The date of the first balance recorded for the investment: the first
 * snapshot that records it above zero, or its earliest past balance.
 */
export function firstRecordedDate(profile: Profile, id: string): string | undefined {
  const snapshots = profile.snapshots ?? []
  const index = firstHeldIndex(snapshots, id)
  const dates = (profile.past_balances ?? [])
    .filter((entry) => entry.investment_id === id)
    .map((entry) => entry.date)
  if (index !== -1) dates.push(snapshots[index].date)
  return dates.sort()[0]
}

/** A balance the investment is known to have had on a date. */
interface Point {
  date: string
  balance: Decimal
  source: BalanceSource
  balanceId: string | undefined
  /** The recurring transfers the snapshot recorded, if it is one and did. */
  transfers: Snapshot['transfers']
}

/** What is measured: an investment held, or a past one with its closing. */
interface Subject {
  id: string
  name: string
  closing: { date: string; balance: number } | undefined
}

/** The investments the profile holds, then its past ones. */
function subjectsOf(profile: Profile): Subject[] {
  const held = profile.investments ?? []
  // A past investment whose id is held again is the held one.
  const heldIds = new Set(held.map((investment) => investment.id))
  return [
    ...held.map(({ id, name }) => ({ id, name, closing: undefined })),
    ...(profile.past_investments ?? [])
      .filter((past) => !heldIds.has(past.id))
      .map((past) => ({
        id: past.id,
        name: past.name,
        closing: { date: past.closed_on, balance: past.closing_balance ?? 0 },
      })),
  ]
}

/** The recorded balances of the investment, oldest first. */
function pointsOf({ id, closing }: Subject, profile: Profile): Point[] {
  // A closing is the last word on the balance: what is dated from then on is left out.
  const beforeClosing = (date: string) => closing === undefined || date < closing.date
  const snapshots = profile.snapshots ?? []
  const heldFrom = firstHeldIndex(snapshots, id)
  // A snapshot that holds the investment as unknown records no balance of it.
  const recorded: Point[] = (heldFrom === -1 ? [] : snapshots.slice(heldFrom))
    .filter((snapshot) => beforeClosing(snapshot.date))
    .flatMap((snapshot): Point[] => {
      const balance = balanceIn(snapshot, id)
      if (balance === undefined) return []
      return [
        {
          date: snapshot.date,
          balance,
          source: 'snapshot',
          balanceId: undefined,
          transfers: snapshot.transfers,
        },
      ]
    })
  // A snapshot is the record of its date: a past balance stated for it gives way.
  const snapshotDates = new Set(recorded.map((point) => point.date))
  const stated: Point[] = (profile.past_balances ?? [])
    .filter(
      (entry) =>
        entry.investment_id === id && beforeClosing(entry.date) && !snapshotDates.has(entry.date),
    )
    .map((entry) => ({
      date: entry.date,
      balance: new Decimal(entry.balance),
      source: 'balance',
      balanceId: entry.id,
      transfers: undefined,
    }))
  const points = [...recorded, ...stated].sort((a, b) => a.date.localeCompare(b.date))
  // A stated opening only counts before every other recorded balance.
  const opening = (profile.investment_openings ?? []).find((entry) => entry.id === id)
  if (opening !== undefined && (points.length === 0 || opening.date < points[0].date))
    points.unshift({
      date: opening.date,
      balance: new Decimal(opening.balance),
      source: 'opening',
      balanceId: undefined,
      transfers: undefined,
    })
  if (closing !== undefined)
    points.push({
      date: closing.date,
      balance: new Decimal(closing.balance),
      source: 'closing',
      balanceId: undefined,
      transfers: undefined,
    })
  return points
}

/**
 * The money that moved into and out of the investment between the first and
 * the last of `points`, each flow with the point that closes its period.
 * `knownTo` is the index of the last point the transfers are known to.
 */
function flowsOf(
  id: string,
  points: Point[],
  profile: Profile,
): { flows: TimedFlow[]; recurringRecorded: boolean; knownTo: number } {
  const first = points[0]
  const last = points[points.length - 1]
  const fromOpening = first.source === 'opening'
  const flows: TimedFlow[] = []
  // A transfer dated on a recorded balance is in that balance already. A
  // stated opening is the balance at the start of its day, so one dated on it
  // counts, in the first period.
  for (const transfer of profile.past_transfers ?? []) {
    const before = fromOpening ? transfer.date < first.date : transfer.date <= first.date
    if (before || transfer.date > last.date) continue
    const amount = signedFor(id, transfer, new Decimal(transfer.amount))
    if (amount === undefined) continue
    flows.push({
      halfDay: 2 * daysBetween(first.date, transfer.date),
      amount,
      period: Math.max(
        1,
        points.findIndex((point) => point.date >= transfer.date),
      ),
    })
  }
  // The recurring transfers a snapshot records ran from the snapshot before
  // it, whether or not either gives this investment a figure. They are
  // assumed only between its first and last snapshot balance: back to an
  // opening or an earlier past balance, or on to a later one or a closing,
  // past transfers alone count. So they do up to the date they are stated
  // complete to. A recorded balance inside a snapshot's period splits it, and
  // each part takes its own share as one sum in its middle.
  const completeTo = (profile.past_transfers_complete_to ?? []).find(
    (entry) => entry.id === id,
  )?.date
  const snapshotDates = points
    .filter((point) => point.source === 'snapshot')
    .map((point) => point.date)
  const from = snapshotDates[0]
  const to = snapshotDates[snapshotDates.length - 1]
  const calendar =
    from === undefined
      ? []
      : (profile.snapshots ?? []).filter((snapshot) => snapshot.date >= from && snapshot.date <= to)
  let recurringRecorded = true
  // Start of the first stretch, with the past transfers stated complete to a
  // date before its end, whose snapshot recorded no recurring transfers.
  let unknownFrom: string | undefined
  for (let index = 1; index < calendar.length; index++) {
    const opened = calendar[index - 1].date
    const closed = calendar[index].date
    const recorded = calendar[index].transfers
    const cuts = [
      opened,
      ...points.filter((point) => point.date > opened && point.date < closed).map((p) => p.date),
      closed,
    ]
    for (let part = 1; part < cuts.length; part++) {
      const start = cuts[part - 1]
      const end = cuts[part]
      const assumedFrom = completeTo !== undefined && completeTo > start ? completeTo : start
      if (assumedFrom >= end) continue
      if (recorded === undefined) {
        recurringRecorded = false
        if (completeTo !== undefined) unknownFrom ??= start
        continue
      }
      const startDay = daysBetween(first.date, assumedFrom)
      const endDay = daysBetween(first.date, end)
      const years = new Decimal(endDay - startDay).div(DAYS_PER_YEAR)
      let amount = DECIMAL_0
      for (const transfer of recorded) {
        const yearly = annualizedAmount(new Decimal(transfer.amount), transfer.frequency)
        amount = amount.plus(signedFor(id, transfer, yearly.mul(years)) ?? DECIMAL_0)
      }
      if (amount.isZero()) continue
      flows.push({
        halfDay: startDay + endDay,
        amount,
        period: points.findIndex((point) => point.date >= end),
      })
    }
  }
  // What was paid in from there on is not known, so the points after it are
  // not measured to. With nothing known past the first point, all of them are.
  const stop = unknownFrom
  const known =
    stop === undefined ? points.length : points.filter((point) => point.date <= stop).length
  return { flows, recurringRecorded, knownTo: known > 1 ? known - 1 : points.length - 1 }
}

const paidInOf = (flows: Flow[]) => flows.reduce((sum, flow) => sum.plus(flow.amount), DECIMAL_0)

/**
 * The cost basis at each of `points`, by average cost: the first recorded
 * balance is its own cost, money paid in adds its amount, and a withdrawal
 * takes the share of the basis it takes of the balance. The balance on the
 * day of a withdrawal is the one the period's own return puts there; a
 * withdrawal of all of it or more leaves no basis.
 */
function costBasisAt(points: Point[], flows: TimedFlow[]): Decimal[] {
  const first = points[0]
  let basis = first.balance
  const bases = [basis]
  for (let index = 1; index < points.length; index++) {
    const start = points[index - 1]
    const startHalfDay = 2 * daysBetween(first.date, start.date)
    const days = daysBetween(start.date, points[index].date)
    // Oldest first; money that arrives on the day of a withdrawal is there to be withdrawn.
    const own = flows
      .filter((flow) => flow.period === index)
      .map((flow) => ({ halfDay: flow.halfDay - startHalfDay, amount: flow.amount }))
      .sort((a, b) => a.halfDay - b.halfDay || b.amount.comparedTo(a.amount))
    const growth =
      (days > 0 ? solveGrowth(start.balance, points[index].balance, own, days) : undefined) ??
      DECIMAL_1
    let balance = start.balance
    let reached = 0
    for (const flow of own) {
      if (days > 0 && flow.halfDay !== reached)
        balance = balance.mul(growth.pow(new Decimal(flow.halfDay - reached).div(2 * days)))
      reached = flow.halfDay
      if (flow.amount.isNegative()) {
        const withdrawn = flow.amount.negated()
        const share = balance.greaterThan(withdrawn) ? withdrawn.div(balance) : DECIMAL_1
        basis = basis.mul(DECIMAL_1.minus(share))
      } else basis = basis.plus(flow.amount)
      balance = Decimal.max(balance.plus(flow.amount), DECIMAL_0)
    }
    bases.push(basis)
  }
  return bases
}

/**
 * What the investment did from `start` to `end`, with `flows` counted in
 * half-days from `start`. Undefined when `end` is not after `start`.
 */
function figures(start: Point, end: Point, flows: Flow[]): PeriodFigures | undefined {
  const days = daysBetween(start.date, end.date)
  if (days <= 0) return undefined
  const paidIn = paidInOf(flows).toDecimalPlaces(MONEY_DECIMALS)
  const annualized = days >= MIN_ANNUALIZED_DAYS
  const growth = solveGrowth(start.balance, end.balance, flows, days)
  const rate =
    growth === undefined
      ? undefined
      : (annualized ? growth.pow(new Decimal(DAYS_PER_YEAR).div(days)) : growth).minus(1)
  return {
    paidIn: paidIn.toNumber(),
    gain: end.balance.minus(start.balance).minus(paidIn).toDecimalPlaces(MONEY_DECIMALS).toNumber(),
    returnPercent: rate?.mul(100).toDecimalPlaces(PERCENT_DECIMALS).toNumber(),
    annualized,
  }
}

/**
 * How each investment has done between its recorded balances: those the
 * profile holds, then its past ones. One with a single date to go on is left
 * out: there is nothing to measure.
 */
export function investmentPerformance(profile: Profile): InvestmentPerformance[] {
  return subjectsOf(profile).flatMap((subject) => {
    const recorded = pointsOf(subject, profile)
    if (recorded.length < 2) return []
    const whole = flowsOf(subject.id, recorded, profile)
    const points = recorded.slice(0, whole.knownTo + 1)
    const { flows, recurringRecorded } =
      points.length === recorded.length ? whole : flowsOf(subject.id, points, profile)
    const first = points[0]
    const last = points[points.length - 1]
    const measured = figures(first, last, flows)
    if (measured === undefined) return []
    return [
      {
        id: subject.id,
        name: subject.name,
        from: first.date,
        to: last.date,
        recordedTo: recorded[recorded.length - 1].date,
        opening: first.balance.toNumber(),
        closing: last.balance.toNumber(),
        costBasis: (costBasisAt(points, flows).at(-1) ?? first.balance)
          .toDecimalPlaces(MONEY_DECIMALS)
          .toNumber(),
        ...measured,
        recurringRecorded,
        fromOpening: first.source === 'opening',
        closed: subject.closing !== undefined,
      },
    ]
  })
}

/**
 * The recorded balances of the investment `id`, held or past, oldest first:
 * its opening, the snapshots that record it, its past balances and its
 * closing, each with what it did since the one before. One past the last its
 * transfers are known to has no figures.
 */
export function recordedBalances(profile: Profile, id: string): RecordedBalance[] {
  const subject = subjectsOf(profile).find((candidate) => candidate.id === id)
  if (subject === undefined) return []
  const points = pointsOf(subject, profile)
  if (points.length === 0) return []
  const first = points[0]
  const { flows, knownTo } = flowsOf(id, points, profile)
  const bases = costBasisAt(points, flows)
  let invested = first.balance
  return points.map((point, index) => {
    const start = index === 0 ? undefined : points[index - 1]
    const startHalfDay = start === undefined ? 0 : 2 * daysBetween(first.date, start.date)
    const own = flows
      .filter((flow) => flow.period === index)
      .map((flow) => ({ halfDay: flow.halfDay - startHalfDay, amount: flow.amount }))
    invested = invested.plus(paidInOf(own))
    return {
      date: point.date,
      balance: point.balance.toNumber(),
      source: point.source,
      balanceId: point.balanceId,
      invested: invested.toDecimalPlaces(MONEY_DECIMALS).toNumber(),
      costBasis:
        index > knownTo ? undefined : bases[index].toDecimalPlaces(MONEY_DECIMALS).toNumber(),
      since: start === undefined || index > knownTo ? undefined : figures(start, point, own),
    }
  })
}
