/** "Now" in a start selector: the month it is picked in, stored as that date. */
export function nowStart(today: Date): { start: 'at_specific_date'; year: number; month: number } {
  return { start: 'at_specific_date', year: today.getFullYear(), month: today.getMonth() + 1 }
}

/** Whether a stored start shows as "Now": a date in the current month. */
export function isNowStart(
  start: string,
  year: number | undefined,
  month: number | undefined,
  today: Date,
): boolean {
  const now = nowStart(today)
  return start === now.start && year === now.year && month === now.month
}
