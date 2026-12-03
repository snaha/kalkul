<script lang="ts">
  import { _, locale } from 'svelte-i18n'

  import { daysBetween } from '$lib/@snaha/kalkul-maths'
  import { labelsWithYear, monthTicks, niceAxisBounds } from '$lib/chart-axis'
  import { CATEGORY_COLORS } from '$lib/chart-colors'
  import {
    type HistoryCategory,
    type HistoryPoint,
    RESTS_ON,
    isGiven,
    stackCategories,
  } from '$lib/history-series'
  import { RUNWAY_CAP_YEARS } from '$lib/runway'
  import { cn, parseDateOnly } from '$lib/utils'

  const COLORS: Record<HistoryCategory, string> = {
    cash: CATEGORY_COLORS.cash,
    investments: CATEGORY_COLORS.investments[0],
    tangibleAssets: CATEGORY_COLORS.tangibleAssets[0],
    liabilities: CATEGORY_COLORS.liabilities[0],
  }

  interface Props {
    points: HistoryPoint[]
    /** Y-axis labels — pass appStore.formatCompactCurrency (or similar). */
    formatValue: (value: number) => string
    /** Tooltip amounts, in full — pass appStore.formatCurrency. */
    formatAmount: (value: number) => string
    formatDate: (date: string) => string
    formatPercent: (value: number, digits: number) => string
    formatNumber: (value: number) => string
    /** Label for the trailing point, e.g. "Now". */
    nowLabel: string
    ariaLabel: string
    /** Called with a recorded point's date when its dot is clicked. */
    onSelect?: (date: string) => void
    /**
     * Called when the projected "now" dot is clicked — the estimate for a day
     * with no snapshot yet — so the caller can offer to record one.
     */
    onAdd?: () => void
    /** Adds the legend under the chart, which names and hides the categories. */
    legend?: boolean
    class?: string
  }

  let {
    points,
    formatValue,
    formatAmount,
    formatDate,
    formatPercent,
    formatNumber,
    nowLabel,
    ariaLabel,
    onSelect,
    onAdd,
    legend = false,
    class: className,
  }: Props = $props()

  // Month names are translations, so the X-axis ticks follow the UI language
  // rather than the profile's number-formatting locale (which the caller's
  // `formatValue` resolves for the Y axis). Read here rather than passed in:
  // every chart labels its axis the same way, and a locale string has no
  // business travelling through props.
  const shortMonth = $derived(new Intl.DateTimeFormat($locale ?? undefined, { month: 'short' }))
  const monthWithYear = $derived(
    new Intl.DateTimeFormat($locale ?? undefined, { month: 'short', year: 'numeric' }),
  )

  // The leading tick carries a year, matching the spec; a chart longer than a
  // year repeats it where a new year starts (`labelsWithYear`).
  function formatMonth(date: string, withYear: boolean): string {
    const parsed = parseDateOnly(date)
    return withYear ? monthWithYear.format(parsed) : shortMonth.format(parsed)
  }

  function formatYears(years: number | undefined): string {
    if (years === undefined) return '—'
    if (years === Infinity)
      return $_('page.dashboard.finances.history.tooltip.yearsCapped', {
        values: { years: formatNumber(RUNWAY_CAP_YEARS) },
      })
    return $_('page.dashboard.finances.history.tooltip.years', {
      values: { years: formatNumber(Math.round(years * 10) / 10) },
    })
  }

  // Geometry is computed in real pixels rather than a stretched viewBox so
  // strokes and dots keep their shape at any panel width.
  let plotWidth = $state(0)
  let plotHeight = $state(0)

  const DOT_SIZE = 8
  // Room for the "Now" label so a month tick can't collide with it.
  const NOW_LABEL_WIDTH = 40
  // Minimum gap between month labels. Wide enough for the leading "Mon YYYY"
  // tick; below it, labels are thinned rather than allowed to overlap.
  const MIN_TICK_SPACING = 56
  // Gap between a hovered dot and its tooltip.
  const TOOLTIP_GAP = 12

  // Listed from the top of the stack down. A category the history never held
  // has no band worth drawing.
  const categories = $derived(
    [
      { key: 'cash' as const, label: $_('page.plan.cash') },
      { key: 'investments' as const, label: $_('page.plan.investments') },
      { key: 'tangibleAssets' as const, label: $_('page.plan.tangibleAssets') },
      { key: 'liabilities' as const, label: $_('page.plan.liabilities') },
    ].filter((category) => points.some((point) => point[category.key] !== 0)),
  )

  // Bands switched off in the legend. The axis covers only what is drawn.
  let hidden = $state<HistoryCategory[]>([])
  const drawn = $derived(
    categories.map((category) => category.key).filter((key) => !hidden.includes(key)),
  )

  function toggle(key: HistoryCategory) {
    hidden = hidden.includes(key) ? hidden.filter((other) => other !== key) : [...hidden, key]
  }

  // Where each drawn category runs on every date: the assets stacked up from
  // zero, liabilities down from it. Every date lists the same categories in
  // the same order.
  const stacks = $derived(points.map((point) => stackCategories(point, drawn)))

  const bounds = $derived(
    niceAxisBounds(
      points.flatMap((point, i) => [point.netWorth, ...stacks[i].map((band) => band.to)]),
    ),
  )

  const firstDate = $derived(points[0]?.date ?? '')
  const lastDate = $derived(points.at(-1)?.date ?? '')
  // A single point (or several recorded on one day) has no span to scale
  // against; pin it to the right edge where "Now" sits. The length guard keeps
  // an empty series out of `daysBetween`, whose NaN would poison every
  // position — the dashboard never passes one, but the component shouldn't
  // rely on that.
  const spanDays = $derived(points.length < 2 ? 0 : Math.max(daysBetween(firstDate, lastDate), 0))

  /** Horizontal position of a date as a fraction of the plot width. */
  function xFraction(date: string): number {
    if (spanDays === 0) return 1
    return daysBetween(firstDate, date) / spanDays
  }

  /** Vertical position of a value as a fraction of the plot height, top-down. */
  function yFraction(value: number): number {
    const span = bounds.max - bounds.min
    return span === 0 ? 1 : 1 - (value - bounds.min) / span
  }

  const plotted = $derived(
    points.map((point) => ({
      ...point,
      x: xFraction(point.date) * plotWidth,
      y: yFraction(point.netWorth) * plotHeight,
    })),
  )

  const baselineY = $derived(yFraction(0) * plotHeight)

  // The line is split at the last recorded point: everything up to it is drawn
  // solid over a filled area, and the projected tail continues as a bare dashed
  // stroke so an estimate never reads as recorded history.
  const lastActualIndex = $derived.by(() => {
    const index = plotted.findLastIndex((p) => !p.projected)
    return index === -1 ? 0 : index
  })
  const actualSegment = $derived(plotted.slice(0, lastActualIndex + 1))
  const projectedSegment = $derived(plotted.slice(lastActualIndex))

  const toLine = (segment: { x: number; y: number }[]) =>
    segment.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ')

  // Recorded points get a dot each, plus one for "now" at the end of the tail.
  // The samples in between describe the curve's shape, not moments worth
  // marking — a dot on each would read as eight more readings than were taken.
  const dots = $derived(
    plotted.filter((point, index) => !point.projected || index === plotted.length - 1),
  )

  // The dot under the pointer (or keyboard focus): it gets a vertical guide
  // and a tooltip with the reading on that date.
  let activeDate = $state<string | undefined>(undefined)
  const active = $derived(dots.find((point) => point.date === activeDate))

  // The plot is split into one column per dot, each reaching halfway to its
  // neighbours, so the tooltip follows the pointer anywhere over the chart.
  const columns = $derived(
    dots.map((point, i) => {
      const left = i === 0 ? 0 : (dots[i - 1].x + point.x) / 2
      const right = i === dots.length - 1 ? plotWidth : (point.x + dots[i + 1].x) / 2
      return { point, left, width: right - left }
    }),
  )

  function select(point: HistoryPoint) {
    if (point.projected) onAdd?.()
    else onSelect?.(point.date)
  }

  // The tooltip sits at the middle of the plot's height, whatever the dot's,
  // so it moves only sideways as the pointer does.
  const tooltipY = $derived(plotHeight / 2)

  const actualLine = $derived(actualSegment.length > 1 ? toLine(actualSegment) : '')
  const projectedLine = $derived(projectedSegment.length > 1 ? toLine(projectedSegment) : '')

  // One band per drawn category: filled over the recorded dates, with its
  // outer edge drawn as a line that runs on, dashed, through the projected tail.
  const bands = $derived(
    (stacks[0] ?? []).map(({ key }, band) => {
      const inner = plotted.map((point, i) => ({
        x: point.x,
        y: yFraction(stacks[i][band].from) * plotHeight,
      }))
      const outer = plotted.map((point, i) => ({
        x: point.x,
        y: yFraction(stacks[i][band].to) * plotHeight,
      }))
      const recorded = lastActualIndex + 1
      return {
        key,
        area:
          recorded > 1
            ? `${toLine([...outer.slice(0, recorded), ...inner.slice(0, recorded).reverse()])} Z`
            : '',
        actual: recorded > 1 ? toLine(outer.slice(0, recorded)) : '',
        projected: outer.length - lastActualIndex > 1 ? toLine(outer.slice(lastActualIndex)) : '',
      }
    }),
  )
  const areaPath = $derived(
    actualSegment.length > 1
      ? `${toLine(actualSegment)} L ${actualSegment.at(-1)?.x} ${baselineY} L ${actualSegment[0].x} ${baselineY} Z`
      : '',
  )

  const monthLabels = $derived.by(() => {
    const ticks = monthTicks(firstDate, lastDate).map((date) => ({
      date,
      x: xFraction(date) * plotWidth,
    }))
    // Two years of history would otherwise print 24 overlapping labels; keep
    // every Nth so whatever survives is legible at the current width.
    const gap = ticks.length > 1 ? ticks[1].x - ticks[0].x : plotWidth
    const stride = Math.max(1, Math.ceil(MIN_TICK_SPACING / Math.max(gap, 1)))
    const shown = ticks
      .filter((_, i) => i % stride === 0)
      // The trailing "Now" label owns the right edge.
      .filter((tick) => plotWidth - tick.x > NOW_LABEL_WIDTH)
    const withYear = labelsWithYear(
      shown.map((tick) => tick.date),
      ticks.length > 12,
    )
    return shown.map((tick, i) => ({ ...tick, withYear: withYear[i] }))
  })
