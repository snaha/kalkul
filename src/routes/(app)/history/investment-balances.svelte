<script lang="ts">
  import { _ } from 'svelte-i18n'

  import Ellipsis from '@lucide/svelte/icons/ellipsis'
  import Plus from '@lucide/svelte/icons/plus'
  import SquarePen from '@lucide/svelte/icons/square-pen'
  import Trash2 from '@lucide/svelte/icons/trash-2'

  import { Button } from '$lib/components/ui/button'
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu'
  import {
    type BalanceSource,
    type PeriodFigures,
    recordedBalances,
  } from '$lib/investment-performance'
  import {
    pastBalanceContext,
    uncountedPastBalances,
    withSavedPastBalance,
    withoutPastBalance,
  } from '$lib/past-balances'
  import type { PastBalance } from '$lib/schemas'
  import { appStore } from '$lib/stores/app.svelte'
  import { trackToday } from '$lib/today.svelte'
  import { toDateOnlyString } from '$lib/utils'

  import InvestmentBalanceChart from './investment-balance-chart.svelte'
  import PastBalanceDialog from './past-balance-dialog.svelte'

  interface Props {
    /** The investment, held or past, whose recorded balances are listed. */
    investmentId: string
    name: string
  }

  let { investmentId, name }: Props = $props()

  const clock = trackToday()
  const today = $derived(toDateOnlyString(clock.today))

  const profile = $derived(appStore.profile.toJSON())
  const recorded = $derived(recordedBalances(profile, investmentId))
  // Newest first, like the snapshots.
  const rows = $derived([...recorded].reverse())
  const own = $derived(
    (profile.past_balances ?? []).filter((entry) => entry.investment_id === investmentId),
  )
  const uncounted = $derived(uncountedPastBalances(own, investmentId, recorded))

  let dialogOpen = $state(false)
  let editing = $state<PastBalance | undefined>(undefined)
  const context = $derived(pastBalanceContext(recorded, own, editing?.id, today))

  const amount = (value: number | undefined) =>
    value === undefined ? '—' : appStore.formatNumber(Math.round(value))

  // A past balance carries no label: it is the kind the list is for.
  function sourceLabel(source: BalanceSource): string | undefined {
    if (source === 'opening') return $_('page.history.performance.balances.source.opening')
    if (source === 'snapshot') return $_('page.history.performance.balances.source.snapshot')
    if (source === 'closing') return $_('page.history.performance.balances.source.closing')
    return undefined
  }

  function returnLabel(since: PeriodFigures | undefined): string | undefined {
    if (since?.returnPercent === undefined) return undefined
    const values = { percent: appStore.formatPercent(since.returnPercent, 1, true) }
    return since.annualized
      ? $_('page.history.performance.perYear', { values })
      : $_('page.history.performance.soFar', { values })
  }

  function add(): void {
    editing = undefined
    dialogOpen = true
  }

  function edit(id: string | undefined): void {
    const balance = own.find((entry) => entry.id === id)
    if (!balance) return
    editing = balance
    dialogOpen = true
  }

  function save(balance: PastBalance): void {
    appStore.updateProfile({ past_balances: withSavedPastBalance(profile.past_balances, balance) })
  }

  function remove(id: string | undefined): void {
    const balance = own.find((entry) => entry.id === id)
    if (!balance) return
    const date = appStore.formatDateOnly(balance.date)
    const message = $_('page.history.performance.balances.deleteConfirm', { values: { date } })
    if (window.confirm(message)) {
      appStore.updateProfile({ past_balances: withoutPastBalance(profile.past_balances, id ?? '') })
    }
  }
</script>

