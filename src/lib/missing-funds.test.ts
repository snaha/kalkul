import { describe, expect, test } from 'vitest'

import { type Translator, missingFundsParts, missingFundsText } from './missing-funds'
import type { ProjectionError } from './plan-projection'

const en: Translator = (key, options) => {
  const v = options?.values ?? {}
  if (key === 'page.plan.cash') return 'Cash'
  return `${v.source} can't cover ${v.item} in ${v.month}. The projection stops there.`
}
// A language that names the item first.
const reversed: Translator = (key, options) => {
  const v = options?.values ?? {}
  if (key === 'page.plan.cash') return 'Cash'
  return `${v.item} < ${v.source} (${v.month})`
}

const transfer: ProjectionError = {
  year: 2046,
  month: 3,
  sourceId: 'inv1',
  sourceName: 'Investment 1',
  item: { id: 't1', name: 'Transfer 1' },
}

describe('missingFundsParts', () => {
  test('names the source and the item, each opening its own dialog', () => {
    expect(missingFundsParts(en, 'en-US', transfer)).toEqual([
      { text: 'Investment 1', opens: 'inv1' },
      { text: " can't cover " },
      { text: 'Transfer 1', opens: 't1' },
      { text: ' in Mar 2046. The projection stops there.' },
    ])
  })

  test('calls cash by its label, and opens the asset behind a loan', () => {
    const loan: ProjectionError = {
      year: 2030,
      month: 12,
      sourceId: 'cash',
      item: { id: 'tangible-asset-financing-house', name: 'House', assetId: 'house' },
    }
    expect(missingFundsParts(en, 'en-US', loan).slice(0, 3)).toEqual([
      { text: 'Cash', opens: 'cash' },
      { text: " can't cover " },
      { text: 'House', opens: 'house' },
    ])
  })

  test('follows the word order of the translation', () => {
    expect(missingFundsParts(reversed, 'en-US', transfer)).toEqual([
      { text: 'Transfer 1', opens: 't1' },
      { text: ' < ' },
      { text: 'Investment 1', opens: 'inv1' },
      { text: ' (Mar 2046)' },
    ])
  })

  test('reads as one sentence', () => {
    expect(missingFundsText(en, 'en-US', transfer)).toBe(
      "Investment 1 can't cover Transfer 1 in Mar 2046. The projection stops there.",
    )
  })
})
