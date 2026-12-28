import Decimal from 'decimal.js'

import {
  DECIMAL_0,
  DECIMAL_1,
  addDays,
  addMonths,
  daysBetween,
  wholeMonthsBetween,
} from '$lib/@snaha/kalkul-maths'
import {
  CASH_ENDPOINT,
  INSTALLMENT_PERIODS_PER_YEAR,
  annualizedAmount,
  effectiveInvestmentApy,
  financingToLiability,
  hasOpenTerm,
  installmentPeriodRate,
  partPeriodInterest,
  remainingInstallmentPeriods,
  transferLegs,
} from '$lib/plan-projection'
import type { Profile, ProfileLiability, RemainingTermUnit } from '$lib/schemas'
import { byId, latestSnapshot } from '$lib/snapshots'
import { toDateOnlyString } from '$lib/utils'

const DAYS_PER_YEAR = 365.25
/**
 * Projected balances are rounded to whole currency units. Compounding a
 * fraction of a year leaves a long tail of digits that is pure noise at money
 * scale, and it would otherwise be shown verbatim in the Quick update inputs —
 * even cents are noise there, since every figure is an estimate the user is
 * asked to confirm.
 */
const MONEY_DECIMALS = 0

/**
 * One recurring transfer as a pair of yearly rates: what leaves the source and
 * what reaches the destination once the fees have been taken.
 */
interface TransferLeg {
  from: string
  to: string
  out: Decimal
  in: Decimal
}

/** What is moving on `asOf`: the cash flow, and the transfers running that day. */
interface AnnualFlows {
  /** Net yearly cash flow from incomes and expenses. */
  cash: Decimal
  transfers: TransferLeg[]
}

/**
 * Net yearly cash flow from the incomes and expenses the profile runs. Loan
 * installments are not in it: cash pays each on its day (`carryForward`).
 * Financial data carries no planned timing (docs/product/projections.md), so
 * every flow on it is running today.
 */
function netAnnualCashFlow(profile: Profile): Decimal {
  const income = (profile.incomes ?? []).reduce<Decimal>(
    (sum, i) =>
      sum.plus(annualizedAmount(new Decimal(i.amount), i.frequency ?? 'monthly', i.repeat_every)),
    DECIMAL_0,
  )
  const expenses = (profile.expenses ?? []).reduce<Decimal>(
    (sum, e) =>
      sum.plus(annualizedAmount(new Decimal(e.amount), e.frequency ?? 'monthly', e.repeat_every)),
    DECIMAL_0,
  )
  return income.minus(expenses)
}

/**
 * The yearly rate at which every balance is moving: the cash flow above, plus
 * the recurring transfers.
 *
 * A regular contribution is the whole reason investments grow faster than
 * their APY, so leaving transfers out would put the drift straight into the
 * Quick update inputs — cash too high by every contribution made since the
 * snapshot, the destination too low by the same — and the user would confirm
 * that split as their own word on the balances.
 *
 * The source loses the full amount and the destination receives what is left
 * after the exit fee on the way out and the entry fee on the way in,
 * charged with `plan-projection`'s own helpers. A percentage fee then agrees
 * with the projection; a fixed one does not, as it is charged once a year
 * here and in every month the transfer runs there
 * (docs/product/projections.md, open questions). Transfers
 * only ever run between cash and investments, which is what the editor
 * offers, so anything pointing elsewhere — including at an asset the profile
 * no longer holds — is skipped rather than half-applied. So is one whose
 * investment is not held on the date: the projection refuses to move money
 * into a position the user has not bought yet, or out of one already sold,
 * and the carry-forward has to agree with it or Quick update would offer the
 * user a split the projection never makes.
 *
 * Two kinds are deliberately left out, both because they are events rather
 * than rates and this accrual only knows rates:
 *
 * - **One-time transfers**, which fire in a single month of the plan's
 *   timeline.
 * - **"Transfer all" sweeps**, whose amount is whatever the source holds at
 *   the moment they execute.
 *
 * Growth within the window is ignored for the same reason it is on incomes and
 * expenses: the amount running today is the rate for the whole of it.
 */
