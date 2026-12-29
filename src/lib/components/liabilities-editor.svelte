<script lang="ts">
  import { onDestroy } from 'svelte'
  import { _ } from 'svelte-i18n'

  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right'
  import Plus from '@lucide/svelte/icons/plus'

  import BalanceDateField from '$lib/components/balance-date-field.svelte'
  import EditableItemCard from '$lib/components/editable-item-card.svelte'
  import EditorItemErrors from '$lib/components/editor-item-errors.svelte'
  import InterestInstallment from '$lib/components/interest-installment.svelte'
  import LoanStartField from '$lib/components/loan-start-field.svelte'
  import RepaymentTypeField from '$lib/components/repayment-type-field.svelte'
  import SecuredByField from '$lib/components/secured-by-field.svelte'
  import SelectField from '$lib/components/select-field.svelte'
  import SuffixedInput from '$lib/components/suffixed-input.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Label } from '$lib/components/ui/label'
  import { createListEditor } from '$lib/list-editor.svelte'
  import { enterBalance, keepUntouchedLoans } from '$lib/loan-balance'
  import {
    hasInstallment,
    openingAnchor,
    rederiveLoanPair,
    setRepaymentType,
    storedRepayment,
  } from '$lib/loan-pair'
  import type { Frequency, ProfileLiability, RemainingTermUnit, RepaymentType } from '$lib/schemas'
  import { getFrequencyItems, getRemainingTermUnitItems } from '$lib/select-options'
  import { asLastRecorded, latestSnapshot } from '$lib/snapshots'
  import { appStore } from '$lib/stores/app.svelte'
  import { storedLoanStart, toDateOnlyString } from '$lib/utils'

  interface LiabilityUI {
    id: string
    name: string
    outstanding_balance: number | undefined
    balance_date: string | undefined
    installment_frequency: Frequency
    annual_rate: number | undefined
    repayment_type: RepaymentType
    installment_amount: number | undefined
    remaining_term: number | undefined
    remaining_term_unit: RemainingTermUnit
    // The month the loan was taken out, asked for when it is paid yearly.
    taken_out_year: number | undefined
    taken_out_month: number | undefined
    secured_by: string[]
    editing: boolean
    // UI-only: which of Installment amount / Remaining term is kept while the
    // other is derived.
    derivedFrom: 'amount' | 'term'
  }

  const today = () => toDateOnlyString(new Date())

  const editor = createListEditor<ProfileLiability, LiabilityUI>({
    load: () => asLastRecorded(appStore.profile.toJSON()).liabilities ?? [],
    toUI: (l) => ({
      id: l.id,
      name: l.name,
      outstanding_balance: l.outstanding_balance > 0 ? l.outstanding_balance : undefined,
      balance_date: l.balance_date,
      installment_frequency: l.installment_frequency,
      annual_rate: l.annual_rate > 0 ? l.annual_rate : undefined,
      repayment_type: l.repayment_type ?? 'amortizing',
      installment_amount: l.installment_amount > 0 ? l.installment_amount : undefined,
      remaining_term: l.remaining_term > 0 ? l.remaining_term : undefined,
      remaining_term_unit: l.remaining_term_unit ?? 'years',
      taken_out_year: l.taken_out_year,
      taken_out_month: l.taken_out_month,
      secured_by: l.secured_by ?? [],
      editing: false,
      derivedFrom: openingAnchor(l),
    }),
    makeBlank: (index) => ({
      id: crypto.randomUUID(),
      name: $_('page.setup.liabilities.defaultName', { values: { index } }),
      outstanding_balance: undefined,
      balance_date: today(),
      installment_frequency: 'monthly',
      annual_rate: undefined,
      repayment_type: 'amortizing',
      installment_amount: undefined,
      remaining_term: undefined,
      remaining_term_unit: 'years',
      taken_out_year: undefined,
      taken_out_month: undefined,
      secured_by: [],
      editing: true,
      derivedFrom: 'term',
    }),
    copyName: (name) => $_('page.setup.common.copySuffix', { values: { name } }),
    hasValue: (l) => (l.outstanding_balance ?? 0) > 0,
    // Spread the stored item first so the fields this card does not edit
    // (the plan dialog's start* and pay_off* timing) survive a save here.
    toStored: (l, prev) => ({
      ...prev,
      id: l.id,
      name: l.name,
      outstanding_balance: l.outstanding_balance ?? 0,
      balance_date: l.balance_date,
      installment_frequency: l.installment_frequency,
      annual_rate: l.annual_rate ?? 0,
      ...storedRepayment(l),
      remaining_term: l.remaining_term ?? 0,
      remaining_term_unit: l.remaining_term_unit,
      ...storedLoanStart(l),
      secured_by: l.secured_by.length > 0 ? l.secured_by : undefined,
    }),
    // has_liabilities belongs to the Get started checkbox, not to this list:
    // re-deriving it here unchecked the box (and dropped the step from the
    // flow) the moment a seeded card was collapsed without a value.
    onChange: (listener) => appStore.onDataChange(listener),
    persist: (data) =>
      appStore.updateProfile({
        liabilities: keepUntouchedLoans(
          appStore.profile.liabilities,
          data,
          latestSnapshot(appStore.profile.snapshots)?.date,
        ),
      }),
  })
  onDestroy(editor.flushSave)

  let currencyLabel = $derived(appStore.profile.currencyOrDefault)

  let assets = $derived(appStore.profile.tangible_assets ?? [])

  let frequencyItems = $derived(getFrequencyItems($_))

  let remainingTermUnitItems = $derived(getRemainingTermUnitItems($_))

  function formatBalance(val: number | undefined): string {
    if (val === undefined || val === 0) return ''
    return appStore.formatCurrencyCode(val)
  }

  // Installment amount ⇄ Term: a loan keeps its installment, or the side typed
  // last; rederiveLoanPair derives the other.
  function rederive(liability: LiabilityUI): void {
    rederiveLoanPair(liability, liability.derivedFrom)
  }

  function onInstallmentAmountChange(liability: LiabilityUI, v: number | undefined): void {
    liability.installment_amount = v
    liability.derivedFrom = 'amount'
    rederive(liability)
  }

  function onRemainingTermChange(liability: LiabilityUI, v: number | undefined): void {
    liability.remaining_term = v
    liability.derivedFrom = 'term'
    rederive(liability)
  }

  function onLoanInputChange(liability: LiabilityUI): void {
    rederive(liability)
  }
