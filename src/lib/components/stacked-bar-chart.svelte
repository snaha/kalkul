<script lang="ts" module>
  export type BarData = {
    year: number
    cash: number
    investments: number
    tangibleAssets: number
    liabilities: number // Positive number, rendered as negative
  }

  // Figures recorded on a date during the projection. Liabilities are positive,
  // like a bar's.
  export type RecordedSample = {
    // Where the date falls on a continuous year axis, 2025 being 1 January 2025.
    // A bar stands for the end of its year, so the 2024 bar sits at 2025.
    position: number
    cash: number
    investments: number
    tangibleAssets: number
    liabilities: number
  }

  export type HoverPosition = {
    x: number
    y: number
    /** Page y of the middle of the chart's height. */
    chartMiddleY: number
    barCenterX: number
  }

  /**
   * Creates an SVG path for a rectangle with optional rounded corners
   * on top and/or bottom
   */
  function createRoundedRectPath(
    x: number,
    y: number,
    width: number,
    height: number,
    topRadius: number,
    bottomRadius: number,
  ): string {
    // Clamp radii to half the height to prevent overlap
    const maxRadius = height / 2
    const tr = Math.min(topRadius, maxRadius)
    const br = Math.min(bottomRadius, maxRadius)

    if (tr === 0 && br === 0) {
      // No rounding, simple rectangle
      return `M ${x} ${y} h ${width} v ${height} h ${-width} Z`
    }

    // Path with rounded corners
    return [
      // Start at top-left (after top-left corner)
      `M ${x + tr} ${y}`,
      // Top edge to top-right corner
      `h ${width - tr * 2}`,
      // Top-right corner
      tr > 0 ? `a ${tr} ${tr} 0 0 1 ${tr} ${tr}` : '',
      // Right edge to bottom-right corner
      `v ${height - tr - br}`,
      // Bottom-right corner
      br > 0 ? `a ${br} ${br} 0 0 1 ${-br} ${br}` : '',
      // Bottom edge to bottom-left corner
      `h ${-(width - br * 2)}`,
      // Bottom-left corner
      br > 0 ? `a ${br} ${br} 0 0 1 ${-br} ${-br}` : '',
      // Left edge to top-left corner
      `v ${-(height - tr - br)}`,
      // Top-left corner
      tr > 0 ? `a ${tr} ${tr} 0 0 1 ${tr} ${-tr}` : '',
      // Close path
      'Z',
    ]
      .filter(Boolean)
      .join(' ')
  }
</script>

