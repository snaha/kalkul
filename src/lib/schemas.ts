import { _ } from 'svelte-i18n'
import { get } from 'svelte/store'

import Decimal from 'decimal.js'
import { z } from 'zod'

// --- Enum schemas ---

export const frequencySchema = z.enum(['monthly', 'yearly', 'weekly'])
// How many periods of its frequency pass between two payments of a recurring
// flow ("Repeat every 3 months"). Absent means every period.
const repeatEverySchema = z.number().int().min(1).optional()

export const cashFlowStartSchema = z.enum(['immediately', 'at_specific_date', 'when_age_is'])

export const cashFlowEndSchema = z.enum(['never', 'at_specific_date', 'when_age_is'])

export const changeOverTimeSchema = z.enum([
  'none',
  'match_inflation',
  'increase_yearly',
  'decrease_yearly',
])

// One duality for every scheduled money movement — transfers, incomes and
// expenses: a one-time item fires once on a specific month (transaction
// date), a recurring one runs on a frequency between a start and an end.
export const cashFlowScheduleSchema = z.enum(['one_time', 'recurring'])

export const tangibleAssetStatusSchema = z.enum(['fully_owned', 'financed'])

// Unit of `remaining_term` on financed tangible assets and liabilities.
// Absent values are interpreted as `years` (the pre-unit behaviour), so all
// stored data stays valid without a migration.
export const remainingTermUnitSchema = z.enum(['years', 'months'])

export const planStartTypeSchema = z.enum(['now', 'at_specific_date'])

export const planEndTypeSchema = z.enum(['when_age_is', 'at_specific_date'])

// --- Cash flow refinement ---

const cashFlowTemporalRefinement = (
  obj: {
    start: string
    start_year?: number
    start_month?: number
    start_age?: number
    end: string
    end_year?: number
    end_month?: number
    end_age?: number
  },
  ctx: z.RefinementCtx,
) => {
  if (obj.start === 'at_specific_date') {
    if (obj.start_year === undefined)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['start_year'],
        message: get(_)('validation.required_when_start_at_specific_date'),
      })
    if (obj.start_month === undefined)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['start_month'],
        message: get(_)('validation.required_when_start_at_specific_date'),
      })
  }
  if (obj.start === 'when_age_is' && obj.start_age === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['start_age'],
      message: get(_)('validation.required_when_start_when_age_is'),
    })
  }
  if (obj.end === 'at_specific_date') {
    if (obj.end_year === undefined)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end_year'],
        message: get(_)('validation.required_when_end_at_specific_date'),
      })
    if (obj.end_month === undefined)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end_month'],
        message: get(_)('validation.required_when_end_at_specific_date'),
      })
  }
  if (obj.end === 'when_age_is' && obj.end_age === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['end_age'],
      message: get(_)('validation.required_when_end_when_age_is'),
    })
  }
  // A start month after the end month within the same calendar year would
  // silently zero the cash flow in the projection — reject it instead.
  if (
    sameYearMonthsInverted(
      obj.start,
      obj.start_year,
      obj.start_month,
      obj.end,
      obj.end_year,
      obj.end_month,
    )
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['end_month'],
      message: get(_)('validation.end_month_before_start_month'),
    })
  }
  if (ageRangeEmpty(obj.start, obj.start_age, obj.end, obj.end_age)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['end_age'],
      message: get(_)('validation.end_age_not_after_start_age'),
    })
  }
}

// A same-year specific-date range whose start month is after its end month is
// contradictory. Mirrors the check in cashFlowTemporalRefinement above; forms
// use it to constrain the month dropdowns and gate saving before the data
// ever reaches the schema.
export function sameYearMonthsInverted(
  start: string | undefined,
  startYear: number | undefined,
  startMonth: number | undefined,
  end: string | undefined,
  endYear: number | undefined,
  endMonth: number | undefined,
): boolean {
  return (
    start === 'at_specific_date' &&
    end === 'at_specific_date' &&
    startYear !== undefined &&
    startYear === endYear &&
    startMonth !== undefined &&
    endMonth !== undefined &&
    startMonth > endMonth
  )
}

// A range from an age to the same or an earlier age has no month to run: an
// age is reached in the birthday month and an age-based end stops before it
// (docs/product/projections.md). Mirrors the check in cashFlowTemporalRefinement;
// forms gate saving on it and the end-age field shows why.
export function ageRangeEmpty(
  start: string | undefined,
  startAge: number | undefined,
  end: string | undefined,
  endAge: number | undefined,
): boolean {
  return (
    start === 'when_age_is' &&
    end === 'when_age_is' &&
    startAge !== undefined &&
    endAge !== undefined &&
    endAge <= startAge
  )
}

// --- Stored-data repair ---