</script>

<div class="flex w-full flex-col gap-4">
  {#each editor.items as liability (liability.id)}
    <div class="flex flex-col gap-1">
      <EditableItemCard
        item={liability}
        collapsedValue={formatBalance(liability.outstanding_balance)}
        onToggleEditing={() => {
          liability.editing = !liability.editing
        }}
        onDuplicate={() => editor.duplicate(liability)}
        onDelete={() => editor.remove(liability)}
      >
        {#snippet expandedContent()}
          <div class="flex items-end gap-2">
            <div class="flex flex-1 flex-col gap-2">
              <Label for="outstandingBalance-{liability.id}"
                >{$_('page.setup.liabilities.outstandingBalance')}</Label
              >
              <SuffixedInput
                id="outstandingBalance-{liability.id}"
                value={liability.outstanding_balance}
                suffix={currencyLabel}
                formatNumber={appStore.formatNumber}
                onValueChange={(v) => {
                  enterBalance(liability, v, today())
                  onLoanInputChange(liability)
                }}
              />
            </div>
            <BalanceDateField id="balanceDate-{liability.id}" bind:value={liability.balance_date} />
          </div>

          <RepaymentTypeField
            id="repaymentType-{liability.id}"
            value={liability.repayment_type}
            hasTerm={(liability.remaining_term ?? 0) > 0}
            onValueChange={(v) => {
              liability.derivedFrom = 'term'
              setRepaymentType(liability, v)
            }}
          />
          <div class="flex items-center gap-2">
            {#if liability.repayment_type !== 'accruing'}
              <div class="flex flex-1 flex-col gap-2">
                <Label for="installmentFrequency-{liability.id}"
                  >{$_('page.setup.liabilities.installmentFrequency')}</Label
                >
                <SelectField
                  id="installmentFrequency-{liability.id}"
                  value={liability.installment_frequency}
                  items={frequencyItems}
                  onValueChange={(v) => {
                    if (v) {
                      liability.installment_frequency = v
                      // Another frequency keeps the end of the loan.
                      rederiveLoanPair(liability, 'term')
                    }
                  }}
                />
              </div>
            {/if}
            <div class="flex flex-1 flex-col gap-2">
              <Label for="annualRate-{liability.id}"
                >{$_('page.setup.liabilities.annualRate')}</Label
              >
              <SuffixedInput
                id="annualRate-{liability.id}"
                value={liability.annual_rate}
                suffix="%"
                formatNumber={appStore.formatNumber}
                onValueChange={(v) => {
                  liability.annual_rate = v
                  onLoanInputChange(liability)
                }}
              />
            </div>
          </div>

          <div class="flex items-center gap-2">
            {#if hasInstallment(liability)}
              <div class="flex flex-1 flex-col gap-2">
                <Label for="installmentAmount-{liability.id}"
                  >{$_('page.setup.liabilities.installmentAmount')}</Label
                >
                <SuffixedInput
                  id="installmentAmount-{liability.id}"
                  value={liability.installment_amount}
                  suffix={currencyLabel}
                  formatNumber={appStore.formatNumber}
                  onValueChange={(v) => onInstallmentAmountChange(liability, v)}
                />
              </div>
              <span class="inline-flex h-8 items-center text-muted-foreground">
                <ArrowLeftRight class="size-4" />
              </span>
            {:else if liability.repayment_type === 'interest_only'}
              <InterestInstallment loan={liability} formatCurrency={appStore.formatCurrency} />
            {/if}
            <div class="flex flex-1 flex-col gap-2">
              <Label for="remainingTerm-{liability.id}"
                >{$_('page.setup.liabilities.remainingTerm')}</Label
              >
              <div class="flex items-center gap-2">
                <SuffixedInput
                  id="remainingTerm-{liability.id}"
                  value={liability.remaining_term}
                  formatNumber={appStore.formatNumber}
                  class="w-24"
                  onValueChange={(v) => onRemainingTermChange(liability, v)}
                />
                <SelectField
                  id="remainingTermUnit-{liability.id}"
                  value={liability.remaining_term_unit}
                  items={remainingTermUnitItems}
                  onValueChange={(v) => {
                    if (v) {
                      liability.remaining_term_unit = v
                      onLoanInputChange(liability)
                    }
                  }}
                />
              </div>
            </div>
          </div>

          {#if liability.installment_frequency === 'yearly'}
            <LoanStartField
              idPrefix={liability.id}
              year={liability.taken_out_year}
              month={liability.taken_out_month}
              onYearChange={(v) => (liability.taken_out_year = v)}
              onMonthChange={(v) => (liability.taken_out_month = v)}
              onClear={() => {
                liability.taken_out_year = undefined
                liability.taken_out_month = undefined
              }}
            />
          {/if}

          {#if assets.length > 0}
            <SecuredByField
              id="securedBy-{liability.id}"
              value={liability.secured_by}
              {assets}
              repaymentType={liability.repayment_type}
              onValueChange={(v) => (liability.secured_by = v)}
            />
          {/if}
        {/snippet}
      </EditableItemCard>
      <EditorItemErrors messages={editor.errors[liability.id]} />
    </div>
  {/each}

  <div>
    <Button variant="secondary" onclick={editor.add}>
      <Plus class="size-4" />
      {$_('page.setup.liabilities.addLiability')}
    </Button>
  </div>
</div>
