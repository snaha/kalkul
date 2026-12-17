import { CASH_ENDPOINT } from '$lib/plan-projection'
import type { PastTransfer, Profile } from '$lib/schemas'

/** What the past transfer dialog edits. */
export interface PastTransferFields {
  /** Date-only ISO string; empty while unset. */
  date: string
  from_asset_id: string
  to_asset_id: string
  amount: number | undefined
  name: string
}

export function pastTransferToFields(transfer: PastTransfer): PastTransferFields {
  const { date, from_asset_id, to_asset_id, amount, name } = transfer
  return { date, from_asset_id, to_asset_id, amount, name: name ?? '' }
}

/** The transfer the dialog saves; an empty name is left out. */
export function pastTransferFromFields(id: string, fields: PastTransferFields): PastTransfer {
  const name = fields.name.trim()
  return {
    id,
    date: fields.date,
    from_asset_id: fields.from_asset_id,
    to_asset_id: fields.to_asset_id,
    amount: fields.amount ?? 0,
    ...(name === '' ? {} : { name }),
  }
}

/** Whether the fields make a transfer: dated no later than `today`, between two balances, for an amount. */
export function canSavePastTransfer(fields: PastTransferFields, today: string): boolean {
  return (
    fields.date !== '' &&
    fields.date <= today &&
    fields.from_asset_id !== '' &&
    fields.to_asset_id !== '' &&
    fields.from_asset_id !== fields.to_asset_id &&
    (fields.amount ?? 0) > 0
  )
}

/** The list with `transfer` added, or replacing the one with its id; oldest first. */
export function withSavedPastTransfer(
  transfers: PastTransfer[] | undefined,
  transfer: PastTransfer,
): PastTransfer[] {
  return [...withoutPastTransfer(transfers, transfer.id), transfer].sort((a, b) =>
    a.date.localeCompare(b.date),
  )
}

export function withoutPastTransfer(
  transfers: PastTransfer[] | undefined,
  id: string,
): PastTransfer[] {
  return (transfers ?? []).filter((transfer) => transfer.id !== id)
}

/** A past transfer as one of its two ends sees it. */
export interface InvestmentTransfer {
  transfer: PastTransfer
  /** Positive into the investment, negative out of it. */
  signedAmount: number
  /** Id of the balance on the other side. */
  otherEnd: string
}

/** The transfers into and out of the investment `id`, newest first. */
export function transfersOfInvestment(
  transfers: PastTransfer[] | undefined,
  id: string,
): InvestmentTransfer[] {
  return (transfers ?? [])
    .flatMap((transfer): InvestmentTransfer[] => {
      if (transfer.to_asset_id === id)
        return [{ transfer, signedAmount: transfer.amount, otherEnd: transfer.from_asset_id }]
      if (transfer.from_asset_id === id)
        return [{ transfer, signedAmount: -transfer.amount, otherEnd: transfer.to_asset_id }]
      return []
    })
    .sort((a, b) => b.transfer.date.localeCompare(a.transfer.date))
}

/** A balance a past transfer can run from or to. */
export interface TransferEndpoint {
  id: string
  name: string
}

/**
 * The balances a past transfer can run between: cash under `cashName`, the
 * investments held, then the past ones. A past investment held again under
 * its id is listed once, as the held one.
 */
export function transferEndpoints(profile: Profile, cashName: string): TransferEndpoint[] {
  const held = (profile.investments ?? []).map(({ id, name }) => ({ id, name }))
  const past = (profile.past_investments ?? [])
    .filter((investment) => !held.some((other) => other.id === investment.id))
    .map(({ id, name }) => ({ id, name }))
  return [{ id: CASH_ENDPOINT, name: cashName }, ...held, ...past]
}
