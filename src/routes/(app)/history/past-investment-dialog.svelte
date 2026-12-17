<script lang="ts">
  import { _ } from 'svelte-i18n'

  import Check from '@lucide/svelte/icons/check'

  import SuffixedInput from '$lib/components/suffixed-input.svelte'
  import { Button } from '$lib/components/ui/button'
  import * as Dialog from '$lib/components/ui/dialog'
  import { Input } from '$lib/components/ui/input'
  import { Label } from '$lib/components/ui/label'
  import { Separator } from '$lib/components/ui/separator'
  import { openingTooLate } from '$lib/investment-openings'
  import {
    type PastInvestmentFields,
    canSavePastInvestment,
    pastInvestmentFromFields,
    pastInvestmentToFields,
  } from '$lib/past-investments'
  import type { InvestmentOpening, PastInvestment } from '$lib/schemas'
  import { appStore } from '$lib/stores/app.svelte'

  interface Props {
    open: boolean
    /** The past investment being edited; none when adding one. */
    source?: PastInvestment
    /** Its opening as stored. */
    opening?: InvestmentOpening
    /** Date of its first recorded balance, which the opening must be before. */
    firstRecorded?: string
    /** Today as a date-only ISO string. */
    today: string
    onConfirm: (saved: { investment: PastInvestment; opening: InvestmentOpening }) => void
  }

  let { open = $bindable(), source, opening, firstRecorded, today, onConfirm }: Props = $props()

  const blank = (): PastInvestmentFields => ({
    name: '',
    opened_on: '',
    opening_balance: undefined,
    closed_on: '',
    closing_balance: undefined,
  })

  let fields = $state<PastInvestmentFields>(blank())

  // Re-seed on every open so a cancelled edit never carries into the next one.
  $effect(() => {
    if (open) fields = source ? pastInvestmentToFields(source, opening) : blank()
  })

  const openedError = $derived(
    firstRecorded !== undefined && openingTooLate(fields.opened_on, firstRecorded)
      ? $_('page.history.performance.openingDialog.dateTooLate', {
          values: { date: appStore.formatDateOnly(firstRecorded) },
        })
      : undefined,
  )
  const closedError = $derived.by(() => {
    if (fields.closed_on === '') return undefined
    if (fields.closed_on > today) return $_('page.history.performance.pastDialog.closedInFuture')
    if (fields.opened_on !== '' && fields.closed_on <= fields.opened_on)
      return $_('page.history.performance.pastDialog.datesInverted')
    return undefined
  })
  const canSave = $derived(canSavePastInvestment(fields, firstRecorded, today))
  const currency = $derived(appStore.profile.currencyOrDefault)

  function confirm(): void {
    if (!canSave) return
    onConfirm(pastInvestmentFromFields(source?.id ?? crypto.randomUUID(), fields))
    open = false
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="gap-0 p-0 sm:max-w-[576px]">
    <Dialog.Header class="gap-1 p-4">
      <Dialog.Title class="text-base font-normal">
        {source
          ? $_('page.history.performance.pastDialog.editTitle')
          : $_('page.history.performance.pastDialog.addTitle')}
      </Dialog.Title>
      <Dialog.Description class="text-sm text-muted-foreground">
        {$_('page.history.performance.pastDialog.description')}
      </Dialog.Description>
    </Dialog.Header>

    <div class="flex flex-col gap-4 px-4 pb-4">
      <div class="flex flex-col gap-2">
        <Label for="past-investment-name">
          {$_('page.history.performance.pastDialog.name')}
        </Label>
        <Input id="past-investment-name" bind:value={fields.name} />
      </div>

      <div class="flex flex-col gap-2">
        <div class="flex items-end gap-2">
          <div class="flex min-w-0 flex-1 flex-col gap-2">
            <Label for="past-investment-opened">
              {$_('page.history.performance.pastDialog.openedOn')}
            </Label>
            <Input
              id="past-investment-opened"
              type="date"
              max={today}
              bind:value={fields.opened_on}
              aria-invalid={openedError ? 'true' : undefined}
              aria-describedby={openedError ? 'past-investment-opened-error' : undefined}
            />
          </div>
          <div class="flex min-w-0 flex-1 flex-col gap-2">
            <Label for="past-investment-opening-balance">
              {$_('page.history.performance.pastDialog.openingBalance')}
            </Label>
            <SuffixedInput
              id="past-investment-opening-balance"
              value={fields.opening_balance}
              suffix={currency}
              formatNumber={appStore.formatNumber}
              onValueChange={(value) => (fields.opening_balance = value)}
            />
          </div>
        </div>
        {#if openedError}
          <p id="past-investment-opened-error" class="text-sm text-destructive">{openedError}</p>
        {/if}
      </div>

      <div class="flex flex-col gap-2">
        <div class="flex items-end gap-2">
          <div class="flex min-w-0 flex-1 flex-col gap-2">
            <Label for="past-investment-closed">
              {$_('page.history.performance.pastDialog.closedOn')}
            </Label>
            <Input
              id="past-investment-closed"
              type="date"
              max={today}
              bind:value={fields.closed_on}
              aria-invalid={closedError ? 'true' : undefined}
              aria-describedby={closedError ? 'past-investment-closed-error' : undefined}
            />
          </div>
          <div class="flex min-w-0 flex-1 flex-col gap-2">
            <Label for="past-investment-closing-balance">
              {$_('page.history.performance.pastDialog.closingBalance')}
            </Label>
            <SuffixedInput
              id="past-investment-closing-balance"
              value={fields.closing_balance}
              suffix={currency}
              formatNumber={appStore.formatNumber}
              onValueChange={(value) => (fields.closing_balance = value)}
            />
          </div>
        </div>
        {#if closedError}
          <p id="past-investment-closed-error" class="text-sm text-destructive">{closedError}</p>
        {/if}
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
