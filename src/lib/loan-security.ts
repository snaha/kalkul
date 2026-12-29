import type { ProfileLiability, RepaymentType } from '$lib/schemas'

/** The ids of the assets that secure a liability, of those in `assets`. */
export function securingAssets(
  loan: Pick<ProfileLiability, 'secured_by'>,
  assets: readonly { id: string }[] | undefined,
): string[] {
  return (loan.secured_by ?? []).filter((id) => assets?.some((asset) => asset.id === id))
}

/**
 * Whether a loan comes off the investable net worth. One that does not counts
 * by its installments in the FI outflows.
 */
export const countsByBalance = (
  loan: { repayment_type?: RepaymentType },
  secured: boolean,
): boolean => !secured || loan.repayment_type === 'accruing'
