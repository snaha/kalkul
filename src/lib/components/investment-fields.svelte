<script lang="ts">
  import { _ } from 'svelte-i18n'

  import Percent from '@lucide/svelte/icons/percent'

  import DateAgeSelector from '$lib/components/date-age-selector.svelte'
  import FormSection from '$lib/components/form-section.svelte'
  import HelpTooltip from '$lib/components/help-tooltip.svelte'
  import SelectField from '$lib/components/select-field.svelte'
  import SuffixedInput from '$lib/components/suffixed-input.svelte'
  import { Label } from '$lib/components/ui/label'
  import { Separator } from '$lib/components/ui/separator'
  import { type PlanRange } from '$lib/plan-range'
  import type { CashFlowStart, FeeType } from '$lib/schemas'
  import { getFeeTypeItems } from '$lib/select-options'

  /**
   * The editable shape both call sites share. The setup card and the plan
   * dialog keep their own container state; this is only the part they edit.
   */
  export interface InvestmentFieldsItem {
    balance: number | undefined
    apy: number | undefined
    ter: number | undefined
    entry_fee: number | undefined
    entry_fee_type: FeeType
    exit_fee: number | undefined
    exit_fee_type: FeeType
    start: CashFlowStart
    start_year: number | undefined
    start_month: number | undefined
    start_age: number | undefined
  }

  interface Props {
    /** Bindable: this component writes the edited values straight back. */
    item: InvestmentFieldsItem
    /** Namespaces the input ids, since several of these can be on one page. */
    idPrefix: string
    /** "Current balance" in the setup card, "Initial amount" in the plan dialog. */
    amountLabel: string
    /** Copied from financial data: already held, so no start. */
    imported?: boolean
    /** Whether the fee fields are revealed; in a projection it opens their section. */
    showAdvanced: boolean
    currencyLabel: string
    /** The plan's years; the Start selector shows only with it. */
    range?: PlanRange
    months?: { value: string; label: string }[]
    birthDateSet?: boolean
    formatNumber: (n: number) => string
  }

  let {
    item = $bindable(),
    idPrefix,
    amountLabel,
    imported = false,
    showAdvanced,
    currencyLabel,
    range,
    months = [],
    birthDateSet = true,
    formatNumber,
  }: Props = $props()

  let feeTypeItems = $derived(getFeeTypeItems($_))
</script>

<div class="flex items-center gap-2">
  <div class="flex flex-1 flex-col gap-2">
    <Label for="{idPrefix}-balance">{amountLabel}</Label>
    <SuffixedInput
      id="{idPrefix}-balance"
      value={item.balance}
      suffix={currencyLabel}
      {formatNumber}
      onValueChange={(v) => {
        item.balance = v
      }}
    />
  </div>
  <div class="flex w-32 flex-col gap-2">
    <Label for="{idPrefix}-apy">{$_('page.setup.investments.apy')}</Label>
    <SuffixedInput
      id="{idPrefix}-apy"
      value={item.apy}
      suffix="%"
      {formatNumber}
      onValueChange={(v) => {
        item.apy = v
      }}
    />
  </div>
</div>
{#if imported}
  <p class="-mt-2 text-xs text-muted-foreground">{$_('page.plan.initialBalanceDescription')}</p>
{/if}

{#if range && !imported}
  <DateAgeSelector
    mode="start"
    label={$_('page.plan.investmentStart')}
    description={$_('page.plan.investmentStartDescription')}
    value={item.start}
    year={item.start_year}
    month={item.start_month}
    age={item.start_age}
    {range}
    {months}
    {birthDateSet}
    {formatNumber}
    onValueChange={(v) => {
      item.start = v
    }}
    onYearChange={(v) => {
      item.start_year = v
    }}
    onMonthChange={(v) => {
      item.start_month = v
    }}
    onAgeChange={(v) => {
      item.start_age = v
    }}
  />
{/if}

{#snippet feeRows()}
  <!-- Total expense ratio -->
  <div class="flex items-end gap-2">
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{idPrefix}-ter">{$_('page.plan.totalExpenseRatio')}</Label>
      <SuffixedInput
        id="{idPrefix}-ter"
        value={item.ter}
        suffix="%"
        {formatNumber}
        onValueChange={(v) => {
          item.ter = v
        }}
      />
    </div>
    <HelpTooltip text={$_('page.plan.totalExpenseRatioDescription')} class="mb-2" />
  </div>

  <!-- Entry fee type + value -->
  <div class="flex items-end gap-2">
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{idPrefix}-entryFeeType">{$_('page.plan.entryFee')}</Label>
      <SelectField
        id="{idPrefix}-entryFeeType"
        value={item.entry_fee_type}
        items={feeTypeItems}
        onValueChange={(v) => {
          if (!v || v === item.entry_fee_type) return
          // An amount is not a percentage: the number does not carry over.
          item.entry_fee_type = v
          item.entry_fee = undefined
        }}
      />
    </div>
    <div class="flex flex-1 flex-col gap-2">
      <SuffixedInput
        value={item.entry_fee}
        aria-label={$_('page.plan.entryFee')}
        suffix={item.entry_fee_type === 'fixed' ? currencyLabel : '%'}
        {formatNumber}
        onValueChange={(v) => {
          item.entry_fee = v
        }}
      />
    </div>
    <HelpTooltip text={$_('page.plan.entryFeeDescription')} class="mb-2" />
  </div>

  <!-- Exit fee type + value -->
  <div class="flex items-end gap-2">
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{idPrefix}-exitFeeType">{$_('page.plan.exitFee')}</Label>
      <SelectField
        id="{idPrefix}-exitFeeType"
        value={item.exit_fee_type}
        items={feeTypeItems}
        onValueChange={(v) => {
          if (!v || v === item.exit_fee_type) return
          item.exit_fee_type = v
          item.exit_fee = undefined
        }}
      />
    </div>
    <div class="flex flex-1 flex-col gap-2">
      <SuffixedInput
        value={item.exit_fee}
        aria-label={$_('page.plan.exitFee')}
        suffix={item.exit_fee_type === 'fixed' ? currencyLabel : '%'}
        {formatNumber}
        onValueChange={(v) => {
          item.exit_fee = v
        }}
      />
    </div>
    <HelpTooltip text={$_('page.plan.exitFeeDescription')} class="mb-2" />
  </div>
{/snippet}

<!-- A projection's dialog (it passes the plan's years) keeps the fees in a
     section; the setup card reveals them with its own switch. -->
{#if range || imported}
  <FormSection icon={Percent} title={$_('page.plan.fees')} open={showAdvanced}
    >{@render feeRows()}</FormSection
  >
{:else if showAdvanced}
  <Separator />

  {@render feeRows()}
{/if}
