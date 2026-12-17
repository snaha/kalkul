<script lang="ts">
  import { _ } from 'svelte-i18n'

  import ArrowLeft from '@lucide/svelte/icons/arrow-left'
  import ArrowRight from '@lucide/svelte/icons/arrow-right'

  import { Button } from '$lib/components/ui/button'
  import { Slider } from '$lib/components/ui/slider'

  interface Props {
    /** The chosen year. Bindable. */
    selectedYear: number
    startYear: number
    endYear: number
    /** The user's age in the chosen year, shown when known. */
    age?: number
  }

  let { selectedYear = $bindable(), startYear, endYear, age }: Props = $props()
</script>

<div class="flex items-center gap-4">
  <div class="flex min-w-0 flex-1 items-center gap-4">
    <p class="text-base font-bold tabular-nums">{selectedYear}</p>
    <!-- ponytail: two joined buttons; swap for the shadcn ButtonGroup once
         a second place needs one. -->
    <div class="flex">
      <Button
        variant="outline"
        size="icon-xs"
        class="rounded-r-none"
        aria-label={$_('page.plan.details.previousYear')}
        disabled={selectedYear <= startYear}
        onclick={() => (selectedYear -= 1)}
      >
        <ArrowLeft />
      </Button>
      <Button
        variant="outline"
        size="icon-xs"
        class="rounded-l-none border-l-0"
        aria-label={$_('page.plan.details.nextYear')}
        disabled={selectedYear >= endYear}
        onclick={() => (selectedYear += 1)}
      >
        <ArrowRight />
      </Button>
    </div>
  </div>
  {#if age !== undefined}
    <p class="text-sm">{$_('page.plan.age', { values: { age } })}</p>
  {/if}
</div>
<Slider
  type="single"
  class="py-1"
  bind:value={selectedYear}
  min={startYear}
  max={endYear}
  step={1}
/>