function annualFlows(profile: Profile): AnnualFlows {
  const flows: AnnualFlows = { cash: netAnnualCashFlow(profile), transfers: [] }

  const investmentsById = new Map((profile.investments ?? []).map((i) => [i.id, i]))
  const hasEndpoint = (id: string): boolean => id === CASH_ENDPOINT || investmentsById.has(id)

  for (const transfer of profile.transfers ?? []) {
    if (transfer.schedule !== 'recurring' || transfer.transfer_all) continue
    if (!hasEndpoint(transfer.from_asset_id) || !hasEndpoint(transfer.to_asset_id)) continue

    const amount = annualizedAmount(
      new Decimal(transfer.amount),
      transfer.frequency ?? 'monthly',
      transfer.repeat_every,
    )
    if (amount.isZero()) continue
    // No tax: the window is the time since the balances were recorded, and
    // the gain is counted from a plan's cost basis.
    const legs = transferLegs(
      transfer,
      amount,
      investmentsById.get(transfer.from_asset_id),
      investmentsById.get(transfer.to_asset_id),
      DECIMAL_0,
    )
    if (legs === undefined) continue
    flows.transfers.push({
      from: transfer.from_asset_id,
      to: transfer.to_asset_id,
      out: legs.withdrawn,
      in: legs.deposited,
    })
  }

  return flows
}

/**
 * The balances once the transfers have run over the window, each source paying
 * out no more than it can fund.
 *
 * A source that cannot cover everything promised out of it — cash outrun by a
 * contribution between jobs, a fund swept for more than it holds — pays out
 * what it has, and every transfer out of it is scaled down by the same factor
 * on both legs. Flooring the source alone while the destination is paid in
 * full would invent the shortfall out of nothing, and unlike a cash shortfall
 * from expenses that would not cancel in net worth: it would show up on the
 * History chart. The projection refuses such a transfer outright and flags it
 * (`insufficientFundTransferIds`); over a window measured in fractions of a
 * year, paying what was fundable is the closer estimate.
 *
 * What a source can fund is its own balance after its own movement plus what
 * the other transfers actually deliver to it — after their own scaling, not at
 * face value. A position wound down through cash into another one is one chain
 * of that kind, and counting the first leg's promise rather than its payment
 * would let cash pass on money that never arrived.
 *
 * Solved by raising the factors from zero rather than lowering them from one.
 * Each round pays every source only what the previous round's factors actually
 * delivered, so no round can promise more than the one before it funded — the
 * result is safe to use at every step, and one round per source is enough to
 * carry a payment along the longest chain that has an end. Transfers that
 * circle back on each other have no such length; they settle low rather than
 * high, which under-pays a little and invents nothing.
 */
function settleTransfers(
  before: Map<string, Decimal>,
  transfers: TransferLeg[],
  yearFraction: Decimal,
): Map<string, Decimal> {
  const over = (rate: Decimal) => rate.mul(yearFraction)
  const add = (map: Map<string, Decimal>, id: string, amount: Decimal) =>
    map.set(id, (map.get(id) ?? DECIMAL_0).plus(amount))

  const promisedOut = new Map<string, Decimal>()
  for (const leg of transfers) add(promisedOut, leg.from, over(leg.out))

  // Nothing delivered yet, so the first round funds each source out of its own
  // balance alone; every round after it adds what the last one paid in.
  let factor = new Map<string, Decimal>([...promisedOut.keys()].map((id) => [id, DECIMAL_0]))
  for (let round = 0; round < promisedOut.size; round++) {
    const paidIn = new Map<string, Decimal>()
    for (const leg of transfers) {
      add(paidIn, leg.to, over(leg.in).mul(factor.get(leg.from) ?? DECIMAL_1))
    }

    const next = new Map<string, Decimal>()
    for (const [id, promised] of promisedOut) {
      const fundable = Decimal.max(
        (before.get(id) ?? DECIMAL_0).plus(paidIn.get(id) ?? DECIMAL_0),
        DECIMAL_0,
      )
      next.set(id, promised.greaterThan(fundable) ? fundable.div(promised) : DECIMAL_1)
    }

    const settled = [...next].every(([id, value]) => value.equals(factor.get(id) ?? DECIMAL_0))
    factor = next
    if (settled) break
  }

  const after = new Map(before)
  for (const leg of transfers) {
    const scale = factor.get(leg.from) ?? DECIMAL_1
    add(after, leg.from, over(leg.out).mul(scale).negated())
    add(after, leg.to, over(leg.in).mul(scale))
  }
  return after
}