function isRecord(value: unknown): value is Record<string, unknown> {
  // null check is for raw JSON.parse output, which can legitimately be null.
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function repairCashFlowMonths(flow: unknown): void {
  if (!isRecord(flow)) return
  const { start, start_year, start_month, end, end_year, end_month } = flow
  if (
    typeof start === 'string' &&
    typeof end === 'string' &&
    typeof start_year === 'number' &&
    typeof end_year === 'number' &&
    typeof start_month === 'number' &&
    typeof end_month === 'number' &&
    sameYearMonthsInverted(start, start_year, start_month, end, end_year, end_month)
  ) {
    flow.start_month = end_month
    flow.end_month = start_month
    console.warn(
      `Cash flow "${String(flow.name ?? flow.id ?? 'unknown')}" had its start month after its end month in ${start_year}; swapped the months so the stored data stays valid`,
    )
  }
}

// The timing selector once stored months as 0..11 while the engine reads
// 1..12. Only a stored 0 can be told apart from a correctly stored month, so
// that alone is repaired (to January); 1..11 written by the old selector is
// indistinguishable and left as is. `transaction_month` and `pay_off_month`
// are not listed: their one-time pickers always wrote 1..12.
const TIMING_MONTH_FIELDS = [
  'start_month',
  'end_month',
  'exit_month',
  'purchase_month',
  'sale_month',
] as const

function repairZeroMonths(item: unknown): void {
  if (!isRecord(item)) return
  for (const key of TIMING_MONTH_FIELDS) {
    if (item[key] !== 0) continue
    item[key] = 1
    console.warn(
      `Item "${String(item.name ?? item.id ?? 'unknown')}" had ${key} stored as 0 by the old zero-based timing selector; set it to January (1)`,
    )
  }
}

/** A loan stored with neither an installment nor a term is one repaid at the end. */
function repairRepaymentTerms(loan: unknown): void {
  if (!isRecord(loan) || loan.installment_amount !== 0 || loan.remaining_term !== 0) return
  if (loan.repayment_type !== undefined && loan.repayment_type !== 'amortizing') return
  if (loan.outstanding_balance === 0 && loan.repays_ids === undefined) return
  loan.repayment_type = 'accruing'
  loan.installment_frequency = 'monthly'
}

/**
 * Brings raw parsed JSON up to what the schema and the app now expect, in
 * place, before validation. Run at every ingest point (a localStorage read, a
 * restored backup, a sync from another tab): a blob the schema rejects would
 * make `loadData()` fall back to the empty default profile and overwrite the
 * user's entire dataset on the next persist.
 *
 * Eight repairs today. Data persisted before the same-year month-order rule
 * existed may hold a cash flow whose start month is after its end month, which
 * `storedDataSchema` now rejects; the two months are swapped, so both
 * user-entered values survive and the flow spans the range the user visibly
 * intended instead of silently contributing nothing. Covers every profile list
 * `cashFlowTemporalRefinement` applies to: incomes, expenses and transfers. A
 * timing month stored as 0 by the old zero-based selector becomes January
 * (`repairZeroMonths`). A transfer stored with an empty endpoint, from before
 * the schema required both (#305), is dropped. An entry fee's old payment type
 * becomes a percentage, and a property tax stored as a rate becomes the yearly
 * amount it came to. A start of 'now', which moved with the calendar, starts
 * with the projection. A loan with neither an installment nor a term is repaid
 * at the end. And a plan without a `base` gets its copy of financial
 * data (`materializePlans`).
 */
export function repairStoredData(data: unknown, today = new Date()): unknown {
  if (!isRecord(data)) return data
  const profile = data.profile
  // The month repairs run over the profile's lists and every plan's.
  const owners = [profile, ...(Array.isArray(data.portfolios) ? data.portfolios : [])]
  for (const owner of owners) {
    if (!isRecord(owner)) continue
    for (const key of ['incomes', 'expenses', 'transfers']) {
      const flows = owner[key]
      if (Array.isArray(flows)) for (const flow of flows) repairCashFlowMonths(flow)
    }
    for (const key of PLAN_LIST_KEYS) {
      const items = owner[key]
      if (Array.isArray(items)) for (const item of items) repairZeroMonths(item)
    }
  }
  // A start of 'now' was the month the projection ran in; it starts with the
  // projection.
  for (const owner of [...owners, ...owners.map((o) => (isRecord(o) ? o.base : undefined))]) {
    if (!isRecord(owner)) continue
    for (const key of PLAN_LIST_KEYS) {
      const field = PLANNED_TIMING[key].start
      const items = owner[key]
      if (Array.isArray(items))
        for (const item of items)
          if (isRecord(item) && item[field] === 'now') item[field] = 'immediately'
    }
  }
  // The payment types an entry fee had before it became Fixed / Percentage
  // (ongoing, upfront, 40 / 60) were all percentages. A plan's base holds
  // investments too.
  const bases = owners.map((o) => (isRecord(o) ? o.base : undefined))
  for (const owner of [...owners, ...bases]) {
    if (!isRecord(owner)) continue
    for (const i of Array.isArray(owner.investments) ? owner.investments : [])
      if (isRecord(i) && ['ongoing', 'upfront', 'forty-sixty'].includes(String(i.entry_fee_type)))
        i.entry_fee_type = 'percentage'
    for (const loans of [owner.liabilities, owner.tangible_assets])
      if (Array.isArray(loans)) loans.forEach(repairRepaymentTerms)
    // Property tax was a percentage of the asset's value before it became a
    // yearly amount: keep what that rate came to.
    if (!Array.isArray(owner.tangible_assets)) continue
    for (const a of owner.tangible_assets) {
      if (!isRecord(a) || typeof a.property_tax_rate !== 'number') continue
      if (typeof a.value === 'number' && a.property_tax_rate > 0)
        a.property_tax = new Decimal(a.value).times(a.property_tax_rate).div(100).toNumber()
      delete a.property_tax_rate
    }
  }
  if (isRecord(profile)) {
    // Transfers stored before endpoint ids were required (#305): an unfinished
    // card carries an empty endpoint and would otherwise fail the whole load.
    if (Array.isArray(profile.transfers))
      profile.transfers = profile.transfers.filter((t) => {
        if (!isRecord(t) || (t.from_asset_id !== '' && t.to_asset_id !== '')) return true
        console.warn(
          `Transfer "${String(t.name ?? t.id ?? 'unknown')}" was stored without both endpoints; dropped it so the stored data stays valid`,
        )
        return false
      })
    materializePlans(profile, data.portfolios)
    const thisMonth = today.getFullYear() * 12 + today.getMonth() + 1
    const birth =
      typeof profile.birth_date === 'string'
        ? {
            year: Number(profile.birth_date.slice(0, 4)),
            month: Number(profile.birth_date.slice(5, 7)),
          }
        : undefined
    stripPlannedTiming(profile, thisMonth, birth)
    // A plan's base is financial data too: left with timing, `isPlanOutdated`
    // would read the strip as a change the user made.
    if (Array.isArray(data.portfolios))
      for (const plan of data.portfolios)
        if (isRecord(plan) && isRecord(plan.base))
          stripPlannedTiming(plan.base, thisMonth, birth, false)
  }
  return data
}

/**
 * The month (`year * 12 + month`) a dated or age-bound edge of `item` falls
 * in, or undefined when the edge is open or cannot be placed. A year without
 * a month means its first month for a start and its last for an end.
 */
function edgeMonth(
  item: Record<string, unknown>,
  edge: string,
  birth: { year: number; month: number } | undefined,
  isEnd: boolean,
): number | undefined {
  const storedMonth = item[`${edge}_month`]
  const month = typeof storedMonth === 'number' ? storedMonth : isEnd ? 12 : 1
  const year = item[`${edge}_year`]
  const age = item[`${edge}_age`]
  if (item[edge] === 'at_specific_date' && typeof year === 'number') return year * 12 + month
  // An age is reached in the birthday month; an end at an age stops before it.
  if (item[edge] === 'when_age_is' && birth !== undefined && typeof age === 'number')
    return (birth.year + age) * 12 + birth.month - (isEnd ? 1 : 0)
  return undefined
}

/**
 * Leaves `owner` (a profile, or a plan's `base`) with only the items running
 * in `thisMonth`, each set to running, so it passes `profileSchema`. A
 * one-time item, one that starts later or one that ended, was sold or was
 * paid off earlier is dropped: it is not something the user has today. Runs
 * after `materializePlans`, so the plans keep their copies with the timing.
 * Transitional, see docs/product/projections.md.
 */
function stripPlannedTiming(
  owner: Record<string, unknown>,
  thisMonth: number,
  birth: { year: number; month: number } | undefined,
  warn = true,
): void {
  for (const key of PLAN_LIST_KEYS) {
    const items = owner[key]
    if (!Array.isArray(items)) continue
    owner[key] = items.filter((item) => {
      if (!isRecord(item) || plannedTimingField(key, item) === undefined) return true
      const name = String(item.name ?? item.id ?? 'unknown')
      const { start, end, openEnd } = PLANNED_TIMING[key]
      const startsAt = edgeMonth(item, start, birth, false)
      const endsAt = edgeMonth(item, end, birth, true)
      const gone =
        item.schedule === 'one_time'
          ? 'was one-time'
          : startsAt !== undefined && startsAt > thisMonth
            ? 'has not started yet'
            : endsAt !== undefined && endsAt < thisMonth
              ? 'has already ended'
              : undefined
      if (gone !== undefined) {
        if (warn) console.warn(`${key}: "${name}" ${gone}; dropped it from financial data`)
        return false
      }
      const flow = key === 'incomes' || key === 'expenses' || key === 'transfers'
      if (item[start] !== undefined && item[start] !== 'immediately') {
        if (flow) item[start] = 'immediately'
        else delete item[start]
      }
      if (item[end] !== undefined) {
        if (flow) item[end] = openEnd
        else delete item[end]
      }
      for (const edge of [start, end])
        for (const suffix of DATED_SUFFIXES) delete item[edge + suffix]
      delete item.transaction_year
      delete item.transaction_month
      if (warn)
        console.warn(
          `${key}: "${name}" carried planned timing; financial data now has it as running`,
        )
      return true
    })
  }
}

const INCLUDED_IDS: Record<PlanListKey, string> = {
  investments: 'included_investment_ids',
  tangible_assets: 'included_tangible_asset_ids',
  liabilities: 'included_liability_ids',
  incomes: 'included_income_ids',
  expenses: 'included_expense_ids',
  transfers: 'included_transfer_ids',
}

/**
 * A plan used to pick financial-data items by id (`included_*_ids`, unset =
 * all) and keep its own in the profile's lists under its `plan_id`; it now
 * holds a copy of everything it projects. A plan without a `base` gets the
 * items it included plus its own, its opening cash, and the financial data of
 * the moment as its base. Items of a deleted plan are dropped, so none of them
 * turns into financial data. Transitional, see docs/product/projections.md.
 */
function materializePlans(profile: Record<string, unknown>, portfolios: unknown): void {
  const plans = Array.isArray(portfolios) ? portfolios.filter(isRecord) : []
  const cash = typeof profile.cash_amount === 'number' ? profile.cash_amount : 0
  const items = Object.fromEntries(
    PLAN_LIST_KEYS.map((key) => [
      key,
      Array.isArray(profile[key]) ? profile[key].filter(isRecord) : [],
    ]),
  ) as Record<PlanListKey, Record<string, unknown>[]>
  const shared = Object.fromEntries(
    PLAN_LIST_KEYS.map((key) => [key, items[key].filter((it) => it.plan_id === undefined)]),
  )
  for (const plan of plans) {
    if (isRecord(plan.base)) continue
    for (const key of PLAN_LIST_KEYS) {
      const included = plan[INCLUDED_IDS[key]]
      const ids = Array.isArray(included) ? new Set(included) : undefined
      const copied = items[key]
        .filter(
          (it) =>
            it.plan_id === plan.id ||
            (it.plan_id === undefined && (ids === undefined || ids.has(it.id))),
        )
        .map(({ plan_id: _, ...rest }) => rest)
      // Items the plan already held (from the interim shape where a plan
      // listed only its own items) win over the copies: one under a
      // financial-data id is the plan's edit of that item.
      const own = Array.isArray(plan[key]) ? plan[key].filter(isRecord) : []
      plan[key] = [
        ...copied.map((c) => own.find((o) => o.id === c.id) ?? c),
        ...own.filter((o) => !copied.some((c) => c.id === o.id)),
      ]
      delete plan[INCLUDED_IDS[key]]
    }
    if (typeof plan.cash_amount !== 'number') plan.cash_amount = cash
    plan.base = { cash_amount: cash, ...shared }
  }
  for (const key of PLAN_LIST_KEYS) if (profile[key] !== undefined) profile[key] = shared[key]
}

// A timing edge ('start' or 'end') is complete only once the mode-specific
// field is filled — otherwise the projection would silently fall back to the
// plan's first year. Mirrors cashFlowTemporalRefinement above; forms use it
// to gate saving before the data ever reaches the schema.
export function timingComplete(
  mode: CashFlowStart | CashFlowEnd,
  year: number | undefined,
  month: number | undefined,
  age: number | undefined,
): boolean {
  if (mode === 'at_specific_date') return year !== undefined && month !== undefined
  if (mode === 'when_age_is') return age !== undefined
  return true
}

// Incomes and expenses share one shape; the two names are kept so call sites
// read naturally.
const cashFlowSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    amount: z.number(),
    // One-time items fire on the transaction date only; recurring ones carry
    // the frequency/start/end/change_over_time machinery. Defaults to
    // recurring so data stored before the schedule existed keeps parsing.
    schedule: cashFlowScheduleSchema.default('recurring'),
    // one-time fields
    transaction_year: z.number().optional(),
    transaction_month: z.number().optional(),
    // recurring fields: the flow repeats every `repeat_every` (absent = 1)
    // periods of `frequency`, e.g. every 3 months.
    frequency: frequencySchema.optional(),
    repeat_every: repeatEverySchema,
    start: cashFlowStartSchema.optional(),
    start_year: z.number().optional(),
    start_month: z.number().optional(),
    start_age: z.number().optional(),
    end: cashFlowEndSchema.optional(),
    end_year: z.number().optional(),
    end_month: z.number().optional(),
    end_age: z.number().optional(),
    // Independent toggle: grows the nominal amount with the plan's inflation
    // rate each year. Compounds with change_over_time (e.g. a salary that's
    // both inflation-adjusted and gets a 2% real raise). For one-time items
    // the amount scales from plan start to the transaction year instead.
    inflation_adjusted: z.boolean().optional(),
    change_over_time: changeOverTimeSchema.optional(),
    change_percentage: z.number().optional(),
  })
  .superRefine((obj, ctx) => {
    if (obj.schedule === 'one_time') {
      if (obj.transaction_year === undefined)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['transaction_year'],
          message: get(_)('validation.required_for_one_time_cash_flow'),
        })
      if (obj.transaction_month === undefined)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['transaction_month'],
          message: get(_)('validation.required_for_one_time_cash_flow'),
        })
      return
    }
    if (obj.frequency === undefined)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['frequency'],
        message: get(_)('validation.required_for_recurring_cash_flow'),
      })
    if (obj.start === undefined)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['start'],
        message: get(_)('validation.required_for_recurring_cash_flow'),
      })
    if (obj.end === undefined)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end'],
        message: get(_)('validation.required_for_recurring_cash_flow'),
      })
    if (obj.change_over_time === undefined)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['change_over_time'],
        message: get(_)('validation.required_for_recurring_cash_flow'),
      })
    if (obj.start !== undefined && obj.end !== undefined) {
      cashFlowTemporalRefinement(
        {
          start: obj.start,
          start_year: obj.start_year,
          start_month: obj.start_month,
          start_age: obj.start_age,
          end: obj.end,
          end_year: obj.end_year,
          end_month: obj.end_month,
          end_age: obj.end_age,
        },
        ctx,
      )
    }
  })

