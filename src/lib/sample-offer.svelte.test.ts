import { describe, expect, test } from 'vitest'

import { SAMPLE_OFFER_BASE, sampleOffer, sampleOfferShown } from './sample-offer.svelte'

describe('sampleOfferShown', () => {
  test('offers the sample on the preview it belongs to', () => {
    expect(sampleOfferShown('/pr-514', undefined)).toBe(true)
  })

  test('offers nothing anywhere else', () => {
    expect(sampleOfferShown('', undefined)).toBe(false)
    expect(sampleOfferShown(undefined, undefined)).toBe(false)
    expect(sampleOfferShown('/pr-515', undefined)).toBe(false)
  })

  test('offers it once: not after it was dismissed there', () => {
    expect(sampleOfferShown('/pr-514', SAMPLE_OFFER_BASE)).toBe(false)
    expect(sampleOfferShown('/pr-514', '/pr-100')).toBe(true)
  })
})

describe('sampleOffer', () => {
  test('hands a request to the dev page once', () => {
    expect(sampleOffer.take()).toBe(false)
    sampleOffer.request()
    expect(sampleOffer.take()).toBe(true)
    expect(sampleOffer.take()).toBe(false)
  })
})
