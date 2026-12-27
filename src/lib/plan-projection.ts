import Decimal from 'decimal.js'

import { DECIMAL_0, DECIMAL_1 } from '$lib/@snaha/kalkul-maths'
// `runway.ts` imports this module's loan helpers in turn; both sides only call
// each other inside functions, so the cycle is safe.
import { type RunwayInputs, runwaySettingsOf, runwayYearsOf } from '$lib/runway'
import { DEFAULT_FI_WITHDRAWAL_RATE } from '$lib/schemas'
import type {
  CashFlowEnd,
  CashFlowSchedule,
  CashFlowStart,
  ChangeOverTime,
  CompoundingFrequency,
  Expense,
  Frequency,
  Income,
  InterestType,
  Portfolio,
  Profile,
  ProfileInvestment,
  ProfileLiability,
  ProfileTangibleAsset,
  RemainingTermUnit,
  Transfer,
} from '$lib/schemas'

// Common temporal shape shared by Income, Expense, and recurring Transfer.
/**
 * The start/end edges that window a cash flow, a held investment or an owned
 * asset. Split out from `CashFlowTemporal` because resolving *when* something
 * runs needs only these — a recurring transfer's edges are read this way
 * without inventing the growth fields it has no use for.
 */
export interface TimingWindow {
  start: CashFlowStart
  start_year?: number
  start_month?: number
  start_age?: number
  end: CashFlowEnd
  end_year?: number
  end_month?: number
  end_age?: number
}

interface CashFlowTemporal extends TimingWindow {
  // Independent toggle that compounds with change_over_time. Legacy data may
  // instead use change_over_time === 'match_inflation' to mean the same thing.
  inflation_adjusted?: boolean
  change_over_time: ChangeOverTime
  change_percentage?: number
}

/**
 * The transfer endpoint standing for the profile's cash, as the editor writes
 * it. Owned here because the projection is what gives it meaning; the
 * carry-forward in `current-values.ts` reads the same transfers.
 */
export const CASH_ENDPOINT = 'cash'

export interface YearlyProjectionItem {
  id: string
  name: string
  value: number
  // Set on a liabilities row that is the loan behind a financed tangible
  // asset: the asset it belongs to. The row is named after the asset.
  assetId?: string
}

export interface YearlyProjection {
  year: number
  cash: number
  investments: number
  tangibleAssets: number
  liabilities: number
  netWorth: number
  investmentsByItem: YearlyProjectionItem[]
  /** What was paid into each investment and is still in it (#495), in today's money. */
  costBasisByItem: YearlyProjectionItem[]
  tangibleAssetsByItem: YearlyProjectionItem[]
  liabilitiesByItem: YearlyProjectionItem[]
  totalIncome: number
  // Expenses plus property tax. Loan installments are apart, in
  // `totalInstallments`.
  totalExpenses: number
  // What the year's cash flow is made of, in the same real terms as the
  // totals. Only what is active in the year is listed: the incomes and
  // expenses that fire, the property tax of each taxed asset held, and the
  // installments paid on each loan (named like `liabilitiesByItem`).
  incomesByItem: YearlyProjectionItem[]
  expensesByItem: YearlyProjectionItem[]
  propertyTaxByItem: YearlyProjectionItem[]
  installmentsByItem: YearlyProjectionItem[]
  totalInstallments: number
  // What each investment loses to fees in the year: the TER taken off its
  // growth, plus the entry fee on what is paid in and the exit fee on what is
  // taken out, planned buys and sells included.
  investmentFeesByItem: YearlyProjectionItem[]
  // The tax each of the plan's own transfers deducts in the year.
  transferTaxByItem: YearlyProjectionItem[]
  // The year's cash flow: income less expenses, property tax, installments,
  // investment fees and transfer tax (docs/product/projections.md). Transfers
  // stay out of it.
  cashFlow: number
  // The plan's own transfers active in the year, each with the amount that
  // left its source: 0 when the transfer was skipped for lack of funds. The
  // planned buy and sell of an asset are not transfers the user entered and
  // stay out.
  transfersByItem: YearlyProjectionItem[]
  // Investable net worth: cash plus investments minus the loans not secured
  // by an asset (docs/product/net-worth.md). It is what `fiPercent` is
  // measured on.
  investableNetWorth: number
  // Progress toward financial independence as the year closes: investable net
  // worth as a percent of the FI number, the yearly outflow level × 100 / the
  // profile's withdrawal rate, 25× at the default 4%. The outflow level is the
  // recurring expenses running when the year closes, property tax and the
  // installments of loans secured by an asset, as on the dashboard
  // (docs/product/financial-independence.md). Undefined without outflows.
  fiPercent?: number
  // How long the year's closing balances last: the dashboard's drawdown
  // (docs/product/runway.md) on the profile's runway settings. `Infinity` when
  // the money never runs out, undefined when there is nothing to pay.
  // Computed when first read.
  readonly runwayYears?: number
  // IDs of transfers that were skipped this year because the source did not
  // hold enough balance to cover the move. Used by the sidebar to surface
  // unmet cash flows. Empty in healthy years.
  insufficientFundTransferIds: string[]
  // IDs of investments or tangible assets whose planned purchase could not be
  // funded from cash this year. Kept apart from the transfer ids so the
  // sidebar can point at the asset row the user can actually act on.
  insufficientFundAssetIds: string[]
  // IDs of expenses that were active in a year where cash would have gone
  // negative (i.e. income did not cover expenses + liability payments). We
  // attribute the shortfall to all expenses active that year rather than
  // trying to pick one — order would be arbitrary.
  insufficientFundExpenseIds: string[]
}

// Annualized cash flows: a year is 365.25/7 ≈ 52.1775 weeks.
const FLOW_PERIODS_PER_YEAR: Record<Frequency, number> = {
  weekly: 365.25 / 7,
  monthly: 12,
  yearly: 1,
}

// Liability amortization needs an integer count of installments per year.
export const INSTALLMENT_PERIODS_PER_YEAR: Record<Frequency, number> = {
  weekly: 52,
  monthly: 12,
  yearly: 1,
}

// Floor for the effective investment APY: −100% is a total loss.
const DECIMAL_MINUS_100 = new Decimal(-100)

function resolveStartYear(
  cashFlow: CashFlowTemporal,
  planStartYear: number,
  birth: Birth | undefined,
): number {
  if (cashFlow.start === 'immediately') return planStartYear
  if (cashFlow.start === 'at_specific_date') return cashFlow.start_year ?? planStartYear
  if (cashFlow.start === 'when_age_is' && birth !== undefined && cashFlow.start_age !== undefined)
    return birth.year + cashFlow.start_age
  return planStartYear
}

function resolveEndYear(cashFlow: CashFlowTemporal, birth: Birth | undefined): number {
  if (cashFlow.end === 'never') return Number.POSITIVE_INFINITY
  if (cashFlow.end === 'at_specific_date') return cashFlow.end_year ?? Number.POSITIVE_INFINITY
  if (cashFlow.end === 'when_age_is' && birth !== undefined && cashFlow.end_age !== undefined)
    return birth.year + cashFlow.end_age
  return Number.POSITIVE_INFINITY
}

/** The month a standalone liability is settled early, or undefined when it runs its term. */
function liabilityPayOffAt(liability: ProfileLiability): number | undefined {
  if (liability.pay_off !== 'at_specific_date' || liability.pay_off_year === undefined) {
    return undefined
  }
  return monthIndex(liability.pay_off_year, liability.pay_off_month ?? 12)
}

/**
 * A per-period amount as a yearly one. A flow that repeats every `every`
 * periods ("every 3 months") is paid that many times less often. Exported so the dashboard totals in
 * `financial-totals.ts` annualize exactly like the projection does instead of
 * keeping their own copy of the periods-per-year table.
 */
export function annualizedAmount(amount: Decimal, frequency: Frequency, every = 1): Decimal {
  return amount.mul(FLOW_PERIODS_PER_YEAR[frequency]).div(every)
}

function activeMonthFraction(
  cashFlow: CashFlowTemporal,
  year: number,
  startYear: number,
  endYear: number,
  birth: Birth | undefined,
  planStart: PlanStart,
): Decimal {
  const [from, to] = activeMonthRange(cashFlow, year, startYear, endYear, birth, planStart)
  return new Decimal(Math.max(0, to - from + 1)).div(12)
}

/**
 * The first and last month (1..12) a recurring flow runs in `year`; empty when
 * last < first. Nothing runs before the plan's start month.
 */
function activeMonthRange(
  cashFlow: CashFlowTemporal,
  year: number,
  startYear: number,
  endYear: number,
  birth: Birth | undefined,
  planStart: PlanStart,
): [number, number] {
  let startMonth = 1
  let endMonth = 12
  // An age is reached in the birthday month: a start at an age runs from it,
  // an end at an age stops before it (docs/product/projections.md).
  if (birth !== undefined) {
    if (year === startYear && cashFlow.start === 'when_age_is') startMonth = birth.month
    if (year === endYear && cashFlow.end === 'when_age_is') endMonth = birth.month - 1
  }
  if (
    year === startYear &&
    cashFlow.start === 'at_specific_date' &&
    cashFlow.start_month !== undefined
  ) {
    startMonth = cashFlow.start_month
  }
  if (year === endYear && cashFlow.end === 'at_specific_date' && cashFlow.end_month !== undefined) {
    endMonth = cashFlow.end_month
  }
  const months = endMonth - startMonth + 1
  // Schema validation rejects a same-year start month after the end month and
  // stored data is repaired at load, but not every write path validates (e.g.
  // portfolio transfer updates). Treat such a flow as inactive and warn
  // instead of throwing so the projection keeps rendering.
  if (months <= 0 && cashFlow.start === 'at_specific_date' && cashFlow.end === 'at_specific_date') {
    console.warn(
      `Cash flow start month (${startMonth}) is after end month (${endMonth}) in ${year}; treating it as inactive`,
    )
  }
  // After the check above: a flow that ended before the plan starts is valid
  // data, not a start after its end.
  if (year === planStart.year) startMonth = Math.max(startMonth, planStart.month)
  return [startMonth, endMonth]
}

/**
 * The plan's start month, where its first year begins and its today's money
 * is anchored, with the inflation that counts months from it.
 */
interface PlanStart {
  year: number
  month: number
  // (1 + rate)^(1/12), and its powers by month as they are asked for: a
  // fractional Decimal pow is ~100× an integer one and runs per flow-month.
  monthly: Decimal
  byMonths: Map<number, Decimal>
}

function planStartOf(plan: Pick<Portfolio, 'start_date' | 'inflation_rate'>): PlanStart {
  return {
    year: yearOf(plan.start_date),
    month: Number(plan.start_date.slice(5, 7)),
    monthly: DECIMAL_1.plus(plan.inflation_rate).pow(new Decimal(1).div(12)),
    byMonths: new Map(),
  }
}

/**
 * How much prices have risen by month `month` (1..12) of `year` since the
 * plan's start month: (1 + rate)^(months / 12). 1 at or before the start.
 */
function inflationFactor(planStart: PlanStart, year: number, month: number): Decimal {
  const months = (year - planStart.year) * 12 + month - planStart.month
  if (months <= 0) return DECIMAL_1
  let factor = planStart.byMonths.get(months)
  if (factor === undefined) {
    factor = planStart.monthly.pow(months)
    planStart.byMonths.set(months, factor)
  }
  return factor
}

/** A flow's amount in a year, as paid and in the plan's start-month money. */
interface FlowAmount {
  nominal: Decimal
  real: Decimal
}

const NO_AMOUNT: FlowAmount = { nominal: DECIMAL_0, real: DECIMAL_0 }

/**
 * `perMonth` paid in each month from `from` to `to` of `year`. An amount that
 * follows inflation is in today's money and grows with each month's prices;
 * any other is paid as entered and is worth less each month in today's money.
 */
function monthlyAmounts(
  perMonth: Decimal,
  inflationAdjusted: boolean,
  planStart: PlanStart,
  year: number,
  from: number,
  to: number,
): FlowAmount {
  let nominal = DECIMAL_0
  let real = DECIMAL_0
  for (let month = from; month <= to; month++) {
    const factor = inflationFactor(planStart, year, month)
    nominal = nominal.plus(inflationAdjusted ? perMonth.mul(factor) : perMonth)
    real = real.plus(inflationAdjusted ? perMonth : perMonth.div(factor))
  }
  return { nominal, real }
}

/**
 * Whether a cash flow's amount follows inflation: the explicit toggle is on
 * or (legacy) the dropdown still says 'match_inflation'.
 */
export function followsInflation(
  cashFlow: Partial<Pick<CashFlowTemporal, 'inflation_adjusted' | 'change_over_time'>>,
): boolean {
  return cashFlow.inflation_adjusted === true || cashFlow.change_over_time === 'match_inflation'
}

/**
 * Real-terms change of a recurring amount since the flow's own start year: a
 * salary can both follow inflation and get a 2% raise each year.
 */
function changeFactor(cashFlow: CashFlowTemporal, yearsSinceStart: number): Decimal {
  if (yearsSinceStart <= 0) return DECIMAL_1
  if (cashFlow.change_over_time === 'increase_yearly') {
    return DECIMAL_1.plus(new Decimal(cashFlow.change_percentage ?? 0).div(100)).pow(
      yearsSinceStart,
    )
  }
  if (cashFlow.change_over_time === 'decrease_yearly') {
    // Clamp to ≤100 % so a decrease can't take the factor negative
    // (which would oscillate sign across integer year exponents).
    const pct = Decimal.min(new Decimal(cashFlow.change_percentage ?? 0), 100)
    return DECIMAL_1.minus(pct.div(100)).pow(yearsSinceStart)
  }
  return DECIMAL_1
}