<script lang="ts">
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert'

  import { CATEGORY_COLORS, LINE_COLORS } from '$lib/chart-colors'
  import * as Tooltip from '$lib/components/ui/tooltip'

  type Props = {
    data: BarData[]
    selectedYear?: number
    hoveredYear?: number
    height?: number
    width?: number
    ariaLabel?: string
    showSelectedIndicator?: boolean
    // First year in the projection where the calculation surfaced an
    // insufficient-funds warning. Marked with a destructive triangle below the
    // corresponding bar so the user can spot when things start going wrong.
    firstErrorYear?: number
    firstErrorTooltip?: string
    // The year the projection stopped in, when it stopped at an error: that
    // year and the ones after it have no bar (their `data` is empty). A
    // destructive triangle sits on the baseline there, and the baseline runs
    // red from it to the end of the chart.
    stoppedYear?: number
    stoppedTooltip?: string
    // Recorded figures, drawn as one line per stack boundary, each point where
    // its date falls. Over a plan's bars they show how far off the plan the
    // user is, and the bars the recordings have passed are drawn faded. Before
    // the first bar they are the history leading up to the projection, with
    // the axis reaching back to the first of them.
    recordedSamples?: RecordedSample[]
    // A recording before the first bar, picked out like a selected year, by
    // index into `recordedSamples`.
    selectedSample?: number
    hoveredSample?: number
    sampleAriaLabel?: (index: number) => string
    onYearClick?: (year: number) => void
    onYearHover?: (year: number | undefined, position?: HoverPosition) => void
    // Given, the recordings before the first bar can be hovered and picked.
    onSampleClick?: (index: number) => void
    onSampleHover?: (index: number | undefined, position?: HoverPosition) => void
  }

  const {
    data,
    selectedYear,
    hoveredYear,
    height = 284,
    width,
    ariaLabel,
    showSelectedIndicator = true,
    firstErrorYear,
    firstErrorTooltip,
    stoppedYear,
    stoppedTooltip,
    recordedSamples = [],
    selectedSample,
    hoveredSample,
    sampleAriaLabel,
    onYearClick,
    onYearHover,
    onSampleClick,
    onSampleHover,
  }: Props = $props()

  let svgElement: SVGSVGElement | undefined = $state()

  // Chart layout constants
  const MIN_BAR_WIDTH = 14
  const BAR_GAP = 4
  const PADDING_LEFT = 21
  const PADDING_RIGHT = 8
  const PADDING_TOP = 20
  const PADDING_BOTTOM = 20
  const CORNER_RADIUS = 2
  const GRID_LINE_COUNT = 5
  const RECORDED_OPACITY = 0.45
  const RECORDED_LINE_WIDTH = 3
  const RECORDED_DOT_RADIUS = 3.5

  /** One line per stack boundary, drawn bottom-up so the top one ends up over the rest. */
  const RECORDED_LINES = [
    {
      id: 'liabilities',
      colors: LINE_COLORS.liabilities,
      amount: (f: RecordedSample) => f.liabilities,
      below: true,
      reach: (f: RecordedSample) => f.liabilities,
    },
    {
      id: 'tangibleAssets',
      colors: LINE_COLORS.tangibleAssets,
      amount: (f: RecordedSample) => f.tangibleAssets,
      below: false,
      reach: (f: RecordedSample) => f.tangibleAssets,
    },
    {
      id: 'investments',
      colors: LINE_COLORS.investments,
      amount: (f: RecordedSample) => f.investments,
      below: false,
      reach: (f: RecordedSample) => f.tangibleAssets + f.investments,
    },
    {
      id: 'cash',
      colors: LINE_COLORS.cash,
      amount: (f: RecordedSample) => f.cash,
      below: false,
      reach: (f: RecordedSample) => f.tangibleAssets + f.investments + f.cash,
    },
  ]

  // Derived values
  const chartHeight = $derived(height - PADDING_TOP - PADDING_BOTTOM)

  // One slot per year, from the first recording or the first bar, whichever
  // comes first, to the last bar. A slot's centre is the end of its year, so a
  // recording half a slot before the first centre still lands on the axis.
  const firstYear = $derived(
    Math.min(
      data[0]?.year ?? Infinity,
      ...recordedSamples.map((r) => Math.floor(r.position - 0.5)),
    ),
  )
  const slotCount = $derived(data.length === 0 ? 0 : data[data.length - 1].year - firstYear + 1)

  // Use provided width or calculate minimum based on data
  const minChartWidth = $derived(
    PADDING_LEFT + slotCount * (MIN_BAR_WIDTH + BAR_GAP) - BAR_GAP + PADDING_RIGHT,
  )
  const chartWidth = $derived(width ? Math.max(width, minChartWidth) : minChartWidth)

  // Calculate dynamic bar width to fill available space
  const barWidth = $derived.by(() => {
    if (slotCount === 0) return MIN_BAR_WIDTH
    const availableWidth = chartWidth - PADDING_LEFT - PADDING_RIGHT
    const totalGapWidth = (slotCount - 1) * BAR_GAP
    const calculatedWidth = (availableWidth - totalGapWidth) / slotCount
    return Math.max(calculatedWidth, MIN_BAR_WIDTH)
  })
  const step = $derived(barWidth + BAR_GAP)
  // Where a point on the continuous year axis falls: the end of a year sits on
  // the centre of that year's slot.
  const xAt = (position: number) => PADDING_LEFT + barWidth / 2 + (position - 1 - firstYear) * step

  // Scale corner radius with bar width
  const cornerRadius = $derived(Math.min(CORNER_RADIUS, barWidth / 4))

  // Find max values for scaling
  const maxPositive = $derived.by(() => {
    if (data.length === 0) return 1
    const max = Math.max(
      ...data.map((d) => d.cash + d.investments + d.tangibleAssets),
      ...recordedSamples.map((r) => r.cash + r.investments + r.tangibleAssets),
      1, // Ensure at least 1 to avoid division by zero
    )
    return max
  })

  const maxNegative = $derived.by(() => {
    if (data.length === 0) return 1
    const max = Math.max(
      ...data.map((d) => d.liabilities),
      ...recordedSamples.map((r) => r.liabilities),
      1,
    )
    return max
  })

  // One scale for assets and liabilities across the whole range, so the
  // baseline sits wherever the data puts it.
  const pxPerUnit = $derived(chartHeight / (maxPositive + maxNegative))
  const baselineY = $derived(PADDING_TOP + maxPositive * pxPerUnit)
  const scalePositive = $derived((value: number) => value * pxPerUnit)
  const scaleNegative = $derived((value: number) => value * pxPerUnit)

  // The bars the recordings have passed: a bar stands for the end of its year.
  const lastRecordedPosition = $derived(recordedSamples.at(-1)?.position)
  const isPast = (year: number) =>
    lastRecordedPosition !== undefined && year + 1 <= lastRecordedPosition

  // Generate bar segments for each data point
  const bars = $derived.by(() => {
    return data.map((d) => {
      const x = PADDING_LEFT + (d.year - firstYear) * step

      // Calculate heights for each segment
      const cashHeight = scalePositive(d.cash)
      const investmentsHeight = scalePositive(d.investments)
      const tangibleAssetsHeight = scalePositive(d.tangibleAssets)
      const liabilitiesHeight = scaleNegative(d.liabilities)

      // Calculate Y positions (stacking from baseline up, liabilities down)
      // Order from bottom to top of positive stack: tangibleAssets, investments, cash
      const tangibleAssetsY = baselineY - tangibleAssetsHeight
      const investmentsY = tangibleAssetsY - investmentsHeight
      const cashY = investmentsY - cashHeight
      const liabilitiesY = baselineY

      return {
        year: d.year,
        x,
        faded: isPast(d.year),
        segments: [
          // Cash (top of positive stack)
          {
            id: 'cash',
            y: cashY,
            height: cashHeight,
            color: CATEGORY_COLORS.cash,
            roundTop: true,
            roundBottom: false,
          },
          // Investments
          {
            id: 'investments',
            y: investmentsY,
            height: investmentsHeight,
            color: CATEGORY_COLORS.investments[1],
            roundTop: false,
            roundBottom: false,
          },
          // Tangible Assets
          {
            id: 'tangibleAssets',
            y: tangibleAssetsY,
            height: tangibleAssetsHeight,
            color: CATEGORY_COLORS.tangibleAssets[2],
            roundTop: false,
            roundBottom: d.liabilities === 0, // Round if no liabilities
          },
          // Liabilities (below baseline)
          {
            id: 'liabilities',
            y: liabilitiesY,
            height: liabilitiesHeight,
            color: CATEGORY_COLORS.liabilities[0],
            roundTop: false,
            roundBottom: true,
          },
        ].filter((s) => s.height > 0), // Only render segments with height
      }
    })
  })

  // Recorded figures as lines, one per stack boundary, through each sample
  // where its date falls and straight across any year without one. A
  // category never recorded above zero is left out: its line would only
  // retrace the one below.
  const recordedLines = $derived.by(() => {
    if (slotCount === 0) return []
    return RECORDED_LINES.filter((line) => recordedSamples.some((r) => line.amount(r) > 0)).map(
      (line) => ({
        id: line.id,
        colors: line.colors,
        points: recordedSamples.map((r) => ({
          x: xAt(r.position),
          y: line.below
            ? baselineY + scaleNegative(line.reach(r))
            : baselineY - scalePositive(line.reach(r)),
        })),
      }),
    )
  })

  // The recordings before the first bar, each with the stretch of the axis
  // that picks it: halfway to its neighbours, and no further than half a slot
  // out or into the first bar.
  const sampleTargets = $derived.by(() => {
    if (!onSampleClick && !onSampleHover) return []
    const firstBarLeft = bars.length > 0 ? bars[0].x - BAR_GAP / 2 : chartWidth
    const xs = recordedSamples.map((r) => xAt(r.position))
    return xs.flatMap((x, i) => {
      if (x - RECORDED_DOT_RADIUS > firstBarLeft) return []
      const left = i === 0 ? x - step / 2 : (xs[i - 1] + x) / 2
      const right =
        i === xs.length - 1 || xs[i + 1] > firstBarLeft
          ? Math.max(x + RECORDED_DOT_RADIUS + 2, Math.min(x + step / 2, firstBarLeft))
          : (x + xs[i + 1]) / 2
      const top = Math.min(
        baselineY,
        ...recordedLines.map((line) => line.points[i].y).filter((y) => y < baselineY),
      )
      return [{ index: i, x, left: Math.max(left, PADDING_LEFT - 4), right, top }]
    })
  })
  const selectedTarget = $derived(sampleTargets.find((t) => t.index === selectedSample))
  const hoveredTarget = $derived(sampleTargets.find((t) => t.index === hoveredSample))

  function handleSampleEnter(target: (typeof sampleTargets)[number]) {
    if (!svgElement || !onSampleHover) return
    const svgRect = svgElement.getBoundingClientRect()
    const viewBox = svgElement.viewBox.baseVal
    const scaleX = svgRect.width / viewBox.width
    const scaleY = svgRect.height / viewBox.height
    onSampleHover(target.index, {
      x: svgRect.left + target.x * scaleX,
      y: svgRect.top + target.top * scaleY,
      chartMiddleY: svgRect.top + svgRect.height / 2,
      barCenterX: target.x,
    })
  }

  function handleSampleKeyDown(event: KeyboardEvent, index: number) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onSampleClick?.(index)
    }
  }

  // Evenly spaced grid lines, anchored on the baseline so one always marks zero
  const gridLines = $derived.by(() => {
    const step = chartHeight / (GRID_LINE_COUNT - 1)
    const bottom = PADDING_TOP + chartHeight
    const first = baselineY - Math.floor((baselineY - PADDING_TOP + 0.5) / step) * step
    const lines: number[] = []
    for (let y = first; y <= bottom + 0.5; y += step) lines.push(y)
    return lines
  })

  // Find the bar data for the hovered year to draw the indicator line
  const hoveredBar = $derived(bars.find((b) => b.year === hoveredYear))

  // Find the bar data for the selected year to draw the solid indicator line
  const selectedBar = $derived(bars.find((b) => b.year === selectedYear))

  // Bar to anchor the error triangle to.
  const firstErrorBar = $derived(bars.find((b) => b.year === firstErrorYear))

  // Bar slot the projection stopped at.
  const stoppedBar = $derived(bars.find((b) => b.year === stoppedYear))

  function handleBarClick(year: number) {
    onYearClick?.(year)
  }

  function handleKeyDown(event: KeyboardEvent, year: number) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      handleBarClick(year)
    }
  }

  function handleBarMouseEnter(bar: (typeof bars)[number]) {
    if (!svgElement || !onYearHover) return

    // Get SVG bounding rect for coordinate conversion
    const svgRect = svgElement.getBoundingClientRect()
    const viewBox = svgElement.viewBox.baseVal

    // Calculate scale factors between viewBox and actual rendered size
    const scaleX = svgRect.width / viewBox.width
    const scaleY = svgRect.height / viewBox.height

    // Find the top of the bar (minimum y of all segments)
    const barTopY = bar.segments.length > 0 ? Math.min(...bar.segments.map((s) => s.y)) : baselineY

    // Convert SVG coordinates to page coordinates
    const barCenterX = bar.x + barWidth / 2
    const pageX = svgRect.left + barCenterX * scaleX
    const pageY = svgRect.top + barTopY * scaleY

    onYearHover(bar.year, {
      x: pageX,
      y: pageY,
      chartMiddleY: svgRect.top + svgRect.height / 2,
      barCenterX: barCenterX,
    })
  }

  function handleBarMouseLeave() {
    onYearHover?.(undefined)
  }
