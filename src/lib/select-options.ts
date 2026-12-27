import type { SelectFieldItem } from '$lib/components/select-field.svelte'
import {
  type CompoundingFrequency,
  type FeeType,
  type Frequency,
  type InterestType,
  type LiabilityPayOff,
  type RemainingTermUnit,
  type RepaysPrincipal,
  type TangibleAssetStatus,
  type ValueOverTime,
  compoundingFrequencySchema,
  feeTypeSchema,
  frequencySchema,
  interestTypeSchema,
  liabilityPayOffSchema,
  remainingTermUnitSchema,
  repaysPrincipalSchema,
  tangibleAssetStatusSchema,
  valueOverTimeSchema,
} from '$lib/schemas'

// Translator function compatible with svelte-i18n's `$_`. Call sites pass `$_`
// and wrap the helper in `$derived` so labels stay reactive to language switches.
type Translator = (id: string) => string

// Options are derived from the Zod enums so a newly added enum member fails the
// typecheck here (via the `satisfies Record<...>`) instead of silently missing
// from dropdowns.

export function getFrequencyItems($_: Translator): SelectFieldItem<Frequency>[] {
  const labels = {
    monthly: $_('page.setup.common.monthly'),
    yearly: $_('page.setup.common.yearly'),
    weekly: $_('page.setup.common.weekly'),
  } satisfies Record<Frequency, string>
  return frequencySchema.options.map((value) => ({ value, label: labels[value] }))
}

export function getRemainingTermUnitItems($_: Translator): SelectFieldItem<RemainingTermUnit>[] {
  const labels = {
    years: $_('page.setup.common.years'),
    months: $_('page.setup.common.months'),
  } satisfies Record<RemainingTermUnit, string>
  return remainingTermUnitSchema.options.map((value) => ({ value, label: labels[value] }))
}

export function getLiabilityPayOffItems($_: Translator): SelectFieldItem<LiabilityPayOff>[] {
  const labels = {
    at_term: $_('page.plan.payOffAtTerm'),
    at_specific_date: $_('page.plan.payOffAtSpecificDate'),
  } satisfies Record<LiabilityPayOff, string>
  return liabilityPayOffSchema.options.map((value) => ({ value, label: labels[value] }))
}

export function getRepaysPrincipalItems($_: Translator): SelectFieldItem<RepaysPrincipal>[] {
  const labels = {
    what_is_owed: $_('page.plan.repaysPrincipalOwed'),
    specific_amount: $_('page.plan.repaysPrincipalSpecific'),
  } satisfies Record<RepaysPrincipal, string>
  return repaysPrincipalSchema.options.map((value) => ({ value, label: labels[value] }))
}

/** "m" for monthly, "3m" for every 3 months: the unit after "EUR/". */
export function getFrequencyShortLabel($_: Translator, frequency: Frequency, every = 1): string {
  const count = every > 1 ? String(every) : ''
  if (frequency === 'monthly') return count + $_('page.financialData.frequency.short.monthly')
  if (frequency === 'weekly') return count + $_('page.financialData.frequency.short.weekly')
  return count + $_('page.financialData.frequency.short.yearly')
}

export function getFeeTypeItems($_: Translator): SelectFieldItem<FeeType>[] {
  const labels = {
    percentage: $_('page.plan.feePercentage'),
    fixed: $_('page.plan.feeFixed'),
  } satisfies Record<FeeType, string>
  return feeTypeSchema.options.map((value) => ({ value, label: labels[value] }))
}

export function getInterestTypeItems($_: Translator): SelectFieldItem<InterestType>[] {
  const labels = {
    compound: $_('page.plan.interestCompound'),
    simple: $_('page.plan.interestSimple'),
  } satisfies Record<InterestType, string>
  return interestTypeSchema.options.map((value) => ({ value, label: labels[value] }))
}

export function getCompoundingFrequencyItems(
  $_: Translator,
): SelectFieldItem<CompoundingFrequency>[] {
  const labels = {
    daily: $_('page.plan.compoundingDaily'),
    monthly: $_('page.setup.common.monthly'),
    yearly: $_('page.setup.common.yearly'),
  } satisfies Record<CompoundingFrequency, string>
  return compoundingFrequencySchema.options.map((value) => ({ value, label: labels[value] }))
}

// The plan dialog frames it as how the asset is paid for rather than what its
// current status is, so the same enum gets Upfront / Financed labels there.
export function getPaymentMethodItems($_: Translator): SelectFieldItem<TangibleAssetStatus>[] {
  const labels = {
    fully_owned: $_('page.plan.paymentUpfront'),
    financed: $_('page.plan.paymentFinanced'),
  } satisfies Record<TangibleAssetStatus, string>
  return tangibleAssetStatusSchema.options.map((value) => ({ value, label: labels[value] }))
}

export function getValueOverTimeItems($_: Translator): SelectFieldItem<ValueOverTime>[] {
  const labels = {
    appreciate: $_('page.plan.valueAppreciate'),
    depreciate: $_('page.plan.valueDepreciate'),
  } satisfies Record<ValueOverTime, string>
  return valueOverTimeSchema.options.map((value) => ({ value, label: labels[value] }))
}

export function getTangibleAssetStatusItems(
  $_: Translator,
): SelectFieldItem<TangibleAssetStatus>[] {
  const labels = {
    fully_owned: $_('page.setup.tangibleAssets.fullyOwned'),
    financed: $_('page.setup.tangibleAssets.financed'),
  } satisfies Record<TangibleAssetStatus, string>
  return tangibleAssetStatusSchema.options.map((value) => ({ value, label: labels[value] }))
}