interface LiabilitySchedule {
  /** What is owed at the end of each year's December. */
  outstandingByYear: Map<number, Decimal>
  /** What is paid in each month, by `monthIndex`; absent when nothing. */
  paidByMonth: Map<number, Decimal>
  /** Scheduled installments left as each year closes. */
  periodsLeftByYear: Map<number, number>
  /**
   * The part of the settle month's payment that settled the rest of the loan,
   * on top of that month's installment: what a loan that repays it borrows.
   */
  settled: Decimal
}

// Number of times per year interest is added to the balance when the user
// has opted into a specific compounding cadence. 365 chosen for daily so we
// match the convention most banks quote (actual/365).
const COMPOUNDING_PERIODS_PER_YEAR: Record<'daily' | 'monthly' | 'yearly', number> = {
  daily: 365,
  monthly: 12,
  yearly: 1,
}

/**
 * Total number of installments covered by a `remaining_term` expressed in the
 * given unit. `remaining_term` was historically always in years (multiplied by
 * installments-per-year); `months` divides accordingly so an 18-month, monthly
 * loan pays off 18 times rather than 216.
 *
 * The result may be fractional (18 months of yearly installments is 1.5
 * periods); `simulateLiability` settles the part period in the month the term
 * ends.
 */
function remainingTermPeriods(
  remainingTerm: number,
  unit: string | undefined,
  periodsPerYear: number,
): number {
  if (unit === 'months') {
    const years = remainingTerm / 12
    return years * periodsPerYear
  }
  // Absent unit defaults to years (legacy behaviour).
  return remainingTerm * periodsPerYear
}

/**
 * Interest charged on one installment period. Two paths:
 *  - 'simple' (or missing interest_type but compounding_frequency unset →
 *    keep legacy behaviour): nominal rate divided across installments.
 *  - 'compound': convert the nominal annual rate to an effective annual
 *    rate using the chosen compounding frequency, then back out the
 *    equivalent per-installment rate. Defaults to compounding at the
 *    installment frequency so unconfigured liabilities behave identically
 *    to the pre-advanced-options engine.
 *
 * Exported so `current-values.ts` can amortize a stored balance forward to
 * today on exactly the terms the projection would use.
 */
export function installmentPeriodRate(liability: ProfileLiability): Decimal {
  return periodRate(
    liability.annual_rate,
    liability.installment_frequency,
    liability.interest_type,
    liability.compounding_frequency,
  )
}

/**
 * Interest charged on one installment period for a loan described by its raw
 * terms. The single home of the rate maths, shared by `installmentPeriodRate`
 * (a stored liability) and the dialog's installment/term derivation helpers.
 */
function periodRate(
  annualRatePct: number,
  frequency: Frequency,
  interestType: InterestType | undefined,
  compoundingFrequency: CompoundingFrequency | undefined,
): Decimal {
  const periodsPerYear = INSTALLMENT_PERIODS_PER_YEAR[frequency]
  const annualRate = new Decimal(annualRatePct).div(100)
  if (interestType === 'simple') return annualRate.div(periodsPerYear)
  const compoundingPeriodsPerYear =
    compoundingFrequency !== undefined
      ? COMPOUNDING_PERIODS_PER_YEAR[compoundingFrequency]
      : periodsPerYear
  // EAR = (1 + r/n)^n − 1; installment rate = (1 + EAR)^(1/p) − 1
  const periodicCompoundRate = annualRate.div(compoundingPeriodsPerYear)
  const ear = DECIMAL_1.plus(periodicCompoundRate).pow(compoundingPeriodsPerYear).minus(DECIMAL_1)
  return DECIMAL_1.plus(ear).pow(new Decimal(1).div(periodsPerYear)).minus(DECIMAL_1)
}

/** The raw terms a loan's installment/term derivation needs. */
export interface LoanTerms {
  outstanding_balance: number
  installment_frequency: Frequency
  annual_rate: number
  /** Term in years. */
  remaining_term: number
  interest_type?: InterestType
  compounding_frequency?: CompoundingFrequency
}

/**
 * The fully-amortizing installment for a loan: the payment that clears
 * `outstanding_balance` over `remaining_term` at its rate. Undefined when the
 * inputs can't describe a loan (no principal/term, or a payment that never
 * covers the interest). Used by the liability dialog to derive one side of the
 * Installment amount ⇄ Term pair from the other (issue #258).
 */
export function installmentAmountForLoan(loan: LoanTerms): number | undefined {
  const principal = new Decimal(loan.outstanding_balance)
  const periods = new Decimal(loan.remaining_term).mul(
    INSTALLMENT_PERIODS_PER_YEAR[loan.installment_frequency],
  )
  if (principal.lessThanOrEqualTo(0) || periods.lessThanOrEqualTo(0)) return undefined
  const rate = periodRate(
    loan.annual_rate,
    loan.installment_frequency,
    loan.interest_type,
    loan.compounding_frequency,
  )
  if (rate.isZero()) return principal.div(periods).toNumber()
  const discount = DECIMAL_1.minus(DECIMAL_1.plus(rate).pow(periods.neg()))
  if (discount.lessThanOrEqualTo(0)) return undefined
  return principal.mul(rate).div(discount).toNumber()
}

/**
 * The term (in years) a loan takes to clear `outstanding_balance` at the given
 * installment amount and rate. Inverse of `installmentAmountForLoan`; undefined
 * when the payment can't clear the loan (it never covers the period interest).
 */
export function termYearsForLoan(
  loan: LoanTerms & { installment_amount: number },
): number | undefined {
  const periodsPerYear = INSTALLMENT_PERIODS_PER_YEAR[loan.installment_frequency]
  const principal = new Decimal(loan.outstanding_balance)
  const payment = new Decimal(loan.installment_amount)
  if (principal.lessThanOrEqualTo(0) || payment.lessThanOrEqualTo(0)) return undefined
  const rate = periodRate(
    loan.annual_rate,
    loan.installment_frequency,
    loan.interest_type,
    loan.compounding_frequency,
  )
  let periods: Decimal
  if (rate.isZero()) {
    periods = principal.div(payment)
  } else {
    const interestOnly = principal.mul(rate)
    // A payment at or below the period interest never amortizes the loan.
    if (payment.lessThanOrEqualTo(interestOnly)) return undefined
    periods = payment.div(payment.minus(interestOnly)).ln().div(DECIMAL_1.plus(rate).ln())
  }
  if (periods.lessThanOrEqualTo(0) || !periods.isFinite()) return undefined
  return periods.div(periodsPerYear).toNumber()
}

/**
 * How many whole scheduled installments a loan has left, in the unit its term
 * is stated in. Rounded because carrying a loan forward writes the term back as
 * a fraction of a year (whole installments over the periods per year), and
 * binary floating point leaves that a hair either side of the whole period
 * count it stands for.
 *
 * Exported so `current-values.ts` counts the same periods the projection does.
 * `simulateLiability` keeps the unrounded count: a term of 18 months on a
 * yearly cadence is a genuine 1.5 periods there, settled in the month the term
 * ends.
 */
export function remainingInstallmentPeriods(liability: ProfileLiability): number {
  return Math.round(
    remainingTermPeriods(
      liability.remaining_term,
      liability.remaining_term_unit,
      INSTALLMENT_PERIODS_PER_YEAR[liability.installment_frequency],
    ),
  )
}

/**
 * Whether a loan has no scheduled end: it has no term. The dialogs store an
 * empty term as 0. Such a loan adds its interest and takes its installment off
 * each period for as long as anything is owed, so with no installment, or one
 * below the interest, it grows.
 *
 * Exported so `current-values.ts` carries such a loan forward the same way.
 */
export function hasOpenTerm(liability: Pick<ProfileLiability, 'remaining_term'>): boolean {
  return !(liability.remaining_term > 0)
}

/**
 * Interest a balance earns over `partPeriod` of an installment period (0 to 1)
 * at that period's rate: compounded on a compound loan, a share of it on a
 * simple one. With no interest type, a compounding frequency means compound.
 */
export function partPeriodInterest(
  balance: Decimal,
  periodRate: Decimal,
  partPeriod: number,
  liability: Pick<ProfileLiability, 'interest_type' | 'compounding_frequency'>,
): Decimal {
  if (!(partPeriod > 0)) return DECIMAL_0
  const interestType =
    liability.interest_type ??
    (liability.compounding_frequency === undefined ? 'simple' : 'compound')
  const rate =
    interestType === 'compound'
      ? DECIMAL_1.plus(periodRate).pow(partPeriod).minus(DECIMAL_1)
      : periodRate.mul(partPeriod)
  return balance.mul(rate)
}

/** How close to a whole number a period count is read as one. */
const WHOLE_PERIOD_TOLERANCE = 1e-9

function simulateLiability(
  liability: ProfileLiability,
  /** The month the loan is taken out, or the plan's start for debt already owed. */
  firstAt: number,
  /**
   * The month the rest is settled in one go: a planned pay-off, or the sale of
   * the asset it finances. Nothing is owed after it.
   */
  settleAt: number | undefined,
  /** The plan's first and last month. */
  fromAt: number,
  toAt: number,
  /** The month installments, part periods and the term count from (`countsFrom`). */
  countedFrom: number,
): LiabilitySchedule {
  const periodsPerYear = INSTALLMENT_PERIODS_PER_YEAR[liability.installment_frequency]
  const installmentPeriodInterestRate = installmentPeriodRate(liability)
  const installmentAmount = new Decimal(liability.installment_amount)

  let balance = new Decimal(liability.outstanding_balance)
  // A loan without a term has no scheduled end: it is paid until nothing is
  // owed, and with no installment either it only accrues its interest.
  let periodsRemaining = hasOpenTerm(liability)
    ? Infinity
    : remainingTermPeriods(liability.remaining_term, liability.remaining_term_unit, periodsPerYear)
  let periodsPaid = 0
  // The month the term ends in. A term that is not a whole number of periods
  // ends there, with the interest of its part period. One that ran out between
  // the last anniversary and the plan ends in the loan's first month.
  const termMonths = Math.ceil((periodsRemaining * 12) / periodsPerYear - WHOLE_PERIOD_TOLERANCE)
  const termEndAt = termMonths > 0 ? Math.max(countedFrom + termMonths, firstAt) : undefined

  const outstandingByYear = new Map<number, Decimal>()
  const paidByMonth = new Map<number, Decimal>()
  const periodsLeftByYear = new Map<number, number>()
  let settled = DECIMAL_0

  for (let at = fromAt; at <= toAt; at++) {
    const live = at >= firstAt && (settleAt === undefined || at <= settleAt)
    let paid = DECIMAL_0
    if (live) {
      // Installments fall on their cadence: monthly every month, weekly 52 a
      // year spread over the months, a yearly one every twelve months.
      const due = Math.floor(((at - countedFrom) * periodsPerYear) / 12)
      for (; periodsPaid < due; periodsPaid++) {
        if (periodsRemaining <= 0 || balance.lessThanOrEqualTo(0)) continue
        // A part period left is settled in the month the term ends.
        if (periodsRemaining < 1 - WHOLE_PERIOD_TOLERANCE) break
        const interest = balance.mul(installmentPeriodInterestRate)
        const grossDue = balance.plus(interest)
        // The final whole period pays whatever is owed.
        const isLastPeriod = periodsRemaining <= 1 + WHOLE_PERIOD_TOLERANCE
        const payment = isLastPeriod ? grossDue : Decimal.min(installmentAmount, grossDue)
        balance = Decimal.max(grossDue.minus(payment), DECIMAL_0)
        paid = paid.plus(payment)
        periodsRemaining -= 1
      }
      // A sale of the asset, a planned pay-off or the end of the term settles
      // the rest, with the interest of the part period since the last
      // installment.
      if ((at === settleAt || at === termEndAt) && balance.greaterThan(0)) {
        const partPeriod = Math.min(
          ((at - countedFrom) * periodsPerYear) / 12 - periodsPaid,
          periodsRemaining,
        )
        const owed = balance.plus(
          partPeriodInterest(balance, installmentPeriodInterestRate, partPeriod, liability),
        )
        paid = paid.plus(owed)
        settled = owed
        balance = DECIMAL_0
      }
    } else if (settleAt !== undefined && at > settleAt) {
      balance = DECIMAL_0
    }
    if (paid.greaterThan(0)) paidByMonth.set(at, paid)
    const { year, month } = monthOf(at)
    if (month === 12) {
      outstandingByYear.set(year, live ? balance : DECIMAL_0)
      periodsLeftByYear.set(year, live ? Math.max(periodsRemaining, 0) : 0)
    }
  }

  return { outstandingByYear, paidByMonth, periodsLeftByYear, settled }
}

/**
 * The loan behind a financed tangible asset, as a standalone liability — or
 * undefined when the asset is not financed or its financing terms are
 * incomplete. Exported for reuse by the current-balance projection.
 */
