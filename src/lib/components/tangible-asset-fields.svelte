<script lang="ts">
  import { _ } from 'svelte-i18n'

  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right'
  import Gavel from '@lucide/svelte/icons/gavel'
  import HandCoins from '@lucide/svelte/icons/hand-coins'
  import Percent from '@lucide/svelte/icons/percent'

  import DateAgeSelector from '$lib/components/date-age-selector.svelte'
  import FormSection from '$lib/components/form-section.svelte'
  import HelpTooltip from '$lib/components/help-tooltip.svelte'
  import InterestInstallment from '$lib/components/interest-installment.svelte'
  import LoanStartField from '$lib/components/loan-start-field.svelte'
  import RepaymentTypeField from '$lib/components/repayment-type-field.svelte'
  import SelectField from '$lib/components/select-field.svelte'
  import SuffixedInput from '$lib/components/suffixed-input.svelte'
  import { Label } from '$lib/components/ui/label'
  import { payOffWithinPlan } from '$lib/liability-form'
  import {
    type LoanPairAnchor,
    hasInstallment,
    rederiveLoanPair,
    setRepaymentType,
  } from '$lib/loan-pair'
  import { type PlanRange, planYearOptions } from '$lib/plan-range'
  import type {
    CashFlowEnd,
    CashFlowStart,
    Frequency,
    LiabilityPayOff,
    RemainingTermUnit,
    RepaymentType,
    TangibleAssetStatus,
    ValueOverTime,
  } from '$lib/schemas'
  import {
    getFrequencyItems,
    getLiabilityPayOffItems,
    getPaymentMethodItems,
    getRemainingTermUnitItems,
    getTangibleAssetStatusItems,
    getValueOverTimeItems,
  } from '$lib/select-options'
  import { financedAmount, loanPayOffBeforePurchase } from '$lib/tangible-asset-form'
  import { monthToOption, optionToMonth, yearItemsIncluding } from '$lib/utils'

  /** The editable shape; the caller owns the surrounding state. */
  export interface TangibleAssetFieldsItem {
    value: number | undefined
    status: TangibleAssetStatus
    outstanding_balance: number | undefined
    down_payment: number | undefined
    installment_frequency: Frequency
    annual_rate: number | undefined
    repayment_type: RepaymentType
    installment_amount: number | undefined
    remaining_term: number | undefined
    remaining_term_unit: RemainingTermUnit
    // The month the loan of an asset already owned was taken out.
    taken_out_year: number | undefined
    taken_out_month: number | undefined
    // A planned pay-off of the loan while the asset is kept.
    pay_off: LiabilityPayOff
    pay_off_year: number | undefined
    pay_off_month: number | undefined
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
    property_tax: number | undefined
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
     * Shown in place of the Pay-off row when another loan of the projection
     * repays this asset's loan and so sets its pay-off.
     */
    repaidBy?: string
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
    repaidBy,
  }: Props = $props()

  let paymentMethodItems = $derived(getPaymentMethodItems($_))

  let statusItems = $derived(getTangibleAssetStatusItems($_))

  let frequencyItems = $derived(getFrequencyItems($_))

  let valueOverTimeItems = $derived(getValueOverTimeItems($_))

  let remainingTermUnitItems = $derived(getRemainingTermUnitItems($_))

  let payOffItems = $derived(getLiabilityPayOffItems($_))

  let payOffYearItems = $derived(
    yearItemsIncluding(range ? planYearOptions(range) : [], item.pay_off_year),
  )

  // The projection's loan is the price less the down payment. The balance owed
  // follows the two as they are typed, and the installment ⇄ term pair with
  // it. Nothing writes the down payment: a new asset's stays empty.
  function syncFinanced(): void {
    if (item.status !== 'financed') return
    item.outstanding_balance = financedAmount(item.value, item.down_payment)
    rederiveLoanPair(item, anchor)
  }

  // Installment amount ⇄ Term: the side last edited anchors the pair,
  // and the financed amount, rate and frequency re-derive the other.
  let anchor = $state<LoanPairAnchor>('term')
</script>

