import type { ProjectionError } from '$lib/plan-projection'
import { CASH_ENDPOINT } from '$lib/plan-projection'

/** svelte-i18n's `$_`, as far as this needs it. */
export type Translator = (id: string, options?: { values?: Record<string, string> }) => string

/** A stretch of the "Missing funds" sentence; `opens` is the id of the item a name stands for. */
export interface MissingFundsPart {
  text: string
  opens?: string
}

// Stand-ins for the two names while the sentence is translated, so it can be
// cut around them whatever order a language puts them in.
const SOURCE = '[[source]]'
const ITEM = '[[item]]'

/**
 * "<source> can't cover <item> in <month>. The projection stops there until
 * this is fixed.", cut into its parts so the two names can be links: the
 * source opens the balance that ran short, the item what it could not cover
 * (the asset, for the loan behind one).
 */
export function missingFundsParts(
  $_: Translator,
  locale: string | undefined,
  error: ProjectionError,
): MissingFundsPart[] {
  const month = new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric' }).format(
    new Date(error.year, error.month - 1),
  )
  const sentence = $_('page.plan.missingFunds.text', {
    values: { source: SOURCE, item: ITEM, month },
  })
  const source =
    error.sourceId === CASH_ENDPOINT ? $_('page.plan.cash') : (error.sourceName ?? error.sourceId)
  return sentence
    .split(/(\[\[source\]\]|\[\[item\]\])/)
    .filter((text) => text !== '')
    .map((text) => {
      if (text === SOURCE) return { text: source, opens: error.sourceId }
      if (text === ITEM)
        return { text: error.item.name, opens: error.item.assetId ?? error.item.id }
      return { text }
    })
}

/** The same sentence as plain text, for a tooltip or a label. */
export function missingFundsText(
  $_: Translator,
  locale: string | undefined,
  error: ProjectionError,
): string {
  return missingFundsParts($_, locale, error)
    .map((part) => part.text)
    .join('')
}