export function financingToLiability(asset: ProfileTangibleAsset): ProfileLiability | undefined {
  if (
    asset.status !== 'financed' ||
    asset.outstanding_balance === undefined ||
    asset.installment_frequency === undefined ||
    asset.annual_rate === undefined ||
    asset.installment_amount === undefined ||
    asset.remaining_term === undefined
  )
    return undefined
  return {
    id: `tangible-asset-financing-${asset.id}`,
    name: asset.name,
    outstanding_balance: asset.outstanding_balance,
    installment_frequency: asset.installment_frequency,
    annual_rate: asset.annual_rate,
    installment_amount: asset.installment_amount,
    remaining_term: asset.remaining_term,
    remaining_term_unit: asset.remaining_term_unit,
    interest_type: asset.interest_type,
    compounding_frequency: asset.compounding_frequency,
    taken_out_year: asset.taken_out_year,
    taken_out_month: asset.taken_out_month,
    pay_off: asset.pay_off,
    pay_off_year: asset.pay_off_year,
    pay_off_month: asset.pay_off_month,
  }
}

/**
 * The month a loan's installments, its part periods and its term are counted
 * from: the first installment falls one period after it.
 *
 * A yearly loan counts from its anniversary. That is the month the plan takes
 * it on or, for debt the plan was created with, the last anniversary of its
 * Loan start before `runsFrom`. A Loan start in or after `runsFrom` counts
 * from itself. Any other loan pays its first installment at the end of its
 * first period, so it counts from the month before `runsFrom`.
 */
function countsFrom(liability: ProfileLiability, runsFrom: number, imported: boolean): number {
  if (liability.installment_frequency !== 'yearly') return runsFrom - 1
  if (!imported) return runsFrom
  if (liability.taken_out_year === undefined || liability.taken_out_month === undefined)
    return runsFrom - 1
  const takenOutAt = monthIndex(liability.taken_out_year, liability.taken_out_month)
  if (takenOutAt >= runsFrom) return takenOutAt
  return runsFrom - 1 - ((runsFrom - 1 - takenOutAt) % 12)
}

export function investmentToTemporal(
  investment: ProfileInvestment,
  imported = false,
): CashFlowTemporal {
  // An investment without timing behaves like one held from day one and never
  // sold, which is what the engine did before planned timing existed. An
  // imported investment is already held: a start on it is not read.
  return {
    start: imported ? 'immediately' : (investment.start ?? 'immediately'),
    start_year: imported ? undefined : investment.start_year,
    start_month: imported ? undefined : investment.start_month,
    start_age: imported ? undefined : investment.start_age,
    end: investment.exit ?? 'never',
    end_year: investment.exit_year,
    end_month: investment.exit_month,
    end_age: investment.exit_age,
    change_over_time: 'none',
  }
}

function tangibleToTemporal(asset: ProfileTangibleAsset, imported: boolean): CashFlowTemporal {
  // Mirrors investmentToTemporal: an asset without timing is owned from day
  // one and never sold, which is what the engine did before planned timing.
  // An imported asset is already owned: a purchase on it is not read.
  return {
    start: imported ? 'immediately' : (asset.purchase ?? 'immediately'),
    start_year: imported ? undefined : asset.purchase_year,
    start_month: imported ? undefined : asset.purchase_month,
    start_age: imported ? undefined : asset.purchase_age,
    end: asset.sale ?? 'never',
    end_year: asset.sale_year,
    end_month: asset.sale_month,
    end_age: asset.sale_age,
    change_over_time: 'none',
  }
}

/** A loan of a plan as the projection runs it. */
interface PlanLoan {
  /**
   * The loan's terms. For one whose principal follows what the loans it repays
   * owe, the principal and the installment or the term are worked out here.
   */
  liability: ProfileLiability
  /** The asset, for the loan behind a financed one. */
  assetId?: string
  /**
   * The asset the loan is secured by: its own, or the one behind every loan
   * it repays. Its sale settles the loan, a purchase the plan could not
   * afford means the loan was never taken out, its balance does not come off
   * the investable net worth and its installments are FI outflows.
   */
  securedBy?: string
  firstAt: number
  settleAt: number | undefined
  schedule: LiabilitySchedule
  /** Paid into cash in `firstAt`: the principal of a loan the plan takes on. */
  borrowed: Decimal
  /** What the loans it repays owe in `firstAt`, after that month's installment. */
  owed: Decimal
  /** The loan that repays this one, in `settleAt`. */
  repaidBy?: ProfileLiability
  /** How much of what was settled in `settleAt` that loan covered. */
  covered: Decimal
}

interface LoanContext {
  planStartsAt: number
  planEndsAt: number
  birth: Birth | undefined
  windowOf: (assetId: string) => PlannedWindow
}

function roundToCents(value: number): number {
  return new Decimal(value).toDecimalPlaces(2).toNumber()
}

/**
 * A loan whose principal follows what is owed: the term is kept and the
 * installment follows, or the other way round (`repays_keeps`). The stored
 * side stands when the other cannot be worked out from it.
 */
function withPrincipal(liability: ProfileLiability, principal: Decimal): ProfileLiability {
  const loan = { ...liability, outstanding_balance: principal.toNumber() }
  if (liability.repays_keeps === 'installment') {
    const years = termYearsForLoan({ ...loan, remaining_term: 0 })
    return years === undefined
      ? loan
      : { ...loan, remaining_term: years, remaining_term_unit: 'years' }
  }
  const years = loan.remaining_term / (loan.remaining_term_unit === 'months' ? 12 : 1)
  const amount = installmentAmountForLoan({ ...loan, remaining_term: years })
  return amount === undefined ? loan : { ...loan, installment_amount: roundToCents(amount) }
}

/**
 * Every loan of a plan with its schedule: the liabilities in their order, and
 * the loan behind each financed asset in theirs.
 *
 * A loan the plan takes on may repay others (`repays_ids`): each is settled in
 * the new loan's first month, after that month's installment, and the new loan
 * borrows what they owe then, or its own amount. A loan is repaid by the first
 * liability listed that names it. A loan that finds nothing owed is never taken
 * out: the loans it names are gone, sold with their asset, paid off earlier, or
 * name it back.
 */
function resolvePlanLoans(
  plan: Portfolio,
  { planStartsAt, planEndsAt, birth, windowOf }: LoanContext,
): { standalone: PlanLoan[]; financed: PlanLoan[] } {
  interface Node {
    key: string
    liability: ProfileLiability
    assetId?: string
    /** A liability the plan takes on, as opposed to debt it was created with. */
    planTaken: boolean
    firstAt: number
    /** A planned pay-off, or the sale of the asset it finances. */
    ownSettleAt: number | undefined
    /** The month its installments and term count from (`countsFrom`). */
    countedFrom: number
  }
  const currentDebtIds = new Set(plan.base.liabilities.map((l) => l.id))
  const standaloneNodes = plan.liabilities.map((liability): Node => {
    const { firstAt, settleAt } = standaloneLoanSpanOf(liability, plan, birth)
    const planTaken = !currentDebtIds.has(liability.id)
    return {
      key: liability.id,
      liability,
      planTaken,
      firstAt,
      ownSettleAt: settleAt,
      countedFrom: countsFrom(liability, firstAt, !planTaken),
    }
  })
  // A financed asset's loan only runs while the asset is owned: from the month
  // it is bought, and its sale settles whatever is left. A planned pay-off
  // settles it from cash while the asset is kept, in its month or in the
  // loan's first when dated before it; whichever of the two comes first ends
  // the loan.
  const ownedAssetIds = new Set(plan.base.tangible_assets.map((a) => a.id))
  const financedNodes = plan.tangible_assets.flatMap((asset): Node[] => {
    const liability = financingToLiability(asset)
    if (liability === undefined) return []
    const window = windowOf(asset.id)
    const firstAt = Math.max(window.startsAt, planStartsAt)
    const payOffAt =
      liability.pay_off === 'at_specific_date' && liability.pay_off_year !== undefined
        ? Math.max(monthIndex(liability.pay_off_year, liability.pay_off_month ?? 12), firstAt)
        : Infinity
    const endsAt = Math.min(window.exitsAt, payOffAt)
    return [
      {
        key: asset.id,
        liability,
        assetId: asset.id,
        planTaken: false,
        firstAt,
        ownSettleAt: Number.isFinite(endsAt) ? endsAt : undefined,
        countedFrom: countsFrom(liability, firstAt, ownedAssetIds.has(asset.id)),
      },
    ]
  })

  const nodes = new Map<string, Node>()
  for (const node of [...financedNodes, ...standaloneNodes]) nodes.set(node.key, node)
  const repaysOf = (node: Node): string[] =>
    node.assetId === undefined && node.planTaken ? (node.liability.repays_ids ?? []) : []
  const claimantOf = new Map<string, Node>()
  for (const node of standaloneNodes)
    for (const key of repaysOf(node))
      if (key !== node.key && nodes.has(key) && !claimantOf.has(key)) claimantOf.set(key, node)

  const resolved = new Map<string, PlanLoan>()
  const resolving = new Set<string>()
  const resolve = (node: Node): PlanLoan | undefined => {
    const done = resolved.get(node.key)
    if (done !== undefined) return done
    // A loan reached again while it is being resolved repays itself through
    // the others: it finds nothing owed.
    if (resolving.has(node.key)) return undefined
    resolving.add(node.key)

    let liability = node.liability
    let securedBy = node.assetId
    let taken = true
    let borrowed = DECIMAL_0
    let owed = DECIMAL_0
    const repays = repaysOf(node)
    if (repays.length > 0) {
      const parts: { loan: PlanLoan; owed: Decimal }[] = []
      for (const key of new Set(repays)) {
        const target = nodes.get(key)
        if (target === undefined || claimantOf.get(key) !== node) continue
        const loan = resolve(target)
        if (loan === undefined || loan.settleAt !== node.firstAt) continue
        if (loan.schedule.settled.greaterThan(0)) parts.push({ loan, owed: loan.schedule.settled })
      }
      owed = parts.reduce((sum, part) => sum.plus(part.owed), DECIMAL_0)
      taken = owed.greaterThan(0)
      if (taken) {
        const typed = liability.repays_principal === 'specific_amount'
        borrowed = typed ? new Decimal(liability.outstanding_balance) : owed
        if (!typed) liability = withPrincipal(liability, owed)
        // What the new loan pays of each, in the order it names them; cash
        // pays the rest.
        let left = borrowed
        for (const part of parts) {
          part.loan.repaidBy = node.liability
          part.loan.covered = Decimal.min(left, part.owed)
          left = left.minus(part.loan.covered)
        }
        const assets = new Set(parts.map((part) => part.loan.securedBy))
        securedBy = assets.size === 1 ? parts[0].loan.securedBy : undefined
      }
    } else if (node.planTaken) {
      // New money, whereas a liability the plan was created with is debt the
      // user already carries, so that money is already in today's balances,
      // however the plan has edited it since (#322). A planned pay-off before
      // the start means the loan never runs, so nothing is borrowed either.
      if (node.ownSettleAt === undefined || node.ownSettleAt >= node.firstAt)
        borrowed = new Decimal(liability.outstanding_balance)
    }

    let settleAt = node.ownSettleAt
    if (securedBy !== undefined && node.assetId === undefined) {
      const exitsAt = windowOf(securedBy).exitsAt
      if (Number.isFinite(exitsAt)) settleAt = Math.min(settleAt ?? Infinity, exitsAt)
    }
    // The loan that repays this one settles it in its own first month, unless
    // this loan is not owed then: not yet taken out, or already ended.
    const claimant = claimantOf.get(node.key)
    if (
      claimant !== undefined &&
      claimant.firstAt >= node.firstAt &&
      (settleAt === undefined || claimant.firstAt <= settleAt)
    )
      settleAt = claimant.firstAt
    // Never taken out: a settlement before its first month keeps it from running.
    if (!taken) settleAt = node.firstAt - 1

    const loan: PlanLoan = {
      liability,
      assetId: node.assetId,
      securedBy,
      firstAt: node.firstAt,
      settleAt,
      schedule: simulateLiability(
        liability,
        node.firstAt,
        settleAt,
        planStartsAt,
        planEndsAt,
        node.countedFrom,
      ),
      borrowed,
      owed,
      covered: DECIMAL_0,
    }
    resolved.set(node.key, loan)
    resolving.delete(node.key)
    return loan
  }

  const all = (list: Node[]) =>
    list.flatMap((node) => {
      const loan = resolve(node)
      return loan === undefined ? [] : [loan]
    })
  return { standalone: all(standaloneNodes), financed: all(financedNodes) }
}

/** Comparable index for a calendar month, so window edges sort as plain numbers. */
export function monthIndex(year: number, month: number): number {
  return year * 12 + month
}

/** The year and month (1..12) of a `monthIndex`. */
function monthOf(at: number): { year: number; month: number } {
  const year = Math.floor((at - 1) / 12)
  return { year, month: at - year * 12 }
}

/**
 * The month an explicitly planned start falls in, or undefined when the start
 * is not planned ('immediately') or its field was never filled in.
 */
function plannedStartsAt(
  flow: Pick<TimingWindow, 'start' | 'start_year' | 'start_month' | 'start_age'>,
  birth: Birth | undefined,
): number | undefined {
  if (flow.start === 'at_specific_date' && flow.start_year !== undefined) {
    return monthIndex(flow.start_year, flow.start_month ?? 1)
  }
  if (flow.start === 'when_age_is' && birth !== undefined && flow.start_age !== undefined) {
    // An age is reached in the birthday month, as for a flow.
    return monthIndex(birth.year + flow.start_age, birth.month)
  }
  return undefined
}

