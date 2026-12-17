import type { InvestmentOpening } from '$lib/schemas'

/** What the opening balance dialog edits. */
export interface OpeningFields {
  /** Date-only ISO string; empty while unset. */
  date: string
  /** Empty means zero. */
  balance: number | undefined
}

/**
 * Whether `date` is too late to open an investment whose first balance is
 * recorded on `firstRecorded`: an opening only counts before every snapshot
 * that holds it and every past balance.
 */
export function openingTooLate(date: string, firstRecorded: string | undefined): boolean {
  return date !== '' && firstRecorded !== undefined && date >= firstRecorded
}

export function canSaveOpening(
  fields: OpeningFields,
  firstRecorded: string | undefined,
  today: string,
): boolean {
  return (
    fields.date !== '' &&
    fields.date <= today &&
    !openingTooLate(fields.date, firstRecorded) &&
    (fields.balance ?? 0) >= 0
  )
}

/** The list with `opening` as its investment's only one. */
export function withSavedOpening(
  openings: InvestmentOpening[] | undefined,
  opening: InvestmentOpening,
): InvestmentOpening[] {
  return [...withoutOpening(openings, opening.id), opening]
}

/** The list without the opening of the investment `id`. */
export function withoutOpening(
  openings: InvestmentOpening[] | undefined,
  id: string,
): InvestmentOpening[] {
  return (openings ?? []).filter((opening) => opening.id !== id)
}