</script>

{#snippet swatch(color: string)}
  <span class="size-3 shrink-0 rounded-[2px]" style:background-color={color}></span>
{/snippet}

<!-- A given figure is bold and a calculated one regular, as in Quick update. -->
{#snippet row(label: string, value: string, bold: boolean, color?: string, negative = false)}
  <div class="flex items-center gap-2">
    {#if color}
      {@render swatch(color)}
    {/if}
    <span class="min-w-0 flex-1 truncate text-sm">{label}</span>
    <span
      class={cn(
        'shrink-0 text-right text-base',
        bold ? 'font-bold' : 'font-normal',
        negative && 'text-destructive',
      )}
    >
      {value}
    </span>
  </div>
{/snippet}

<!-- The top padding leaves room for the topmost Y-axis label, which is centred
     on the first grid line and so sits half a line above the plot. -->
<div class={cn('flex flex-col gap-2 pt-[6px]', className)}>
  <div class="flex min-h-0 flex-1 gap-2">
    <!-- Y axis. Each label is centred on its own grid line rather than spread
         with justify-between, so the two can't drift apart. -->
    <div class="relative w-12 shrink-0">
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
      <!-- Grid -->
      <div class="absolute inset-0 flex flex-col justify-between">
        {#each bounds.ticks as tick (tick)}
          <div class="h-0 border-t border-border"></div>
        {/each}
      </div>

      {#if plotWidth > 0 && plotHeight > 0}
        <svg class="absolute inset-0 size-full overflow-visible" role="img" aria-label={ariaLabel}>
          {#if areaPath && bands.length === 0}
            <path d={areaPath} class="fill-muted" />
          {/if}
          {#each bands as band (band.key)}
            {#if band.area}
              <path d={band.area} fill={COLORS[band.key]} fill-opacity="0.35" />
            {/if}
            {#if band.actual}
              <path
                d={band.actual}
                fill="none"
                stroke={COLORS[band.key]}
                stroke-width="1.5"
                stroke-linejoin="round"
              />
            {/if}
            {#if band.projected}
              <path
                d={band.projected}
                fill="none"
                stroke={COLORS[band.key]}
                stroke-width="1.5"
                stroke-dasharray="4 3"
                stroke-linejoin="round"
              />
            {/if}
          {/each}
          {#if actualLine}
            <path
              d={actualLine}
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linejoin="round"
              class="text-foreground"
            />
          {/if}
          {#if projectedLine}
            <path
              d={projectedLine}
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-dasharray="4 3"
              stroke-linejoin="round"
              class="text-foreground"
            />
          {/if}
        </svg>

        {#if active}
          <div
            class="pointer-events-none absolute inset-y-0 w-px bg-foreground"
            style:left="{active.x}px"
          ></div>
          {#each stackCategories(active, drawn) as band (band.key)}
            <span
              class="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-background"
              style:left="{active.x}px"
              style:top="{yFraction(band.to) * plotHeight}px"
              style:background-color={COLORS[band.key]}
            ></span>
          {/each}
        {/if}

        {#each columns as column (column.point.date)}
          <!-- Pointer only: the dot above it is the control a keyboard or a
               screen reader reaches. -->
          <button
            type="button"
            tabindex="-1"
            aria-hidden="true"
            class={cn(
              'absolute inset-y-0',
              (column.point.projected ? onAdd : onSelect) ? 'cursor-pointer' : 'cursor-default',
            )}
            style:left="{column.left}px"
            style:width="{column.width}px"
            onmouseenter={() => (activeDate = column.point.date)}
            onmouseleave={() => (activeDate = undefined)}
            onclick={() => select(column.point)}
          ></button>
        {/each}

        {#each dots as point (point.date)}
          <!-- Recorded points are solid; the projected "now" point is hollow.
               A button, so the tooltip also opens on focus. -->
          <button
            type="button"
            class={cn(
              'absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-foreground',
              point.projected ? 'bg-background' : 'bg-foreground',
              (point.projected ? onAdd : onSelect) ? 'cursor-pointer' : 'cursor-default',
            )}
            style:left="{point.x}px"
            style:top="{point.y}px"
            style:width="{DOT_SIZE}px"
            style:height="{DOT_SIZE}px"
            aria-label="{formatDate(point.date)}: {formatAmount(point.netWorth)}"
            onmouseenter={() => (activeDate = point.date)}
            onmouseleave={() => (activeDate = undefined)}
            onfocus={() => (activeDate = point.date)}
            onblur={() => (activeDate = undefined)}
            onclick={() => select(point)}
          ></button>
        {/each}

        {#if active}
          <!-- Beside the dot, on whichever side has more room. -->
          <div
            class="pointer-events-none absolute z-10 flex w-72 -translate-y-1/2 flex-col gap-2 rounded-lg border bg-popover p-[9px] text-popover-foreground shadow-md"
            style:top="{tooltipY}px"
            style:left={active.x < plotWidth / 2 ? `${active.x + TOOLTIP_GAP}px` : undefined}
            style:right={active.x < plotWidth / 2
              ? undefined
              : `${plotWidth - active.x + TOOLTIP_GAP}px`}
          >
            <div class="flex items-center gap-2">
              <span class="flex-1 text-sm">{formatDate(active.date)}</span>
              {#if active.projected ? onAdd : onSelect}
                <span class="flex-1 text-right text-xs text-muted-foreground">
                  {active.projected
                    ? $_('page.dashboard.finances.history.tooltip.clickToAdd')
                    : $_('page.dashboard.finances.history.tooltip.clickToEdit')}
                </span>
              {/if}
            </div>
            <div class="flex flex-col whitespace-nowrap">
              {@render row(
                $_('page.dashboard.finances.history.tooltip.netWorth'),
                formatAmount(active.netWorth),
                isGiven(active, RESTS_ON.netWorth),
                categories.length > 0 ? 'var(--foreground)' : undefined,
              )}
              {#each categories as category (category.key)}
                {@const debt = category.key === 'liabilities' && active.liabilities > 0}
                {@render row(
                  category.label,
                  formatAmount(debt ? -active.liabilities : active[category.key]),
                  isGiven(active, [category.key]),
                  COLORS[category.key],
                  debt,
                )}
              {/each}
              {#if categories.length > 0}
                <div class="my-1 border-t"></div>
              {/if}
              {@render row(
                $_('page.dashboard.finances.history.tooltip.runway'),
                formatYears(active.runwayYears),
                isGiven(active, RESTS_ON.portfolio),
              )}
              {@render row(
                $_('page.dashboard.finances.history.tooltip.fi'),
                active.fiPercent === undefined ? '—' : formatPercent(active.fiPercent, 0),
                isGiven(active, RESTS_ON.portfolio),
              )}
            </div>
          </div>
        {/if}
      {/if}
    </div>
  </div>

  <!-- X axis. The leading spacer mirrors the Y-axis column so tick positions
       line up with the plot they were measured against. -->
  <div class="flex h-4 gap-2 text-xs leading-none">
    <div class="w-12 shrink-0"></div>
    <div class="relative min-w-0 flex-1">
      {#each monthLabels as tick (tick.date)}
        <span
          class="absolute -translate-x-1/2 whitespace-nowrap text-muted-foreground"
          style:left="{tick.x}px">{formatMonth(tick.date, tick.withYear)}</span
        >
      {/each}
      <span class="absolute right-0 whitespace-nowrap font-medium text-foreground">{nowLabel}</span>
    </div>
  </div>

  {#if legend && categories.length > 0}
    <!-- Legend, indented to the plot's left edge. Net worth is always drawn. -->
    <div class="flex flex-wrap gap-x-4 gap-y-1 pt-1 pl-14 text-xs leading-none">
      <span class="flex items-center gap-1.5">
        {@render swatch('var(--foreground)')}
        {$_('page.dashboard.finances.history.tooltip.netWorth')}
      </span>
      {#each categories as category (category.key)}
        {@const shown = !hidden.includes(category.key)}
        <button
          type="button"
          class={cn(
            'flex cursor-pointer items-center gap-1.5',
            !shown && 'text-muted-foreground line-through',
          )}
          aria-pressed={shown}
          onclick={() => toggle(category.key)}
        >
          {@render swatch(shown ? COLORS[category.key] : 'var(--border)')}
          {category.label}
        </button>
      {/each}
    </div>
  {/if}
</div>
