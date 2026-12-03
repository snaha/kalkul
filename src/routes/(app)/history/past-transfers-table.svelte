<script lang="ts">
  import { _ } from 'svelte-i18n'

  import ArrowRight from '@lucide/svelte/icons/arrow-right'
  import Ellipsis from '@lucide/svelte/icons/ellipsis'
  import SquarePen from '@lucide/svelte/icons/square-pen'
  import Trash2 from '@lucide/svelte/icons/trash-2'

  import { Button } from '$lib/components/ui/button'
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu'
  import * as Table from '$lib/components/ui/table'
  import type { PastTransfer } from '$lib/schemas'
  import { appStore } from '$lib/stores/app.svelte'

  interface Props {
    /** In the order to list them. */
    transfers: PastTransfer[]
    /** The name of the balance with this id. */
    nameOf: (id: string) => string
    onEdit: (id: string) => void
    onDelete: (id: string) => void
  }

  let { transfers, nameOf, onEdit, onDelete }: Props = $props()
</script>

<Table.Root>
  <Table.Header>
    <Table.Row>
      <Table.Head>{$_('page.history.table.date')}</Table.Head>
      <Table.Head>{$_('page.history.transfers.transfer')}</Table.Head>
      <Table.Head class="text-right">{$_('page.history.transfers.amount')}</Table.Head>
      <Table.Head class="w-10">
        <span class="sr-only">{$_('page.history.table.actions')}</span>
      </Table.Head>
    </Table.Row>
  </Table.Header>
  <Table.Body>
    {#each transfers as transfer (transfer.id)}
      <Table.Row>
        <Table.Cell class="font-medium">{appStore.formatDateOnly(transfer.date)}</Table.Cell>
        <Table.Cell>
          <div class="flex flex-col">
            <span class="flex items-center gap-1">
              {nameOf(transfer.from_asset_id)}
              <ArrowRight class="size-3 shrink-0 text-muted-foreground" />
              {nameOf(transfer.to_asset_id)}
            </span>
            {#if transfer.name}
              <span class="text-xs text-muted-foreground">{transfer.name}</span>
            {/if}
          </div>
        </Table.Cell>
        <Table.Cell class="text-right tabular-nums">
          {appStore.formatNumber(Math.round(transfer.amount))}
        </Table.Cell>
        <Table.Cell class="p-0 text-right">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger>
              {#snippet child({ props })}
                <Button
                  variant="ghost"
                  size="icon"
                  {...props}
                  aria-label={$_('page.history.transfers.rowActions', {
                    values: { date: appStore.formatDateOnly(transfer.date) },
                  })}
                >
                  <Ellipsis class="size-4" />
                </Button>
              {/snippet}
            </DropdownMenu.Trigger>
            <DropdownMenu.Content align="end">
              <DropdownMenu.Item onclick={() => onEdit(transfer.id)}>
                <SquarePen class="size-4" />
                {$_('page.history.row.edit')}
              </DropdownMenu.Item>
              <DropdownMenu.Separator />
              <DropdownMenu.Item class="text-destructive" onclick={() => onDelete(transfer.id)}>
                <Trash2 class="size-4" />
                {$_('page.history.row.delete')}
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        </Table.Cell>
      </Table.Row>
    {/each}
  </Table.Body>
</Table.Root>