/**
 * A partly elapsed term is written back to two decimals — the coarsest figure
 * that still round-trips, and the one that reads as a number rather than as
 * machine output in the financial-data form the user edits it in.
 *
 * `remainingInstallmentPeriods` rounds the term to a whole installment count,
 * so writing it back only has to land within half a period of the exact value.
 * Half a period is 1/104 of a year on the tightest supported combination
 * (weekly installments on a term stated in years); two decimals are never more
 * than 1/200 of a year out, so the count comes back unchanged.
 */
const TERM_DECIMALS = 2

/**
 * A period count back in the unit the loan states its term in. Writing years
 * into a term the user entered in months would leave `remaining_term_unit`
 * reinterpreting the number — 31 months read back as 2.5833 months — and
 * collapse the payoff date on every carried-forward update.
 */
function periodsToTerm(
  periods: number,
  periodsPerYear: number,
  unit: RemainingTermUnit | undefined,
): number {
  const years = new Decimal(periods).div(periodsPerYear)
  return (unit === 'months' ? years.mul(12) : years).toDecimalPlaces(TERM_DECIMALS).toNumber()
}

const MONTHS_PER_INSTALLMENT = { monthly: 1, yearly: 12 } as const

/**
 * The first of the Loan start month in every year after it that falls after
 * `from`, up to and including `to`: the yearly installments of a loan that says
 * when it was taken out (docs/product/projections.md).
 */
function anniversariesIn(
  takenOutYear: number,
  takenOutMonth: number,
  from: string,
  to: string,
): number {
  const month = String(takenOutMonth).padStart(2, '0')
  const firstYear = Math.max(takenOutYear + 1, Number(from.slice(0, 4)))
  const lastYear = Number(to.slice(0, 4))
  let count = 0
  for (let year = firstYear; year <= lastYear; year++) {
    const due = `${year}-${month}-01`
    if (due > from && due <= to) count += 1
  }
  return count
}

/**
 * How many installments of the loan fall due after `from`, up to and including
 * `to`: on the anniversary for a yearly loan with a Loan start, else counted
 * from `from`.
 */
function installmentsDue(liability: ProfileLiability, from: string, to: string): number {
  const {
    installment_frequency: frequency,
    taken_out_year: takenOutYear,
    taken_out_month: takenOutMonth,
  } = liability
  if (frequency === 'yearly' && takenOutYear !== undefined && takenOutMonth !== undefined)
    return anniversariesIn(takenOutYear, takenOutMonth, from, to)
  const due =
    frequency === 'weekly'
      ? daysBetween(from, to) / 7
      : wholeMonthsBetween(from, to) / MONTHS_PER_INSTALLMENT[frequency]
  return Math.max(Math.floor(due), 0)
}

const MONTHS_PER_YEAR = 12

/**
 * The installments the loan's term holds. A yearly loan whose term is not a
 * whole number of years has a part one at the end: 1.5 for 18 months. A
 * monthly or weekly loan with any term left has at least one, a yearly one at
 * least a month. A loan without a term is paid until nothing is owed.
 */
function termPeriods(liability: ProfileLiability): number {
  if (hasOpenTerm(liability)) return Infinity
  const term = liability.remaining_term
  if (liability.installment_frequency !== 'yearly')
    return Math.max(remainingInstallmentPeriods(liability), 1)
  const months = liability.remaining_term_unit === 'months' ? term : term * MONTHS_PER_YEAR
  return Math.max(Math.round(months), 1) / MONTHS_PER_YEAR
}

/**
 * The day a yearly loan's term counts from, for a balance of `from`: the last
 * anniversary of its Loan start, or `from` itself without one.
 */