</script>

<svg
  bind:this={svgElement}
  class="h-full w-full"
  viewBox="0 0 {chartWidth} {height}"
  preserveAspectRatio="xMidYMid meet"
  role="img"
  aria-label={ariaLabel}
>
  <!-- Grid lines -->
  {#each gridLines as y, i (i)}
    <line
      x1={PADDING_LEFT - 4}
      y1={y}
      x2={chartWidth - PADDING_RIGHT}
      y2={y}
      stroke="currentColor"
      stroke-dasharray="4 4"
      class="text-border"
      stroke-width="1"
    />
  {/each}

  <!-- Vertical axis line -->
  <line
    x1={PADDING_LEFT - 4}
    y1={PADDING_TOP}
    x2={PADDING_LEFT - 4}
    y2={height - PADDING_BOTTOM}
    stroke="currentColor"
    class="text-border"
    stroke-width="1"
  />

  <!-- Bars -->
  {#each bars as bar (bar.year)}
    <g
      class="cursor-pointer transition-opacity focus:outline-none"
      class:opacity-60={hoveredYear !== undefined && bar.year === hoveredYear}
      role="button"
      tabindex="0"
      onclick={() => handleBarClick(bar.year)}
      onkeydown={(e) => handleKeyDown(e, bar.year)}
      onmouseenter={() => handleBarMouseEnter(bar)}
      onmouseleave={handleBarMouseLeave}
      onfocus={() => handleBarMouseEnter(bar)}
      onblur={handleBarMouseLeave}
      aria-label="Year {bar.year}"
    >
      <!-- Invisible hit area to prevent tooltip flashing between bars -->
      <rect
        x={bar.x - BAR_GAP / 2}
        y={PADDING_TOP}
        width={barWidth + BAR_GAP}
        height={chartHeight}
        fill="transparent"
      />
      <g opacity={bar.faded ? RECORDED_OPACITY : undefined}>
        {#each bar.segments as segment (segment.id)}
          {#if segment.roundTop || segment.roundBottom}
            <!-- Use path for rounded corners -->
            <path
              d={createRoundedRectPath(
                bar.x,
                segment.y,
                barWidth,
                segment.height,
                segment.roundTop ? cornerRadius : 0,
                segment.roundBottom ? cornerRadius : 0,
              )}
              fill={segment.color}
            />
          {:else}
            <!-- Use rect for non-rounded segments -->
            <rect
              x={bar.x}
              y={segment.y}
              width={barWidth}
              height={segment.height}
              fill={segment.color}
            />
          {/if}
        {/each}
      </g>
    </g>
  {/each}

  <!-- Recorded figures: a halo in the background colour keeps each line
       legible over the bars, light cash included. The line takes its dark
       shade under the theme's .dark class, which the theme store sets for an
       explicit choice and for the system one alike. -->
  {#each recordedLines as line (line.id)}
    {@const points = line.points.map((p) => `${p.x},${p.y}`).join(' ')}
    <g
      class="pointer-events-none"
      style:--line={line.colors.light}
      style:--line-dark={line.colors.dark}
    >
      <polyline
        {points}
        fill="none"
        stroke="currentColor"
        stroke-width={RECORDED_LINE_WIDTH + 2}
        stroke-linejoin="round"
        class="text-background"
      />
      <polyline
        {points}
        fill="none"
        stroke-width={RECORDED_LINE_WIDTH}
        stroke-linejoin="round"
        class="stroke-(--line) [.dark_&]:stroke-(--line-dark)"
      />
      {#each line.points as point, i (i)}
        <circle
          cx={point.x}
          cy={point.y}
          r={i === selectedSample || i === hoveredSample
            ? RECORDED_DOT_RADIUS + 1.5
            : RECORDED_DOT_RADIUS}
          stroke="currentColor"
          stroke-width="1.5"
          class="fill-(--line) text-background [.dark_&]:fill-(--line-dark)"
        />
      {/each}
    </g>
  {/each}

  <!-- Hit areas for the recordings before the first bar, over the lines -->
  {#each sampleTargets as target (target.index)}
    <rect
      x={target.left}
      y={PADDING_TOP}
      width={target.right - target.left}
      height={chartHeight}
      fill="transparent"
      class="cursor-pointer focus:outline-none"
      role="button"
      tabindex="0"
      aria-label={sampleAriaLabel?.(target.index)}
      onclick={() => onSampleClick?.(target.index)}
      onkeydown={(e) => handleSampleKeyDown(e, target.index)}
      onmouseenter={() => handleSampleEnter(target)}
      onmouseleave={() => onSampleHover?.(undefined)}
      onfocus={() => handleSampleEnter(target)}
      onblur={() => onSampleHover?.(undefined)}
    />
  {/each}

  <!-- Vertical dashed indicator line for the hovered recording -->
  {#if hoveredTarget}
    <line
      x1={hoveredTarget.x}
      y1={height - 2}
      x2={hoveredTarget.x}
      y2={2}
      stroke="currentColor"
      stroke-dasharray="2 2"
      class="text-muted-foreground pointer-events-none"
      stroke-width="1"
    />
  {/if}

  <!-- Vertical solid indicator line for the selected recording -->
  {#if selectedTarget && showSelectedIndicator}
    <line
      x1={selectedTarget.x}
      y1={height - 2}
      x2={selectedTarget.x}
      y2={2}
      stroke="currentColor"
      class="text-muted-foreground pointer-events-none"
      stroke-width="1"
    />
  {/if}

  <!-- Vertical dashed indicator line for hovered bar -->
  {#if hoveredBar}
    <line
      x1={hoveredBar.x + barWidth / 2}
      y1={height - 2}
      x2={hoveredBar.x + barWidth / 2}
      y2={2}
      stroke="currentColor"
      stroke-dasharray="2 2"
      class="text-muted-foreground pointer-events-none"
      stroke-width="1"
    />
  {/if}

  <!-- Vertical solid indicator line for selected bar -->
  {#if selectedBar && showSelectedIndicator}
    <line
      x1={selectedBar.x + barWidth / 2}
      y1={height - 2}
      x2={selectedBar.x + barWidth / 2}
      y2={2}
      stroke="currentColor"
      class="text-muted-foreground pointer-events-none"
      stroke-width="1"
    />
  {/if}

  <!-- Stopped projection (Figma 1565:103646): no bars from the year of the
       error on, a destructive triangle on the baseline in that year, and the
       baseline in red from there to the end. -->
  {#if stoppedBar}
    <line
      x1={stoppedBar.x + barWidth / 2 + 10}
      y1={baselineY}
      x2={chartWidth - PADDING_RIGHT}
      y2={baselineY}
      stroke="currentColor"
      class="pointer-events-none text-destructive"
      stroke-width="1"
    />
    <foreignObject
      x={stoppedBar.x + barWidth / 2 - 8}
      y={baselineY - 8}
      width="16"
      height="16"
      class="pointer-events-none"
    >
      <div
        role="img"
        aria-label={stoppedTooltip}
        class="flex size-4 items-center justify-center text-destructive"
      >
        <TriangleAlert class="size-4" />
      </div>
    </foreignObject>
  {/if}

  <!-- First-error marker: a destructive triangle in the bottom padding strip,
       centred on the bar of the first year that surfaced a warning. -->
  {#if firstErrorBar}
    <foreignObject
      x={firstErrorBar.x + barWidth / 2 - 8}
      y={height - PADDING_BOTTOM + 2}
      width="16"
      height="16"
      class="pointer-events-auto"
    >
      <Tooltip.Provider delayDuration={150}>
        <Tooltip.Root>
          <Tooltip.Trigger>
            {#snippet child({ props })}
              <div
                {...props}
                aria-label={firstErrorTooltip}
                class="flex size-4 items-center justify-center text-destructive"
              >
                <TriangleAlert class="size-4" />
              </div>
            {/snippet}
          </Tooltip.Trigger>
          <Tooltip.Content>{firstErrorTooltip}</Tooltip.Content>
        </Tooltip.Root>
      </Tooltip.Provider>
    </foreignObject>
  {/if}
</svg>
