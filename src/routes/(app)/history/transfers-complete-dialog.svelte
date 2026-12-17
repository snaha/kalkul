<script lang="ts">
  import { _ } from 'svelte-i18n'

  import Check from '@lucide/svelte/icons/check'

  import { Button } from '$lib/components/ui/button'
  import * as Dialog from '$lib/components/ui/dialog'
  import { Input } from '$lib/components/ui/input'
  import { Label } from '$lib/components/ui/label'
  import { Separator } from '$lib/components/ui/separator'
  import type { TransfersCompleteTo } from '$lib/schemas'
  import { canSaveCompleteTo } from '$lib/transfers-complete'

  interface Props {
    open: boolean
    /** The investment the date is stated for. */
    investment: { id: string; name: string } | undefined
    /** The date as stored; none when it has none yet. */
    source?: TransfersCompleteTo
    /** Today as a date-only ISO string. */
    today: string
    onConfirm: (stated: TransfersCompleteTo) => void
  }

  let { open = $bindable(), investment, source, today, onConfirm }: Props = $props()

  let date = $state('')

  // Re-seed on every open so a cancelled edit never carries into the next one.
  $effect(() => {
    if (open) date = source?.date ?? today
  })

  const dateInFuture = $derived(date !== '' && date > today)
  const canSave = $derived(canSaveCompleteTo(date, today))

  function confirm(): void {
    if (!canSave || !investment) return
    onConfirm({ id: investment.id, date })
    open = false
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="gap-0 p-0 sm:max-w-[576px]">
    <Dialog.Header class="gap-1 p-4">
      <Dialog.Title class="text-base font-normal">
        {$_('page.history.performance.completeDialog.title', {
          values: { name: investment?.name ?? '' },
        })}
      </Dialog.Title>
      <Dialog.Description class="text-sm text-muted-foreground">
        {$_('page.history.performance.completeDialog.description')}
      </Dialog.Description>
    </Dialog.Header>

    <div class="flex flex-col gap-2 px-4 pb-4">
      <Label for="transfers-complete-date">{$_('page.history.dialog.date')}</Label>
      <Input
        id="transfers-complete-date"
        type="date"
        max={today}
        bind:value={date}
        aria-invalid={dateInFuture ? 'true' : undefined}
        aria-describedby={dateInFuture ? 'transfers-complete-date-error' : undefined}
      />
      {#if dateInFuture}
        <p id="transfers-complete-date-error" class="text-sm text-destructive">
          {$_('page.history.performance.completeDialog.dateInFuture')}
        </p>
      {/if}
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
