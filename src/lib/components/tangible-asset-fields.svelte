<script lang="ts">
  import { _ } from 'svelte-i18n'

  import Gavel from '@lucide/svelte/icons/gavel'
  import HandCoins from '@lucide/svelte/icons/hand-coins'
  import Percent from '@lucide/svelte/icons/percent'

  import DateAgeSelector from '$lib/components/date-age-selector.svelte'
  import FormSection from '$lib/components/form-section.svelte'
  import HelpTooltip from '$lib/components/help-tooltip.svelte'
  import LoanPairLink from '$lib/components/loan-pair-link.svelte'
  import LoanPairNote from '$lib/components/loan-pair-note.svelte'
  import SelectField from '$lib/components/select-field.svelte'
  import SuffixedInput from '$lib/components/suffixed-input.svelte'
  import { Label } from '$lib/components/ui/label'
  import { type LoanPairState, editLoanPair, toggleLoanPair } from '$lib/loan-pair'
  import { type PlanRange } from '$lib/plan-range'
  import type {
    CashFlowEnd,
    CashFlowStart,
    CompoundingFrequency,
    Frequency,
    InterestType,
    RemainingTermUnit,
    TangibleAssetStatus,
    ValueOverTime,
  } from '$lib/schemas'
  import {
    getFrequencyItems,
    getPaymentMethodItems,
    getRemainingTermUnitItems,
    getTangibleAssetStatusItems,
    getValueOverTimeItems,
  } from '$lib/select-options'
  import { financedAmount } from '$lib/tangible-asset-form'

  /** The editable shape; the caller owns the surrounding state. */
  export interface TangibleAssetFieldsItem {
    value: number | undefined
    status: TangibleAssetStatus
    outstanding_balance: number | undefined
    down_payment: number | undefined
    installment_frequency: Frequency
    annual_rate: number | undefined
    installment_amount: number | undefined
    remaining_term: number | undefined
    remaining_term_unit: RemainingTermUnit
    // The loan's interest options, when the caller's form has them: the
    // Installment amount ⇄ Term derivation compounds the way the engine will.
    interest_type?: InterestType
    compounding_frequency?: CompoundingFrequency
    purchase: CashFlowStart
    purchase_year: number | undefined
    purchase_month: number | undefined
    purchase_age: number | undefined
    sale: CashFlowEnd
    sale_year: number | undefined
    sale_month: number | undefined
    sale_age: number | undefined
    value_over_time: ValueOverTime
    value_rate: number | undefined
    property_tax_rate: number | undefined
  }

  interface Props {
    /** Bindable: this component writes the edited values straight back. */
    item: TangibleAssetFieldsItem
    /** Namespaces the input ids, since several of these can be on one page. */
    idPrefix: string
    /**
     * The asset was copied from financial data when the projection was
     * created: it is already owned, so there is no purchase and no down
     * payment, only its value and the balance owed at the projection's start.
     */
    imported?: boolean
    currencyLabel: string
    /** The plan's years; the Purchase and Sale selectors show only with it. */
    range?: PlanRange
    months?: { value: string; label: string }[]
    birthDateSet?: boolean
    formatNumber: (n: number) => string
    /** Formats the financed remainder in the down-payment hint. */
    formatCurrency: (n: number) => string
    /**
     * Bindable: whether Installment amount and Term follow each other. The
     * caller opens it with the form, since it knows when the form is reseeded.
     */
    pair: LoanPairState
  }

  let {
    item = $bindable(),
    idPrefix,
    imported = false,
    currencyLabel,
    range,
    months = [],
    birthDateSet = true,
    formatNumber,
    formatCurrency,
    pair = $bindable(),
  }: Props = $props()

  let paymentMethodItems = $derived(getPaymentMethodItems($_))

  let statusItems = $derived(getTangibleAssetStatusItems($_))

  let frequencyItems = $derived(getFrequencyItems($_))

  let valueOverTimeItems = $derived(getValueOverTimeItems($_))

  let remainingTermUnitItems = $derived(getRemainingTermUnitItems($_))

  // The projection's loan is the price less the down payment. The balance owed
  // follows the two as they are typed, and the installment ⇄ term pair with
  // it. Nothing writes the down payment: a new asset's stays empty.
  function syncFinanced(): void {
    if (item.status !== 'financed') return
    item.outstanding_balance = financedAmount(item.value, item.down_payment)
    pair = editLoanPair(item, pair)
  }
</script>

