import { type SimulationParams, type SimulationRun, simulatePlan } from '$lib/monte-carlo'
import type { Portfolio, Profile } from '$lib/schemas'

/** What the page posts to a worker: its share of the runs is `params.runs`. */
export interface SimulationJob {
  plan: Portfolio
  profile: Profile
  params: SimulationParams
}

/** What a worker posts back, a few runs at a time so the histogram fills in as it goes. */
export type SimulationBatch = SimulationRun[]

const BATCH = 5

self.onmessage = ({ data: { plan, profile, params } }: MessageEvent<SimulationJob>) => {
  for (let left = params.runs; left > 0; left -= BATCH) {
    const batch: SimulationBatch = simulatePlan(plan, profile, {
      ...params,
      runs: Math.min(BATCH, left),
    })
    postMessage(batch)
  }
}
