<script lang="ts">
  import { _ } from 'svelte-i18n'

  import Check from '@lucide/svelte/icons/check'

  import SelectField from '$lib/components/select-field.svelte'
  import SuffixedInput from '$lib/components/suffixed-input.svelte'
  import { Button } from '$lib/components/ui/button'
  import * as Dialog from '$lib/components/ui/dialog'
  import { Input } from '$lib/components/ui/input'
  import { Label } from '$lib/components/ui/label'
  import { Separator } from '$lib/components/ui/separator'
  import {
    type PastTransferFields,
    canSavePastTransfer,
    pastTransferFromFields,
    pastTransferToFields,
  } from '$lib/past-transfers'
  import { CASH_ENDPOINT } from '$lib/plan-projection'
  import type { PastTransfer } from '$lib/schemas'
  import { appStore } from '$lib/stores/app.svelte'

  interface Props {
    open: boolean
    /** The transfer being edited; none when adding one. */
    source?: PastTransfer
    /** Today as a date-only ISO string, the latest date a transfer may carry. */
    today: string
    /** The balances a transfer can run between: cash and the investments held. */
    endpoints: { id: string; name: string }[]
    /** The name of the balance with this id, held or not. */
    nameOf: (id: string) => string
    /** When adding from an investment's row: the investment the transfer goes into. */
    into?: string
    onConfirm: (transfer: PastTransfer) => void
  }

  let { open = $bindable(), source, today, endpoints, nameOf, into, onConfirm }: Props = $props()

  function blank(): PastTransferFields {
    const investments = endpoints.filter((endpoint) => endpoint.id !== CASH_ENDPOINT)
    return {
      date: today,
      from_asset_id: CASH_ENDPOINT,
      to_asset_id: into ?? (investments.length === 1 ? investments[0].id : ''),
      amount: undefined,
      name: '',
    }
  }

  let fields = $state<PastTransferFields>(blank())

  // Re-seed on every open so a cancelled edit never carries into the next one.
  $effect(() => {
    if (open) fields = source ? pastTransferToFields(source) : blank()
  })

  // An edited transfer keeps an end the profile no longer holds.
  const options = $derived([
    ...endpoints,
    ...[fields.from_asset_id, fields.to_asset_id]
      .filter((id) => id !== '' && !endpoints.some((endpoint) => endpoint.id === id))
      .map((id) => ({ id, name: nameOf(id) })),
  ])
  const itemsExcluding = (taken: string) =>
    options.map((option) => ({
      value: option.id,
      label: option.name,
      disabled: option.id === taken,
    }))

  const dateInFuture = $derived(fields.date !== '' && fields.date > today)
  const canSave = $derived(canSavePastTransfer(fields, today))

  function confirm(): void {
    if (!canSave) return
    onConfirm(pastTransferFromFields(source?.id ?? crypto.randomUUID(), fields))
    open = false
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="gap-0 p-0 sm:max-w-[576px]">
    <Dialog.Header class="p-4">
      <Dialog.Title class="text-base font-normal">
        {source
          ? $_('page.history.transfers.dialog.editTitle')
          : $_('page.history.transfers.dialog.addTitle')}
      </Dialog.Title>
      <Dialog.Description class="sr-only">
        {$_('page.history.transfers.dialog.description')}
      </Dialog.Description>
    </Dialog.Header>

    <div class="flex flex-col gap-4 px-4 pb-4">
      <div class="flex flex-col gap-2">
        <Label for="past-transfer-date">{$_('page.history.dialog.date')}</Label>
        <Input
          id="past-transfer-date"
          type="date"
          max={today}
          bind:value={fields.date}
          aria-invalid={dateInFuture ? 'true' : undefined}
          aria-describedby={dateInFuture ? 'past-transfer-date-error' : undefined}
        />
        {#if dateInFuture}
          <p id="past-transfer-date-error" class="text-sm text-destructive">
            {$_('page.history.transfers.dialog.dateInFuture')}
          </p>
        {/if}
      </div>

      <div class="flex items-center gap-2">
        <div class="flex min-w-0 flex-1 flex-col gap-2">
          <Label for="past-transfer-from">{$_('page.history.transfers.dialog.from')}</Label>
          <SelectField
            id="past-transfer-from"
            value={fields.from_asset_id}
            items={itemsExcluding(fields.to_asset_id)}
            placeholder={$_('page.history.transfers.dialog.select')}
            onValueChange={(value) => (fields.from_asset_id = value)}
          />
        </div>
        <div class="flex min-w-0 flex-1 flex-col gap-2">
          <Label for="past-transfer-to">{$_('page.history.transfers.dialog.to')}</Label>
          <SelectField
            id="past-transfer-to"
            value={fields.to_asset_id}
            items={itemsExcluding(fields.from_asset_id)}
            placeholder={$_('page.history.transfers.dialog.select')}
            onValueChange={(value) => (fields.to_asset_id = value)}
          />
        </div>
      </div>

      <div class="flex flex-col gap-2">
        <Label for="past-transfer-amount">{$_('page.history.transfers.amount')}</Label>
        <SuffixedInput
          id="past-transfer-amount"
          value={fields.amount}
          suffix={appStore.profile.currencyOrDefault}
          formatNumber={appStore.formatNumber}
          onValueChange={(value) => (fields.amount = value)}
        />
      </div>

      <div class="flex flex-col gap-2">
        <Label for="past-transfer-note">{$_('page.history.transfers.dialog.note')}</Label>
        <Input
          id="past-transfer-note"
          bind:value={fields.name}
          placeholder={$_('page.history.transfers.dialog.notePlaceholder')}
        />
      </div>
    </div>

    <Separator />

    <Dialog.Footer class="flex-row items-center justify-start bg-muted p-4 sm:justify-start">
      <Button onclick={confirm} disabled={!canSave}>
        <Check />
        {$_('page.history.dialog.confirm')}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