function yearlyTermFrom(liability: ProfileLiability, from: string): string {
  const { taken_out_year: year, taken_out_month: month } = liability
  if (year === undefined || month === undefined) return from
  const day = `-${String(month).padStart(2, '0')}-01`
  if (`${year}${day}` >= from) return `${year}${day}`
  const anniversary = `${from.slice(0, 4)}${day}`
  return anniversary <= from ? anniversary : addMonths(anniversary, -MONTHS_PER_YEAR)
}

/** Where a loan stands after part of its schedule has been paid. */
interface AmortizedLoan {
  outstanding_balance: number
  remaining_term: number
}

/** A loan carried forward, and what its schedule took out of cash to get there. */
interface LoanCarry {
  loan: AmortizedLoan
  /** Interest and the last payment included. */
  paid: Decimal
}

/**
 * A liability after the installments due after `from`, up to and including
 * `to`, amortized on the same terms `simulateLiability` uses in the projection:
 * each adds the period's interest and takes one installment off, floored at
 * zero, with the loan's final scheduled installment settling whatever is left
 * (the same balloon the projection pays, so a loan that under-amortizes on
 * paper still ends with its term instead of carrying a residual balance
 * forever).
 *
 * The elapsed installments come off `remaining_term` as well. Carrying the
 * balance forward without the term would restart the loan's clock on every
 * confirmed update and walk the payoff date into the future.
 *
 * Only whole periods count — a part-paid month leaves the balance where the
 * last installment put it, and cash is charged exactly what was paid. The part
 * year a yearly loan's term can end with is settled on the day it ends, with
 * the interest of that part.
 *
 * The loan is paid on its schedule whether or not cash could cover it; cash
 * running short is reported apart (`cashRunsShort`).
 */
function amortizeLoan(liability: ProfileLiability, from: string, to: string): LoanCarry {
  const periodRate = installmentPeriodRate(liability)
  const installment = new Decimal(liability.installment_amount)
  const total = termPeriods(liability)
  const whole = Math.floor(total)
  // Never pay past the end of the loan's own term.
  const count = Math.min(installmentsDue(liability, from, to), whole)

  let balance = new Decimal(liability.outstanding_balance)
  let paid = DECIMAL_0
  for (let period = 1; period <= count && balance.greaterThan(0); period++) {
    const grossDue = balance.plus(balance.mul(periodRate))
    const payment = period === total ? grossDue : Decimal.min(installment, grossDue)
    balance = Decimal.max(grossDue.minus(payment), DECIMAL_0)
    paid = paid.plus(payment)
  }

  const part = Number.isFinite(total) ? total - whole : 0
  if (part > 0 && balance.greaterThan(0)) {
    const termEnd = addMonths(yearlyTermFrom(liability, from), Math.round(total * MONTHS_PER_YEAR))
    // A term that ran out before the record is settled the day after it.
    if ((termEnd > from ? termEnd : addDays(from, 1)) <= to) {
      paid = paid.plus(balance).plus(partPeriodInterest(balance, periodRate, part, liability))
      balance = DECIMAL_0
    }
  }
  // Paid off early: the schedule is over, whatever the term said.
  const periodsRemaining = balance.greaterThan(0) ? total - count : 0

  return {
    loan: {
      outstanding_balance: Decimal.max(balance, DECIMAL_0)
        .toDecimalPlaces(MONEY_DECIMALS)
        .toNumber(),
      // Kept as it is while nothing has fallen due, and when there is none.
      remaining_term:
        hasOpenTerm(liability) || (count === 0 && balance.greaterThan(0))
          ? liability.remaining_term
          : periodsToTerm(
              periodsRemaining,
              INSTALLMENT_PERIODS_PER_YEAR[liability.installment_frequency],
              liability.remaining_term_unit,
            ),
    },
    paid,
  }
}

/**
 * Balances as they stand *today*, projected forward from the most recent
 * snapshot. The stored profile holds the values the user last confirmed; this
 * grows investments at their effective APY, accrues cash at the net of income
 * and expenses over the elapsed time, moves the recurring transfers running in
 * it between cash and the investments, and pays down loan balances by the
 * installments that fell due — taking those installments out of cash, and off
 * each loan's remaining term as well, so its payoff date stays where it was.
 *
 * Tangible asset *values* are returned untouched: they only change through an
 * explicit edit in financial data, and Quick update does not ask about them.
 * The debt secured against a financed asset is amortized like any other loan —
 * leaving it at the snapshot value while cash pays the installments would bias
 * net worth down by every principal payment made since.
 *
 * Returns the profile unchanged when nothing has elapsed — no snapshots yet, or
 * the latest one is dated today (or, defensively, in the future).
 */
