import type { TransfersCompleteTo } from '$lib/schemas'

/** Whether `date` can be stated: set, and no later than `today`. */
export function canSaveCompleteTo(date: string, today: string): boolean {
  return date !== '' && date <= today
}

/** The list with `stated` as its investment's only date. */
export function withCompleteTo(
  list: TransfersCompleteTo[] | undefined,
  stated: TransfersCompleteTo,
): TransfersCompleteTo[] {
  return [...withoutCompleteTo(list, stated.id), stated]
}

/** The list without the date of the investment `id`. */
export function withoutCompleteTo(
  list: TransfersCompleteTo[] | undefined,
  id: string,
): TransfersCompleteTo[] {
  return (list ?? []).filter((stated) => stated.id !== id)
}