export const incomeSchema = cashFlowSchema
export const expenseSchema = cashFlowSchema

/**
 * Planned-timing edge check for investments (`start`/`exit`) and tangible
 * assets (`purchase`/`sale`). Same rule as cashFlowTemporalRefinement, but
 * those lists use their own field prefixes, so the paths are passed in.
 */
function refineTimingEdge(
  ctx: z.RefinementCtx,
  edge: 'start' | 'end',
  prefix: string,
  mode: CashFlowStart | CashFlowEnd | undefined,
  year: number | undefined,
  month: number | undefined,
  age: number | undefined,
): void {
  if (mode === 'at_specific_date') {
    // Resolved only when there is an issue to report. The store parses stored
    // data at module load, before the app has set a locale, and asking
    // svelte-i18n for a message there throws — building one up front failed
    // the load of data that was perfectly valid, dropping the whole profile
    // back to the empty default.
    const message = () =>
      edge === 'start'
        ? get(_)('validation.required_when_start_at_specific_date')
        : get(_)('validation.required_when_end_at_specific_date')
    if (year === undefined)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [`${prefix}_year`], message: message() })
    if (month === undefined)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [`${prefix}_month`], message: message() })
  }
  if (mode === 'when_age_is' && age === undefined) {
    const message =
      edge === 'start'
        ? get(_)('validation.required_when_start_when_age_is')
        : get(_)('validation.required_when_end_when_age_is')
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: [`${prefix}_age`], message })
  }
}

