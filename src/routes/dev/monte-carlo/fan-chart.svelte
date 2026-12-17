<!-- localization-exclude -->
<script lang="ts">
  import { niceAxisBounds } from '$lib/chart-axis'
  import type { FanYear } from '$lib/monte-carlo'

  interface Props {
    /** One entry per year from `startYear`, as far as any run reached. */
    fan: FanYear[]
    startYear: number
    endYear: number
    selectedYear: number
    formatValue: (value: number) => string
    onYearClick: (year: number) => void
  }

  let { fan, startYear, endYear, selectedYear, formatValue, onYearClick }: Props = $props()

  const W = 560
  const H = 320
  const LEFT = 64
  const BOTTOM = 24
  const TOP = 8
  const RIGHT = 20
  const plotW = W - LEFT - RIGHT
  const plotH = H - TOP - BOTTOM

  const bounds = $derived(niceAxisBounds(fan.flatMap((y) => [y.p5, y.p95])))
  const span = $derived(Math.max(1, endYear - startYear))
  const x = (year: number) => LEFT + ((year - startYear) / span) * plotW
  const y = (value: number) =>
    TOP + plotH - ((value - bounds.min) / (bounds.max - bounds.min || 1)) * plotH

  /** The area between two percentiles, out along the upper and back along the lower. */
  function band(lower: keyof FanYear, upper: keyof FanYear): string {
    const out = fan.map((f, i) => `${x(startYear + i)},${y(f[upper])}`)
    const back = fan.map((f, i) => `${x(startYear + i)},${y(f[lower])}`).reverse()
    return `M ${[...out, ...back].join(' L ')} Z`
  }
  const median = $derived(fan.map((f, i) => `${x(startYear + i)},${y(f.p50)}`).join(' L '))

  // A label every five years, or every year of a short plan.
  const yearTicks = $derived.by(() => {
    const step = span > 12 ? 5 : 1
    const ticks: number[] = []
    for (let year = Math.ceil(startYear / step) * step; year <= endYear; year += step) {
      ticks.push(year)
    }
    return ticks
  })

  const selected = $derived(fan[selectedYear - startYear])

  function click(event: MouseEvent & { currentTarget: SVGSVGElement }): void {
    const box = event.currentTarget.getBoundingClientRect()
    const at = ((event.clientX - box.left) / box.width) * W
    const year = Math.round(startYear + ((at - LEFT) / plotW) * span)
    onYearClick(Math.min(endYear, Math.max(startYear, year)))
  }
</script>

<!-- A click picks the year under it; the year chooser beside the chart is the
     keyboard's way to the same thing. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<svg
  viewBox="0 0 {W} {H}"
  class="w-full cursor-pointer"
  role="img"
  aria-label="Net worth over the plan: median, the middle half and the middle 90% of runs"
  onclick={click}
>
  {#each bounds.ticks as tick (tick)}
    <line
      x1={LEFT}
      x2={W - RIGHT}
      y1={y(tick)}
      y2={y(tick)}
      class="stroke-border"
      stroke-dasharray="4 4"
    />
    <text
      x={LEFT - 8}
      y={y(tick)}
      text-anchor="end"
      dominant-baseline="middle"
      class="fill-muted-foreground text-[11px]">{formatValue(tick)}</text
    >
  {/each}
  {#each yearTicks as year (year)}
    <text x={x(year)} y={H - 6} text-anchor="middle" class="fill-muted-foreground text-[11px]"
      >{year}</text
    >
  {/each}

  {#if fan.length > 1}
    <path d={band('p5', 'p95')} class="fill-sky-400/25" />
    <path d={band('p25', 'p75')} class="fill-sky-500/40" />
    <path d="M {median}" fill="none" class="stroke-sky-600" stroke-width="2" />
  {/if}

  <line
    x1={x(selectedYear)}
    x2={x(selectedYear)}
    y1={TOP}
    y2={TOP + plotH}
    class="stroke-foreground"
  />
  {#if selected}
    <circle cx={x(selectedYear)} cy={y(selected.p50)} r="4" class="fill-sky-600" />
  {/if}
</svg>
<p class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
  <span><span class="inline-block h-0.5 w-3 bg-sky-600 align-middle"></span> median</span>
  <span
    ><span class="inline-block size-3 bg-sky-500/40 align-middle"></span> middle half of runs</span
  >
  <span><span class="inline-block size-3 bg-sky-400/25 align-middle"></span> middle 90%</span>
</p>
