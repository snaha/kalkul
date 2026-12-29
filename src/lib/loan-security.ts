import type { ProfileLiability } from '$lib/schemas'

/** The ids of the assets that secure a liability, of those in `assets`. */
export function securingAssets(
  loan: Pick<ProfileLiability, 'secured_by'>,
  assets: readonly { id: string }[] | undefined,
): string[] {
  return (loan.secured_by ?? []).filter((id) => assets?.some((asset) => asset.id === id))
}