export const feeTypeSchema = z.enum(['percentage', 'fixed'])

export const profileInvestmentSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    balance: z.number(),
    apy: z.number(),
    // Total expense ratio (annual %): drag on compounding APY.
    ter: z.number().optional(),
    // Entry fee charged when money is transferred INTO this investment. Can be
    // a fixed currency amount (the default) or a percentage of the deposit.
    entry_fee: z.number().optional(),
    entry_fee_type: feeTypeSchema.optional(),
    // Exit fee charged when money is transferred OUT of this investment. Can
    // be a percentage of the withdrawal or a fixed currency amount.
    exit_fee: z.number().optional(),
    exit_fee_type: feeTypeSchema.optional(),
    // Planned timing. An absent start means the investment is already held from
    // the plan's first year; an absent exit means it is held for the whole plan.
    // When the start is in the future the initial amount is bought out of cash;
    // an exit liquidates the balance back into cash.
    start: cashFlowStartSchema.optional(),
    start_year: z.number().optional(),
    start_month: z.number().optional(),
    start_age: z.number().optional(),
    exit: cashFlowEndSchema.optional(),
    exit_year: z.number().optional(),
    exit_month: z.number().optional(),
    exit_age: z.number().optional(),
  })
  .superRefine((obj, ctx) => {
    refineTimingEdge(
      ctx,
      'start',
      'start',
      obj.start,
      obj.start_year,
      obj.start_month,
      obj.start_age,
    )
    refineTimingEdge(ctx, 'end', 'exit', obj.exit, obj.exit_year, obj.exit_month, obj.exit_age)
  })

export const valueOverTimeSchema = z.enum(['appreciate', 'depreciate'])

// How a loan is repaid. Absent means amortizing: each installment pays the
// interest and part of the balance. An interest-only loan pays each period's
// interest, an accruing one adds it to the balance; both owe the balance at the
// end, and neither reads `installment_amount`.
export const repaymentTypeSchema = z.enum(['amortizing', 'interest_only', 'accruing'])

// When a liability is settled. Absent (or 'at_term') amortizes it for its whole
// term; 'at_specific_date' pays whatever is left in that month.
export const liabilityPayOffSchema = z.enum(['at_term', 'at_specific_date'])

/**
 * The month a loan was taken out, as two fields. It is a date of the contract,
 * not planned timing, so financial data holds it: a yearly installment falls
 * in this month every year (docs/product/projections.md). A year without a
 * month, or a month without a year, names no month.
 */
function refineTakenOut(
  ctx: z.RefinementCtx,
  year: number | undefined,
  month: number | undefined,
): void {
  if ((year === undefined) === (month === undefined)) return
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    path: [year === undefined ? 'taken_out_year' : 'taken_out_month'],
    message: get(_)('validation.required_with_loan_start'),
  })
}

/** An accruing loan adds its interest monthly. */
function refineRepaymentType(
  ctx: z.RefinementCtx,
  type: z.infer<typeof repaymentTypeSchema> | undefined,
  frequency: z.infer<typeof frequencySchema> | undefined,
): void {
  if (type !== 'accruing' || frequency === undefined || frequency === 'monthly') return
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    path: ['installment_frequency'],
    message: get(_)('validation.accruing_is_monthly'),
  })
}

/**
 * Whether a loan says how it is paid down: one repaid in installments needs an
 * installment or a term, the other types neither.
 */