export function getCurrentProfile(profile: Profile, today: Date): Profile {
  return carryForward(profile, toDateOnlyString(today)).profile
}

/**
 * The balances a projection starting on `start` opens with: carried forward as
 * `getCurrentProfile` does, but with an installment due on `start` itself not
 * paid yet, since the projection pays it in its first month.
 */
export function getOpeningProfile(profile: Profile, start: Date): Profile {
  const startDate = toDateOnlyString(start)
  if (latestSnapshot(profile.snapshots)?.date === startDate)
    return withInstallmentsPutBack(profile, startDate)
  return carryForward(profile, startDate, addDays(startDate, -1)).profile
}

/** Whether a projection pays the loan in its first month: a yearly one only with a Loan start. */
function paidInFirstMonth(loan: ProfileLiability): boolean {
  return loan.installment_frequency !== 'yearly' || loan.taken_out_year !== undefined
}

/**
 * A profile recorded on `date` with the installments due that day put back, on
 * the loans and in cash. The record does not say which were paid, so the record
 * before it does: a loan that stands where its schedule brought it from there
 * paid what was due, and one with a balance or term entered since stays as it is.
 */
function withInstallmentsPutBack(profile: Profile, date: string): Profile {
  const before = latestSnapshot(profile.snapshots?.filter((s) => s.date < date))
  if (!before) return profile

  let putBack = DECIMAL_0
  const unpaidLoan = (
    loan: ProfileLiability | undefined,
    recorded: Partial<AmortizedLoan> | undefined,
  ): AmortizedLoan | undefined => {
    if (!loan || !paidInFirstMonth(loan)) return undefined
    if (recorded?.outstanding_balance === undefined || recorded.remaining_term === undefined)
      return undefined
    const { outstanding_balance, remaining_term } = recorded
    const then = { ...loan, outstanding_balance, remaining_term }
    const paid = amortizeLoan(then, before.date, date)
    if (
      paid.loan.outstanding_balance !== loan.outstanding_balance ||
      paid.loan.remaining_term !== loan.remaining_term
    )
      return undefined
    const unpaid = amortizeLoan(then, before.date, addDays(date, -1))
    if (paid.paid.equals(unpaid.paid)) return undefined
    putBack = putBack.plus(paid.paid).minus(unpaid.paid)
    return unpaid.loan
  }

  const debts = byId(before.liabilities)
  const assetDebts = byId(before.tangible_assets)
  const liabilities = profile.liabilities?.map((liability) => ({
    ...liability,
    ...unpaidLoan(liability, debts.get(liability.id)),
  }))
  const tangibleAssets = profile.tangible_assets?.map((asset) => ({
    ...asset,
    ...unpaidLoan(financingToLiability(asset), assetDebts.get(asset.id)),
  }))
  if (putBack.isZero()) return profile
  return {
    ...profile,
    cash_amount: putBack
      .toDecimalPlaces(MONEY_DECIMALS)
      .plus(profile.cash_amount ?? 0)
      .toNumber(),
    liabilities,
    tangible_assets: tangibleAssets,
  }
}

/**
 * Whether cash could not cover what was paid out of it since the last record:
 * the flows running on it take it below zero by today. The dashboard then
 * shows "Missing funds" in place of the cash figure, as a projection stops at
 * what cash cannot pay (docs/product/projections.md); every figure worked out
 * from `getCurrentProfile` counts cash as 0.
 */
export function cashRunsShort(profile: Profile, today: Date): boolean {
  return carryForward(profile, toDateOnlyString(today)).cashShort
}

/**
 * The profile carried forward to `asOf`, with the loan installments due up to
 * and including `loansPaidTo` (`asOf` for a loan a projection does not pay in
 * its first month), and whether cash ran short on the way.
 */
