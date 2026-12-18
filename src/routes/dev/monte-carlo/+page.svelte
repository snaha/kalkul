<!-- localization-exclude -->
<script lang="ts">
  import { onDestroy } from 'svelte'

  import { resolve } from '$app/paths'

  import SelectField from '$lib/components/select-field.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Input } from '$lib/components/ui/input'
  import { Label } from '$lib/components/ui/label'
  import { type SimulationRun, histogram, percentile } from '$lib/monte-carlo'
  import { projectPlan } from '$lib/plan-projection'
  import routes from '$lib/routes'
  import { appStore } from '$lib/stores/app.svelte'

  import type { SimulationBatch, SimulationJob } from './simulation-worker'

  const plans = $derived(appStore.portfolios.map((p) => ({ value: p.id, label: p.name })))

  let planId = $state<string | undefined>(undefined)
  let runCount = $state(200)
  let volatilityPercent = $state(15)
  let inflationVolatilityPercent = $state(1)

  let runs = $state<SimulationRun[]>([])
  let target = $state(0)
  let workerError = $state<string | undefined>(undefined)
  const running = $derived(runs.length < target)

  const selected = $derived(appStore.portfolios.find((p) => p.id === (planId ?? plans[0]?.value)))

  // What the app shows for the plan: when it already cannot pay for something
  // with no randomness, there is nothing to simulate.
  const planError = $derived(
    selected ? projectPlan(selected.toJSON(), appStore.profile.toJSON()).error : undefined,
  )

  // The runs are split between workers, one per core less one for the page: a
  // run is a whole projection of the plan, tens of milliseconds of Decimal maths.
  let workers: Worker[] = []

  function start(): void {
    if (!selected || planError) return
    stop()
    // Plain copies: a worker cannot be posted the stores' reactive proxies.
    const plan = $state.snapshot(selected.toJSON())
    const profile = $state.snapshot(appStore.profile.toJSON())
    const params = {
      volatilityPercent: Number(volatilityPercent) || 0,
      inflationVolatilityPercent: Number(inflationVolatilityPercent) || 0,
    }
    runs = []
    workerError = undefined
    target = Math.max(1, Math.round(Number(runCount) || 0))
    const count = Math.min(target, Math.max(1, (navigator.hardwareConcurrency || 2) - 1))
    workers = Array.from({ length: count }, (_, i) => {
      const worker = new Worker(new URL('./simulation-worker.ts', import.meta.url), {
        type: 'module',
      })
      worker.onmessage = ({ data }: MessageEvent<SimulationBatch>) => {
        runs = [...runs, ...data]
        if (runs.length >= target) stop()
      }
      worker.onerror = (event) => {
        workerError = event.message || 'The simulation worker failed to start.'
        stop()
      }
      const share = Math.floor(target / count) + (i < target % count ? 1 : 0)
      const job: SimulationJob = { plan, profile, params: { ...params, runs: share } }
      worker.postMessage(job)
      return worker
    })
  }

  function stop(): void {
    for (const worker of workers) worker.terminate()
    workers = []
    target = runs.length
  }

  onDestroy(() => {
    for (const worker of workers) worker.terminate()
  })

  const W = 800
  const H = 240
  // Runs that stopped at something they could not pay for.
  const failures = $derived.by(() => {
    const years = runs.flatMap((r) => r.failedYear ?? []).sort((a, b) => a - b)
    if (years.length === 0) return undefined
    return { share: years.length / runs.length, first: years[0], median: percentile(years, 50) }
  })
  // The runs that reached the plan's last year.
  const stats = $derived.by(() => {
    const sorted = runs.flatMap((r) => r.netWorth ?? []).sort((a, b) => a - b)
    if (sorted.length < 2) return undefined
    const bins = Math.min(40, Math.max(10, Math.round(Math.sqrt(sorted.length))))
    const { lo, width, counts } = histogram(sorted, bins)
    const hi = sorted[sorted.length - 1]
    return {
      bins,
      lo,
      hi,
      width,
      counts,
      top: Math.max(...counts),
      x: (v: number) => ((v - lo) / (hi - lo || 1)) * W,
      marks: [5, 50, 95].map((q) => ({ q, v: percentile(sorted, q) })),
      count: sorted.length,
      mean: sorted.reduce((s, v) => s + v, 0) / sorted.length,
    }
  })

  const money = (v: number) => appStore.formatCompactCurrency(v)
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`
</script>

<div class="mx-auto flex max-w-4xl flex-col gap-8 p-8">
  <div class="flex items-center justify-between">
    <h1 class="text-3xl font-bold">Monte-Carlo simulation</h1>
    <Button variant="outline" href={resolve(routes.DEV)}>Back to dev tools</Button>
  </div>
  <p class="text-sm text-muted-foreground">
    Experimental. Each run projects the plan with a random return and a random inflation rate for
    every year. The return is each investment's APY plus a normal draw with the return volatility
    below, the same draw for all investments in a year. Inflation is the plan's rate plus its own
    normal draw with the inflation volatility. Everything else in the plan stays as it is. A run
    stops at the first thing the plan cannot pay for, as the plan does in the app: it counts as
    failed and is left out of the histogram.
  </p>

  {#if plans.length === 0}
    <p>No plans yet. Create one in the app, or load a preset from the dev tools.</p>
  {:else}
    <div class="grid grid-cols-1 items-end gap-4 sm:grid-cols-3">
      <div class="flex flex-col gap-1">
        <Label for="plan">Plan</Label>
        <SelectField
          id="plan"
          items={plans}
          value={planId ?? plans[0].value}
          onValueChange={(v) => (planId = v)}
        />
      </div>
      <div class="flex flex-col gap-1">
        <Label for="runs">Runs</Label>
        <Input id="runs" type="number" min="1" step="1" bind:value={runCount} />
      </div>
      <div class="flex flex-col gap-1">
        <Label for="volatility">Return volatility (% points a year)</Label>
        <Input id="volatility" type="number" min="0" step="any" bind:value={volatilityPercent} />
      </div>
      <div class="flex flex-col gap-1">
        <Label for="inflation-volatility">Inflation volatility (% points a year)</Label>
        <Input
          id="inflation-volatility"
          type="number"
          min="0"
          step="any"
          bind:value={inflationVolatilityPercent}
        />
      </div>
      {#if running}
        <Button variant="outline" onclick={stop}>Stop ({runs.length} / {target})</Button>
      {:else}
        <Button onclick={start} disabled={!!planError}>Run</Button>
      {/if}
    </div>
  {/if}

  {#if planError}
    <p class="text-sm text-destructive">
      This plan already fails with no randomness, so there is nothing to simulate: in
      {planError.month}/{planError.year}
      {planError.sourceName ?? 'cash'} cannot cover {planError.item.name}. Fix the plan in the app
      first.
    </p>
  {/if}

  {#if workerError}
    <p class="text-sm text-destructive">The simulation stopped: {workerError}</p>
  {/if}

  {#if failures}
    <p class="text-sm">
      <span class="font-bold text-destructive">
        {pct(failures.share)} of {runs.length} runs failed:
      </span>
      the plan could not pay for something. The earliest stopped in {failures.first}, the median one
      in {failures.median}.
    </p>
  {/if}

  {#if stats}
    <div class="flex flex-col gap-2">
      <h2 class="text-xl font-bold">
        Net worth in the last year, {stats.count} runs that reached it
      </h2>
      <p class="text-sm text-muted-foreground">
        Mean {money(stats.mean)} · p5 {money(stats.marks[0].v)} · median {money(stats.marks[1].v)} · p95
        {money(stats.marks[2].v)}
      </p>
      <svg
        viewBox="0 0 {W} {H + 16}"
        class="h-64 w-full"
        role="img"
        aria-label="Distribution of the net worth in the plan's last year"
      >
        {#each stats.counts as n, i (i)}
          {@const bw = W / stats.bins}
          {@const h = (n / stats.top) * H}
          {@const from = stats.lo + i * stats.width}
          <rect
            x={i * bw}
            y={H - h}
            width={Math.max(1, bw - 1)}
            height={h}
            class={from + stats.width < 0 ? 'fill-destructive' : 'fill-primary'}
          >
            <title>{money(from)} to {money(from + stats.width)}: {n} runs</title>
          </rect>
        {/each}
        {#each stats.marks as m (m.q)}
          <line
            x1={stats.x(m.v)}
            x2={stats.x(m.v)}
            y1="0"
            y2={H}
            class="stroke-foreground"
            stroke-dasharray="4 3"
          />
          <text
            x={stats.x(m.v)}
            y={H + 12}
            text-anchor="middle"
            class="fill-muted-foreground text-[10px]">p{m.q}</text
          >
        {/each}
      </svg>
      <p class="text-xs text-muted-foreground">
        From {money(stats.lo)} to {money(stats.hi)}, in today's money. Bars below zero are red.
      </p>
    </div>
  {/if}
</div>
