<script lang="ts">
  import { _ } from 'svelte-i18n'

  import Ellipsis from '@lucide/svelte/icons/ellipsis'
  import Plus from '@lucide/svelte/icons/plus'
  import SquarePen from '@lucide/svelte/icons/square-pen'
  import Trash2 from '@lucide/svelte/icons/trash-2'

  import PastTransferDialog from '$lib/components/past-transfer-dialog.svelte'
  import { Button } from '$lib/components/ui/button'
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu'
  import {
    transferEndpoints,
    transfersOfInvestment,
    withSavedPastTransfer,
    withoutPastTransfer,
  } from '$lib/past-transfers'
  import type { PastTransfer } from '$lib/schemas'
  import { appStore } from '$lib/stores/app.svelte'
  import { trackToday } from '$lib/today.svelte'
  import { toDateOnlyString } from '$lib/utils'

  interface Props {
    /** The investment, held or past, whose past transfers are listed and edited. */
    investmentId: string
  }

  let { investmentId }: Props = $props()

  const clock = trackToday()
  const today = $derived(toDateOnlyString(clock.today))

  const profile = $derived(appStore.profile.toJSON())
  const items = $derived(transfersOfInvestment(profile.past_transfers, investmentId))
  const endpoints = $derived(transferEndpoints(profile, $_('page.plan.cashItem')))
  const nameOf = (id: string) =>
    endpoints.find((endpoint) => endpoint.id === id)?.name ??
    $_('page.history.transfers.removedInvestment')

  const signed = (value: number) =>
    `${value > 0 ? '+' : ''}${appStore.formatNumber(Math.round(value))}`

  let dialogOpen = $state(false)
  let editing = $state<PastTransfer | undefined>(undefined)

  function add(): void {
    editing = undefined
    dialogOpen = true
  }

  function edit(transfer: PastTransfer): void {
    editing = transfer
    dialogOpen = true
  }

  function save(transfer: PastTransfer): void {
    appStore.updateProfile({
      past_transfers: withSavedPastTransfer(profile.past_transfers, transfer),
    })
  }

  function remove(transfer: PastTransfer): void {
    const date = appStore.formatDateOnly(transfer.date)
    if (window.confirm($_('page.history.transfers.deleteConfirm', { values: { date } }))) {
      appStore.updateProfile({
        past_transfers: withoutPastTransfer(profile.past_transfers, transfer.id),
      })
    }
  }
</script>

<div class="flex flex-col gap-2">
  <div class="flex items-center gap-2">
    <span class="flex-1 text-sm font-medium">
      {$_('page.history.performance.transfersHeading', { values: { count: items.length } })}
    </span>
    <Button variant="outline" size="sm" onclick={add}>
      <Plus />
      {$_('page.history.transfers.add')}
    </Button>
  </div>
  {#if items.length === 0}
    <p class="text-sm text-muted-foreground">{$_('page.history.performance.noTransfers')}</p>
  {:else}
    <ul class="flex max-h-80 flex-col overflow-y-auto">
      {#each items as item (item.transfer.id)}
        <li class="flex items-center gap-3 border-t py-1 text-sm first:border-t-0">
          <span class="w-24 shrink-0 tabular-nums">
            {appStore.formatDateOnly(item.transfer.date)}
          </span>
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="truncate">
              {item.signedAmount > 0
                ? $_('page.history.performance.transferIn', {
                    values: { name: nameOf(item.otherEnd) },
                  })
                : $_('page.history.performance.transferOut', {
                    values: { name: nameOf(item.otherEnd) },
                  })}
            </span>
            {#if item.transfer.name}
              <span class="truncate text-xs text-muted-foreground">{item.transfer.name}</span>
            {/if}
          </span>
          <span class="shrink-0 tabular-nums">{signed(item.signedAmount)}</span>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger>
              {#snippet child({ props })}
                <Button
                  variant="ghost"
                  size="icon"
                  class="size-7 shrink-0"
                  {...props}
                  aria-label={$_('page.history.transfers.rowActions', {
                    values: { date: appStore.formatDateOnly(item.transfer.date) },
                  })}
                >
                  <Ellipsis class="size-4" />
                </Button>
              {/snippet}
            </DropdownMenu.Trigger>
            <DropdownMenu.Content align="end">
              <DropdownMenu.Item onclick={() => edit(item.transfer)}>
                <SquarePen class="size-4" />
                {$_('page.history.row.edit')}
              </DropdownMenu.Item>
              <DropdownMenu.Separator />
              <DropdownMenu.Item class="text-destructive" onclick={() => remove(item.transfer)}>
                <Trash2 class="size-4" />
                {$_('page.history.row.delete')}
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<PastTransferDialog
  bind:open={dialogOpen}
  source={editing}
  {today}
  {endpoints}
  {nameOf}
  into={investmentId}
  onConfirm={save}
/>