function carryForward(
  profile: Profile,
  asOf: string,
  loansPaidTo = asOf,
): { profile: Profile; cashShort: boolean } {
  const snapshot = latestSnapshot(profile.snapshots)
  if (!snapshot) return { profile, cashShort: false }

  if (snapshot.date >= asOf) return { profile, cashShort: false }

  const yearFraction = new Decimal(daysBetween(snapshot.date, asOf)).div(DAYS_PER_YEAR)

  // Every flow runs for the whole elapsed window at today's rates.
  const flows = annualFlows(profile)

  let installments = DECIMAL_0
  const carryLoan = (loan: ProfileLiability): AmortizedLoan => {
    const carry = amortizeLoan(loan, snapshot.date, paidInFirstMonth(loan) ? loansPaidTo : asOf)
    installments = installments.plus(carry.paid)
    return carry.loan
  }
  const liabilities = profile.liabilities?.map((liability) => ({
    ...liability,
    ...carryLoan(liability),
  }))
  const tangibleAssets = profile.tangible_assets?.map((asset) => {
    // Undefined for a fully owned asset, or one whose financing terms are
    // incomplete — nothing to amortize either way.
    const financing = financingToLiability(asset)
    return financing ? { ...asset, ...carryLoan(financing) } : asset
  })

  // Every balance after its own movement and before the transfers: cash after
  // the flows running on it, each investment after its growth. Growth first,
  // then the transfers over it — the order the projection's year loop uses, so
  // a contribution does not compound in the same window it arrives in.
  const before = new Map<string, Decimal>([
    [
      CASH_ENDPOINT,
      new Decimal(profile.cash_amount ?? 0).plus(flows.cash.mul(yearFraction)).minus(installments),
    ],
    ...(profile.investments ?? []).map((investment): [string, Decimal] => [
      investment.id,
      new Decimal(investment.balance).mul(
        effectiveInvestmentApy(investment).div(100).plus(1).pow(yearFraction),
      ),
    ]),
  ])
  const after = settleTransfers(before, flows.transfers, yearFraction)
  // Cash outrun by expenses and installments stops at zero rather than going
  // into overdraft — the shortfall is not modelled as debt, and is reported as
  // `cashShort`.
  // Transfers never take a balance below zero on their own; see
  // `settleTransfers`.
  const balance = (id: string) =>
    Decimal.max(after.get(id) ?? DECIMAL_0, DECIMAL_0)
      .toDecimalPlaces(MONEY_DECIMALS)
      .toNumber()
  // Judged on the figure as shown: a fraction of a unit short is not short.
  const cashShort = (after.get(CASH_ENDPOINT) ?? DECIMAL_0)
    .toDecimalPlaces(MONEY_DECIMALS)
    .lessThan(0)

  const carried: Profile = {
    ...profile,
    cash_amount: balance(CASH_ENDPOINT),
    investments: profile.investments?.map((investment) => ({
      ...investment,
      balance: balance(investment.id),
    })),
    liabilities,
    tangible_assets: tangibleAssets,
  }
  return { profile: carried, cashShort }
}

/** One numeric field per item, by id, for comparing two versions of a list. */
function fieldIndex<T extends { id: string }>(
  items: T[] | undefined,
  pick: (item: T) => number | undefined,
): Map<string, number | undefined> {
  return new Map((items ?? []).map((item) => [item.id, pick(item)]))
}

/**
 * The balances an edit states outright, rather than handing back whole lists
 * rebuilt from the stored values.
 *
 * Quick update's Confirm is exactly that: every value in it is the user's word
 * on what the balance is today, including one they deliberately typed back to
 * the stored figure. Everywhere else nothing is explicit — the editors submit
 * the whole list, so "same as stored" is the only available reading of
 * "untouched".
 */
export interface ExplicitBalances {
  cash?: boolean
  investmentIds?: ReadonlySet<string>
}

/**
 * The value a balance has today, when the edit left it at the stored one and
 * did not state it outright. A balance the edit changed — or confirmed — is the
 * user's word on what it is now, and stands exactly as given.
 */
function carried(
  next: number | undefined,
  stored: number | undefined,
  current: number | undefined,
  explicit = false,
): number | undefined {
  if (explicit) return next
  return next === stored ? current : next
}

