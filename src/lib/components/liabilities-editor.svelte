<script lang="ts">
  import { onDestroy } from 'svelte'
  import { _ } from 'svelte-i18n'

  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right'
  import Percent from '@lucide/svelte/icons/percent'
  import Plus from '@lucide/svelte/icons/plus'

  import BalanceDateField from '$lib/components/balance-date-field.svelte'
  import EditableItemCard from '$lib/components/editable-item-card.svelte'
  import EditorItemErrors from '$lib/components/editor-item-errors.svelte'
  import FormSection from '$lib/components/form-section.svelte'
  import HelpTooltip from '$lib/components/help-tooltip.svelte'
  import LoanStartField from '$lib/components/loan-start-field.svelte'
  import SelectField from '$lib/components/select-field.svelte'
  import SuffixedInput from '$lib/components/suffixed-input.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Label } from '$lib/components/ui/label'
  import { createListEditor } from '$lib/list-editor.svelte'
  import { enterBalance, keepUntouchedLoans } from '$lib/loan-balance'
  import { rederiveLoanPair } from '$lib/loan-pair'
  import type {
    CompoundingFrequency,
    Frequency,
    InterestType,
    ProfileLiability,
    RemainingTermUnit,
  } from '$lib/schemas'
  import {
    getCompoundingFrequencyItems,
    getFrequencyItems,
    getInterestTypeItems,
    getRemainingTermUnitItems,
  } from '$lib/select-options'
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
    installment_amount: number | undefined
    remaining_term: number | undefined
    remaining_term_unit: RemainingTermUnit
    // The month the loan was taken out, asked for when it is paid yearly.
    taken_out_year: number | undefined
    taken_out_month: number | undefined
    interest_type: InterestType
    // Absent until the user picks one: the engine's default is to compound at
    // the installment frequency, and merely opening the Interest section must
    // not silently switch the loan to another cadence.
    compounding_frequency: CompoundingFrequency | undefined
    // UI-only: whether the Interest section starts open.
    showAdvanced: boolean
    editing: boolean
    // UI-only: which of Installment amount / Remaining term the user last
    // edited, so changing the rate/principal/frequency re-derives its
    // counterpart instead of leaving both stale.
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
      installment_amount: l.installment_amount > 0 ? l.installment_amount : undefined,
      remaining_term: l.remaining_term > 0 ? l.remaining_term : undefined,
      remaining_term_unit: l.remaining_term_unit ?? 'years',
      taken_out_year: l.taken_out_year,
      taken_out_month: l.taken_out_month,
      // Legacy rows omit interest_type (the engine compounds at the installment
      // frequency); a stored compounding frequency means they were compound,
      // otherwise simple is the exact equivalent.
      interest_type: l.interest_type ?? (l.compounding_frequency ? 'compound' : 'simple'),
      compounding_frequency: l.compounding_frequency,
      // Open the section when the liability holds something other than the
      // default, simple interest, which every saved liability stores.
      showAdvanced: l.interest_type === 'compound' || l.compounding_frequency !== undefined,
      editing: false,
      derivedFrom: 'term',
    }),
    makeBlank: (index) => ({
      id: crypto.randomUUID(),
      name: $_('page.setup.liabilities.defaultName', { values: { index } }),
      outstanding_balance: undefined,
      balance_date: today(),
      installment_frequency: 'monthly',
      annual_rate: undefined,
      installment_amount: undefined,
      remaining_term: undefined,
      remaining_term_unit: 'years',
      taken_out_year: undefined,
      taken_out_month: undefined,
      interest_type: 'simple',
      compounding_frequency: undefined,
      showAdvanced: false,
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
      installment_amount: l.installment_amount ?? 0,
      remaining_term: l.remaining_term ?? 0,
      remaining_term_unit: l.remaining_term_unit,
      ...storedLoanStart(l),
      // Compound interest requires a cadence (enforced by the schema);
      // 'simple' has none, so any stale frequency is dropped.
      interest_type: l.interest_type,
      compounding_frequency: l.interest_type === 'compound' ? l.compounding_frequency : undefined,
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

  let frequencyItems = $derived(getFrequencyItems($_))

  let remainingTermUnitItems = $derived(getRemainingTermUnitItems($_))

  let interestTypeItems = $derived(getInterestTypeItems($_))

  let compoundingFrequencyItems = $derived(getCompoundingFrequencyItems($_))

  function formatBalance(val: number | undefined): string {
    if (val === undefined || val === 0) return ''
    return appStore.formatCurrencyCode(val)
  }

  // Installment amount ⇄ Term: the field the user last edited anchors
  // the pair; rederiveLoanPair derives the other from the principal, rate,
  // frequency and unit whenever any of them changes.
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
          <div class="flex items-start gap-2">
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

          <div class="flex items-center gap-2">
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
                    onLoanInputChange(liability)
                  }
                }}
              />
            </div>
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

          <FormSection
            icon={Percent}
            title={$_('page.plan.interest')}
            open={liability.showAdvanced}
          >
            <div class="flex items-end gap-2">
              <div class="flex flex-1 flex-col gap-2">
                <Label for="interestType-{liability.id}">{$_('page.plan.interestType')}</Label>
                <SelectField
                  id="interestType-{liability.id}"
                  value={liability.interest_type}
                  items={interestTypeItems}
                  onValueChange={(v) => {
                    if (v) {
                      liability.interest_type = v
                      onLoanInputChange(liability)
                    }
                  }}
                />
              </div>
              {#if liability.interest_type === 'compound'}
                <div class="flex flex-1 flex-col gap-2">
                  <Label for="compoundingFrequency-{liability.id}">
                    {$_('page.plan.compoundingFrequency')}
                  </Label>
                  <SelectField
                    id="compoundingFrequency-{liability.id}"
                    value={liability.compounding_frequency}
                    items={compoundingFrequencyItems}
                    placeholder={$_('page.plan.compoundingDefault')}
                    onValueChange={(v) => {
                      if (v) {
                        liability.compounding_frequency = v
                        onLoanInputChange(liability)
                      }
                    }}
                  />
                </div>
              {:else}
                <div class="flex-1"></div>
              {/if}
              <HelpTooltip text={$_('page.plan.interestDescription')} class="mb-2" />
            </div>
          </FormSection>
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
