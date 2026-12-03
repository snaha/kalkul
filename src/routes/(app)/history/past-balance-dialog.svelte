<script lang="ts">
  import { _ } from 'svelte-i18n'

  import Check from '@lucide/svelte/icons/check'

  import SuffixedInput from '$lib/components/suffixed-input.svelte'
  import { Button } from '$lib/components/ui/button'
  import * as Dialog from '$lib/components/ui/dialog'
  import { Input } from '$lib/components/ui/input'
  import { Label } from '$lib/components/ui/label'
  import { Separator } from '$lib/components/ui/separator'
  import {
    type PastBalanceContext,
    type PastBalanceFields,
    canSavePastBalance,
    pastBalanceDateError,
  } from '$lib/past-balances'
  import type { PastBalance } from '$lib/schemas'
  import { appStore } from '$lib/stores/app.svelte'

  interface Props {
    open: boolean
    /** The investment the balance is stated for. */
    investment: { id: string; name: string }
    /** The past balance being edited; none when adding one. */
    source?: PastBalance
    /** What its date has to fit around. */
    context: PastBalanceContext
    onConfirm: (balance: PastBalance) => void
  }

  let { open = $bindable(), investment, source, context, onConfirm }: Props = $props()

  let fields = $state<PastBalanceFields>({ date: '', balance: undefined })

  // Re-seed on every open so a cancelled edit never carries into the next one.
  $effect(() => {
    if (open) {
      fields = source
        ? { date: source.date, balance: source.balance }
        : { date: '', balance: undefined }
    }
  })

  const dateError = $derived.by(() => {
    const error = pastBalanceDateError(fields.date, context)
    if (error === undefined) return undefined
    if (error === 'future') return $_('page.history.performance.balances.dialog.dateInFuture')
    if (error === 'taken') return $_('page.history.performance.balances.dialog.dateTaken')
    if (error === 'snapshot') return $_('page.history.performance.balances.dialog.dateOnSnapshot')
    if (error === 'beforeOpening')
      return $_('page.history.performance.balances.dialog.dateBeforeOpening', {
        values: { date: appStore.formatDateOnly(context.opening ?? '') },
      })
    return $_('page.history.performance.balances.dialog.dateAfterClosing', {
      values: { date: appStore.formatDateOnly(context.closedOn ?? '') },
    })
  })
  const canSave = $derived(canSavePastBalance(fields, context))

  function confirm(): void {
    if (!canSave || fields.balance === undefined) return
    onConfirm({
      id: source?.id ?? crypto.randomUUID(),
      investment_id: investment.id,
      date: fields.date,
      balance: fields.balance,
    })
    open = false
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="gap-0 p-0 sm:max-w-[576px]">
    <Dialog.Header class="gap-1 p-4">
      <Dialog.Title class="text-base font-normal">
        {source
          ? $_('page.history.performance.balances.dialog.editTitle', {
              values: { name: investment.name },
            })
          : $_('page.history.performance.balances.dialog.addTitle', {
              values: { name: investment.name },
            })}
      </Dialog.Title>
      <Dialog.Description class="text-sm text-muted-foreground">
        {$_('page.history.performance.balances.dialog.description')}
      </Dialog.Description>
    </Dialog.Header>

    <div class="flex flex-col gap-4 px-4 pb-4">
      <div class="flex flex-col gap-2">
        <Label for="past-balance-date">{$_('page.history.dialog.date')}</Label>
        <Input
          id="past-balance-date"
          type="date"
          max={context.today}
          bind:value={fields.date}
          aria-invalid={dateError ? 'true' : undefined}
          aria-describedby={dateError ? 'past-balance-date-error' : undefined}
        />
        {#if dateError}
          <p id="past-balance-date-error" class="text-sm text-destructive">{dateError}</p>
        {/if}
      </div>

      <div class="flex flex-col gap-2">
        <Label for="past-balance-amount">
          {$_('page.history.performance.balances.dialog.balance')}
        </Label>
        <SuffixedInput
          id="past-balance-amount"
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
