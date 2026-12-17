<script lang="ts">
  import { onDestroy } from 'svelte'
  import { _ } from 'svelte-i18n'

  import Plus from '@lucide/svelte/icons/plus'

  import { actualReturns } from '$lib/actual-returns'
  import EditableItemCard from '$lib/components/editable-item-card.svelte'
  import EditorItemErrors from '$lib/components/editor-item-errors.svelte'
  import InvestmentFields from '$lib/components/investment-fields.svelte'
  import InvestmentPastTransfers from '$lib/components/investment-past-transfers.svelte'
  import { Button } from '$lib/components/ui/button'
  import { createListEditor } from '$lib/list-editor.svelte'
  import type { CashFlowStart, EntryFeeType, ExitFeeType, ProfileInvestment } from '$lib/schemas'
  import { appStore } from '$lib/stores/app.svelte'

  interface Props {
    /** Whether each stored investment's card also states its actual return and lists its past transfers. */
    pastTransfers?: boolean
  }

  let { pastTransfers = false }: Props = $props()

  interface InvestmentUI {
    id: string
    name: string
    balance: number | undefined
    apy: number | undefined
    dividend_yield: number | undefined
    dividend_tax_rate: number | undefined
    ter: number | undefined
    success_fee: number | undefined
    entry_fee: number | undefined
    entry_fee_type: EntryFeeType
    exit_fee: number | undefined
    exit_fee_type: ExitFeeType
    // Required by InvestmentFields. The setup card has no timing controls and
    // financial data carries no timing, so they stay at their defaults.
    start: CashFlowStart
    start_year: number | undefined
    start_month: number | undefined
    start_age: number | undefined
    // UI-only: whether the fee fields are revealed, toggled from the card menu.
    showAdvanced: boolean
    editing: boolean
  }

  // A stored value of 0 means "unset" for the fee fields, matching how the plan
  // asset dialog persists them.
  function positive(value: number | undefined): number | undefined {
    return value !== undefined && value > 0 ? value : undefined
  }

  const editor = createListEditor<ProfileInvestment, InvestmentUI>({
    load: () => appStore.profile.investments ?? [],
    toUI: (inv) => ({
      id: inv.id,
      name: inv.name,
      balance: inv.balance > 0 ? inv.balance : undefined,
      apy: inv.apy > 0 ? inv.apy : undefined,
      dividend_yield: positive(inv.dividend_yield),
      dividend_tax_rate: positive(inv.dividend_tax_rate),
      ter: positive(inv.ter),
      success_fee: positive(inv.success_fee),
      entry_fee: positive(inv.entry_fee),
      entry_fee_type: inv.entry_fee_type ?? 'ongoing',
      exit_fee: positive(inv.exit_fee),
      exit_fee_type: inv.exit_fee_type ?? 'percentage',
      start: 'immediately',
      start_year: undefined,
      start_month: undefined,
      start_age: undefined,
      // Reveal the fees when the investment already has some, so values set in
      // the plan dialog are not hidden here.
      showAdvanced:
        positive(inv.ter) !== undefined ||
        positive(inv.success_fee) !== undefined ||
        positive(inv.entry_fee) !== undefined ||
        positive(inv.exit_fee) !== undefined,
      editing: false,
    }),
    makeBlank: (index) => ({
      id: crypto.randomUUID(),
      name: $_('page.setup.investments.defaultName', { values: { index } }),
      balance: undefined,
      apy: undefined,
      dividend_yield: undefined,
      dividend_tax_rate: undefined,
      ter: undefined,
      success_fee: undefined,
      entry_fee: undefined,
      entry_fee_type: 'ongoing',
      exit_fee: undefined,
      exit_fee_type: 'percentage',
      start: 'immediately',
      start_year: undefined,
      start_month: undefined,
      start_age: undefined,
      showAdvanced: false,
      editing: true,
    }),
    copyName: (name) => $_('page.setup.common.copySuffix', { values: { name } }),
    hasValue: (i) => (i.balance ?? 0) > 0,
    // Spread the stored investment first so anything this card does not
    // render survives an edit here; only the rendered fields override it.
    toStored: (i, prev) => ({
      ...prev,
      id: i.id,
      name: i.name,
      balance: i.balance ?? 0,
      apy: i.apy ?? 0,
      dividend_yield: positive(i.dividend_yield),
      // The schema takes a rate up to 100.
      dividend_tax_rate: positive(Math.min(i.dividend_tax_rate ?? 0, 100)),
      ter: positive(i.ter),
      success_fee: positive(i.success_fee),
      entry_fee: positive(i.entry_fee),
      // Only store a type when its fee is set and the type is not the default.
      entry_fee_type:
        positive(i.entry_fee) !== undefined && i.entry_fee_type !== 'ongoing'
          ? i.entry_fee_type
          : undefined,
      exit_fee: positive(i.exit_fee),
      exit_fee_type:
        positive(i.exit_fee) !== undefined && i.exit_fee_type !== 'percentage'
          ? i.exit_fee_type
          : undefined,
    }),
    // has_investments belongs to the Get started checkbox, not to this list:
    // re-deriving it here unchecked the box (and dropped the step from the
    // flow) the moment a seeded card was collapsed without a value.
    onChange: (listener) => appStore.onDataChange(listener),
    persist: (data) =>
      appStore.updateProfile({
        investments: data,
      }),
  })
  onDestroy(editor.flushSave)

  let currencyLabel = $derived(appStore.profile.currencyOrDefault)

  // Past transfers name an investment by its id, so only a stored one has any.
  const storedIds = $derived((appStore.profile.investments ?? []).map((i) => i.id))
  const returns = $derived(
    pastTransfers ? actualReturns(appStore.profile.toJSON()) : new Map<string, never>(),
  )

  function formatBalance(balance: number | undefined): string {
    if (balance === undefined || balance === 0) return ''
    return appStore.formatCurrencyCode(balance)
  }
</script>

<div class="flex w-full flex-col gap-4">
  {#each editor.items as investment, i (investment.id)}
    <div class="flex flex-col gap-1">
      <EditableItemCard
        item={investment}
        collapsedValue={formatBalance(investment.balance)}
        advancedChecked={investment.showAdvanced}
        onAdvancedChange={(checked) => {
          investment.showAdvanced = checked
        }}
        onToggleEditing={() => {
          investment.editing = !investment.editing
        }}
        onDuplicate={() => editor.duplicate(investment)}
        onDelete={() => editor.remove(investment)}
      >
        {#snippet expandedContent()}
          <InvestmentFields
            bind:item={editor.items[i]}
            idPrefix={investment.id}
            amountLabel={$_('page.setup.investments.currentBalance')}
            showAdvanced={investment.showAdvanced}
            {currencyLabel}
            actualReturn={returns.get(investment.id)}
            formatNumber={appStore.formatNumber}
          />
          {#if pastTransfers && storedIds.includes(investment.id)}
            <div class="border-t pt-4">
              <InvestmentPastTransfers investmentId={investment.id} />
            </div>
          {/if}
        {/snippet}
      </EditableItemCard>
      <EditorItemErrors messages={editor.errors[investment.id]} />
    </div>
  {/each}

  <div>
    <Button variant="secondary" onclick={editor.add}>
      <Plus class="size-4" />
      {$_('page.setup.investments.addInvestment')}
    </Button>
  </div>
</div>
