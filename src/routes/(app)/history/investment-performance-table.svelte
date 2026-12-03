<script lang="ts">
  import { _ } from 'svelte-i18n'

  import CalendarCheck from '@lucide/svelte/icons/calendar-check'
  import ChevronDown from '@lucide/svelte/icons/chevron-down'
  import ChevronRight from '@lucide/svelte/icons/chevron-right'
  import Ellipsis from '@lucide/svelte/icons/ellipsis'
  import SquarePen from '@lucide/svelte/icons/square-pen'
  import Trash2 from '@lucide/svelte/icons/trash-2'

  import InvestmentPastTransfers from '$lib/components/investment-past-transfers.svelte'
  import { Button } from '$lib/components/ui/button'
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu'
  import * as Table from '$lib/components/ui/table'
  import type { InvestmentPerformance } from '$lib/investment-performance'
  import { appStore } from '$lib/stores/app.svelte'

  import InvestmentBalances from './investment-balances.svelte'

  interface Row {
    id: string
    name: string
    /** None while the investment has a single date to go on. */
    performance: InvestmentPerformance | undefined
    hasOpening: boolean
    /** A past investment, edited and deleted as a whole. */
    closed: boolean
    /** Date its past transfers are stated complete to, if any. */
    completeTo: string | undefined
  }

  interface Props {
    /** One per investment held, then one per past investment. */
    rows: Row[]
    onEditOpening: (id: string) => void
    onRemoveOpening: (id: string) => void
    onEditPast: (id: string) => void
    onDeletePast: (id: string) => void
    onEditCompleteTo: (id: string) => void
    onClearCompleteTo: (id: string) => void
  }

  let {
    rows,
    onEditOpening,
    onRemoveOpening,
    onEditPast,
    onDeletePast,
    onEditCompleteTo,
    onClearCompleteTo,
  }: Props = $props()

  // Ids of the rows opened to their recorded balances and past transfers.
  let expanded = $state<Record<string, boolean>>({})

  const amount = (value: number | undefined) =>
    value === undefined ? '—' : appStore.formatNumber(Math.round(value))

  function measuredFrom(performance: InvestmentPerformance | undefined): string {
    if (performance === undefined) return $_('page.history.performance.notMeasured')
    if (performance.closed)
      return $_('page.history.performance.closedPeriod', {
        values: {
          from: appStore.formatDateOnly(performance.from),
          to: appStore.formatDateOnly(performance.recordedTo),
        },
      })
    const values = { date: appStore.formatDateOnly(performance.from) }
    return performance.fromOpening
      ? $_('page.history.performance.sinceOpening', { values })
      : $_('page.history.performance.since', { values })
  }

  function returnLabel(performance: InvestmentPerformance | undefined): string {
    if (performance?.returnPercent === undefined) return '—'
    const values = { percent: appStore.formatPercent(performance.returnPercent, 1, true) }
    return performance.annualized
      ? $_('page.history.performance.perYear', { values })
      : $_('page.history.performance.soFar', { values })
  }
</script>