export function hasRepaymentTerms(loan: {
  repayment_type?: z.infer<typeof repaymentTypeSchema>
  installment_amount?: number
  remaining_term?: number
}): boolean {
  if (loan.repayment_type === 'interest_only' || loan.repayment_type === 'accruing') return true
  return (loan.installment_amount ?? 0) > 0 || (loan.remaining_term ?? 0) > 0
}

function refineRepaymentTerms(
  ctx: z.RefinementCtx,
  loan: Parameters<typeof hasRepaymentTerms>[0],
): void {
  if (hasRepaymentTerms(loan)) return
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    path: ['installment_amount'],
    message: get(_)('validation.installment_or_term'),
  })
}

/** A pay-off at a specific date names its year and its month. */
function refinePayOff(
  ctx: z.RefinementCtx,
  payOff: z.infer<typeof liabilityPayOffSchema> | undefined,
  year: number | undefined,
  month: number | undefined,
): void {
  if (payOff !== 'at_specific_date') return
  const message = () => get(_)('validation.required_when_pay_off_at_specific_date')
  if (year === undefined)
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['pay_off_year'], message: message() })
  if (month === undefined)
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['pay_off_month'], message: message() })
}

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isRealCalendarDate)

// The day a loan's `outstanding_balance` and `remaining_term` are from. Only
// financial data reads it: a plan's loans stand as of the plan's start.
const balanceDateSchema = dateOnlySchema.optional()

export const profileTangibleAssetSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    value: z.number(),
    status: tangibleAssetStatusSchema,
    outstanding_balance: z.number().optional(),
    balance_date: balanceDateSchema,
    // Cash paid at purchase, carried only inside a projection: the plan dialog
    // asks for it and keeps the balance owed at the price less this. Financial
    // data knows only the balance owed; `profileSchema` rejects it there.
    down_payment: z.number().optional(),
    installment_frequency: frequencySchema.optional(),
    annual_rate: z.number().optional(),
    repayment_type: repaymentTypeSchema.optional(),
    installment_amount: z.number().optional(),
    remaining_term: z.number().optional(),
    remaining_term_unit: remainingTermUnitSchema.optional(),
    // The month the financing was taken out (see `refineTakenOut`).
    taken_out_year: z.number().int().optional(),
    taken_out_month: z.number().int().min(1).max(12).optional(),
    // A planned pay-off of the financing while the asset is kept, as on a
    // standalone liability. Planned, so only a projection carries it;
    // `profileSchema` rejects it in financial data.
    pay_off: liabilityPayOffSchema.optional(),
    pay_off_year: z.number().int().optional(),
    pay_off_month: z.number().int().min(1).max(12).optional(),
    // Planned timing. An absent purchase means the asset is already owned from
    // the plan's first year; an absent sale means it is kept for the whole
    // plan. A future purchase is paid out of cash (the down payment only when
    // financed); a sale puts the asset's value into cash and settles the loan.
    purchase: cashFlowStartSchema.optional(),
    purchase_year: z.number().optional(),
    purchase_month: z.number().optional(),
    purchase_age: z.number().optional(),
    sale: cashFlowEndSchema.optional(),
    sale_year: z.number().optional(),
    sale_month: z.number().optional(),
    sale_age: z.number().optional(),
    // Nominal annual change of the asset's value, replacing the default
    // inflation tracking when set.
    value_over_time: valueOverTimeSchema.optional(),
    value_rate: z.number().optional(),
    // Yearly tax on the asset, an amount in the profile's currency, paid from
    // cash every year the asset is held.
    property_tax: z.number().min(0).optional(),
  })
  .superRefine((obj, ctx) => {
    refineTimingEdge(
      ctx,
      'start',
      'purchase',
      obj.purchase,
      obj.purchase_year,
      obj.purchase_month,
      obj.purchase_age,
    )
    refineTimingEdge(ctx, 'end', 'sale', obj.sale, obj.sale_year, obj.sale_month, obj.sale_age)
    refineTakenOut(ctx, obj.taken_out_year, obj.taken_out_month)
    refineRepaymentType(ctx, obj.repayment_type, obj.installment_frequency)
    refinePayOff(ctx, obj.pay_off, obj.pay_off_year, obj.pay_off_month)
    if (obj.status === 'financed') {
      if (obj.outstanding_balance === undefined)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['outstanding_balance'],
          message: get(_)('validation.required_when_financed'),
        })
      if (obj.installment_frequency === undefined)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['installment_frequency'],
          message: get(_)('validation.required_when_financed'),
        })
      if (obj.annual_rate === undefined)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['annual_rate'],
          message: get(_)('validation.required_when_financed'),
        })
      if (obj.installment_amount === undefined)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['installment_amount'],
          message: get(_)('validation.required_when_financed'),
        })
      if (obj.remaining_term === undefined)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['remaining_term'],
          message: get(_)('validation.required_when_financed'),
        })
      if (
        (obj.outstanding_balance ?? 0) > 0 &&
        obj.installment_amount !== undefined &&
        obj.remaining_term !== undefined
      )
        refineRepaymentTerms(ctx, obj)
    }
  })

export const repaysPrincipalSchema = z.enum(['what_is_owed', 'specific_amount'])
const repaysKeepsSchema = z.enum(['term', 'installment'])

