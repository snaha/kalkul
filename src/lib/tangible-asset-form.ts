import Decimal from 'decimal.js'

import { payOffBeforeStart, payOffWithinPlan } from '$lib/liability-form'
import { enteredTerm } from '$lib/loan-pair'
import { type PlanRange, timingWithinPlan } from '$lib/plan-range'
import {
  type CashFlowEnd,
  type CashFlowStart,
  type CompoundingFrequency,
  type Frequency,
  type InterestType,
  type LiabilityPayOff,
  type ProfileTangibleAsset,
  type RemainingTermUnit,
  type TangibleAssetStatus,
  type ValueOverTime,
  timingComplete,
} from '$lib/schemas'
import { storedLoanStart } from '$lib/utils'

const atLeastZero = (a: number, b: number): number =>
  Decimal.max(new Decimal(a).minus(b), 0).toNumber()

/** The loan a projection takes on for `price` after `downPayment` in cash, never below 0. */
export function financedAmount(price: number | undefined, downPayment: number | undefined): number {
  return atLeastZero(price ?? 0, downPayment ?? 0)
}

/**
 * The down payment the plan dialog opens an asset at. An asset imported from
 * financial data has none: it is already owned, and the dialog edits its
 * balance owed directly. One the dialog has saved carries its own. One written
 * by an MCP tool has only a balance owed, and the price less that is what has
 * been paid. Owing more than the price reads as nothing paid.
 */
export function seededDownPayment(
  asset: Pick<ProfileTangibleAsset, 'value' | 'status' | 'outstanding_balance' | 'down_payment'>,
  imported = false,
): number | undefined {
  if (imported) return undefined
  if (asset.down_payment !== undefined) return asset.down_payment
  if (asset.status !== 'financed' || asset.outstanding_balance === undefined) return undefined
  return atLeastZero(asset.value, asset.outstanding_balance)
}

/**
 * Whether the plan dialog may save the asset: it has a value, and a financed
 * one a balance owed and a term or an installment. Without them it would be
 * stored as worth, or owing, 0, or with a loan the engine never repays.
 */
export function tangibleAssetComplete(asset: {
  value: number | undefined
  status: TangibleAssetStatus
  outstanding_balance: number | undefined
  installment_amount: number | undefined
  remaining_term: number | undefined
}): boolean {
  if ((asset.value ?? 0) <= 0) return false
  if (asset.status !== 'financed') return true
  return (
    (asset.outstanding_balance ?? 0) > 0 &&
    ((asset.installment_amount ?? 0) > 0 || (asset.remaining_term ?? 0) > 0)
  )
}

/** When an asset is bought and sold, as the plan's asset dialog holds it. */
export interface TangibleAssetTiming {
  purchase: CashFlowStart
  purchase_year: number | undefined
  purchase_month: number | undefined
  purchase_age: number | undefined
  sale: CashFlowEnd
  sale_year: number | undefined
  sale_month: number | undefined
  sale_age: number | undefined
}

/**
 * Whether the plan dialog may save the asset's purchase and sale: each date
 * needs its year and month, a purchase has to fall by the plan's last year and
 * a sale cannot be before the plan. An imported asset is already owned: a
 * purchase left on it is not checked.
 */
export function tangibleAssetTimingValid(
  range: PlanRange,
  f: TangibleAssetTiming,
  imported = false,
): boolean {
  const purchaseValid =
    imported ||
    (timingComplete(f.purchase, f.purchase_year, f.purchase_month, f.purchase_age) &&
      timingWithinPlan(range, 'start', f.purchase, f.purchase_year, f.purchase_age))
  return (
    purchaseValid &&
    timingComplete(f.sale, f.sale_year, f.sale_month, f.sale_age) &&
    timingWithinPlan(range, 'end', f.sale, f.sale_year, f.sale_age)
  )
}

type PurchaseTiming = Pick<
  TangibleAssetTiming,
  'purchase' | 'purchase_year' | 'purchase_month' | 'purchase_age'
>

/**
 * The purchase fields a saved asset stores: none for an imported asset or for
 * 'immediately', which the engine reads from an absent purchase.
 */
export function storedPurchase(
  f: PurchaseTiming,
  imported: boolean,
): Partial<Pick<ProfileTangibleAsset, keyof PurchaseTiming>> {
  if (imported || f.purchase === 'immediately') return {}
  return {
    purchase: f.purchase,
    purchase_year: f.purchase === 'at_specific_date' ? f.purchase_year : undefined,
    purchase_month: f.purchase === 'at_specific_date' ? f.purchase_month : undefined,
    purchase_age: f.purchase === 'when_age_is' ? f.purchase_age : undefined,
  }
}