{#snippet financingRows()}
  <RepaymentTypeField
    id="{idPrefix}-repaymentType"
    value={item.repayment_type}
    hasTerm={(item.remaining_term ?? 0) > 0}
    onValueChange={(v) => {
      anchor = 'term'
      setRepaymentType(item, v)
    }}
  />
  <div class="flex items-end gap-2">
    {#if item.repayment_type !== 'accruing'}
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
            rederiveLoanPair(item, anchor)
          }}
        />
      </div>
    {/if}
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{idPrefix}-annualRate">{$_('page.setup.tangibleAssets.annualRate')}</Label>
      <SuffixedInput
        id="{idPrefix}-annualRate"
        value={item.annual_rate}
        suffix="%"
        {formatNumber}
        onValueChange={(v) => {
          item.annual_rate = v
          rederiveLoanPair(item, anchor)
        }}
      />
    </div>
  </div>

  <div class="flex items-end gap-2">
    {#if hasInstallment(item)}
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
            anchor = 'amount'
            rederiveLoanPair(item, anchor)
          }}
        />
      </div>
      <span class="inline-flex h-8 items-center text-muted-foreground">
        <ArrowLeftRight class="size-4" />
      </span>
    {:else if item.repayment_type === 'interest_only'}
      <InterestInstallment loan={item} {formatCurrency} />
    {/if}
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
            anchor = 'term'
            rederiveLoanPair(item, anchor)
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
            rederiveLoanPair(item, anchor)
          }}
        />
      </div>
    </div>
  </div>

  {#if imported && item.installment_frequency === 'yearly'}
    <LoanStartField
      {idPrefix}
      year={item.taken_out_year}
      month={item.taken_out_month}
      onYearChange={(v) => (item.taken_out_year = v)}
      onMonthChange={(v) => (item.taken_out_month = v)}
      onClear={() => {
        item.taken_out_year = undefined
        item.taken_out_month = undefined
      }}
    />
  {/if}

  {#if range && repaidBy}
    <!-- No Figma frame: the loan that repays this one sets its pay-off. -->
    <div class="flex flex-col gap-2">
      <Label>{$_('page.plan.payOff')}</Label>
      <p class="flex min-h-8 items-center text-sm">{repaidBy}</p>
    </div>
  {:else if range}
    <!-- No Figma frame: the liability dialog's Pay-off row (1366/1383), for
         paying the loan off while the asset is kept, as when it is refinanced. -->
    <div class="flex items-end gap-2">
      <div class="flex flex-1 flex-col gap-2">
        <Label for="{idPrefix}-payOff">{$_('page.plan.payOff')}</Label>
        <SelectField
          id="{idPrefix}-payOff"
          value={item.pay_off}
          items={payOffItems}
          onValueChange={(v) => {
            if (v) item.pay_off = v
          }}
        />
      </div>
      {#if item.pay_off === 'at_specific_date'}
        <div class="flex flex-1 items-center gap-2">
          <SelectField
            class="max-w-24"
            placeholder={$_('page.setup.aboutYou.selectYear')}
            aria-label={$_('page.setup.aboutYou.selectYear')}
            value={item.pay_off_year !== undefined ? String(item.pay_off_year) : ''}
            items={payOffYearItems}
            onValueChange={(v) => {
              if (v) item.pay_off_year = Number(v)
            }}
          />
          <SelectField
            placeholder={$_('page.setup.aboutYou.selectMonth')}
            aria-label={$_('page.setup.aboutYou.selectMonth')}
            value={item.pay_off_month !== undefined ? monthToOption(item.pay_off_month) : ''}
            items={months}
            onValueChange={(v) => {
              if (v) item.pay_off_month = optionToMonth(v)
            }}
          />
          <HelpTooltip text={$_('page.plan.assetPayOffDescription')} />
        </div>
      {:else}
        <p class="flex min-h-8 flex-1 items-center text-xs text-muted-foreground">
          {$_('page.plan.assetPayOffDescription')}
        </p>
      {/if}
    </div>
    {#if !payOffWithinPlan(range, item)}
      <p class="text-xs text-destructive">
        {$_('validation.end_before_plan', {
          values: { start: `${months[range.startMonth - 1].label} ${range.startYear}` },
        })}
      </p>
    {:else if loanPayOffBeforePurchase(range, item, imported)}
      <p class="text-xs text-destructive">{$_('validation.pay_off_before_purchase')}</p>
    {/if}
  {/if}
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
        value={item.property_tax}
        suffix={currencyLabel}
        {formatNumber}
        onValueChange={(v) => {
          item.property_tax = v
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
            rederiveLoanPair(item, anchor)
          }}
        />
      </div>
      <p class="flex min-h-8 flex-1 items-center text-xs text-muted-foreground">
        {$_('page.plan.outstandingBalanceDescription', {
          values: { amount: formatCurrency(item.outstanding_balance ?? 0) },
        })}
      </p>
    </div>

    <!-- Open while the loan has neither a term nor an installment (Save
         waits for one of them), when it holds a repayment type, a loan start
         or a pay-off date, and when another loan repays it. -->
    <FormSection
      icon={HandCoins}
      title={$_('page.plan.financingDetails')}
      open={!hasInstallment(item) ||
        (!item.installment_amount && !item.remaining_term) ||
        item.taken_out_year !== undefined ||
        item.pay_off !== 'at_term' ||
        repaidBy !== undefined}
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
  open={item.value_rate !== undefined || item.property_tax !== undefined}
>
  {@render valueTaxRows()}
</FormSection>

{#if range}
  <FormSection icon={Gavel} title={$_('page.plan.sale')} open={item.sale !== 'never'}>
    {@render saleSelector()}
  </FormSection>
{/if}