/**
 * The month a standalone liability is taken out, or undefined when it has no
 * planned start and runs from the plan's first month.
 */
export function liabilityStartsAt(
  liability: Pick<ProfileLiability, 'start' | 'start_year' | 'start_month' | 'start_age'>,
  birth: Birth | undefined,
): number | undefined {
  if (liability.start === undefined) return undefined
  return plannedStartsAt({ ...liability, start: liability.start }, birth)
}

interface PlannedWindow {
  /** First year the asset exists. Never before the plan's first year. */
  startYear: number
  /** Last year it exists; Infinity when there is no planned exit/sale. */
  exitYear: number
  /**
   * Whether the asset is bought out of cash when `startsAt` arrives. False
   * for one the plan opens with: imported from its base, or dated before its
   * first month. Its balance seeds the projection instead.
   */
  fundsFromCash: boolean
  /** The month it is bought in, or the plan's first month when already held. */
  startsAt: number
  /**
   * The month it is sold in: its sale month, the birthday month for a sale at
   * an age, or December of the sale year when none is set. Infinity when it is
   * kept.
   */
  exitsAt: number
}

function plannedWindow(
  temporal: CashFlowTemporal,
  planStartYear: number,
  /** The plan's first month, so a purchase later that same year is still a purchase. */
  planStartsAt: number,
  birth: Birth | undefined,
  /** Added by the plan, not imported from its base: bought even when it starts with the plan. */
  added: boolean,
): PlannedWindow {
  const resolvedStart = resolveStartYear(temporal, planStartYear, birth)
  // A planned start is bought once the plan reaches its month — including a
  // month later in the plan's first year (#246). A start before the plan
  // window would never fire as a one-time transfer, so the start year is
  // clamped and the position is simply already held.
  const startsAt = plannedStartsAt(temporal, birth)
  const startYear = Math.max(resolvedStart, planStartYear)
  const exitYear = resolveEndYear(temporal, birth)
  let exitMonth = 12
  if (temporal.end === 'at_specific_date' && temporal.end_month !== undefined) {
    exitMonth = temporal.end_month
  } else if (temporal.end === 'when_age_is' && birth !== undefined) {
    exitMonth = birth.month
  }
  const exitsAt = Number.isFinite(exitYear) ? monthIndex(exitYear, exitMonth) : Infinity
  const startsWithPlan = temporal.start === 'immediately'
  // One already sold before the plan starts is never bought.
  const fundsFromCash =
    (startsWithPlan && added && exitsAt >= planStartsAt) ||
    (startsAt === undefined ? resolvedStart > planStartYear : startsAt >= planStartsAt)
  return {
    startYear,
    exitYear,
    fundsFromCash,
    startsAt: fundsFromCash
      ? (startsAt ?? (startsWithPlan ? planStartsAt : monthIndex(startYear, 1)))
      : planStartsAt,
    exitsAt,
  }
}

/** The plan's first month. */
function planStartsAtOf(plan: Portfolio): number {
  return monthIndex(yearOf(plan.start_date), Number(plan.start_date.slice(5, 7)))
}

// One map for both kinds: investments and tangible assets share the planned
// buy/sell machinery, so the transfer loop guards them with the same check.
function assetWindowsOf(plan: Portfolio, birth: Birth | undefined): Map<string, PlannedWindow> {
  const startYear = yearOf(plan.start_date)
  const planStartsAt = planStartsAtOf(plan)
  const importedIds = new Set(
    [...plan.base.investments, ...plan.base.tangible_assets].map((item) => item.id),
  )
  return new Map<string, PlannedWindow>([
    ...plan.investments.map((i): [string, PlannedWindow] => [
      i.id,
      plannedWindow(
        investmentToTemporal(i, importedIds.has(i.id)),
        startYear,
        planStartsAt,
        birth,
        !importedIds.has(i.id),
      ),
    ]),
    ...plan.tangible_assets.map((a): [string, PlannedWindow] => [
      a.id,
      plannedWindow(
        tangibleToTemporal(a, importedIds.has(a.id)),
        startYear,
        planStartsAt,
        birth,
        !importedIds.has(a.id),
      ),
    ]),
  ])
}

// Held from the plan's first month: not bought later, and not already sold
// before the plan even starts (an exit before it never fires as a one-time
// transfer, so seeding the balance would strand it forever).
function isHeldAtPlanStart(window: PlannedWindow | undefined, planStartsAt: number): boolean {
  if (window === undefined) return true
  return !window.fundsFromCash && window.exitsAt >= planStartsAt
}

/**
 * The months a standalone loan runs in, up to its planned pay-off. Debt the
 * plan was created with is owed from the plan's first month: a start on it is
 * not read, and a pay-off before that month settles it there. A loan the plan
 * takes on runs from its planned start (the plan's first month when unset or
 * earlier), and never runs with a pay-off before it.
 */
function standaloneLoanSpanOf(
  liability: ProfileLiability,
  plan: Portfolio,
  birth: Birth | undefined,
): { firstAt: number; settleAt: number | undefined; runs: boolean } {
  const planStartsAt = planStartsAtOf(plan)
  const imported = plan.base.liabilities.some((l) => l.id === liability.id)
  const plannedAt = imported ? undefined : liabilityStartsAt(liability, birth)
  const firstAt = Math.max(plannedAt ?? planStartsAt, planStartsAt)
  const payOffAt = liabilityPayOffAt(liability)
  const settleAt = payOffAt !== undefined && imported ? Math.max(payOffAt, firstAt) : payOffAt
  return { firstAt, settleAt, runs: settleAt === undefined || settleAt >= firstAt }
}

/**
 * What a plan opens with: the ids of the investments and tangible assets it
 * holds, and of the loans it owes, in its first month before anything happens.
 * By the same rules the projection seeds its balances with.
 */
export function openingHoldingIds(plan: Portfolio, profile: Profile): Set<string> {
  const birth = birthOf(profile.birth_date)
  const planStartsAt = planStartsAtOf(plan)
  const windows = assetWindowsOf(plan, birth)
  const held = (id: string) => isHeldAtPlanStart(windows.get(id), planStartsAt)
  // Owed from the plan's first month: not taken out later, and not already
  // paid off before the plan starts.
  const owed = (l: ProfileLiability) => {
    const { firstAt, runs } = standaloneLoanSpanOf(l, plan, birth)
    return runs && firstAt === planStartsAt
  }
  return new Set([
    ...plan.investments.filter((i) => i.balance > 0 && held(i.id)).map((i) => i.id),
    ...plan.tangible_assets.filter((a) => a.value > 0 && held(a.id)).map((a) => a.id),
    ...plan.liabilities.filter((l) => l.outstanding_balance > 0 && owed(l)).map((l) => l.id),
  ])
}

// The synthetic transfers are recognised by id so the year loop can treat
// them differently from the user's own transfers without threading a parallel
// structure through it.
const PLANNED_START_PREFIX = 'planned-buy-'
const PLANNED_EXIT_PREFIX = 'planned-sell-'

function plannedBuyAssetId(transfer: Transfer): string | undefined {
  return transfer.id.startsWith(PLANNED_START_PREFIX)
    ? transfer.id.slice(PLANNED_START_PREFIX.length)
    : undefined
}

function isPlannedSell(transfer: Transfer): boolean {
  return transfer.id.startsWith(PLANNED_EXIT_PREFIX)
}

/**
 * Planned buy/sell of an investment, expressed as one-time transfers so the
 * whole tested transfer path — balance checks, entry/exit fees, the
 * insufficient-funds warning — applies without duplicating it here. The sell
 * sweeps whatever the investment is worth at that point, so it needs no
 * amount.
 *
 * The buy is deliberately nominal: the price the user typed is what leaves
 * cash in the purchase year, with no `inflation_adjusted` equivalent. A price
 * quoted today for a purchase in 2040 is the user's own estimate, and silently
 * inflating it would make the number they entered not the number they pay.
 */
const emptyWindow: PlannedWindow = {
  startYear: Number.NEGATIVE_INFINITY,
  exitYear: Number.POSITIVE_INFINITY,
  fundsFromCash: false,
  startsAt: Number.NEGATIVE_INFINITY,
  exitsAt: Number.POSITIVE_INFINITY,
}

function plannedTimingTransfers(
  asset: { id: string; name: string },
  /** What leaves cash on the way in — the full price, or only a down payment. */
  buyAmount: number,
  window: PlannedWindow,
): { start?: Transfer; exit?: Transfer } {
  const start: Transfer | undefined = window.fundsFromCash
    ? {
        id: `${PLANNED_START_PREFIX}${asset.id}`,
        name: asset.name,
        from_asset_id: CASH_ENDPOINT,
        to_asset_id: asset.id,
        amount: buyAmount,
        schedule: 'one_time',
        transaction_year: window.startYear,
        transaction_month: monthOf(window.startsAt).month,
      }
    : undefined
  const exit: Transfer | undefined = Number.isFinite(window.exitYear)
    ? {
        id: `${PLANNED_EXIT_PREFIX}${asset.id}`,
        name: asset.name,
        from_asset_id: asset.id,
        to_asset_id: CASH_ENDPOINT,
        amount: 0,
        transfer_all: true,
        schedule: 'one_time',
        transaction_year: window.exitYear,
        transaction_month: monthOf(window.exitsAt).month,
      }
    : undefined
  return { start, exit }
}

/** Cash paid at purchase: the whole price, or just the down payment. */
function purchaseCashAmount(asset: ProfileTangibleAsset): number {
  if (asset.status !== 'financed') return asset.value
  return Math.max(asset.value - (asset.outstanding_balance ?? 0), 0)
}

function transferToTemporal(transfer: Transfer): CashFlowTemporal {
  // Recurring transfers reuse the same temporal shape as income/expense.
  // Defaults are defensive — schema validation should already guarantee these
  // are set when schedule === 'recurring'.
  return {
    start: transfer.start ?? 'immediately',
    start_year: transfer.start_year,
    start_month: transfer.start_month,
    start_age: transfer.start_age,
    end: transfer.end ?? 'never',
    end_year: transfer.end_year,
    end_month: transfer.end_month,
    end_age: transfer.end_age,
    inflation_adjusted: transfer.inflation_adjusted,
    change_over_time: transfer.change_over_time ?? 'none',
    change_percentage: transfer.change_percentage,
  }
}

/**
 * Whether a one-time item fires in `year`: its transaction year, unless its
 * month comes before the plan starts. An item without a month (only from
 * unvalidated data) fires in its year.
 */
function firesOneTime(
  schedule: { transaction_year?: number; transaction_month?: number },
  year: number,
  planStart: PlanStart,
): boolean {
  if (year !== schedule.transaction_year) return false
  if (schedule.transaction_month === undefined) return true
  return monthIndex(year, schedule.transaction_month) >= monthIndex(planStart.year, planStart.month)
}

/**
 * The fields of a stored cash flow the per-year amount math reads. The
 * recurring fields are optional because a one-time schedule leaves them
 * unset; `cashFlowToTemporal` applies the projection's defaults.
 */
type ScheduledCashFlow = {
  schedule?: CashFlowSchedule
  // one-time fields
  transaction_year?: number
  transaction_month?: number
  // recurring fields
  frequency?: Frequency
  repeat_every?: number
  start?: CashFlowStart
  start_year?: number
  start_month?: number
  start_age?: number
  end?: CashFlowEnd
  end_year?: number
  end_month?: number
  end_age?: number
  inflation_adjusted?: boolean
  change_over_time?: ChangeOverTime
  change_percentage?: number
}

/**
 * A stored cash flow as the temporal shape the engine resolves, with the
 * projection's defaults applied for the optional fields. Exported so the
 * carry-forward in `current-values.ts` asks whether an income/expense is
 * running on exactly one way.
 */
export function cashFlowToTemporal(flow: ScheduledCashFlow): CashFlowTemporal {
  // Recurring cash flows reuse the same temporal shape as transfers. Defaults
  // are defensive — schema validation should already guarantee these are set
  // when schedule === 'recurring'.
  return {
    start: flow.start ?? 'immediately',
    start_year: flow.start_year,
    start_month: flow.start_month,
    start_age: flow.start_age,
    end: flow.end ?? 'never',
    end_year: flow.end_year,
    end_month: flow.end_month,
    end_age: flow.end_age,
    inflation_adjusted: flow.inflation_adjusted,
    change_over_time: flow.change_over_time ?? 'none',
    change_percentage: flow.change_percentage,
  }
}

/**
 * The months a flow pays in during a year and what it pays in each, before
 * inflation: `perMonth` is in today's money when `inflationAdjusted`.
 */
interface MonthSpan {
  from: number
  to: number
  perMonth: Decimal
  inflationAdjusted: boolean
}

/** A one-time schedule pays its amount in its transaction month. */
function oneTimeSpan(
  schedule: { transaction_year?: number; transaction_month?: number; inflation_adjusted?: boolean },
  amount: Decimal,
  year: number,
  planStart: PlanStart,
): MonthSpan | undefined {
  if (!firesOneTime(schedule, year, planStart)) return undefined
  // A month is required, but unvalidated data may lack one: it then falls in
  // the first month the year has.
  const month = schedule.transaction_month ?? (year === planStart.year ? planStart.month : 1)
  return {
    from: month,
    to: month,
    perMonth: amount,
    inflationAdjusted: schedule.inflation_adjusted === true,
  }
}