<Table.Root>
  <Table.Header>
    <Table.Row>
      <Table.Head>{$_('page.history.performance.investment')}</Table.Head>
      <Table.Head class="text-right">{$_('page.history.performance.paidIn')}</Table.Head>
      <Table.Head class="text-right">{$_('page.history.performance.costBasis')}</Table.Head>
      <Table.Head class="text-right">{$_('page.history.performance.gain')}</Table.Head>
      <Table.Head class="text-right">{$_('page.history.performance.return')}</Table.Head>
      <Table.Head class="w-10">
        <span class="sr-only">{$_('page.history.table.actions')}</span>
      </Table.Head>
    </Table.Row>
  </Table.Header>
  <Table.Body>
    {#each rows as row (row.id)}
      <Table.Row>
        <!-- The name and its dates wrap, so the figures stay in view. -->
        <Table.Cell class="whitespace-normal">
          <div class="flex items-start gap-1">
            <Button
              variant="ghost"
              size="icon"
              class="-ml-2 size-6 shrink-0"
              aria-expanded={expanded[row.id] ? 'true' : 'false'}
              aria-label={expanded[row.id]
                ? $_('page.history.performance.hideDetails', { values: { name: row.name } })
                : $_('page.history.performance.showDetails', { values: { name: row.name } })}
              onclick={() => (expanded[row.id] = !expanded[row.id])}
            >
              {#if expanded[row.id]}
                <ChevronDown class="size-4" />
              {:else}
                <ChevronRight class="size-4" />
              {/if}
            </Button>
            <div class="flex min-w-0 flex-col">
              <span class="font-medium">{row.name}</span>
              <span class="text-xs text-muted-foreground">{measuredFrom(row.performance)}</span>
              {#if row.performance && row.performance.to !== row.performance.recordedTo}
                <span class="text-xs text-muted-foreground">
                  {$_('page.history.performance.measuredTo', {
                    values: { date: appStore.formatDateOnly(row.performance.to) },
                  })}
                </span>
              {/if}
              {#if row.completeTo}
                <span class="text-xs text-muted-foreground">
                  {$_('page.history.performance.completeTo', {
                    values: { date: appStore.formatDateOnly(row.completeTo) },
                  })}
                </span>
              {/if}
            </div>
          </div>
        </Table.Cell>
        <Table.Cell class="text-right tabular-nums">{amount(row.performance?.paidIn)}</Table.Cell>
        <!-- A closed investment holds nothing to have a cost. -->
        <Table.Cell class="text-right tabular-nums">
          {amount(row.closed ? undefined : row.performance?.costBasis)}
        </Table.Cell>
        <Table.Cell class="text-right tabular-nums">{amount(row.performance?.gain)}</Table.Cell>
        <Table.Cell class="text-right tabular-nums">{returnLabel(row.performance)}</Table.Cell>
        <Table.Cell class="p-0 text-right">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger>
              {#snippet child({ props })}
                <Button
                  variant="ghost"
                  size="icon"
                  {...props}
                  aria-label={$_('page.history.performance.rowActions', {
                    values: { name: row.name },
                  })}
                >
                  <Ellipsis class="size-4" />
                </Button>
              {/snippet}
            </DropdownMenu.Trigger>
            <DropdownMenu.Content align="end">
              <DropdownMenu.Item onclick={() => onEditCompleteTo(row.id)}>
                <CalendarCheck class="size-4" />
                {$_('page.history.performance.completeToMenu')}
              </DropdownMenu.Item>
              {#if row.completeTo}
                <DropdownMenu.Item onclick={() => onClearCompleteTo(row.id)}>
                  <Trash2 class="size-4" />
                  {$_('page.history.performance.clearCompleteTo')}
                </DropdownMenu.Item>
              {/if}
              <DropdownMenu.Separator />
              {#if row.closed}
                <DropdownMenu.Item onclick={() => onEditPast(row.id)}>
                  <SquarePen class="size-4" />
                  {$_('page.history.row.edit')}
                </DropdownMenu.Item>
                <DropdownMenu.Separator />
                <DropdownMenu.Item class="text-destructive" onclick={() => onDeletePast(row.id)}>
                  <Trash2 class="size-4" />
                  {$_('page.history.row.delete')}
                </DropdownMenu.Item>
              {:else}
                <DropdownMenu.Item onclick={() => onEditOpening(row.id)}>
                  <SquarePen class="size-4" />
                  {row.hasOpening
                    ? $_('page.history.performance.editOpening')
                    : $_('page.history.performance.setOpening')}
                </DropdownMenu.Item>
                {#if row.hasOpening}
                  <DropdownMenu.Separator />
                  <DropdownMenu.Item
                    class="text-destructive"
                    onclick={() => onRemoveOpening(row.id)}
                  >
                    <Trash2 class="size-4" />
                    {$_('page.history.performance.removeOpening')}
                  </DropdownMenu.Item>
                {/if}
              {/if}
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        </Table.Cell>
      </Table.Row>
      {#if expanded[row.id]}
        <Table.Row class="hover:bg-transparent">
          <Table.Cell colspan={6} class="bg-muted/40 p-3 whitespace-normal">
            <div class="flex flex-col gap-6">
              <InvestmentBalances investmentId={row.id} name={row.name} />
              <InvestmentPastTransfers investmentId={row.id} />
            </div>
          </Table.Cell>
        </Table.Row>
      {/if}
    {/each}
  </Table.Body>
</Table.Root>