/**
 * `next` with every balance the edit left untouched replaced by the value it
 * has grown, accrued or amortized to today.
 *
 * Saving a balance re-dates the snapshot baseline, and the editors hand back
 * whole lists rebuilt from the *stored* values — so without this, changing one
 * investment would stamp every other balance's months-old figure as
 * confirmed-today and give back all the drift since. Matched by id: an item the
 * profile did not hold before has no history to carry forward.
 *
 * Loans carry their remaining term along with the balance, so the elapsed
 * installments do not get paid a second time later.
 *
 * Tangible asset values are left alone, as they are everywhere else — only the
 * debt secured against them moves on its own.
 */
export function withBalancesCarriedForward(
  stored: Profile,
  next: Profile,
  today: Date,
  explicit: ExplicitBalances = {},
): Profile {
  const current = getCurrentProfile(stored, today)
  // Nothing has elapsed since the last snapshot, so nothing to carry.
  if (current === stored) return next

  const investmentBalance = (i: { balance: number }) => i.balance
  const loanBalance = (l: { outstanding_balance?: number }) => l.outstanding_balance
  const loanTerm = (l: { remaining_term?: number }) => l.remaining_term
  const index = {
    storedInvestments: fieldIndex(stored.investments, investmentBalance),
    currentInvestments: fieldIndex(current.investments, investmentBalance),
    storedLiabilities: fieldIndex(stored.liabilities, loanBalance),
    currentLiabilities: fieldIndex(current.liabilities, loanBalance),
    storedLiabilityTerms: fieldIndex(stored.liabilities, loanTerm),
    currentLiabilityTerms: fieldIndex(current.liabilities, loanTerm),
    storedAssets: fieldIndex(stored.tangible_assets, loanBalance),
    currentAssets: fieldIndex(current.tangible_assets, loanBalance),
    storedAssetTerms: fieldIndex(stored.tangible_assets, loanTerm),
    currentAssetTerms: fieldIndex(current.tangible_assets, loanTerm),
  }

  return {
    ...next,
    cash_amount: carried(next.cash_amount, stored.cash_amount, current.cash_amount, explicit.cash),
    investments: next.investments?.map((investment) => ({
      ...investment,
      balance:
        carried(
          investment.balance,
          index.storedInvestments.get(investment.id),
          index.currentInvestments.get(investment.id),
          explicit.investmentIds?.has(investment.id),
        ) ?? investment.balance,
    })),
    // Loans are never confirmed in Quick update — they amortize on their own
    // terms, so they always arrive here carried forward by the fresh clock.
    liabilities: next.liabilities?.map((liability) => ({
      ...liability,
      outstanding_balance:
        carried(
          liability.outstanding_balance,
          index.storedLiabilities.get(liability.id),
          index.currentLiabilities.get(liability.id),
        ) ?? liability.outstanding_balance,
      remaining_term:
        carried(
          liability.remaining_term,
          index.storedLiabilityTerms.get(liability.id),
          index.currentLiabilityTerms.get(liability.id),
        ) ?? liability.remaining_term,
    })),
    tangible_assets: next.tangible_assets?.map((asset) => ({
      ...asset,
      outstanding_balance: carried(
        asset.outstanding_balance,
        index.storedAssets.get(asset.id),
        index.currentAssets.get(asset.id),
      ),
      remaining_term: carried(
        asset.remaining_term,
        index.storedAssetTerms.get(asset.id),
        index.currentAssetTerms.get(asset.id),
      ),
    })),
  }
}

/**
 * Change from `previous` to `current` as a percentage, or undefined when there
 * is no baseline to compare against.
 *
 * Measured against the *size* of the baseline, so the sign of the result is
 * the direction the figure moved rather than the direction it moved relative
 * to which side of zero it started on. Dividing by a signed baseline would
 * report a debt shrinking from −1,000 to −500 as −50% and colour a repayment
 * as a loss.
 */
export function percentChange(previous: number, current: number): number | undefined {
  if (previous === 0) return undefined
  return ((current - previous) / Math.abs(previous)) * 100
}
