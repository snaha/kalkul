import { describe, expect, test } from 'vitest'

import { getFrequencyShortLabel } from './select-options'

// The key's last segment stands in for its translation: "…short.monthly" → "m".
const $_ = (id: string) => id.split('.').at(-1)!.charAt(0)

describe('getFrequencyShortLabel', () => {
  test('is the bare unit for every period', () => {
    expect(getFrequencyShortLabel($_, 'monthly')).toBe('m')
    expect(getFrequencyShortLabel($_, 'yearly', 1)).toBe('y')
  })

  test('carries a count above 1', () => {
    expect(getFrequencyShortLabel($_, 'monthly', 3)).toBe('3m')
    expect(getFrequencyShortLabel($_, 'yearly', 2)).toBe('2y')
    expect(getFrequencyShortLabel($_, 'weekly', 2)).toBe('2w')
  })
})
