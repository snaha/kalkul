<script lang="ts">
  import type { Snippet } from 'svelte'
  import { _ } from 'svelte-i18n'

  import X from '@lucide/svelte/icons/x'

  import SuffixedInput from '$lib/components/suffixed-input.svelte'
  import { Button } from '$lib/components/ui/button'
  import * as Dialog from '$lib/components/ui/dialog'
  import { Label } from '$lib/components/ui/label'
  import { appStore } from '$lib/stores/app.svelte'
  import type { PortfolioStore } from '$lib/stores/portfolio.svelte'

  import LocalOverrideNotice from './local-override-notice.svelte'

  interface Props {
    plan: PortfolioStore
    onClose: () => void
    /** The "Missing funds" alert, when cash is what ran short. */
    alert?: Snippet
  }

  const uid = $props.id()

  let { plan, onClose, alert }: Props = $props()

  // The cash this plan opens with. Edits land on the plan; financial data is
  // never written from here. Seeded synchronously at mount; the parent
  // re-mounts this form per opening.
  // svelte-ignore state_referenced_locally
  const opened = plan.cash_amount
  let amount = $state<number | undefined>(opened)

  let currencyLabel = $derived(appStore.profile.currencyOrDefault)

  function save() {
    // Only when edited: saving the value from when the dialog opened would
    // undo a change made meanwhile elsewhere (another tab, an MCP tool).
    if ((amount ?? 0) !== (opened ?? 0)) plan.update({ cash_amount: amount ?? 0 })
    onClose()
  }
</script>

<Dialog.Header class="flex flex-row items-center gap-1 border-b p-4 pe-3">
  <Dialog.Title class="flex-1 truncate text-base font-medium">
    {$_('page.plan.cashItem')}
  </Dialog.Title>

  <Button variant="ghost" size="icon" onclick={onClose} aria-label={$_('page.plan.closeDialog')}>
    <X class="size-4" />
  </Button>
</Dialog.Header>

<div class="flex flex-col gap-4 p-4">
  <!-- Figma 1612:39046: above the notice. -->
  {@render alert?.()}

  <!-- Figma 1541:33061. A plan's cash is always copied from financial data, so
       it is a local override like any imported item. -->
  <LocalOverrideNotice />

  <div class="flex flex-col gap-2">
    <Label for="{uid}-amount">{$_('page.plan.openingCash')}</Label>
    <SuffixedInput
      id="{uid}-amount"
      value={amount}
      suffix={currencyLabel}
      formatNumber={appStore.formatNumber}
      onValueChange={(v) => (amount = v)}
    />
  </div>
</div>

<!-- Figma "Edit footer": Save then Cancel, on the left. -->
<Dialog.Footer class="flex flex-row gap-2 border-t bg-muted p-4 sm:justify-start">
  <Button onclick={save}>{$_('page.plan.saveChanges')}</Button>
  <Button variant="outline" onclick={onClose}>{$_('page.plan.cancel')}</Button>
</Dialog.Footer>
