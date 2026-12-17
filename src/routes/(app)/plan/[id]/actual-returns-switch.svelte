<script lang="ts">
  import { _ } from 'svelte-i18n'

  import CircleHelp from '@lucide/svelte/icons/circle-help'

  import type { ActualReturn } from '$lib/actual-returns'
  import { Switch } from '$lib/components/ui/switch'
  import * as Tooltip from '$lib/components/ui/tooltip'
  import { appStore } from '$lib/stores/app.svelte'

  export interface ReturnRow {
    id: string
    name: string
    /** The Annual return entered on the investment, in percent. */
    entered: number
    actual: ActualReturn | undefined
  }

  interface Props {
    /** Bindable: whether the projection grows investments at their actual returns. */
    checked: boolean
    /** One per investment of the plan. */
    rows: ReturnRow[]
  }

  let { checked = $bindable(), rows }: Props = $props()

  let tooltipOpen = $state(false)

  function actualLabel(actual: ActualReturn | undefined): string {
    if (actual === undefined) return '—'
    const values = { percent: appStore.formatPercent(actual.percent, 1, true) }
    return actual.annualized
      ? $_('page.history.performance.perYear', { values })
      : $_('page.history.performance.soFar', { values })
  }
</script>

<div class="flex items-center gap-2">
  <label class="flex cursor-pointer items-center gap-2">
    <Switch bind:checked />
    <span class="text-sm font-medium whitespace-nowrap">{$_('page.plan.actualReturns.label')}</span>
  </label>
  <Tooltip.Provider delayDuration={150}>
    <Tooltip.Root bind:open={tooltipOpen} disableCloseOnTriggerClick>
      <Tooltip.Trigger
        type="button"
        aria-label={$_('page.plan.actualReturns.description')}
        onclick={() => (tooltipOpen = !tooltipOpen)}
        class="shrink-0 text-muted-foreground hover:text-foreground"
      >
        <CircleHelp class="size-4" />
      </Tooltip.Trigger>
      <Tooltip.Content class="flex max-w-md flex-col gap-2 py-2 text-left">
        <p>{$_('page.plan.actualReturns.description')}</p>
        <table class="w-full tabular-nums">
          <thead>
            <tr class="text-left opacity-70">
              <th class="pr-3 font-normal">{$_('page.history.performance.investment')}</th>
              <th class="pr-3 text-right font-normal whitespace-nowrap"
                >{$_('page.setup.investments.apy')}</th
              >
              <th class="text-right font-normal whitespace-nowrap"
                >{$_('page.plan.actualReturns.actual')}</th
              >
            </tr>
          </thead>
          <tbody>
            {#each rows as row (row.id)}
              <tr class:opacity-70={!row.actual?.projectable}>
                <td class="pr-3">{row.name}</td>
                <td class="pr-3 text-right whitespace-nowrap"
                  >{appStore.formatPercent(row.entered, 1)}</td
                >
                <td class="text-right font-medium whitespace-nowrap">{actualLabel(row.actual)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
        <p class="opacity-70">{$_('page.plan.actualReturns.kept')}</p>
      </Tooltip.Content>
    </Tooltip.Root>
  </Tooltip.Provider>
</div>