export const profileLiabilitySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    outstanding_balance: z.number(),
    balance_date: balanceDateSchema,
    installment_frequency: frequencySchema,
    annual_rate: z.number(),
    repayment_type: repaymentTypeSchema.optional(),
    installment_amount: z.number(),
    remaining_term: z.number(),
    remaining_term_unit: remainingTermUnitSchema.optional(),
    // Planned timing. An absent start means the loan runs from the plan's first
    // month; a later start defers it until its month.
    start: cashFlowStartSchema.optional(),
    start_year: z.number().optional(),
    start_month: z.number().optional(),
    start_age: z.number().optional(),
    // When the loan is settled. Absent/'at_term' amortizes for the whole term;
    // 'at_specific_date' pays the remaining balance off in that month.
    pay_off: liabilityPayOffSchema.optional(),
    pay_off_year: z.number().optional(),
    pay_off_month: z.number().optional(),
    // The month the loan was taken out (see `refineTakenOut`). Read for debt
    // the user already carries; a loan a projection takes on starts at `start`.
    taken_out_year: z.number().int().optional(),
    taken_out_month: z.number().int().min(1).max(12).optional(),
    // What secures the loan: ids of tangible assets (docs/product/loans.md,
    // "What secures a loan"). Absent means nothing, or on a loan that repays
    // others, what secures those.
    secured_by: z.array(z.string()).optional(),
    // The loans this one repays: ids of liabilities of the same plan, and of
    // financed tangible assets for the loans behind them. They are paid off in
    // this loan's start month (docs/product/projections.md, "A loan may repay
    // other loans"). Planned, so only a loan a projection takes on carries it;
    // `profileSchema` rejects it in financial data.
    repays_ids: z.array(z.string()).optional(),
    // What this loan borrows while it repays others: what they owe then
    // (absent), with `outstanding_balance` not read, or `outstanding_balance`.
    repays_principal: repaysPrincipalSchema.optional(),
    // Which of the term and the installment stays as stored while the
    // principal follows what is owed; the other follows. The term when absent.
    repays_keeps: repaysKeepsSchema.optional(),
  })
  .superRefine((obj, ctx) => {
    refineTimingEdge(
      ctx,
      'start',
      'start',
      obj.start,
      obj.start_year,
      obj.start_month,
      obj.start_age,
    )
    refineTakenOut(ctx, obj.taken_out_year, obj.taken_out_month)
    refineRepaymentType(ctx, obj.repayment_type, obj.installment_frequency)
    refinePayOff(ctx, obj.pay_off, obj.pay_off_year, obj.pay_off_month)
    // The balance of a loan that repays others may not be read.
    if (obj.outstanding_balance > 0 || (obj.repays_ids ?? []).length > 0)
      refineRepaymentTerms(ctx, obj)
  })

// --- Snapshots ---

// Whether a shape-valid `YYYY-MM-DD` string names an existing calendar day:
// `Date.UTC` rolls out-of-range components over (month 13 → January), so the
// date is real exactly when the round-trip leaves every component unchanged.
function isRealCalendarDate(dateOnly: string): boolean {
  const [year, month, day] = dateOnly.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  )
}

// A point-in-time record of a user's finances: every balance that makes up net
// worth, plus the recurring cash flows that were running on the date. The
// profile itself holds the figures as they stood on the most recent snapshot's
// date, except its loans, which carry their own (`balance_date`); the dashboard
// projects them forward to today for display. Snapshots are
// what the History chart plots, what the History page's table lists, and what
// Quick update diffs "today" against.
//
// Only the values that move over time are recorded. Everything descriptive — an
// investment's name and APY, an income's tax rate and start/end window — stays
// on the profile, so a snapshot never has to be kept in sync with an edit that
// changed no figure.
// What a snapshot records of a recurring income or expense.
const snapshotCashFlowSchema = z.object({
  id: z.string(),
  amount: z.number(),
  frequency: frequencySchema,
  repeat_every: repeatEverySchema,
})

export const snapshotSchema = z.object({
  // Date-only ISO string (`YYYY-MM-DD`) the balances were recorded on. The
  // format is enforced, not just documented: snapshot ordering, the staleness
  // check and the elapsed-day count all compare these strings
  // lexicographically, which only works for zero-padded date-only values.
  // The components must also form a real calendar date — a shape-valid
  // `2026-13-40` would sort past December and roll into another month when
  // parsed, silently shifting history.
  date: dateOnlySchema,
  // A missing `cash_amount`, an investment entry with no `balance`, or a
  // tangible asset entry with no `value`, records an unknown figure:
  // `resolveSnapshots` in `snapshots.ts` calculates it on read. An investment
  // or asset with no entry at all was not held.
  cash_amount: z.number().optional(),
  investments: z.array(z.object({ id: z.string(), balance: z.number().optional() })).optional(),
  // Financed assets carry their debt alongside the value so a snapshot's net
  // worth can be computed without consulting the current profile. The remaining
  // term rides along with every recorded debt: it moves with the balance —
  // each installment comes off both — so restoring one without the other would
  // restart the loan's clock. So does the unit the term is stated in: 25 read in
  // months is not 25 years, and a loan restated in the other unit since would
  // otherwise reinterpret the recorded number.
  tangible_assets: z
    .array(
      z.object({
        id: z.string(),
        value: z.number().optional(),
        outstanding_balance: z.number().optional(),
        remaining_term: z.number().optional(),
        remaining_term_unit: remainingTermUnitSchema.optional(),
      }),
    )
    .optional(),
  liabilities: z
    .array(
      z.object({
        id: z.string(),
        outstanding_balance: z.number(),
        remaining_term: z.number().optional(),
        remaining_term_unit: remainingTermUnitSchema.optional(),
      }),
    )
    .optional(),
  // Recurring cash flows as they stood on the date. On the newest snapshot they
  // are the profile's as of its last save (`withSavedSnapshot`). Both the
  // amount and the frequency are recorded: a salary that went from 4,000
  // monthly to 48,000 yearly is the same money, and the History page would
  // otherwise show it as a twelvefold raise.
  incomes: z.array(snapshotCashFlowSchema).optional(),
  expenses: z.array(snapshotCashFlowSchema).optional(),
})

/**
 * Snapshots in the order everything downstream assumes: date-ascending, one
 * entry per date. The history series takes the last point as the baseline its
 * projected tail runs from, and the chart keys its dots by date — an unsorted
 * or duplicated list (a hand-edited backup, a file from another tool) would
 * project from the wrong point and crash the keyed `{#each}`.
 *
 * Later entries win, matching `upsertSnapshot`: a day's balances are recorded
 * once, and the last word on a date is the current one.
 */
export function normalizeSnapshots(snapshots: Snapshot[]): Snapshot[] {
  const byDate = new Map<string, Snapshot>()
  for (const snapshot of snapshots) byDate.set(snapshot.date, snapshot)
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
}