type LoanPayOffTiming = PurchaseTiming & {
  pay_off: LiabilityPayOff
  pay_off_year: number | undefined
  pay_off_month: number | undefined
}

/**
 * Whether the pay-off of a financed asset's loan falls before the month the
 * asset is bought in. False for an imported asset, which has no purchase.
 */
export function loanPayOffBeforePurchase(
  range: PlanRange,
  f: LoanPayOffTiming,
  imported: boolean,
): boolean {
  return payOffBeforeStart(
    range,
    {
      start: f.purchase,
      start_year: f.purchase_year,
      start_month: f.purchase_month,
      start_age: f.purchase_age,
      pay_off: f.pay_off,
      pay_off_year: f.pay_off_year,
      pay_off_month: f.pay_off_month,
    },
    imported,
  )
}

/**
 * Whether a planned pay-off of a financed asset's loan has its year and month,
 * and falls neither before the plan nor before the purchase.
 */
export function loanPayOffValid(range: PlanRange, f: LoanPayOffTiming, imported: boolean): boolean {
  if (f.pay_off !== 'at_specific_date') return true
  return (
    f.pay_off_year !== undefined &&
    f.pay_off_month !== undefined &&
    payOffWithinPlan(range, f) &&
    !loanPayOffBeforePurchase(range, f, imported)
  )
}

/** Editable shape of a tangible asset on the financial-data card. */
export interface TangibleAssetUI {
  id: string
  name: string
  value: number | undefined
  status: TangibleAssetStatus
  outstanding_balance: number | undefined
  balance_date: string | undefined
  installment_frequency: Frequency
  annual_rate: number | undefined
  installment_amount: number | undefined
  remaining_term: number | undefined
  remaining_term_unit: RemainingTermUnit
  // The month the financing was taken out, asked for when it is paid yearly.
  taken_out_year?: number
  taken_out_month?: number
  // Read-only here (set in the plan dialog), carried so the Installment
  // amount ⇄ Term derivation compounds the way the engine will.
  interest_type?: InterestType
  compounding_frequency?: CompoundingFrequency
  // Value over time and property tax are attributes of the asset itself, not
  // of the financing, so they show for any status. Planned purchase/sale
  // belong to the plan dialog; the loan's interest type round-trips via prev.
  value_over_time: ValueOverTime
  value_rate: number | undefined
  property_tax: number | undefined
  // UI-only: whether the Value & tax section starts open.
  showAdvanced: boolean
  editing: boolean
  // UI-only: which of Installment amount / Term the user last edited, so the
  // financed amount, rate and frequency re-derive its counterpart.
  derivedFrom: 'amount' | 'term'
}

// Spread the stored asset first so the plan-dialog-only fields — planned
// purchase/sale and the loan's interest type/compounding — survive an edit
// here. Only the rendered fields (and what follows the loan) override it.
export function toStoredTangibleAsset(
  a: TangibleAssetUI,
  prev: ProfileTangibleAsset | undefined,
): ProfileTangibleAsset {
  return {
    ...prev,
    id: a.id,
    name: a.name,
    value: a.value ?? 0,
    status: a.status,
    outstanding_balance: a.status === 'financed' ? (a.outstanding_balance ?? 0) : undefined,
    balance_date: a.status === 'financed' ? a.balance_date : undefined,
    installment_frequency: a.status === 'financed' ? a.installment_frequency : undefined,
    annual_rate: a.status === 'financed' ? (a.annual_rate ?? 0) : undefined,
    installment_amount: a.status === 'financed' ? (a.installment_amount ?? 0) : undefined,
    remaining_term: a.status === 'financed' ? enteredTerm(a.remaining_term) : undefined,
    remaining_term_unit: a.remaining_term_unit,
    ...storedLoanStart({
      ...a,
      installment_frequency: a.status === 'financed' ? a.installment_frequency : undefined,
    }),
    // Interest settings live in the plan dialog; drop them with the loan so
    // both writers agree on what a non-financed asset stores.
    interest_type: a.status === 'financed' ? prev?.interest_type : undefined,
    compounding_frequency: a.status === 'financed' ? prev?.compounding_frequency : undefined,
    // The mode only means something with a rate; without one leave it unset so
    // the asset keeps tracking inflation (mirrors the plan dialog).
    value_over_time: a.value_rate ? a.value_over_time : undefined,
    value_rate: a.value_rate,
    property_tax: a.property_tax,
  }
}
