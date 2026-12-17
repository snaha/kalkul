/**
 * The offer to load the past-transfers sample, made once to whoever opens the
 * preview of the PR that adds past transfers. The sample is a dev preset, so
 * accepting the offer hands it to the dev page to load.
 */

/** The base path of the one preview that makes the offer (`VITE_BASE_URL`). */
export const SAMPLE_OFFER_BASE = '/pr-514'

/** Whether the build served under `basePath` still has the offer to make. */
export function sampleOfferShown(basePath: string | undefined, dismissedFor: string | undefined) {
  return basePath === SAMPLE_OFFER_BASE && dismissedFor !== SAMPLE_OFFER_BASE
}

function withSampleOffer() {
  let requested = $state(false)

  return {
    /** Asks the dev page to load the sample when it opens next. */
    request(): void {
      requested = true
    },
    /** Whether the sample was asked for; asking is answered once. */
    take(): boolean {
      const taken = requested
      requested = false
      return taken
    },
  }
}

export const sampleOffer = withSampleOffer()