export const transferSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    from_asset_id: z
      .string()
      .min(1, { error: () => get(_)('validation.transfer_endpoint_required') }),
    to_asset_id: z
      .string()
      .min(1, { error: () => get(_)('validation.transfer_endpoint_required') }),
    amount: z.number(),
    // When true, ignore `amount` and transfer the source's full available
    // balance at the time of execution.
    transfer_all: z.boolean().optional(),
    // Which end `amount` is entered at: what leaves the source ('withdraw',
    // the default), with the fees and the tax coming off it on the way, or
    // what reaches the destination ('deposit'), with the source giving up
    // that plus the fees and the tax (`transferLegs`). A "Max" transfer
    // sweeps the source either way.
    amount_basis: z.enum(['withdraw', 'deposit']).optional(),
    // Pay an estimated tax when the transfer leaves an investment: `tax_rate`
    // % of the gain share of what leaves: what the investment holds beyond
    // its cost basis, what was paid in and is still in it (`gainShareOf`).
    deduct_tax: z.boolean().optional(),
    tax_rate: z.number().min(0).max(100).optional(),
    // Independent toggle: grows the nominal amount with the plan's inflation
    // rate. For one-time transfers, scales from plan start to the transaction
    // year. For recurring transfers, compounds yearly alongside change_over_time.
    inflation_adjusted: z.boolean().optional(),
    schedule: cashFlowScheduleSchema,
    // one-time fields
    transaction_year: z.number().optional(),
    transaction_month: z.number().optional(),
    // recurring fields (mirror income/expense temporal shape)
    frequency: frequencySchema.optional(),
    repeat_every: repeatEverySchema,
    start: cashFlowStartSchema.optional(),
    start_year: z.number().optional(),
    start_month: z.number().optional(),
    start_age: z.number().optional(),
    end: cashFlowEndSchema.optional(),
    end_year: z.number().optional(),
    end_month: z.number().optional(),
    end_age: z.number().optional(),
    change_over_time: changeOverTimeSchema.optional(),
    change_percentage: z.number().optional(),
  })
  .superRefine((obj, ctx) => {
    if (obj.from_asset_id === obj.to_asset_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to_asset_id'],
        message: get(_)('validation.transfer_same_endpoints'),
      })
    }
    if (obj.deduct_tax && obj.tax_rate === undefined)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['tax_rate'],
        message: get(_)('validation.required_when_deduct_tax'),
      })
    if (obj.schedule === 'one_time') {
      if (obj.transaction_year === undefined)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['transaction_year'],
          message: get(_)('validation.required_for_one_time_transfer'),
        })
      if (obj.transaction_month === undefined)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['transaction_month'],
          message: get(_)('validation.required_for_one_time_transfer'),
        })
    } else {
      if (obj.frequency === undefined)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['frequency'],
          message: get(_)('validation.required_for_recurring_transfer'),
        })
      if (obj.start === undefined)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['start'],
          message: get(_)('validation.required_for_recurring_transfer'),
        })
      if (obj.end === undefined)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['end'],
          message: get(_)('validation.required_for_recurring_transfer'),
        })
      if (obj.change_over_time === undefined)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['change_over_time'],
          message: get(_)('validation.required_for_recurring_transfer'),
        })
      if (obj.start !== undefined && obj.end !== undefined) {
        cashFlowTemporalRefinement(
          {
            start: obj.start,
            start_year: obj.start_year,
            start_month: obj.start_month,
            start_age: obj.start_age,
            end: obj.end,
            end_year: obj.end_year,
            end_month: obj.end_month,
            end_age: obj.end_age,
          },
          ctx,
        )
      }
    }
  })

/** The 4% rule: the withdrawal rate the FI number assumes until the user sets one. */
export const DEFAULT_FI_WITHDRAWAL_RATE = 4

// Mirrors the supported locales in `src/lib/locales/index.ts` — keep the two
// lists in sync.
export const languageSchema = z.enum(['en', 'cs'])

export const profileFieldsSchema = z.object({
  name: z.string(),
  email: z.string(),
  // The month and year the user entered, as YYYY-MM-DD: an age is reached in
  // the birth month, so the month must be there and in range.
  birth_date: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/)
    .optional(),
  location: z.string().optional(),
  currency: z.string().optional(),
  // UI language preference.
  language: languageSchema.optional(),
  // Usage/license terms accepted in the first Get started step. Persisted so
  // navigating Back does not force the user to accept them again.
  terms_accepted: z.boolean().optional(),
  cash_amount: z.number().optional(),
  has_investments: z.boolean().optional(),
  has_tangible_assets: z.boolean().optional(),
  has_liabilities: z.boolean().optional(),
  investments: z.array(profileInvestmentSchema).optional(),
  tangible_assets: z.array(profileTangibleAssetSchema).optional(),
  liabilities: z.array(profileLiabilitySchema).optional(),
  incomes: z.array(incomeSchema).optional(),
  expenses: z.array(expenseSchema).optional(),
  transfers: z.array(transferSchema).optional(),
  // Percent of the portfolio withdrawn a year behind the Financial independence
  // number (`getFiNumber`); absent means `DEFAULT_FI_WITHDRAWAL_RATE`.
  fi_withdrawal_rate: z.number().positive().max(100).optional(),
  // The Runway card's drawdown switches (`src/lib/runway.ts`), one flat field
  // each like `fi_withdrawal_rate`; absent means that switch's default.
  runway_withdraw_investments: z.boolean().optional(),
  runway_investment_growth: z.boolean().optional(),
  runway_investment_tax_rate: z.number().min(0).max(100).optional(),
  runway_include_income: z.boolean().optional(),
  runway_sell_tangible_assets: z.boolean().optional(),
  runway_tangible_asset_growth: z.boolean().optional(),
  runway_tangible_asset_tax_rate: z.number().min(0).max(100).optional(),
  // Normalized on the way in, so every entry point — a fresh load, a restored
  // backup, cross-tab sync, a store write — hands the rest of the app a sorted,
  // one-per-date list. `.overwrite` rather than `.transform`: it does not change
  // the inferred type, so `profileSchema` still converts to JSON Schema for the
  // MCP tools, which a transform makes impossible.
  snapshots: z.array(snapshotSchema).overwrite(normalizeSnapshots).optional(),
})

// A loan is repaid by one loan at most (docs/product/projections.md, "A loan
// may repay other loans").
const planLiabilitiesSchema = z.array(profileLiabilitySchema).superRefine((liabilities, ctx) => {
  const repaid = new Set<string>()
  liabilities.forEach(({ repays_ids }, index) => {
    const ids = new Set(repays_ids)
    if ([...ids].some((id) => repaid.has(id)))
      ctx.addIssue({
        code: 'custom',
        path: [index, 'repays_ids'],
        message: get(_)('validation.loan_repaid_by_one_loan'),
      })
    ids.forEach((id) => repaid.add(id))
  })
})

