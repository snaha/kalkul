import { openingTooLate } from '$lib/investment-openings'
import type { InvestmentOpening, PastInvestment } from '$lib/schemas'

/** What the past investment dialog edits: the investment and its opening. */
export interface PastInvestmentFields {
  name: string
  /** Date-only ISO strings; empty while unset. */
  opened_on: string
  closed_on: string
  /** Empty means zero. */
  opening_balance: number | undefined
  closing_balance: number | undefined
}

export function pastInvestmentToFields(
  investment: PastInvestment,
  opening: InvestmentOpening | undefined,
): PastInvestmentFields {
  return {
    name: investment.name,
    opened_on: opening?.date ?? '',
    opening_balance: opening?.balance || undefined,
    closed_on: investment.closed_on,
    closing_balance: investment.closing_balance || undefined,
  }
}

/** The past investment and the opening the dialog saves together. */
export function pastInvestmentFromFields(
  id: string,
  fields: PastInvestmentFields,
): { investment: PastInvestment; opening: InvestmentOpening } {
  const left = fields.closing_balance ?? 0
  return {
    investment: {
      id,
      name: fields.name.trim(),
      closed_on: fields.closed_on,
      ...(left === 0 ? {} : { closing_balance: left }),
    },
    opening: { id, date: fields.opened_on, balance: fields.opening_balance ?? 0 },
  }
}

/**
 * Whether the fields make a past investment: named, opened before it closed,
 * closed no later than `today`, and opened before `firstRecorded`, its first
 * recorded balance, when there is one.
 */
export function canSavePastInvestment(
  fields: PastInvestmentFields,
  firstRecorded: string | undefined,
  today: string,
): boolean {
  return (
    fields.name.trim() !== '' &&
    fields.opened_on !== '' &&
    fields.closed_on !== '' &&
    fields.opened_on < fields.closed_on &&
    fields.closed_on <= today &&
    !openingTooLate(fields.opened_on, firstRecorded) &&
    (fields.opening_balance ?? 0) >= 0 &&
    (fields.closing_balance ?? 0) >= 0
  )
}

/** The list with `investment` added, or in place of the one with its id. */
export function withSavedPastInvestment(
  investments: PastInvestment[] | undefined,
  investment: PastInvestment,
): PastInvestment[] {
  const list = investments ?? []
  return list.some((other) => other.id === investment.id)
    ? list.map((other) => (other.id === investment.id ? investment : other))
    : [...list, investment]
}

export function withoutPastInvestment(
  investments: PastInvestment[] | undefined,
  id: string,
): PastInvestment[] {
  return (investments ?? []).filter((investment) => investment.id !== id)
}
