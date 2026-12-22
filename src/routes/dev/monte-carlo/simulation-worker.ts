import { type SimulationParams, type SimulationRun, simulatePlan } from '$lib/monte-carlo'
import type { Portfolio, Profile } from '$lib/schemas'

/** What the page posts to a worker: its share of the runs is `params.runs`, from `params.firstRun`. */
export interface SimulationJob {
  plan: Portfolio
  profile: Profile
  params: SimulationParams
}

/** What a worker posts back, a few runs at a time so the histogram fills in as it goes. */
export type SimulationBatch = SimulationRun[]

const BATCH = 5

self.onmessage = ({ data: { plan, profile, params } }: MessageEvent<SimulationJob>) => {
  const firstRun = params.firstRun ?? 0
  for (let done = 0; done < params.runs; done += BATCH) {
    const batch: SimulationBatch = simulatePlan(plan, profile, {
      ...params,
      firstRun: firstRun + done,
      runs: Math.min(BATCH, params.runs - done),
    })
    postMessage(batch)
  }
}