{#snippet financingRows()}
  <div class="flex items-end gap-2">
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{idPrefix}-installmentFrequency">
        {$_('page.setup.tangibleAssets.installmentFrequency')}
      </Label>
      <SelectField
        id="{idPrefix}-installmentFrequency"
        value={item.installment_frequency}
        items={frequencyItems}
        onValueChange={(v) => {
          if (v) item.installment_frequency = v
          pair = editLoanPair(item, pair)
        }}
      />
    </div>
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{idPrefix}-annualRate">{$_('page.setup.tangibleAssets.annualRate')}</Label>
      <SuffixedInput
        id="{idPrefix}-annualRate"
        value={item.annual_rate}
        suffix="%"
        {formatNumber}
        onValueChange={(v) => {
          item.annual_rate = v
          pair = editLoanPair(item, pair)
        }}
      />
    </div>
  </div>

  <div class="flex items-end gap-2">
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{idPrefix}-installmentAmount">
        {$_('page.setup.tangibleAssets.installmentAmount')}
      </Label>
      <SuffixedInput
        id="{idPrefix}-installmentAmount"
        value={item.installment_amount}
        suffix={currencyLabel}
        {formatNumber}
        onValueChange={(v) => {
          item.installment_amount = v
          pair = editLoanPair(item, pair, 'amount')
        }}
      />
    </div>
    <LoanPairLink {pair} onToggle={() => (pair = toggleLoanPair(item, pair))} />
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{idPrefix}-term">{$_('page.plan.term')}</Label>
      <!-- Figma 1382: the number and its unit share the half equally, and the
           unit reads in lowercase ("years", "months"). -->
      <div class="grid grid-cols-2 gap-2">
        <SuffixedInput
          id="{idPrefix}-term"
          value={item.remaining_term}
          {formatNumber}
          onValueChange={(v) => {
            item.remaining_term = v
            pair = editLoanPair(item, pair, 'term')
          }}
        />
        <SelectField
          id="{idPrefix}-termUnit"
          class="lowercase"
          contentClass="lowercase"
          value={item.remaining_term_unit}
          items={remainingTermUnitItems}
          onValueChange={(v) => {
            if (v) item.remaining_term_unit = v
            pair = editLoanPair(item, pair)
          }}
        />
      </div>
    </div>
  </div>
  <LoanPairNote loan={item} {pair} {formatCurrency} />
{/snippet}

{#snippet saleSelector()}
  {#if range}
    <DateAgeSelector
      mode="end"
      label={$_('page.plan.plannedSale')}
      neverLabel={$_('page.plan.saleNever')}
      description={$_('page.plan.saleDescription')}
      value={item.sale}
      year={item.sale_year}
      month={item.sale_month}
      age={item.sale_age}
      {range}
      {months}
      {birthDateSet}
      {formatNumber}
      onValueChange={(v) => {
        item.sale = v
      }}
      onYearChange={(v) => {
        item.sale_year = v
      }}
      onMonthChange={(v) => {
        item.sale_month = v
      }}
      onAgeChange={(v) => {
        item.sale_age = v
      }}
    />
  {/if}
{/snippet}

{#snippet valueTaxRows()}
  <div class="flex items-end gap-2">
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{idPrefix}-valueOverTime">{$_('page.plan.valueOverTime')}</Label>
      <SelectField
        id="{idPrefix}-valueOverTime"
        value={item.value_over_time}
        items={valueOverTimeItems}
        onValueChange={(v) => {
          if (v) item.value_over_time = v
        }}
      />
    </div>
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{idPrefix}-valueRate">{$_('page.plan.valueAnnualRate')}</Label>
      <SuffixedInput
        id="{idPrefix}-valueRate"
        value={item.value_rate}
        suffix="%"
        {formatNumber}
        onValueChange={(v) => {
          item.value_rate = v
        }}
      />
    </div>
  </div>

  <div class="flex items-end gap-2">
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{idPrefix}-propertyTax">{$_('page.plan.propertyTax')}</Label>
      <SuffixedInput
        id="{idPrefix}-propertyTax"
        value={item.property_tax_rate}
        suffix="%"
        {formatNumber}
        onValueChange={(v) => {
          item.property_tax_rate = v
        }}
      />
    </div>
    <HelpTooltip text={$_('page.plan.propertyTaxDescription')} class="mb-2" />
  </div>
{/snippet}

{#if imported}
  <!-- Figma 1364/1381 (fully owned) and 1365/1382 (financed). -->
  <div class="flex flex-col gap-2">
    <div class="flex items-end gap-2">
      <div class="flex flex-1 flex-col gap-2">
        <Label for="{idPrefix}-initialValue">{$_('page.plan.initialValue')}</Label>
        <SuffixedInput
          id="{idPrefix}-initialValue"
          value={item.value}
          suffix={currencyLabel}
          {formatNumber}
          onValueChange={(v) => {
            item.value = v
          }}
        />
      </div>
      <div class="flex flex-1 flex-col gap-2">
        <Label for="{idPrefix}-status">{$_('page.setup.tangibleAssets.status')}</Label>
        <SelectField
          id="{idPrefix}-status"
          value={item.status}
          items={statusItems}
          onValueChange={(v) => {
            if (v) item.status = v
          }}
        />
      </div>
    </div>
    <p class="text-xs text-muted-foreground">{$_('page.plan.initialValueDescription')}</p>
  </div>

  {#if item.status === 'financed'}
    <div class="flex items-end gap-2">
      <div class="flex flex-1 flex-col gap-2">
        <Label for="{idPrefix}-outstandingBalance">
          {$_('page.setup.tangibleAssets.outstandingBalance')}
        </Label>
        <SuffixedInput
          id="{idPrefix}-outstandingBalance"
          value={item.outstanding_balance}
          suffix={currencyLabel}
          {formatNumber}
          onValueChange={(v) => {
            item.outstanding_balance = v
            pair = editLoanPair(item, pair)
          }}
        />
      </div>
      <p class="flex min-h-8 flex-1 items-center text-xs text-muted-foreground">
        {$_('page.plan.outstandingBalanceDescription', {
          values: { amount: formatCurrency(item.outstanding_balance ?? 0) },
        })}
      </p>
    </div>

    <!-- Open while the loan has neither a term nor an installment: Save
         waits for one of them. -->
    <FormSection
      icon={HandCoins}
      title={$_('page.plan.financingDetails')}
      open={!item.installment_amount && !item.remaining_term}
    >
      {@render financingRows()}
    </FormSection>
  {/if}
{:else}
  <div class="flex items-end gap-2">
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{idPrefix}-purchasePrice">{$_('page.plan.purchasePrice')}</Label>
      <SuffixedInput
        id="{idPrefix}-purchasePrice"
        value={item.value}
        suffix={currencyLabel}
        {formatNumber}
        onValueChange={(v) => {
          item.value = v
          syncFinanced()
        }}
      />
    </div>
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{idPrefix}-paymentMethod">{$_('page.plan.paymentMethod')}</Label>
      <SelectField
        id="{idPrefix}-paymentMethod"
        value={item.status}
        items={paymentMethodItems}
        onValueChange={(v) => {
          if (v) item.status = v
          syncFinanced()
        }}
      />
    </div>
  </div>

  {#if range}
    <DateAgeSelector
      mode="start"
      label={$_('page.plan.purchase')}
      description={$_('page.plan.purchaseDescription')}
      value={item.purchase}
      year={item.purchase_year}
      month={item.purchase_month}
      age={item.purchase_age}
      {range}
      {months}
      {birthDateSet}
      {formatNumber}
      onValueChange={(v) => {
        item.purchase = v
      }}
      onYearChange={(v) => {
        item.purchase_year = v
      }}
      onMonthChange={(v) => {
        item.purchase_month = v
      }}
      onAgeChange={(v) => {
        item.purchase_age = v
      }}
    />
  {/if}

  {#if item.status === 'financed'}
    <!-- Opens as soon as Financed is picked: Save waits for these. -->
    <FormSection icon={HandCoins} title={$_('page.plan.financingDetails')} open>
      <div class="flex items-end gap-2">
        <div class="flex flex-1 flex-col gap-2">
          <Label for="{idPrefix}-downPayment">{$_('page.plan.downPayment')}</Label>
          <SuffixedInput
            id="{idPrefix}-downPayment"
            value={item.down_payment}
            suffix={currencyLabel}
            {formatNumber}
            onValueChange={(v) => {
              item.down_payment = v
              syncFinanced()
            }}
          />
        </div>
        {#if item.value && !item.outstanding_balance}
          <!-- Nothing is left to finance, and Save waits for a balance owed. -->
          <p class="flex min-h-8 flex-1 items-center text-xs text-destructive">
            {$_('page.plan.downPaymentCoversPrice')}
          </p>
        {:else}
          <p class="flex min-h-8 flex-1 items-center text-xs text-muted-foreground">
            {$_('page.plan.downPaymentDescription', {
              values: { amount: formatCurrency(item.outstanding_balance ?? 0) },
            })}
          </p>
        {/if}
      </div>

      {@render financingRows()}
    </FormSection>
  {/if}
{/if}

<FormSection
  icon={Percent}
  title={$_('page.plan.valueAndTax')}
  open={item.value_rate !== undefined || item.property_tax_rate !== undefined}
>
  {@render valueTaxRows()}
</FormSection>

{#if range}
  <FormSection icon={Gavel} title={$_('page.plan.sale')} open={item.sale !== 'never'}>
    {@render saleSelector()}
  </FormSection>
{/if}
