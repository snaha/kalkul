<!-- localization-exclude -->
<script lang="ts">
  import { onDestroy } from 'svelte'

  import { resolve } from '$app/paths'

  import DonutChart from '$lib/components/donut-chart.svelte'
  import SelectField from '$lib/components/select-field.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Input } from '$lib/components/ui/input'
  import { Label } from '$lib/components/ui/label'
  import YearChooser from '$lib/components/year-chooser.svelte'
  import {
    OUTCOMES,
    type Outcome,
    type SimulationRun,
    histogram,
    netWorthFan,
    netWorthsIn,
    outcomeOf,
    percentile,
    successGrade,
  } from '$lib/monte-carlo'
  import { projectPlan, yearOf } from '$lib/plan-projection'
  import routes from '$lib/routes'
  import { appStore } from '$lib/stores/app.svelte'

  import FanChart from './fan-chart.svelte'
  import type { SimulationBatch, SimulationJob } from './simulation-worker'

  const plans = $derived(appStore.portfolios.map((p) => ({ value: p.id, label: p.name })))

  let planId = $state<string | undefined>(undefined)
  let runCount = $state(200)
  let seed = $state<number | undefined>(undefined)
  let volatilityPercent = $state(15)
  // A volatility of its own for an investment, by id; blank follows the one above.
  let volatilityById = $state<Record<string, number | undefined>>({})
  let correlation = $state(0.7)
  let inflationVolatilityPercent = $state(1)
  let inflationPersistence = $state(0.5)
  let spikeChancePercent = $state(0)
  let spikeYears = $state(3)
  let spikeRatePercent = $state(8)

  // Raw: a thousand runs of a year list each are replaced, never edited.
  let runs = $state.raw<SimulationRun[]>([])
  let target = $state(0)
  let workerError = $state<string | undefined>(undefined)
  const running = $derived(runs.length < target)

  const selected = $derived(appStore.portfolios.find((p) => p.id === (planId ?? plans[0]?.value)))

  // What the app shows for the plan: when it already cannot pay for something
  // with no randomness, there is nothing to simulate.
  const baseline = $derived(
    selected ? projectPlan(selected.toJSON(), appStore.profile.toJSON()) : undefined,
  )
  const planError = $derived(baseline?.error)

  const startYear = $derived(selected ? yearOf(selected.start_date) : 0)
  const endYear = $derived(selected ? yearOf(selected.end_date) : 0)
  // The year whose distribution is shown: the plan's last until one is picked.
  let pickedYear = $state<number | undefined>(undefined)
  const selectedYear = $derived(Math.min(endYear, Math.max(startYear, pickedYear ?? endYear)))
  const age = $derived.by(() => {
    const birthDate = appStore.profile.birthDate
    return birthDate ? selectedYear - birthDate.getFullYear() : undefined
  })

  // The runs are split between workers, one per core less one for the page: a
  // run is a whole projection of the plan, tens of milliseconds of Decimal maths.
  let workers: Worker[] = []

  // A cleared number input holds no number: undefined, or an empty string.
  const isBlank = (value: unknown) => value === undefined || value === '' || Number.isNaN(value)

  function start(): void {
    if (!selected || planError) return
    stop()
    // Plain copies: a worker cannot be posted the stores' reactive proxies.
    const plan = $state.snapshot(selected.toJSON())
    const profile = $state.snapshot(appStore.profile.toJSON())
    const own = Object.entries(volatilityById).flatMap(([id, value]) =>
      isBlank(value) ? [] : [[id, Number(value)] as const],
    )
    const params = {
      seed: isBlank(seed) ? undefined : Math.round(Number(seed)),
      volatilityPercent: Number(volatilityPercent) || 0,
      volatilityById: Object.fromEntries(own),
      correlation: Number(correlation) || 0,
      inflationVolatilityPercent: Number(inflationVolatilityPercent) || 0,
      inflationPersistence: Math.min(1, Math.max(0, Number(inflationPersistence) || 0)),
      spikeChancePercent: Number(spikeChancePercent) || 0,
      spikeYears: Number(spikeYears) || 1,
      spikeRatePercent: Number(spikeRatePercent) || 0,
    }
    runs = []
    workerError = undefined
    target = Math.max(1, Math.round(Number(runCount) || 0))
    const count = Math.min(target, Math.max(1, (navigator.hardwareConcurrency || 2) - 1))
    let assigned = 0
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
      const job: SimulationJob = {
        plan,
        profile,
        params: { ...params, runs: share, firstRun: assigned },
      }
      assigned += share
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

  // How the runs ended, for the success ring: green, blue, orange, dark
  // orange and red, from the best outcome to a failed run.
  const OUTCOME_STYLE: Record<Outcome, { color: string; label: string }> = {
    tenYears: { color: '#14b8a6', label: 'Ended with 10 or more years of spending left' },
    fiveYears: { color: '#38bdf8', label: 'Ended with 5 to 10 years of spending left' },
    twoYears: { color: '#fb923c', label: 'Ended with 2 to 5 years of spending left' },
    underTwoYears: { color: '#ea580c', label: 'Ended with less than 2 years of spending left' },
    failed: { color: '#ef4444', label: 'Failed: could not pay for something' },
  }
  const success = $derived.by(() => {
    if (runs.length === 0) return undefined
    const outcomes = runs.map((run) => outcomeOf(run))
    const count = (outcome: Outcome) => outcomes.filter((o) => o === outcome).length
    const rate = 1 - count('failed') / runs.length
    const failedYears = runs.flatMap((r) => r.failedYear ?? []).sort((a, b) => a - b)
    return {
      rate,
      grade: successGrade(rate),
      // Runs that got to the end with little left: the two orange grades.
      thin: (count('twoYears') + count('underTwoYears')) / runs.length,
      projectedRunway: baseline?.years.at(-1)?.runwayYears,
      segments: OUTCOMES.map((o) => ({ ...OUTCOME_STYLE[o], value: count(o) })),
      // When the failed runs stopped.
      failed:
        failedYears.length > 0
          ? { first: failedYears[0], median: percentile(failedYears, 50) }
          : undefined,
    }
  })

  const fan = $derived(netWorthFan(runs, endYear - startYear + 1))

  // The spread of net worth in the chosen year, over the runs that reached it.
  const W = 560
  const H = 280
  const stats = $derived.by(() => {
    const sorted = netWorthsIn(runs, selectedYear - startYear)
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

<div class="mx-auto flex max-w-6xl flex-col gap-8 p-8">
  <div class="flex items-center justify-between">
    <h1 class="text-3xl font-bold">Monte-Carlo simulation</h1>
    <Button variant="outline" href={resolve(routes.DEV)}>Back to dev tools</Button>
  </div>
  <p class="text-sm text-muted-foreground">
    Experimental. Each run projects the plan with a random return for every investment and a random
    inflation rate for every year; everything else in the plan stays as it is. A run stops at the
    first thing the plan cannot pay for, as the plan does in the app: it counts as failed, and the
    charts of a year show the runs that reached that year.
  </p>

  {#if plans.length === 0}
    <p>No plans yet. Create one in the app, or load a preset from the dev tools.</p>
  {:else}
    <div class="grid grid-cols-1 items-end gap-4 sm:grid-cols-4">
      <div class="flex flex-col gap-1 sm:col-span-2">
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
        <Label for="seed">Seed (blank: new draws every time)</Label>
        <Input id="seed" type="number" step="1" bind:value={seed} />
      </div>
    </div>

    <div class="flex flex-col gap-3">
      <h2 class="text-xl font-bold">Returns</h2>
      <p class="text-sm text-muted-foreground">
        An investment's growth in a year is lognormal around its own APY, which stays the median
        year; the volatility is how wide it swings. Each year's move is part a market draw shared by
        all investments and part the investment's own: the correlation sets the mix, from 0 (each on
        its own) to 1 (all together).
      </p>
      <div class="grid grid-cols-1 items-end gap-4 sm:grid-cols-4">
        <div class="flex flex-col gap-1">
          <Label for="volatility">Volatility (% a year)</Label>
          <Input id="volatility" type="number" min="0" step="any" bind:value={volatilityPercent} />
        </div>
        <div class="flex flex-col gap-1">
          <Label for="correlation">Correlation (0 to 1)</Label>
          <Input
            id="correlation"
            type="number"
            min="0"
            max="1"
            step="0.05"
            bind:value={correlation}
          />
        </div>
      </div>
      {#if selected && selected.investments.length > 0}
        <div class="grid grid-cols-1 items-end gap-4 sm:grid-cols-4">
          {#each selected.investments as investment (investment.id)}
            <div class="flex flex-col gap-1">
              <Label for="volatility-{investment.id}" class="truncate">
                {investment.name} ({appStore.formatNumber(investment.apy)}%)
              </Label>
              <Input
                id="volatility-{investment.id}"
                type="number"
                min="0"
                step="any"
                placeholder="{volatilityPercent} (the volatility above)"
                bind:value={volatilityById[investment.id]}
              />
            </div>
          {/each}
        </div>
      {/if}
    </div>

    <div class="flex flex-col gap-3">
      <h2 class="text-xl font-bold">Inflation</h2>
      <p class="text-sm text-muted-foreground">
        Inflation hovers around a level, the plan's rate. Each year it gets a new shock of the size
        of the volatility and keeps a share of last year's gap from the level (the persistence: 0
        forgets it, near 1 lets a rise linger for years). A spike moves the level itself to the
        spike rate for a few years, then it returns to the plan's rate.
      </p>
      <div class="grid grid-cols-1 items-end gap-4 sm:grid-cols-5">
        <div class="flex flex-col gap-1">
          <Label for="inflation-volatility">Volatility (% points a year)</Label>
          <Input
            id="inflation-volatility"
            type="number"
            min="0"
            step="any"
            bind:value={inflationVolatilityPercent}
          />
        </div>
        <div class="flex flex-col gap-1">
          <Label for="inflation-persistence">Persistence (0 to 1)</Label>
          <Input
            id="inflation-persistence"
            type="number"
            min="0"
            max="1"
            step="0.05"
            bind:value={inflationPersistence}
          />
        </div>
        <div class="flex flex-col gap-1">
          <Label for="spike-chance">Spike chance (% a year)</Label>
          <Input
            id="spike-chance"
            type="number"
            min="0"
            step="any"
            bind:value={spikeChancePercent}
          />
        </div>
        <div class="flex flex-col gap-1">
          <Label for="spike-years">Spike length (years)</Label>
          <Input id="spike-years" type="number" min="1" step="any" bind:value={spikeYears} />
        </div>
        <div class="flex flex-col gap-1">
          <Label for="spike-rate">Spike rate (% a year)</Label>
          <Input id="spike-rate" type="number" step="any" bind:value={spikeRatePercent} />
        </div>
      </div>
    </div>

    <div>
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

  {#if success}
    <div class="flex flex-wrap items-center gap-8">
      <DonutChart
        segments={success.segments}
        centerLabel={pct(success.rate)}
        centerSublabel="Success rate"
        size={200}
        gap={3}
      />
      <div class="flex min-w-64 flex-1 flex-col gap-3">
        <p class="text-lg">
          This chance of success looks <span class="font-bold">{success.grade}</span>. The plan
          reached its last year in
          <span class="font-bold">{pct(success.rate)}</span>
          of <span class="font-bold">{appStore.formatNumber(runs.length)}</span> runs with random
          returns and inflation{#if success.failed}; the earliest failed run stopped in {success
              .failed.first}, the median one in {success.failed.median}{/if}.
        </p>
        {#if success.thin > 0}
          <p class="text-sm">
            Reaching the last year is not the same as reaching it comfortably: in
            <span class="font-bold">{pct(success.thin)}</span> of runs the plan got there with less than
            5 years of spending left.
          </p>
        {/if}
        <ul class="flex flex-col gap-1 text-sm">
          {#each success.segments as segment (segment.label)}
            <li class="flex items-center gap-2">
              <span class="size-2.5 rounded-[2px]" style="background-color: {segment.color}"></span>
              <span class="flex-1">{segment.label}</span>
              <span class="tabular-nums">{pct(segment.value / runs.length)}</span>
            </li>
          {/each}
        </ul>
        <p class="text-xs text-muted-foreground">
          Years of spending left: the portfolio in the plan's last year (cash and investments less
          the loans not secured by an asset, so no property) over that year's expenses and loan
          installments.
          {#if success.projectedRunway !== undefined}
            The plan's own projection, with no randomness, ends with
            {success.projectedRunway.toFixed(1)} years.
          {/if}
        </p>
      </div>
    </div>
  {/if}

  {#if fan.length > 0}
    <div class="grid grid-cols-1 gap-8 lg:grid-cols-2">
      <div class="flex flex-col gap-2">
        <h2 class="text-xl font-bold">Net worth</h2>
        <FanChart
          {fan}
          {startYear}
          {endYear}
          {selectedYear}
          formatValue={money}
          onYearClick={(year) => (pickedYear = year)}
        />
      </div>

      <div class="flex flex-col gap-2">
        <h2 class="text-xl font-bold">Distribution</h2>
        <YearChooser
          bind:selectedYear={() => selectedYear, (year) => (pickedYear = year)}
          {startYear}
          {endYear}
          {age}
        />
        {#if stats}
          <svg
            viewBox="0 0 {W} {H + 16}"
            class="w-full"
            role="img"
            aria-label="Distribution of the net worth in {selectedYear}"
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
                class={from + stats.width < 0 ? 'fill-destructive' : 'fill-sky-500/40'}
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
          <p class="text-sm text-muted-foreground">
            Net worth in {selectedYear}, in today's money, over the {stats.count} of {runs.length} runs
            that reached it: mean {money(stats.mean)} · p5 {money(stats.marks[0].v)} · median {money(
              stats.marks[1].v,
            )} · p95 {money(stats.marks[2].v)}. From {money(stats.lo)} to {money(stats.hi)}; bars
            below zero are red.
          </p>
        {:else}
          <p class="text-sm text-muted-foreground">
            Fewer than two of the {runs.length} runs reached {selectedYear}.
          </p>
        {/if}
      </div>
    </div>
  {/if}
</div>