{#snippet menu(id: string | undefined, date: string)}
  <DropdownMenu.Root>
    <DropdownMenu.Trigger>
      {#snippet child({ props })}
        <Button
          variant="ghost"
          size="icon"
          class="size-7 shrink-0"
          {...props}
          aria-label={$_('page.history.performance.balances.rowActions', {
            values: { date: appStore.formatDateOnly(date) },
          })}
        >
          <Ellipsis class="size-4" />
        </Button>
      {/snippet}
    </DropdownMenu.Trigger>
    <DropdownMenu.Content align="end">
      <DropdownMenu.Item onclick={() => edit(id)}>
        <SquarePen class="size-4" />
        {$_('page.history.row.edit')}
      </DropdownMenu.Item>
      <DropdownMenu.Separator />
      <DropdownMenu.Item class="text-destructive" onclick={() => remove(id)}>
        <Trash2 class="size-4" />
        {$_('page.history.row.delete')}
      </DropdownMenu.Item>
    </DropdownMenu.Content>
  </DropdownMenu.Root>
{/snippet}

<div class="flex flex-col gap-2">
  <div class="flex items-center gap-2">
    <span class="flex-1 text-sm font-medium">
      {$_('page.history.performance.balances.heading', { values: { count: recorded.length } })}
    </span>
    <Button variant="outline" size="sm" onclick={add}>
      <Plus />
      {$_('page.history.performance.balances.add')}
    </Button>
  </div>

  {#if recorded.length === 0}
    <p class="text-sm text-muted-foreground">{$_('page.history.performance.balances.empty')}</p>
  {:else}
    {#if recorded.length > 1}
      <InvestmentBalanceChart
        points={recorded}
        formatValue={appStore.formatCompactCurrency}
        formatDate={appStore.formatDateOnly}
        ariaLabel={$_('page.history.performance.balances.chartLabel', { values: { name } })}
        balanceLabel={$_('page.history.performance.balances.legendBalance')}
        investedLabel={$_('page.history.performance.balances.legendInvested')}
        costBasisLabel={$_('page.history.performance.costBasis')}
        class="h-44"
      />
    {/if}

    <!-- The header scrolls with the rows it labels, so the two keep one set of columns. -->
    <div class="max-h-80 overflow-y-auto rounded-md border bg-background text-sm">
      <div
        class="sticky top-0 grid grid-cols-[6rem_1fr_1fr_1fr_1fr_1.75rem] gap-x-2 bg-background px-2 py-1 text-xs text-muted-foreground"
      >
        <span>{$_('page.history.table.date')}</span>
        <span class="text-right">{$_('page.history.performance.balances.balance')}</span>
        <span class="text-right">{$_('page.history.performance.paidIn')}</span>
        <span class="text-right">{$_('page.history.performance.costBasis')}</span>
        <span class="text-right">{$_('page.history.performance.gain')}</span>
        <span></span>
      </div>
      <ul class="flex flex-col">
        {#each rows as row (`${row.source}:${row.date}`)}
          <li
            class="grid grid-cols-[6rem_1fr_1fr_1fr_1fr_1.75rem] items-center gap-x-2 border-t px-2 py-1"
          >
            <span class="flex min-w-0 flex-col">
              <span class="tabular-nums">{appStore.formatDateOnly(row.date)}</span>
              {#if sourceLabel(row.source)}
                <span class="truncate text-xs text-muted-foreground">
                  {sourceLabel(row.source)}
                </span>
              {/if}
            </span>
            <span class="text-right tabular-nums">{amount(row.balance)}</span>
            <span class="text-right tabular-nums">{amount(row.since?.paidIn)}</span>
            <span class="text-right tabular-nums">{amount(row.costBasis)}</span>
            <span class="flex flex-col text-right tabular-nums">
              <span>{amount(row.since?.gain)}</span>
              {#if returnLabel(row.since)}
                <span class="text-xs text-muted-foreground">{returnLabel(row.since)}</span>
              {/if}
            </span>
            {#if row.source === 'balance'}
              {@render menu(row.balanceId, row.date)}
            {:else}
              <span></span>
            {/if}
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if uncounted.length > 0}
    <div class="flex flex-col gap-1 text-sm">
      <p class="text-xs text-muted-foreground">
        {$_('page.history.performance.balances.uncounted')}
      </p>
      <ul class="flex flex-col">
        {#each uncounted as entry (entry.id)}
          <li class="flex items-center gap-2 border-t py-1 text-muted-foreground">
            <span class="w-24 shrink-0 tabular-nums">{appStore.formatDateOnly(entry.date)}</span>
            <span class="flex-1 text-right tabular-nums">{amount(entry.balance)}</span>
            {@render menu(entry.id, entry.date)}
          </li>
        {/each}
      </ul>
    </div>
  {/if}
</div>

<PastBalanceDialog
  bind:open={dialogOpen}
  investment={{ id: investmentId, name }}
  source={editing}
  {context}
  onConfirm={save}
/>