// The financial data a plan holds: the cash it opens with and the items it
// projects. Same shape for the plan's own data and for its `base`.
const planDataShape = {
  cash_amount: z.number(),
  investments: z.array(profileInvestmentSchema),
  tangible_assets: z.array(profileTangibleAssetSchema),
  liabilities: planLiabilitiesSchema,
  incomes: z.array(incomeSchema),
  expenses: z.array(expenseSchema),
  transfers: z.array(transferSchema),
}
export const planDataSchema = z.object(planDataShape)

export const PLAN_LIST_KEYS = [
  'investments',
  'tangible_assets',
  'liabilities',
  'incomes',
  'expenses',
  'transfers',
] as const
export type PlanListKey = (typeof PLAN_LIST_KEYS)[number]

/**
 * Per list, the fields that carry planned timing and the end value that means
 * no end. A profile item may only be running: start 'immediately',
 * end at `openEnd`, no dated fields, never one-time
 * (docs/product/projections.md). `profileSchema` checks it; `repairStoredData`
 * strips it from stored data.
 */
const PLANNED_TIMING = {
  incomes: { start: 'start', end: 'end', openEnd: 'never' },
  expenses: { start: 'start', end: 'end', openEnd: 'never' },
  transfers: { start: 'start', end: 'end', openEnd: 'never' },
  investments: { start: 'start', end: 'exit', openEnd: 'never' },
  tangible_assets: { start: 'purchase', end: 'sale', openEnd: 'never' },
  liabilities: { start: 'start', end: 'pay_off', openEnd: 'at_term' },
} as const

const DATED_SUFFIXES = ['_year', '_month', '_age'] as const

/** The field that makes the item planned rather than current, if any. */
function plannedTimingField(
  key: keyof typeof PLANNED_TIMING,
  item: Record<string, unknown>,
): string | undefined {
  const { start, end, openEnd } = PLANNED_TIMING[key]
  if (item.schedule === 'one_time') return 'schedule'
  if (item[start] === 'at_specific_date' || item[start] === 'when_age_is') return start
  if (item[end] !== undefined && item[end] !== openEnd) return end
  for (const edge of [start, end])
    for (const suffix of DATED_SUFFIXES) if (item[edge + suffix] !== undefined) return edge + suffix
  for (const field of ['transaction_year', 'transaction_month'])
    if (item[field] !== undefined) return field
  return undefined
}

export const profileSchema = profileFieldsSchema.superRefine((profile, ctx) => {
  for (const key of PLAN_LIST_KEYS) {
    ;(profile[key] ?? []).forEach((item, index) => {
      const field = plannedTimingField(key, item)
      if (field !== undefined)
        ctx.addIssue({
          code: 'custom',
          path: [key, index, field],
          message: get(_)('validation.no_planned_timing_in_financial_data'),
        })
    })
  }
  ;(profile.liabilities ?? []).forEach((liability, index) => {
    // Repaying other loans happens in a month of a plan.
    for (const field of ['repays_ids', 'repays_principal', 'repays_keeps'] as const)
      if (liability[field] !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['liabilities', index, field],
          message: get(_)('validation.no_planned_timing_in_financial_data'),
        })
        break
      }
  })
  ;(profile.tangible_assets ?? []).forEach((asset, index) => {
    // A pay-off of the financing is planned timing the list's own start and
    // end fields (purchase, sale) do not cover.
    for (const field of ['pay_off', 'pay_off_year', 'pay_off_month'] as const)
      if (asset[field] !== undefined && asset[field] !== 'at_term') {
        ctx.addIssue({
          code: 'custom',
          path: ['tangible_assets', index, field],
          message: get(_)('validation.no_planned_timing_in_financial_data'),
        })
        break
      }
    if (asset.down_payment !== undefined)
      ctx.addIssue({
        code: 'custom',
        path: ['tangible_assets', index, 'down_payment'],
        message: get(_)('validation.no_down_payment_in_financial_data'),
      })
  })
})

export const portfolioSchema = z.object({
  id: z.string(),
  name: z.string(),
  notes: z.string().optional(),
  start_date: z.string(),
  end_date: z.string(),
  inflation_rate: z.number(),
  // A plan is a scenario built on a copy of financial data taken when the plan
  // was created (empty lists when the user chose to start from nothing).
  // Everything changed inside the plan lands here; financial data and other
  // plans never see it (`src/lib/plan-items.ts`).
  ...planDataShape,
  // The financial data the plan was created from, untouched since. Compared
  // with current financial data to tell the user the plan is outdated
  // (`src/lib/plan-base.ts`), and the common ancestor for bringing a plan up
  // to date, once that exists.
  base: planDataSchema,
})

export const storedDataSchema = z.object({
  lastUpdated: z.number(),
  profile: profileSchema,
  portfolios: z.array(portfolioSchema),
})

// --- Derived types ---

export type ValueOverTime = z.infer<typeof valueOverTimeSchema>
export type FeeType = z.infer<typeof feeTypeSchema>
export type Snapshot = z.infer<typeof snapshotSchema>
export type ProfileInvestment = z.infer<typeof profileInvestmentSchema>
export type ProfileTangibleAsset = z.infer<typeof profileTangibleAssetSchema>
export type ProfileLiability = z.infer<typeof profileLiabilitySchema>
export type Income = z.infer<typeof incomeSchema>
export type Expense = z.infer<typeof expenseSchema>
export type Profile = z.infer<typeof profileSchema>
export type Portfolio = z.infer<typeof portfolioSchema>
export type PlanData = z.infer<typeof planDataSchema>
export type Transfer = z.infer<typeof transferSchema>
export type TransferSchedule = z.infer<typeof cashFlowScheduleSchema>
export type CashFlowSchedule = z.infer<typeof cashFlowScheduleSchema>
export type StoredData = z.infer<typeof storedDataSchema>
export type Frequency = z.infer<typeof frequencySchema>
export type CashFlowStart = z.infer<typeof cashFlowStartSchema>
export type CashFlowEnd = z.infer<typeof cashFlowEndSchema>
export type ChangeOverTime = z.infer<typeof changeOverTimeSchema>
export type TangibleAssetStatus = z.infer<typeof tangibleAssetStatusSchema>
export type RemainingTermUnit = z.infer<typeof remainingTermUnitSchema>
export type RepaymentType = z.infer<typeof repaymentTypeSchema>
export type LiabilityPayOff = z.infer<typeof liabilityPayOffSchema>
export type RepaysPrincipal = z.infer<typeof repaysPrincipalSchema>
export type PlanStartType = z.infer<typeof planStartTypeSchema>
export type PlanEndType = z.infer<typeof planEndTypeSchema>
