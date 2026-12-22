import { getCurrentProfile } from '$lib/current-values'
import { type LoanPairAnchor, type LoanPairFields, rederiveLoanPair } from '$lib/loan-pair'
import type { Profile, ProfileLiability } from '$lib/schemas'
import { type TangibleAssetUI, toStoredTangibleAsset } from '$lib/tangible-asset-form'

/** The loan fields a liability and a financed asset share; an owned asset has none. */
type LoanTerms = Partial<
  Pick<
    ProfileLiability,
    | 'outstanding_balance'
    | 'installment_frequency'
    | 'annual_rate'
    | 'installment_amount'
    | 'remaining_term'
    | 'remaining_term_unit'
    | 'interest_type'
    | 'compounding_frequency'
  >
>

/** The terms as the engine reads them, for telling an edited loan from an untouched one. */
function termsKey(loan: LoanTerms): string {
  return JSON.stringify([
    loan.outstanding_balance,
    loan.installment_frequency,
    loan.annual_rate,
    loan.installment_amount,
    loan.remaining_term,
    loan.remaining_term_unit ?? 'years',
    loan.interest_type ?? (loan.compounding_frequency ? 'compound' : 'simple'),
    loan.compounding_frequency,
  ])
}

/**
 * `next` with its installment and term agreeing on what is owed today.
 * `current` is the stored loan carried forward to today. Undefined when the
 * loan was not edited or no installment fell due since the last record.
 */
function settleLoan<T extends LoanTerms>(
  stored: T,
  next: T,
  current: T,
  anchor: LoanPairAnchor,
): T | undefined {
  if (
    current.outstanding_balance === stored.outstanding_balance &&
    current.remaining_term === stored.remaining_term
  ) {
    return undefined
  }
  if (next.installment_frequency === undefined || termsKey(next) === termsKey(stored)) {
    return undefined
  }
  const termUntouched =
    next.remaining_term === stored.remaining_term &&
    (next.remaining_term_unit ?? 'years') === (stored.remaining_term_unit ?? 'years')
  const loan: LoanPairFields = {
    outstanding_balance:
      next.outstanding_balance === stored.outstanding_balance
        ? current.outstanding_balance
        : next.outstanding_balance,
    installment_frequency: next.installment_frequency,
    annual_rate: next.annual_rate,
    installment_amount: next.installment_amount,
    remaining_term: termUntouched ? current.remaining_term : next.remaining_term,
    remaining_term_unit: next.remaining_term_unit,
    interest_type: next.interest_type,
    compounding_frequency: next.compounding_frequency,
  }
  rederiveLoanPair(loan, anchor)
  return {
    ...next,
    outstanding_balance: loan.outstanding_balance,
    installment_amount: loan.installment_amount,
    remaining_term: loan.remaining_term,
  }
}

/**
 * `next` with every edited loan on terms that hold for its whole remaining
 * duration (docs/product/projections.md, "A loan has one installment"), and
 * the ids of the loans it changed: their figures are as of today.
 *
 * `anchors` says which of Installment amount and Remaining term the user last
 * edited, by loan id. Loans without one are left alone.
 */
export function withEditedLoansSettled(
  stored: Profile,
  next: Profile,
  today: Date,
  anchors: Record<string, LoanPairAnchor> | undefined,
): { profile: Profile; loanIds: ReadonlySet<string> } {
  const loanIds = new Set<string>()
  if (!anchors) return { profile: next, loanIds }
  const current = getCurrentProfile(stored, today)

  function settleList<T extends LoanTerms & { id: string }>(
    storedList: T[] | undefined,
    nextList: T[] | undefined,
    currentList: T[] | undefined,
  ): T[] | undefined {
    return nextList?.map((loan) => {
      const anchor = anchors?.[loan.id]
      const before = storedList?.find((item) => item.id === loan.id)
      const now = currentList?.find((item) => item.id === loan.id)
      const settled = anchor && before && now && settleLoan(before, loan, now, anchor)
      if (!settled) return loan
      loanIds.add(loan.id)
      return settled
    })
  }

  return {
    profile: {
      ...next,
      liabilities: settleList(stored.liabilities, next.liabilities, current.liabilities),
      tangible_assets: settleList(
        stored.tangible_assets,
        next.tangible_assets,
        current.tangible_assets,
      ),
    },
    loanIds,
  }
}

/**
 * Brings the loan a form still holds for an asset switched to fully owned to
 * how it stands today. The save drops that loan from storage; the form shows
 * it again when the asset is switched back. `stored` is the profile before the
 * save. Writes in place.
 */
export function settleLoansOfOwnedAssets(
  stored: Profile,
  assets: TangibleAssetUI[],
  today: Date,
): void {
  const current = getCurrentProfile(stored, today)
  for (const asset of assets) {
    if (asset.status === 'financed') continue
    const before = stored.tangible_assets?.find((item) => item.id === asset.id)
    const now = current.tangible_assets?.find((item) => item.id === asset.id)
    if (!before || !now || before.status !== 'financed') continue
    const held = toStoredTangibleAsset({ ...asset, status: 'financed' }, before)
    const settled =
      settleLoan(before, held, now, asset.derivedFrom) ??
      (termsKey(held) === termsKey(before) ? now : held)
    asset.outstanding_balance = settled.outstanding_balance || undefined
    asset.installment_amount = settled.installment_amount || undefined
    asset.remaining_term = settled.remaining_term || undefined
  }
}
