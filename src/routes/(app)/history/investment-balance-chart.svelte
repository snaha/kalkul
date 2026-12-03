<script lang="ts">
  import { daysBetween } from '$lib/@snaha/kalkul-maths'
  import { niceAxisBounds, yearTicks } from '$lib/chart-axis'
  import type { RecordedBalance } from '$lib/investment-performance'
  import { cn } from '$lib/utils'

  interface Props {
    /** Oldest first, at least two. */
    points: RecordedBalance[]
    /** Y-axis labels: pass appStore.formatCompactCurrency. */
    formatValue: (value: number) => string
    formatDate: (date: string) => string
    ariaLabel: string
    balanceLabel: string
    investedLabel: string
    costBasisLabel: string
    class?: string
  }

  let {
    points,
    formatValue,
    formatDate,
    ariaLabel,
    balanceLabel,
    investedLabel,
    costBasisLabel,
    class: className,
  }: Props = $props()

  let plotWidth = $state(0)
  let plotHeight = $state(0)

  // Minimum gap between two year labels; below it they are thinned.
  const MIN_TICK_SPACING = 40
  // Above this many points a dot each would run into a band.
  const MAX_DOTS = 24

  const bounds = $derived(
    niceAxisBounds(
      points.flatMap((point) => [point.balance, point.invested, point.costBasis ?? point.balance]),
      4,
    ),
  )
  const firstDate = $derived(points[0]?.date ?? '')
  const lastDate = $derived(points.at(-1)?.date ?? '')
  const spanDays = $derived(points.length < 2 ? 0 : Math.max(daysBetween(firstDate, lastDate), 0))

  const xOf = (date: string) =>
    (spanDays === 0 ? 1 : daysBetween(firstDate, date) / spanDays) * plotWidth
  function yOf(value: number): number {
    const span = bounds.max - bounds.min
    return (span === 0 ? 1 : 1 - (value - bounds.min) / span) * plotHeight
  }

  const toLine = (values: { x: number; y: number }[]) =>
    values.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ')

  const balances = $derived(points.map((p) => ({ x: xOf(p.date), y: yOf(p.balance) })))
  const invested = $derived(points.map((p) => ({ x: xOf(p.date), y: yOf(p.invested) })))
  // The cost basis stops where the transfers are no longer known.
  const costBasis = $derived(
    points.flatMap((p) =>
      p.costBasis === undefined ? [] : [{ x: xOf(p.date), y: yOf(p.costBasis) }],
    ),
  )
  const baselineY = $derived(yOf(0))
  const areaPath = $derived(
    balances.length > 1
      ? `${toLine(balances)} L ${balances.at(-1)?.x} ${baselineY} L ${balances[0].x} ${baselineY} Z`
      : '',
  )

  // A year per tick once the range crosses two new years; its two ends otherwise.
  const yearLabels = $derived.by(() => {
    const ticks = yearTicks(firstDate, lastDate).map((date) => ({ date, x: xOf(date) }))
    if (ticks.length < 2) return []
    const stride = Math.max(1, Math.ceil(MIN_TICK_SPACING / Math.max(ticks[1].x - ticks[0].x, 1)))
    return ticks.filter((_, i) => i % stride === 0)
  })
</script>

<div class={cn('flex flex-col gap-2', className)}>
  <div class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
    <span class="flex items-center gap-1.5">
      <span class="h-0 w-4 border-t-[1.5px] border-foreground"></span>
      {balanceLabel}
    </span>
    <span class="flex items-center gap-1.5">
      <span class="h-0 w-4 border-t-[1.5px] border-dashed border-muted-foreground"></span>
      {investedLabel}
    </span>
    <span class="flex items-center gap-1.5">
      <span class="h-0 w-4 border-t-[1.5px] border-dotted border-foreground"></span>
      {costBasisLabel}
    </span>
  </div>

  <div class="flex min-h-0 flex-1 gap-2 pt-[6px]">
    <div class="relative w-16 shrink-0">
      {#each bounds.ticks as tick, i (tick)}
        <span
          class="absolute right-0 -translate-y-1/2 text-xs leading-none text-muted-foreground"
          style:top="{((bounds.ticks.length - 1 - i) / Math.max(bounds.ticks.length - 1, 1)) *
            100}%"
        >
          {formatValue(tick)}
        </span>
      {/each}
    </div>

    <div
      class="relative min-w-0 flex-1"
      bind:clientWidth={plotWidth}
      bind:clientHeight={plotHeight}
    >
      <div class="absolute inset-0 flex flex-col justify-between">
        {#each bounds.ticks as tick (tick)}
          <div class="h-0 border-t border-border"></div>
        {/each}
      </div>

      {#if plotWidth > 0 && plotHeight > 0}
        <svg class="absolute inset-0 size-full overflow-visible" role="img" aria-label={ariaLabel}>
          {#if areaPath}
            <path d={areaPath} class="fill-foreground/10" />
          {/if}
          <path
            d={toLine(invested)}
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-dasharray="4 3"
            stroke-linejoin="round"
            class="text-muted-foreground"
          />
          <path
            d={toLine(costBasis)}
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-dasharray="1 3"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="text-foreground"
          />
          <path
            d={toLine(balances)}
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linejoin="round"
            class="text-foreground"
          />
          {#if balances.length <= MAX_DOTS}
            {#each balances as dot, i (i)}
              <circle cx={dot.x} cy={dot.y} r="3" class="fill-foreground" />
            {/each}
          {/if}
        </svg>
      {/if}
    </div>
  </div>

  <div class="flex h-4 gap-2 text-xs leading-none text-muted-foreground">
    <div class="w-16 shrink-0"></div>
    <div class="relative min-w-0 flex-1">
      {#if yearLabels.length > 0}
        {#each yearLabels as tick (tick.date)}
          <span class="absolute -translate-x-1/2 whitespace-nowrap" style:left="{tick.x}px">
            {tick.date.slice(0, 4)}
          </span>
        {/each}
      {:else}
        <span class="absolute left-0 whitespace-nowrap">{formatDate(firstDate)}</span>
        <span class="absolute right-0 whitespace-nowrap">{formatDate(lastDate)}</span>
      {/if}
    </div>
  </div>
</div>
