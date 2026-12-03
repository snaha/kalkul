<script lang="ts">
  import { _ } from 'svelte-i18n'

  import Check from '@lucide/svelte/icons/check'

  import { addDays } from '$lib/@snaha/kalkul-maths'
  import SuffixedInput from '$lib/components/suffixed-input.svelte'
  import { Button } from '$lib/components/ui/button'
  import * as Dialog from '$lib/components/ui/dialog'
  import { Input } from '$lib/components/ui/input'
  import { Label } from '$lib/components/ui/label'
  import { Separator } from '$lib/components/ui/separator'
  import { type OpeningFields, canSaveOpening, openingTooLate } from '$lib/investment-openings'
  import type { InvestmentOpening } from '$lib/schemas'
  import { appStore } from '$lib/stores/app.svelte'

  interface Props {
    open: boolean
    /** The investment the opening is stated for. */
    investment: { id: string; name: string } | undefined
    /** Its opening as stored; none when it has none yet. */
    source?: InvestmentOpening
    /** Date of its first recorded balance, which the opening must be before. */
    firstRecorded?: string
    /** Today as a date-only ISO string. */
    today: string
    onConfirm: (opening: InvestmentOpening) => void
  }

  let { open = $bindable(), investment, source, firstRecorded, today, onConfirm }: Props = $props()

  let fields = $state<OpeningFields>({ date: '', balance: undefined })

  // Re-seed on every open so a cancelled edit never carries into the next one.
  $effect(() => {
    if (open) {
      fields = source
        ? { date: source.date, balance: source.balance }
        : { date: '', balance: undefined }
    }
  })

  const latest = $derived(firstRecorded ? addDays(firstRecorded, -1) : today)
  const dateError = $derived.by(() => {
    if (fields.date === '') return undefined
    if (fields.date > today) return $_('page.history.performance.openingDialog.dateInFuture')
    if (firstRecorded !== undefined && openingTooLate(fields.date, firstRecorded))
      return $_('page.history.performance.openingDialog.dateTooLate', {
        values: { date: appStore.formatDateOnly(firstRecorded) },
      })
    return undefined
  })
  const canSave = $derived(canSaveOpening(fields, firstRecorded, today))

  function confirm(): void {
    if (!canSave || !investment) return
    onConfirm({ id: investment.id, date: fields.date, balance: fields.balance ?? 0 })
    open = false
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="gap-0 p-0 sm:max-w-[576px]">
    <Dialog.Header class="gap-1 p-4">
      <Dialog.Title class="text-base font-normal">
        {$_('page.history.performance.openingDialog.title', {
          values: { name: investment?.name ?? '' },
        })}
      </Dialog.Title>
      <Dialog.Description class="text-sm text-muted-foreground">
        {$_('page.history.performance.openingDialog.description')}
      </Dialog.Description>
    </Dialog.Header>

    <div class="flex flex-col gap-4 px-4 pb-4">
      <div class="flex flex-col gap-2">
        <Label for="opening-date">{$_('page.history.dialog.date')}</Label>
        <Input
          id="opening-date"
          type="date"
          max={latest}
          bind:value={fields.date}
          aria-invalid={dateError ? 'true' : undefined}
          aria-describedby={dateError ? 'opening-date-error' : undefined}
        />
        {#if dateError}
          <p id="opening-date-error" class="text-sm text-destructive">{dateError}</p>
        {/if}
      </div>

      <div class="flex flex-col gap-2">
        <Label for="opening-balance">
          {$_('page.history.performance.openingDialog.balance')}
        </Label>
        <SuffixedInput
          id="opening-balance"
          value={fields.balance}
          suffix={appStore.profile.currencyOrDefault}
          formatNumber={appStore.formatNumber}
          onValueChange={(value) => (fields.balance = value)}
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