/** A recurring amount spreads its yearly total evenly over the months it runs. */
function recurringSpan(
  temporal: CashFlowTemporal,
  annual: Decimal,
  year: number,
  planStartYear: number,
  birth: Birth | undefined,
  planStart: PlanStart,
): MonthSpan | undefined {
  const start = resolveStartYear(temporal, planStartYear, birth)
  const end = resolveEndYear(temporal, birth)
  if (year < start || year > end) return undefined
  const [from, to] = activeMonthRange(temporal, year, start, end, birth, planStart)
  if (to < from) return undefined
  return {
    from,
    to,
    perMonth: annual.div(12).mul(changeFactor(temporal, year - start)),
    inflationAdjusted: followsInflation(temporal),
  }
}

/** What a span pays in `month`, as paid: 0 outside it. */
function spanMonthAmount(
  span: MonthSpan,
  planStart: PlanStart,
  year: number,
  month: number,
): Decimal {
  if (month < span.from || month > span.to) return DECIMAL_0
  return span.inflationAdjusted
    ? span.perMonth.mul(inflationFactor(planStart, year, month))
    : span.perMonth
}

/** What a span pays over its year, as paid and in today's money. */
function spanYearAmount(
  span: MonthSpan | undefined,
  planStart: PlanStart,
  year: number,
): FlowAmount {
  if (span === undefined) return NO_AMOUNT
  return monthlyAmounts(span.perMonth, span.inflationAdjusted, planStart, year, span.from, span.to)
}

function transferSpan(
  transfer: Transfer,
  year: number,
  planStartYear: number,
  birth: Birth | undefined,
  planStart: PlanStart,
): MonthSpan | undefined {
  const amount = new Decimal(transfer.amount)
  if (transfer.schedule === 'one_time') return oneTimeSpan(transfer, amount, year, planStart)
  return recurringSpan(
    transferToTemporal(transfer),
    annualizedAmount(amount, transfer.frequency ?? 'monthly', transfer.repeat_every),
    year,
    planStartYear,
    birth,
    planStart,
  )
}

function cashFlowSpan(
  flow: ScheduledCashFlow,
  amount: Decimal,
  year: number,
  planStartYear: number,
  birth: Birth | undefined,
  planStart: PlanStart,
): MonthSpan | undefined {
  if (flow.schedule === 'one_time') return oneTimeSpan(flow, amount, year, planStart)
  return recurringSpan(
    cashFlowToTemporal(flow),
    annualizedAmount(amount, flow.frequency ?? 'monthly', flow.repeat_every),
    year,
    planStartYear,
    birth,
    planStart,
  )
}

/**
 * The share of an investment's balance that is gain: what it holds beyond its
 * cost basis, what was paid in and is still in it (#495). Nothing at a loss.
 */
function gainShareOf(balance: Decimal, costBasis: Decimal): Decimal {
  if (balance.lessThanOrEqualTo(0)) return DECIMAL_0
  return Decimal.max(DECIMAL_1.minus(costBasis.div(balance)), DECIMAL_0)
}

/** What a transfer does to one amount on its way from source to destination. */
export interface TransferLegs {
  /** What leaves the source. */
  withdrawn: Decimal
  /** The source's exit fee, taken off what left. */
  exitFee: Decimal
  /** The estimated gain inside `withdrawn`, when the transfer deducts tax. */
  gain: Decimal
  /** The estimated tax on that gain. */
  tax: Decimal
  /** The destination's entry fee. */
  entryFee: Decimal
  /** What reaches the destination. */
  deposited: Decimal
}

/**
 * The legs of a transfer of `amount` from `source`, of which `sourceGainShare`
 * is gain, to `destination` (each undefined for cash). An amount to withdraw is what
 * leaves: the exit fee and the estimated tax come off it on the way out, the
 * entry fee on the way in. An amount to deposit is what arrives, so
 * the same costs go on top of it; a "Max" sweep has nothing to add them to
 * and is always an amount to withdraw. The tax is on the gross gain share,
 * before the exit fee: a modelling choice, real brokers usually tax net
 * proceeds (#483). Undefined when no withdrawal could deposit the amount (the
 * costs take all of it).
 *
 * Exported so `current-values.ts` moves transfers the way the projection does
 * instead of keeping its own copy of the rule.
 */
export function transferLegs(
  transfer: Pick<Transfer, 'amount_basis' | 'transfer_all' | 'deduct_tax' | 'tax_rate'>,
  amount: Decimal,
  source: ProfileInvestment | undefined,
  destination: ProfileInvestment | undefined,
  sourceGainShare: Decimal,
): TransferLegs | undefined {
  // Only an investment has a gain, and it is reported whatever the rate.
  const gainShare = transfer.deduct_tax && source ? sourceGainShare : DECIMAL_0
  const taxShare = gainShare.mul(new Decimal(transfer.tax_rate ?? 0).div(100))
  let withdrawn = amount
  if (transfer.amount_basis === 'deposit' && !transfer.transfer_all) {
    // What has to reach the destination before its entry fee: a fixed fee
    // goes on top, a percentage one is divided out.
    const entryFee = new Decimal(destination?.entry_fee ?? 0)
    const entryShare = destination?.entry_fee_type === 'percentage' ? entryFee.div(100) : DECIMAL_0
    if (entryShare.greaterThanOrEqualTo(1)) return undefined
    const afterTax =
      destination?.entry_fee_type === 'percentage'
        ? amount.div(DECIMAL_1.minus(entryShare))
        : amount.plus(entryFee)
    const exitFee = new Decimal(source?.exit_fee ?? 0)
    if (source?.exit_fee_type === 'fixed') {
      // A balance that is all gain taxed at 100 % can deposit nothing.
      if (taxShare.greaterThanOrEqualTo(1)) return undefined
      withdrawn = afterTax.plus(exitFee).div(DECIMAL_1.minus(taxShare))
    } else {
      const kept = DECIMAL_1.minus(exitFee.div(100)).minus(taxShare)
      if (kept.lessThanOrEqualTo(0)) return undefined
      withdrawn = afterTax.div(kept)
    }
  }
  const afterExitFee = applyExitFee(source, withdrawn)
  const afterTax = Decimal.max(afterExitFee.minus(withdrawn.mul(taxShare)), DECIMAL_0)
  const deposited = applyEntryFee(destination, afterTax)
  return {
    withdrawn,
    exitFee: withdrawn.minus(afterExitFee),
    gain: withdrawn.mul(gainShare),
    tax: afterExitFee.minus(afterTax),
    entryFee: afterTax.minus(deposited),
    deposited,
  }
}

/** A month of the plan. */
export interface PlanMonth {
  year: number
  month: number
}

/**
 * What a transfer moved over the plan, summed over the times it ran: the
 * legs of `transferLegs` as paid, and both ends in today's money.
 */
export interface TransferBreakdown {
  /**
   * How many times it ran, 0 only when it never did; a time the source could
   * not cover is not counted. Approximate for a weekly or yearly transfer
   * and for one that repeats every several periods.
   */
  occurrences: number
  /** The first and last month it ran in. */
  first: PlanMonth | undefined
  last: PlanMonth | undefined
  /** The error the projection stopped at, this transfer's or an earlier one. */
  error: ProjectionError | undefined
  withdrawn: number
  withdrawnReal: number
  exitFee: number
  gain: number
  tax: number
  entryFee: number
  deposited: number
  depositedReal: number
}

export interface CashFlowSummary {
  /** How many times the cash flow fires within the plan. */
  occurrences: number
  /** Sum of the amounts actually paid or received, after inflation and change over time. */
  nominalTotal: number
  /** The same sum in today's money (inflation factor stripped). */
  realTotal: number
}

/**
 * Preview totals for the income/expense dialogs: how often a cash flow fires
 * within the plan and how much it moves in nominal and in today's money.
 * Reuses the per-year amount the projection itself applies, so the preview
 * and the chart cannot disagree.
 */
export function summarizeCashFlow(
  flow: Income | Expense,
  plan: Pick<Portfolio, 'start_date' | 'end_date' | 'inflation_rate'>,
  birthDate: string | undefined,
): CashFlowSummary {
  const birth = birthOf(birthDate)
  const startYear = yearOf(plan.start_date)
  const endYear = yearOf(plan.end_date)
  const planStart = planStartOf(plan)
  // Payments are counted unrounded across the years and rounded once: a flow
  // every 3 years is a third of a payment a year, which no year rounds to 1.
  let occurrences = DECIMAL_0
  let nominalTotal = DECIMAL_0
  let realTotal = DECIMAL_0
  for (let year = startYear; year <= endYear; year++) {
    if (flow.schedule === 'one_time') {
      if (!firesOneTime(flow, year, planStart)) continue
      occurrences = occurrences.plus(1)
    } else {
      const temporal = cashFlowToTemporal(flow)
      const itemStart = resolveStartYear(temporal, startYear, birth)
      const itemEnd = resolveEndYear(temporal, birth)
      if (year < itemStart || year > itemEnd) continue
      const fraction = activeMonthFraction(temporal, year, itemStart, itemEnd, birth, planStart)
      if (fraction.isZero()) continue
      occurrences = occurrences.plus(
        fraction
          .mul(FLOW_PERIODS_PER_YEAR[flow.frequency ?? 'monthly'])
          .div(flow.repeat_every ?? 1),
      )
    }
    const { nominal, real } = cashFlowAmountForYear(
      flow,
      new Decimal(flow.amount),
      year,
      startYear,
      birth,
      planStart,
    )
    nominalTotal = nominalTotal.plus(nominal)
    realTotal = realTotal.plus(real)
  }
  return {
    // At least one for a flow that pays anything (every 5 years in a 2-year plan).
    occurrences: occurrences.isZero() ? 0 : Math.max(1, Math.round(occurrences.toNumber())),
    nominalTotal: nominalTotal.toNumber(),
    realTotal: realTotal.toNumber(),
  }
}

/**
 * Nominal amount one cash flow contributes in `year` (0 when inactive): the
 * transaction-year amount for a one-time schedule, or the annualized, grown,
 * month-fractioned amount for a recurring one.
 */
function cashFlowAmountForYear(
  flow: ScheduledCashFlow,
  amount: Decimal,
  year: number,
  planStartYear: number,
  birth: Birth | undefined,
  planStart: PlanStart,
): FlowAmount {
  return spanYearAmount(
    cashFlowSpan(flow, amount, year, planStartYear, birth, planStart),
    planStart,
    year,
  )
}

/**
 * Year of a date-only ISO string (`YYYY-MM-DD`), parsed directly from the
 * string. ISO date-only strings parse as UTC, so `new Date(...).getFullYear()`
 * shifts first-of-year dates back a year in UTC-negative timezones — use this
 * whenever only the year is needed. When an actual `Date` is required, use
 * `parseDateOnly()` from `$lib/utils`, which parses to local midnight.
 */
export function yearOf(dateString: string): number {
  return Number(dateString.slice(0, 4))
}

/** The year and month (1–12) an age counts from. */
interface Birth {
  year: number
  month: number
}

function birthOf(dateString: string | undefined): Birth | undefined {
  if (!dateString) return undefined
  return { year: yearOf(dateString), month: Number(dateString.slice(5, 7)) }
}

/**
 * Effective APY = APY − TER. Floored at −100% (a total loss) so the yearly
 * multiplier bottoms out at 0 — a TER exceeding 100 + APY would otherwise
 * flip the multiplier negative and make the balance oscillate in sign.
 */
export function effectiveInvestmentApy(investment: ProfileInvestment): Decimal {
  const apy = new Decimal(investment.apy)
  const ter = new Decimal(investment.ter ?? 0)
  return Decimal.max(apy.minus(ter), DECIMAL_MINUS_100)
}

/**
 * Exit fee on a withdrawal, before it lands at the destination —
 * sells/redemptions usually take the fee out of proceeds, so the source loses
 * `amount` but the destination receives less. `undefined` (cash, or an id that
 * is not an investment) is free to withdraw from.
 *
 * `transferLegs` applies it, for the projection and for `current-values.ts`.
 */
function applyExitFee(investment: ProfileInvestment | undefined, amount: Decimal): Decimal {
  if (!investment || !investment.exit_fee) return amount
  const exitFee = new Decimal(investment.exit_fee)
  if (investment.exit_fee_type === 'fixed') {
    return Decimal.max(amount.minus(exitFee), DECIMAL_0)
  }
  // Default to percentage (matches the schema default and Figma).
  return Decimal.max(amount.mul(DECIMAL_1.minus(exitFee.div(100))), DECIMAL_0)
}

/**
 * Investable net worth as a percent of the FI number, the yearly outflows ×
 * 100 / the withdrawal rate; never below 0. Undefined without outflows or a
 * usable rate. One formula for the dashboard, History and every projection
 * year (docs/product/financial-independence.md).
 */
export function fiPercentOf(
  investable: Decimal,
  annualOutflows: Decimal,
  withdrawalRate: number,
): number | undefined {
  if (annualOutflows.lessThanOrEqualTo(0) || withdrawalRate <= 0) return undefined
  return Decimal.max(0, investable.mul(withdrawalRate).div(annualOutflows)).toNumber()
}

/**
 * Entry fee on a deposit: the investment receives the deposit less the fee, a
 * fixed currency amount or a percentage of the deposit. `undefined` (cash, or
 * an id that is not an investment) is free to pay into.
 */
function applyEntryFee(investment: ProfileInvestment | undefined, amount: Decimal): Decimal {
  if (!investment || !investment.entry_fee) return amount
  const entryFee = new Decimal(investment.entry_fee)
  if (investment.entry_fee_type === 'percentage') {
    return Decimal.max(amount.mul(DECIMAL_1.minus(entryFee.div(100))), DECIMAL_0)
  }
  // Default to fixed (matches the form default and Figma).
  return Decimal.max(amount.minus(entryFee), DECIMAL_0)
}

/**
 * What a projection could not pay for, and when: the source that ran short
 * and the item it could not cover.
 */
export interface ProjectionError {
  year: number
  month: number
  /** The balance that ran short: `CASH_ENDPOINT` or an investment's id. */
  sourceId: string
  /** The investment's name; cash has none here, its label is the UI's. */
  sourceName?: string
  /**
   * What could not be covered: a transfer, an expense, a loan's installment,
   * or the asset whose purchase or property tax it was. `assetId` is set for
   * the loan behind a financed asset, as on `YearlyProjectionItem`.
   */
  item: { id: string; name: string; assetId?: string }
}

export interface PlanProjection {
  /**
   * One entry per year. A projection that stopped at an error has the years
   * before the year of the error, and none from it on.
   */
  years: YearlyProjection[]
  /** The first thing the plan could not pay for, when it stopped there. */
  error: ProjectionError | undefined
}

export interface ProjectionOptions {
  /**
   * Stop at the first thing the plan cannot pay for (the default, and what
   * the app shows) instead of skipping it and carrying on, which flags it in
   * the `insufficientFund…Ids` of its year.
   */
  stopAtFirstError?: boolean
}

export function projectPlan(
  plan: Portfolio,
  profile: Profile,
  options: ProjectionOptions = {},
): PlanProjection {
  const { years, error } = runPlanProjection(plan, profile, options.stopAtFirstError ?? true)
  return { years, error }
}

/**
 * What `transfer` moves over the plan, for the transfer dialog: the plan is
 * projected with it where the stored transfer with its id stands in the list,
 * or after the others when there is none, as saving it would leave them, so
 * the figures are the ones the projection will show.
 */
export function transferBreakdown(
  transfer: Transfer,
  plan: Portfolio,
  profile: Profile,
): TransferBreakdown {
  const stored = plan.transfers.some((t) => t.id === transfer.id)
  const transfers = stored
    ? plan.transfers.map((t) => (t.id === transfer.id ? transfer : t))
    : [...plan.transfers, transfer]
  const run = runPlanProjection({ ...plan, transfers }, profile, true)
  const moved = run.transfers.get(transfer.id)
  const total = (pick: (legs: TransferTotals) => Decimal) => (moved ? pick(moved).toNumber() : 0)
  return {
    // A weekly or yearly amount, or one paid every several periods, is spread
    // over the months it runs in, so the months add up to a count of payments
    // that is approximate: rounded, and
    // at least one for a transfer that ran (a yearly one over a few months).
    occurrences: moved ? Math.max(1, Math.round(moved.occurrences.toNumber())) : 0,
    first: moved && monthOf(moved.firstAt),
    last: moved && monthOf(moved.lastAt),
    error: run.error,
    withdrawn: total((m) => m.withdrawn),
    withdrawnReal: total((m) => m.withdrawnReal),
    exitFee: total((m) => m.exitFee),
    gain: total((m) => m.gain),
    tax: total((m) => m.tax),
    entryFee: total((m) => m.entryFee),
    deposited: total((m) => m.deposited),
    depositedReal: total((m) => m.depositedReal),
  }
}

/** The loans of a plan resolved outside a projection run, for the dialogs. */
function planLoans(plan: Portfolio, profile: Profile): ReturnType<typeof resolvePlanLoans> {
  const birth = birthOf(profile.birth_date)
  const windows = assetWindowsOf(plan, birth)
  return resolvePlanLoans(plan, {
    planStartsAt: planStartsAtOf(plan),
    planEndsAt: monthIndex(Math.max(yearOf(plan.end_date), yearOf(plan.start_date)), 12),
    birth,
    windowOf: (assetId) => windows.get(assetId) ?? emptyWindow,
  })
}

/** A loan's terms as a dialog shows and stores them: amounts in cents. */
function shownTerms(liability: ProfileLiability): ProfileLiability {
  return {
    ...liability,
    outstanding_balance: roundToCents(liability.outstanding_balance),
    installment_amount: roundToCents(liability.installment_amount),
    remaining_term: roundToCents(liability.remaining_term),
  }
}

export interface LoanRepayment {
  /** The month the loans it repays are paid off in: its own first month. */
  year: number
  month: number
  /** What they owe then, after that month's installment. 0: it is not taken out. */
  owed: number
  /** What it borrows, and the terms it then runs on. */
  principal: number
  installment_amount: number
  remaining_term: number
  remaining_term_unit: RemainingTermUnit
}

/**
 * What `liability` repays and borrows in `plan`, for its dialog: the plan is
 * resolved with it where the stored liability with its id stands, or after the
 * others when there is none, as saving it would leave them. Undefined for a
 * loan that names no loan to repay.
 */
export function loanRepayment(
  liability: ProfileLiability,
  plan: Portfolio,
  profile: Profile,
): LoanRepayment | undefined {
  if (!liability.repays_ids?.length) return undefined
  const stored = plan.liabilities.some((l) => l.id === liability.id)
  const liabilities = stored
    ? plan.liabilities.map((l) => (l.id === liability.id ? liability : l))
    : [...plan.liabilities, liability]
  const loan = planLoans({ ...plan, liabilities }, profile).standalone.find(
    (l) => l.liability.id === liability.id,
  )
  if (loan === undefined) return undefined
  const terms = shownTerms(loan.liability)
  return {
    ...monthOf(loan.firstAt),
    owed: roundToCents(loan.owed.toNumber()),
    principal: roundToCents(loan.borrowed.toNumber()),
    installment_amount: terms.installment_amount,
    remaining_term: terms.remaining_term,
    remaining_term_unit: terms.remaining_term_unit ?? 'years',
  }
}

export interface PlanLoanLinks {
  /**
   * By the id of a liability, or of a financed asset for its loan: the loan
   * that repays it and the month it does. Only a loan that finds something
   * owed is listed.
   */
  repaidBy: Map<string, { id: string; name: string; year: number; month: number }>
  /**
   * By liability id, the terms each loan that repays others runs on: what it
   * would be stored as were it an ordinary loan from now on.
   */
  terms: Map<string, ProfileLiability>
}

/** Which loan of a plan repays which, as the projection resolves them. */
export function planLoanLinks(plan: Portfolio, profile: Profile): PlanLoanLinks {
  const { standalone, financed } = planLoans(plan, profile)
  const links: PlanLoanLinks = { repaidBy: new Map(), terms: new Map() }
  for (const loan of [...standalone, ...financed]) {
    if (loan.repaidBy !== undefined && loan.settleAt !== undefined)
      links.repaidBy.set(loan.assetId ?? loan.liability.id, {
        id: loan.repaidBy.id,
        name: loan.repaidBy.name,
        ...monthOf(loan.settleAt),
      })
    if (loan.assetId === undefined && loan.liability.repays_ids?.length)
      links.terms.set(loan.liability.id, shownTerms(loan.liability))
  }
  return links
}

/** `TransferBreakdown` while the projection runs. */
interface TransferTotals extends TransferLegs {
  occurrences: Decimal
  firstAt: number
  lastAt: number
  withdrawnReal: Decimal
  depositedReal: Decimal
}

function runPlanProjection(
  plan: Portfolio,
  profile: Profile,
  stopAtFirstError: boolean,
): PlanProjection & { transfers: Map<string, TransferTotals> } {
  const startYear = yearOf(plan.start_date)
  const planStart = planStartOf(plan)
  const endYear = yearOf(plan.end_date)

  // What each of the plan's own transfers moved, over the whole plan.
  const transferTotals = new Map<string, TransferTotals>()

  if (endYear < startYear) return { years: [], error: undefined, transfers: transferTotals }

  const birth = birthOf(profile.birth_date)

  // A plan holds its own copy of everything it projects; financial data is
  // only consulted for what a plan does not copy (birth date).
  const investments: ProfileInvestment[] = plan.investments
  const tangibleAssets = plan.tangible_assets
  const incomes: Income[] = plan.incomes
  const expenses: Expense[] = plan.expenses

  const planStartsAt = planStartsAtOf(plan)
  const assetWindows = assetWindowsOf(plan, birth)

  // Every loan with its schedule (`resolvePlanLoans`): the liabilities, and the
  // loan behind each financed asset.
  const planEndsAt = monthIndex(endYear, 12)
  const { standalone: standaloneLoans, financed: financedLoans } = resolvePlanLoans(plan, {
    planStartsAt,
    planEndsAt,
    birth,
    windowOf: (assetId) => assetWindows.get(assetId) ?? emptyWindow,
  })
  // The month each loan the plan takes on pays its principal into cash (#322).
  // A start before the plan pays in at plan start.
  const fiWithdrawalRate = profile.fi_withdrawal_rate ?? DEFAULT_FI_WITHDRAWAL_RATE
  const runwaySettings = runwaySettingsOf(profile)
  const borrowedByMonth = new Map<number, PlanLoan[]>()
  for (const loan of standaloneLoans) {
    if (loan.borrowed.isZero()) continue
    borrowedByMonth.set(loan.firstAt, [...(borrowedByMonth.get(loan.firstAt) ?? []), loan])
  }

  // A planned purchase the plan could not afford never happens: the asset is
  // not acquired, so its financing must not run either. Recorded once and
  // honoured for every following month — the buy is a one-time transfer, so it
  // is never retried.
  const abandonedAssetIds = new Set<string>()

  // Every plan has a cash balance and every flow runs through it (#331): it
  // opens at the plan's own cash (copied from the profile at creation), and
  // income, transfers, expenses and installments all go through it with the
  // insufficient-funds check applied. There is no way to exclude cash.
  let cashNominal = new Decimal(plan.cash_amount)

  // State-based per-asset balance tracking, stepped a month at a time. A
  // future-start investment is not held yet, so it starts at 0 and its
  // synthetic buy (below) pays the balance in when its month arrives.
  const heldAtPlanStart = (id: string) => isHeldAtPlanStart(assetWindows.get(id), planStartsAt)
  const invBalancesNominal = new Map<string, Decimal>(
    investments.map((i) => [i.id, heldAtPlanStart(i.id) ? new Decimal(i.balance) : DECIMAL_0]),
  )
  // What was paid into each investment and is still in it, for the tax on a
  // withdrawal (#495), by average cost: money paid in adds to it, a withdrawal
  // takes out the same share of it as of the balance, growth leaves it alone.
  // A balance the plan opens with counts as paid in, since its purchase price
  // is not known. Nominal, never inflation-adjusted: tax is due on the nominal
  // gain.
  const costBasisNominal = new Map<string, Decimal>(invBalancesNominal)
  // A not-yet-purchased asset starts at 0; its synthetic buy (plus the
  // lender-funded part, below) brings it to full value in the purchase month.
  const tangValuesNominal = new Map<string, Decimal>(
    tangibleAssets.map((a) => [a.id, heldAtPlanStart(a.id) ? new Decimal(a.value) : DECIMAL_0]),
  )
  // Per-investment lookup so the transfer loop can apply entry/exit fees by
  // asset id without re-scanning the array.
  const investmentsById = new Map<string, ProfileInvestment>(investments.map((i) => [i.id, i]))

  // Monthly growth multipliers, taken once: (1 + yearly rate)^(1/12). An
  // investment grows at its APY net of fees (`effectiveInvestmentApy`). A
  // tangible asset follows inflation, so its real value stays flat, unless it
  // has its own value_over_time rate; floored at 0, a total write-off.
  // Balances stay truly nominal so that transfers, which move nominal amounts
  // between cash, investments and assets, neither create nor destroy wealth.
  const ONE_TWELFTH = new Decimal(1).div(12)
  const investmentMonthlyGrowth = new Map<string, Decimal>(
    investments.map((i) => [
      i.id,
      DECIMAL_1.plus(effectiveInvestmentApy(i).div(100)).pow(ONE_TWELFTH),
    ]),
  )
  // The same at the gross APY: the difference is what the fees take.
  const investmentGrossMonthlyGrowth = new Map<string, Decimal>(
    investments.map((i) => [i.id, DECIMAL_1.plus(new Decimal(i.apy).div(100)).pow(ONE_TWELFTH)]),
  )
  const tangibleMonthlyGrowth = new Map<string, Decimal>(
    tangibleAssets.map((a) => {
      if (a.value_over_time === undefined) return [a.id, planStart.monthly]
      const rate = new Decimal(a.value_rate ?? 0).div(100)
      const signed = a.value_over_time === 'depreciate' ? rate.negated() : rate
      return [a.id, Decimal.max(DECIMAL_1.plus(signed), DECIMAL_0).pow(ONE_TWELFTH)]
    }),
  )

  // Only honor transfers whose endpoints are part of this plan; anything else
  // is ignored (e.g. a transfer referencing an investment that was excluded).
  const knownAssetIds = new Set<string>([
    CASH_ENDPOINT,
    ...investments.map((i) => i.id),
    ...tangibleAssets.map((a) => a.id),
  ])
  // Planned buys/sells belong to their investment, not to the plan's
  // transfer list, so they are never filtered by endpoint. Buys
  // run before the user's transfers so a same-month contribution lands in a
  // live investment, and sells run last so that contribution is swept out
  // with the rest rather than stranded in a liquidated asset.
  const timingTransfers = [
    ...investments.map((i) =>
      plannedTimingTransfers(i, i.balance, assetWindows.get(i.id) ?? emptyWindow),
    ),
    ...tangibleAssets.map((a) =>
      plannedTimingTransfers(a, purchaseCashAmount(a), assetWindows.get(a.id) ?? emptyWindow),
    ),
  ]
  const planTransfers = [
    ...timingTransfers.map((t) => t.start).filter((t): t is Transfer => t !== undefined),
    ...plan.transfers.filter(
      (t) => knownAssetIds.has(t.from_asset_id) && knownAssetIds.has(t.to_asset_id),
    ),
    ...timingTransfers.map((t) => t.exit).filter((t): t is Transfer => t !== undefined),
  ]

  function getBalance(id: string): Decimal {
    if (id === CASH_ENDPOINT) return cashNominal
    if (invBalancesNominal.has(id)) return invBalancesNominal.get(id) ?? DECIMAL_0
    if (tangValuesNominal.has(id)) return tangValuesNominal.get(id) ?? DECIMAL_0
    return DECIMAL_0
  }

  function withdraw(id: string, amount: Decimal): void {
    if (id === CASH_ENDPOINT) {
      cashNominal = cashNominal.minus(amount)
    } else if (invBalancesNominal.has(id)) {
      const balance = invBalancesNominal.get(id) ?? DECIMAL_0
      const basis = costBasisNominal.get(id) ?? DECIMAL_0
      const share = balance.greaterThan(0) ? Decimal.min(amount.div(balance), DECIMAL_1) : DECIMAL_1
      costBasisNominal.set(id, basis.minus(basis.mul(share)))
      invBalancesNominal.set(id, balance.minus(amount))
    } else if (tangValuesNominal.has(id)) {
      tangValuesNominal.set(id, (tangValuesNominal.get(id) ?? DECIMAL_0).minus(amount))
    }
  }

  function deposit(id: string, amount: Decimal): void {
    if (id === CASH_ENDPOINT) {
      cashNominal = cashNominal.plus(amount)
    } else if (invBalancesNominal.has(id)) {
      costBasisNominal.set(id, (costBasisNominal.get(id) ?? DECIMAL_0).plus(amount))
      invBalancesNominal.set(id, (invBalancesNominal.get(id) ?? DECIMAL_0).plus(amount))
    } else if (tangValuesNominal.has(id)) {
      tangValuesNominal.set(id, (tangValuesNominal.get(id) ?? DECIMAL_0).plus(amount))
    }
  }

  // An investment or asset only takes part in transfers from the month it is
  // bought to the month it is sold — money must not flow into one the user has
  // not bought yet, or into one they have already sold. Cash always passes.
  function isEndpointActive(id: string, at: number): boolean {
    const window = assetWindows.get(id)
    if (!window) return true
    return at >= window.startsAt && at <= window.exitsAt
  }

  const addTo = (map: Map<string, Decimal>, id: string, amount: Decimal) =>
    map.set(id, (map.get(id) ?? DECIMAL_0).plus(amount))
  const sumOf = (map: Map<string, Decimal>) =>
    Array.from(map.values()).reduce<Decimal>((sum, v) => sum.plus(v), DECIMAL_0)

  const projection: YearlyProjection[] = []
  // Set when the projection stops: the year it happens in is not finished,
  // so it is not among the years.
  let error: ProjectionError | undefined

  years: for (let year = startYear; year <= endYear; year++) {
    // What each flow pays in each month of this year. Only what runs in the
    // year is listed among its cash flows.
    const incomeSpans = incomes.flatMap((item) => {
      const span = cashFlowSpan(item, new Decimal(item.amount), year, startYear, birth, planStart)
      return span ? [{ item, span }] : []
    })
    const expenseSpans = expenses.flatMap((item) => {
      const span = cashFlowSpan(item, new Decimal(item.amount), year, startYear, birth, planStart)
      return span ? [{ item, span }] : []
    })
    const transferSpans = new Map(
      planTransfers.map((t) => [t.id, transferSpan(t, year, startYear, birth, planStart)]),
    )

    // The year's flows, as paid (nominal) and in today's money (real): each
    // month's amount divided by that month's price level.
    const incomeNominal = new Map<string, Decimal>()
    const incomeReal = new Map<string, Decimal>()
    const expenseNominal = new Map<string, Decimal>()
    const expenseReal = new Map<string, Decimal>()
    const propertyTaxNominal = new Map<string, Decimal>()
    const propertyTaxReal = new Map<string, Decimal>()
    const installmentNominal = new Map<string, Decimal>()
    const installmentReal = new Map<string, Decimal>()
    // What left the source of each of the plan's own transfers this year.
    const transferMovedReal = new Map<string, Decimal>()
    // What each investment loses to fees this year, and each transfer to tax.
    const investmentFeesReal = new Map<string, Decimal>()
    const transferTaxReal = new Map<string, Decimal>()
    const addPositive = (map: Map<string, Decimal>, id: string, amount: Decimal) => {
      if (amount.greaterThan(0)) addTo(map, id, amount)
    }
    const insufficientTransferIds = new Set<string>()
    const insufficientAssetIds = new Set<string>()
    const insufficientExpenseIds = new Set<string>()

    for (let month = year === startYear ? planStart.month : 1; month <= 12; month++) {
      const at = monthIndex(year, month)
      const priceLevel = inflationFactor(planStart, year, month)

      // 1. Growth: the balances held at the start of the month earn it.
      //    The fee drag is what the balance would have grown by at the gross APY.
      for (const [id, balance] of invBalancesNominal) {
        const grown = balance.mul(investmentMonthlyGrowth.get(id) ?? DECIMAL_1)
        const grossGrown = balance.mul(investmentGrossMonthlyGrowth.get(id) ?? DECIMAL_1)
        addPositive(investmentFeesReal, id, grossGrown.minus(grown).div(priceLevel))
        invBalancesNominal.set(id, grown)
      }
      for (const [id, value] of tangValuesNominal) {
        tangValuesNominal.set(id, value.mul(tangibleMonthlyGrowth.get(id) ?? DECIMAL_1))
      }

      // 2. Income into cash up front, so this month's transfers and expenses
      //    can use it. A loan the plan takes on pays its principal in the
      //    month it starts (#322): booked alongside income, not as income, so
      //    it does not lift the savings rate or FI %.
      for (const { item, span } of incomeSpans) {
        const amount = spanMonthAmount(span, planStart, year, month)
        if (amount.isZero()) continue
        addTo(incomeNominal, item.id, amount)
        addTo(incomeReal, item.id, amount.div(priceLevel))
        cashNominal = cashNominal.plus(amount)
      }
      // A loan that repays the loan of a purchase the plan could not afford
      // is not taken out either.
      for (const loan of borrowedByMonth.get(at) ?? []) {
        if (loan.securedBy !== undefined && abandonedAssetIds.has(loan.securedBy)) continue
        cashNominal = cashNominal.plus(loan.borrowed)
      }

      // 3. Transfers, before the cash check: a transfer into cash (drawing
      //    from an investment to fund an expense) then covers that expense
      //    instead of tripping a spurious insufficient-funds warning. Each is
      //    applied atomically: a source short of the amount skips it (no
      //    partial move, no overdraft).
      for (const transfer of planTransfers) {
        const span = transferSpans.get(transfer.id)
        if (span === undefined || month < span.from || month > span.to) continue
        // A recurring "Max" transfer has no amount to spread: it sweeps on its
        // frequency, a yearly one once a year in its first month that year
        // (when within a year is #490's question).
        if (
          transfer.transfer_all &&
          transfer.schedule !== 'one_time' &&
          transfer.frequency === 'yearly' &&
          month !== span.from
        )
          continue
        // The synthetic buy is what makes its asset active, so it is exempt
        // from the endpoint check on the way in.
        const plannedStartFor = plannedBuyAssetId(transfer)
        if (plannedStartFor === undefined) {
          if (
            !isEndpointActive(transfer.from_asset_id, at) ||
            !isEndpointActive(transfer.to_asset_id, at)
          )
            continue
        }
        const source = investmentsById.get(transfer.from_asset_id)
        const gainShare = gainShareOf(
          invBalancesNominal.get(transfer.from_asset_id) ?? DECIMAL_0,
          costBasisNominal.get(transfer.from_asset_id) ?? DECIMAL_0,
        )
        const ownTransfer = plannedStartFor === undefined && !isPlannedSell(transfer)
        if (ownTransfer && !transferMovedReal.has(transfer.id)) {
          transferMovedReal.set(transfer.id, DECIMAL_0)
        }
        const destination = investmentsById.get(transfer.to_asset_id)
        const balance = getBalance(transfer.from_asset_id)
        let legs: TransferLegs | undefined
        if (transfer.transfer_all) {
          // "Max" mode: take whatever the source has when the transfer fires.
          // Sweeping an empty source moves nothing; it is not an error.
          if (balance.lessThanOrEqualTo(0)) continue
          legs = transferLegs(transfer, balance, source, destination, gainShare)
        } else {
          const entered = spanMonthAmount(span, planStart, year, month)
          if (entered.isZero()) continue
          legs = transferLegs(transfer, entered, source, destination, gainShare)
        }
        // A source short of what has to leave it skips the transfer: for an
        // amount to deposit that is the amount with its fees and tax on top.
        if (legs === undefined || balance.lessThan(legs.withdrawn)) {
          if (stopAtFirstError) {
            // A purchase the plan could not fund names what was to be bought.
            const bought =
              plannedStartFor === undefined
                ? undefined
                : (investmentsById.get(plannedStartFor) ??
                  tangibleAssets.find((a) => a.id === plannedStartFor))
            error = {
              year,
              month,
              sourceId: transfer.from_asset_id,
              ...(source && { sourceName: source.name }),
              item: bought
                ? { id: bought.id, name: bought.name }
                : { id: transfer.id, name: transfer.name },
            }
            break years
          }
          if (plannedStartFor !== undefined) {
            insufficientAssetIds.add(plannedStartFor)
            abandonedAssetIds.add(plannedStartFor)
          } else {
            insufficientTransferIds.add(transfer.id)
          }
          continue
        }
        // Source loses what is withdrawn; the destination receives what is
        // left after the fees and the estimated tax, each booked to what it
        // is lost to (`transferLegs`).
        withdraw(transfer.from_asset_id, legs.withdrawn)
        addPositive(investmentFeesReal, transfer.from_asset_id, legs.exitFee.div(priceLevel))
        addPositive(transferTaxReal, transfer.id, legs.tax.div(priceLevel))
        addPositive(investmentFeesReal, transfer.to_asset_id, legs.entryFee.div(priceLevel))
        deposit(transfer.to_asset_id, legs.deposited)
        if (ownTransfer) {
          addTo(transferMovedReal, transfer.id, legs.withdrawn.div(priceLevel))
          // A recurring amount is spread over the months it runs in, so a
          // month is a twelfth of a year's payments; a sweep runs when it runs.
          const occurrences =
            transfer.schedule === 'one_time' || transfer.transfer_all
              ? DECIMAL_1
              : new Decimal(FLOW_PERIODS_PER_YEAR[transfer.frequency ?? 'monthly'])
                  .div(12)
                  .div(transfer.repeat_every ?? 1)
          const so = transferTotals.get(transfer.id)
          transferTotals.set(transfer.id, {
            occurrences: occurrences.plus(so?.occurrences ?? 0),
            firstAt: so?.firstAt ?? at,
            lastAt: at,
            withdrawn: legs.withdrawn.plus(so?.withdrawn ?? 0),
            withdrawnReal: legs.withdrawn.div(priceLevel).plus(so?.withdrawnReal ?? 0),
            exitFee: legs.exitFee.plus(so?.exitFee ?? 0),
            gain: legs.gain.plus(so?.gain ?? 0),
            tax: legs.tax.plus(so?.tax ?? 0),
            entryFee: legs.entryFee.plus(so?.entryFee ?? 0),
            deposited: legs.deposited.plus(so?.deposited ?? 0),
            depositedReal: legs.deposited.div(priceLevel).plus(so?.depositedReal ?? 0),
          })
        }
      }

      // 4. The lender funds the rest of a financed purchase, so the asset is
      //    worth its full price from the purchase month even though only the
      //    down payment left cash. Net worth is unchanged: the financing
      //    liability starts the same month. Runs after the transfers so a
      //    down payment the plan could not afford books nothing at all.
      for (const asset of tangibleAssets) {
        const window = assetWindows.get(asset.id)
        if (!window?.fundsFromCash || at !== window.startsAt) continue
        if (asset.status !== 'financed' || !asset.outstanding_balance) continue
        if (abandonedAssetIds.has(asset.id)) continue
        tangValuesNominal.set(
          asset.id,
          (tangValuesNominal.get(asset.id) ?? DECIMAL_0).plus(
            new Decimal(asset.outstanding_balance),
          ),
        )
      }

      // 5. Installments, property tax and expenses, settled from cash after
      //    the transfers, in that order and the expenses in the order they
      //    are listed. A projection that stops does so at the first of them
      //    cash cannot pay in full. One that carries on flags every expense
      //    paid in a month cash would go negative (installments drain cash
      //    too but aren't blamed) and carries the shortfall: cash stays
      //    negative here, so the next inflow repays it, and is shown as 0
      //    (see the year's aggregation). An abandoned purchase owes nothing
      //    and is taxed on nothing.
      const due: { item: ProjectionError['item']; amount: Decimal }[] = []
      // What a loan pays leaves cash whole. What the loan that repays it
      // covered came in as that loan's principal this month, so it is not
      // listed as an installment: only what cash itself paid is.
      for (const loan of [...standaloneLoans, ...financedLoans]) {
        const { liability, assetId, securedBy, schedule } = loan
        if (securedBy !== undefined && abandonedAssetIds.has(securedBy)) continue
        const paid = schedule.paidByMonth.get(at)
        if (paid === undefined) continue
        const listed = at === loan.settleAt ? paid.minus(loan.covered) : paid
        if (listed.greaterThan(0)) {
          addTo(installmentNominal, liability.id, listed)
          addTo(installmentReal, liability.id, listed.div(priceLevel))
        }
        due.push({
          item: { id: liability.id, name: liability.name, ...(assetId && { assetId }) },
          amount: paid,
        })
      }
      // Property tax is the yearly amount the user entered — deliberately
      // flat, neither inflated nor following the asset's value — paid a
      // twelfth each month the asset is held.
      for (const asset of tangibleAssets) {
        if (!asset.property_tax || abandonedAssetIds.has(asset.id)) continue
        const window = assetWindows.get(asset.id)
        if (window && (at < window.startsAt || at > window.exitsAt)) continue
        const tax = new Decimal(asset.property_tax).div(12)
        addTo(propertyTaxNominal, asset.id, tax)
        addTo(propertyTaxReal, asset.id, tax.div(priceLevel))
        due.push({ item: { id: asset.id, name: asset.name }, amount: tax })
      }
      const paidExpenseIds: string[] = []
      for (const { item, span } of expenseSpans) {
        const amount = spanMonthAmount(span, planStart, year, month)
        if (amount.isZero()) continue
        addTo(expenseNominal, item.id, amount)
        addTo(expenseReal, item.id, amount.div(priceLevel))
        paidExpenseIds.push(item.id)
        due.push({ item: { id: item.id, name: item.name }, amount })
      }
      for (const { item, amount } of due) {
        cashNominal = cashNominal.minus(amount)
        if (stopAtFirstError && cashNominal.lessThan(0)) {
          error = { year, month, sourceId: CASH_ENDPOINT, item }
          break years
        }
      }
      if (cashNominal.lessThan(0)) paidExpenseIds.forEach((id) => insufficientExpenseIds.add(id))
    }

    // 6. Aggregate the year at the end of its December, deflated by the price
    //    level then: (1 + inflation)^(months from the plan's start month).
    const deflationFactor = inflationFactor(planStart, year, 13)
    const investmentsNominal = sumOf(invBalancesNominal)
    const tangibleAssetsTotalNominal = sumOf(tangValuesNominal)
    const outstandingAt = (schedule: LiabilitySchedule) =>
      schedule.outstandingByYear.get(year) ?? DECIMAL_0
    // A loan secured by an asset is the asset's own, or one that repaid it.
    const neverTaken = ({ securedBy }: PlanLoan) =>
      securedBy !== undefined && abandonedAssetIds.has(securedBy)
    const standaloneOutstandingNominal = standaloneLoans.reduce<Decimal>(
      (sum, loan) => (loan.securedBy === undefined ? sum.plus(outstandingAt(loan.schedule)) : sum),
      DECIMAL_0,
    )
    const liabilitiesOutstandingNominal = [...standaloneLoans, ...financedLoans].reduce<Decimal>(
      (sum, loan) =>
        loan.securedBy === undefined || neverTaken(loan)
          ? sum
          : sum.plus(outstandingAt(loan.schedule)),
      standaloneOutstandingNominal,
    )

    // A carried shortfall is not a balance: the year shows cash at 0.
    const cashHeldNominal = Decimal.max(cashNominal, DECIMAL_0)
    const cashReal = cashHeldNominal.div(deflationFactor)
    const investmentsReal = investmentsNominal.div(deflationFactor)
    const liabilitiesReal = liabilitiesOutstandingNominal.div(deflationFactor)
    const tangibleAssetsReal = tangibleAssetsTotalNominal.div(deflationFactor)
    const netWorth = cashReal.plus(investmentsReal).plus(tangibleAssetsReal).minus(liabilitiesReal)

    // Defensive output clamp: balances are conceptually >= 0; any tiny
    // negative residual from Decimal arithmetic or `-0` from
    // `Decimal.minus` would otherwise display as "-EUR 0" via Intl.
    const clampNonNeg = (d: Decimal): number => Math.max(0, d.toNumber())
    const real = (nominal: Decimal): number => nominal.div(deflationFactor).toNumber()

    const investmentsByItem: YearlyProjectionItem[] = investments.map((inv) => ({
      id: inv.id,
      name: inv.name,
      value: clampNonNeg((invBalancesNominal.get(inv.id) ?? DECIMAL_0).div(deflationFactor)),
    }))

    const costBasisByItem: YearlyProjectionItem[] = investments.map((inv) => ({
      id: inv.id,
      name: inv.name,
      value: clampNonNeg((costBasisNominal.get(inv.id) ?? DECIMAL_0).div(deflationFactor)),
    }))

    const tangibleAssetsByItem: YearlyProjectionItem[] = tangibleAssets.map((asset) => ({
      id: asset.id,
      name: asset.name,
      value: clampNonNeg((tangValuesNominal.get(asset.id) ?? DECIMAL_0).div(deflationFactor)),
    }))

    // Every liability, standalone or the loan behind a financed asset, so the
    // rows add up to the total. A loan not yet taken out, paid off, settled by
    // a sale, or behind a purchase the plan could not afford stays listed at 0.
    const liabilitiesByItem: YearlyProjectionItem[] = [
      ...[...standaloneLoans, ...financedLoans].map((loan) => ({
        id: loan.liability.id,
        name: loan.liability.name,
        ...(loan.assetId && { assetId: loan.assetId }),
        value: neverTaken(loan)
          ? 0
          : clampNonNeg(outstandingAt(loan.schedule).div(deflationFactor)),
      })),
    ]

    // 7. Per-year FI % and runway: what the dashboard would read on the
    //    year's closing balances and the recurring flows running as it closes
    //    (docs/product/financial-independence.md, docs/product/runway.md).
    //    Everything here is nominal, so the deflator cancels out of both.
    // The yearly rate of the recurring flows still running in December: what
    // each paid over its months this year, scaled to twelve. A flow that
    // starts mid-year counts in full; one that ended, or happens once, does
    // not count.
    const levelOf = (
      spans: { item: ScheduledCashFlow & { id: string }; span: MonthSpan }[],
      paid: Map<string, Decimal>,
    ): Decimal =>
      spans.reduce<Decimal>(
        (sum, { item, span }) =>
          item.schedule === 'one_time' || span.to !== 12
            ? sum
            : sum.plus((paid.get(item.id) ?? DECIMAL_0).mul(12).div(span.to - span.from + 1)),
        DECIMAL_0,
      )
    const expenseLevelNominal = levelOf(expenseSpans, expenseNominal)
    const incomeLevelNominal = levelOf(incomeSpans, incomeNominal)
    // Each loan as it stands when the year closes: what it still owes and the
    // term it has left.
    const closingLoan = (liability: ProfileLiability, schedule: LiabilitySchedule) => ({
      outstanding_balance: outstandingAt(schedule).toNumber(),
      remaining_term:
        (schedule.periodsLeftByYear.get(year) ?? 0) /
        INSTALLMENT_PERIODS_PER_YEAR[liability.installment_frequency],
      remaining_term_unit: 'years' as const,
    })
    const closingStandalone = standaloneLoans
      .filter((loan) => !neverTaken(loan))
      .map((loan) => ({
        securedBy: loan.securedBy,
        liability: { ...loan.liability, ...closingLoan(loan.liability, loan.schedule) },
      }))
      .filter(({ liability }) => liability.outstanding_balance > 0)
    const closingLiabilities = closingStandalone.map(({ liability }) => liability)
    const closingAssets = tangibleAssets.flatMap((asset): ProfileTangibleAsset[] => {
      const value = (tangValuesNominal.get(asset.id) ?? DECIMAL_0).toNumber()
      if (!(value > 0) || abandonedAssetIds.has(asset.id)) return []
      const financing = financedLoans.find((f) => f.assetId === asset.id)
      const loan = financing && closingLoan(financing.liability, financing.schedule)
      return loan && loan.outstanding_balance > 0
        ? [{ ...asset, value, ...loan }]
        : [{ ...asset, value, status: 'fully_owned' }]
    })
    const investableNominal = cashHeldNominal
      .plus(investmentsNominal)
      .minus(standaloneOutstandingNominal)
    const closingPropertyTax = closingAssets.map((closing) => ({
      assetId: closing.id,
      annual: new Decimal(closing.property_tax ?? 0),
    }))
    // A loan not secured by an asset is left out of the FI outflows: its
    // balance already came off the investable net worth. A loan that repaid
    // an asset's loan is secured as that one was, and counts as it did.
    const securedInstallments = [
      ...closingAssets.filter((closing) => closing.status === 'financed'),
      ...closingStandalone
        .filter(({ securedBy }) => securedBy !== undefined)
        .map(({ liability }) => liability),
    ]
    const fiOutflowsNominal = securedInstallments.reduce<Decimal>(
      (sum, loan) =>
        sum.plus(
          annualizedAmount(
            new Decimal(loan.installment_amount ?? 0),
            loan.installment_frequency ?? 'monthly',
          ),
        ),
      closingPropertyTax.reduce((sum, t) => sum.plus(t.annual), expenseLevelNominal),
    )
    const fiPercent = fiPercentOf(investableNominal, fiOutflowsNominal, fiWithdrawalRate)
    // The drawdown walks months, so it runs only when a year's runway is
    // read: the sidebar reads one year, the charts none.
    let runway: { years: number | undefined } | undefined
    const runwayInputs: RunwayInputs = {
      cash: cashHeldNominal,
      annualExpenses: expenseLevelNominal,
      annualIncome: incomeLevelNominal,
      investments: investments.map((i) => ({
        ...i,
        balance: (invBalancesNominal.get(i.id) ?? DECIMAL_0).toNumber(),
      })),
      tangibleAssets: closingAssets,
      liabilities: closingLiabilities,
      propertyTax: closingPropertyTax,
    }

    const items = (
      list: { id: string; name: string }[],
      amounts: Map<string, Decimal>,
    ): YearlyProjectionItem[] =>
      list.map((item) => ({
        id: item.id,
        name: item.name,
        value: (amounts.get(item.id) ?? DECIMAL_0).toNumber(),
      }))
    const incomesReal = sumOf(incomeReal)
    const expensesReal = sumOf(expenseReal).plus(sumOf(propertyTaxReal))
    const installmentsReal = sumOf(installmentReal)
    const loanItems = [...standaloneLoans, ...financedLoans]

    projection.push({
      year,
      cash: clampNonNeg(cashReal),
      investments: clampNonNeg(investmentsReal),
      tangibleAssets: clampNonNeg(tangibleAssetsReal),
      liabilities: clampNonNeg(liabilitiesReal),
      netWorth: netWorth.toNumber(),
      investmentsByItem,
      costBasisByItem,
      tangibleAssetsByItem,
      liabilitiesByItem,
      totalIncome: incomesReal.toNumber(),
      totalExpenses: expensesReal.toNumber(),
      incomesByItem: items(
        incomeSpans.map(({ item }) => item),
        incomeReal,
      ),
      expensesByItem: items(
        expenseSpans.map(({ item }) => item),
        expenseReal,
      ),
      propertyTaxByItem: items(
        tangibleAssets.filter((a) => propertyTaxReal.has(a.id)),
        propertyTaxReal,
      ),
      installmentsByItem: loanItems.flatMap(({ liability, assetId }) => {
        const paid = installmentReal.get(liability.id)
        if (!paid) return []
        return [
          {
            id: liability.id,
            name: liability.name,
            value: paid.toNumber(),
            ...(assetId && { assetId }),
          },
        ]
      }),
      totalInstallments: installmentsReal.toNumber(),
      investmentFeesByItem: items(
        investments.filter((i) => investmentFeesReal.has(i.id)),
        investmentFeesReal,
      ),
      transferTaxByItem: items(
        plan.transfers.filter((t) => transferTaxReal.has(t.id)),
        transferTaxReal,
      ),
      cashFlow: incomesReal
        .minus(expensesReal)
        .minus(installmentsReal)
        .minus(sumOf(investmentFeesReal))
        .minus(sumOf(transferTaxReal))
        .toNumber(),
      transfersByItem: items(
        plan.transfers.filter((t) => transferMovedReal.has(t.id)),
        transferMovedReal,
      ),
      investableNetWorth: real(investableNominal),
      fiPercent,
      get runwayYears() {
        runway ??= { years: runwayYearsOf(runwayInputs, runwaySettings) }
        return runway.years
      },
      insufficientFundTransferIds: [...insufficientTransferIds],
      insufficientFundAssetIds: [...insufficientAssetIds],
      insufficientFundExpenseIds: [...insufficientExpenseIds],
    })
  }

  return { years: projection, error, transfers: transferTotals }
}
