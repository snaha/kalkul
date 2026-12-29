<script lang="ts">
  import { onDestroy } from 'svelte'
  import { _ } from 'svelte-i18n'

  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right'
  import HandCoins from '@lucide/svelte/icons/hand-coins'
  import Percent from '@lucide/svelte/icons/percent'
  import Plus from '@lucide/svelte/icons/plus'

  import BalanceDateField from '$lib/components/balance-date-field.svelte'
  import EditableItemCard from '$lib/components/editable-item-card.svelte'
  import EditorItemErrors from '$lib/components/editor-item-errors.svelte'
  import FormSection from '$lib/components/form-section.svelte'
  import HelpTooltip from '$lib/components/help-tooltip.svelte'
  import InterestInstallment from '$lib/components/interest-installment.svelte'
  import LoanStartField from '$lib/components/loan-start-field.svelte'
  import RepaymentTypeField from '$lib/components/repayment-type-field.svelte'
  import SelectField from '$lib/components/select-field.svelte'
  import SuffixedInput from '$lib/components/suffixed-input.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Label } from '$lib/components/ui/label'
  import { createListEditor } from '$lib/list-editor.svelte'
  import { enterBalance, keepUntouchedLoans } from '$lib/loan-balance'
  import { hasInstallment, openingAnchor, rederiveLoanPair, setRepaymentType } from '$lib/loan-pair'
  import type { ProfileTangibleAsset } from '$lib/schemas'
  import {
    getFrequencyItems,
    getRemainingTermUnitItems,
    getTangibleAssetStatusItems,
    getValueOverTimeItems,
  } from '$lib/select-options'
  import { asLastRecorded, latestSnapshot } from '$lib/snapshots'
  import { appStore } from '$lib/stores/app.svelte'
  import { type TangibleAssetUI, toStoredTangibleAsset } from '$lib/tangible-asset-form'
  import { toDateOnlyString } from '$lib/utils'

  const today = () => toDateOnlyString(new Date())

  const editor = createListEditor<ProfileTangibleAsset, TangibleAssetUI>({
    load: () => asLastRecorded(appStore.profile.toJSON()).tangible_assets ?? [],
    toUI: (a) => {
      const ui: TangibleAssetUI = {
        id: a.id,
        name: a.name,
        value: a.value > 0 ? a.value : undefined,
        status: a.status,
        outstanding_balance:
          a.outstanding_balance !== undefined && a.outstanding_balance > 0
            ? a.outstanding_balance
            : undefined,
        balance_date: a.status === 'financed' ? a.balance_date : today(),
        installment_frequency: a.installment_frequency ?? 'monthly',
        annual_rate: a.annual_rate !== undefined && a.annual_rate > 0 ? a.annual_rate : undefined,
        repayment_type: a.repayment_type ?? 'amortizing',
        installment_amount:
          a.installment_amount !== undefined && a.installment_amount > 0
            ? a.installment_amount
            : undefined,
        remaining_term:
          a.remaining_term !== undefined && a.remaining_term > 0 ? a.remaining_term : undefined,
        remaining_term_unit: a.remaining_term_unit ?? 'years',
        taken_out_year: a.taken_out_year,
        taken_out_month: a.taken_out_month,
        value_over_time: a.value_over_time ?? 'appreciate',
        value_rate: a.value_rate,
        property_tax: a.property_tax,
        // Open the Value & tax section when the asset already has them set;
        // a stored 0 is the same as unset.
        showAdvanced: (a.value_rate ?? 0) > 0 || (a.property_tax ?? 0) > 0,
        editing: false,
        derivedFrom: openingAnchor(a),
      }
      // An asset saved with a term but no installment would otherwise be paid
      // as one lump in its last period; give it the installment on open.
      if (!ui.installment_amount) rederiveLoanPair(ui, 'term')
      return ui
    },
    makeBlank: (index) => ({
      id: crypto.randomUUID(),
      name: $_('page.setup.tangibleAssets.defaultName', { values: { index } }),
      value: undefined,
      status: 'fully_owned',
      outstanding_balance: undefined,
      balance_date: today(),
      installment_frequency: 'monthly',
      annual_rate: undefined,
      repayment_type: 'amortizing',
      installment_amount: undefined,
      remaining_term: undefined,
      remaining_term_unit: 'years',
      value_over_time: 'appreciate',
      value_rate: undefined,
      property_tax: undefined,
      showAdvanced: false,
      editing: true,
      derivedFrom: 'term',
    }),
    copyName: (name) => $_('page.setup.common.copySuffix', { values: { name } }),
    hasValue: (a) => (a.value ?? 0) > 0,
    toStored: toStoredTangibleAsset,
    // has_tangible_assets belongs to the Get started checkbox, not to this
    // list: re-deriving it here unchecked the box (and dropped the step from
    // the flow) the moment a seeded card was collapsed without a value.
    onChange: (listener) => appStore.onDataChange(listener),
    persist: (data) =>
      appStore.updateProfile({
        tangible_assets: keepUntouchedLoans(
          appStore.profile.tangible_assets,
          data,
          latestSnapshot(appStore.profile.snapshots)?.date,
        ),
      }),
  })
  onDestroy(editor.flushSave)

  let currencyLabel = $derived(appStore.profile.currencyOrDefault)

  let statusItems = $derived(getTangibleAssetStatusItems($_))

  let frequencyItems = $derived(getFrequencyItems($_))

  let remainingTermUnitItems = $derived(getRemainingTermUnitItems($_))

  let valueOverTimeItems = $derived(getValueOverTimeItems($_))

  function formatValue(val: number | undefined): string {
    if (val === undefined || val === 0) return ''
    return appStore.formatCurrencyCode(val)
  }
</script>

<div class="flex w-full flex-col gap-4">
  {#each editor.items as asset (asset.id)}
    <div class="flex flex-col gap-1">
      <EditableItemCard
        item={asset}
        collapsedValue={formatValue(asset.value)}
        badge={asset.status === 'financed' ? $_('page.setup.tangibleAssets.financed') : undefined}
        onToggleEditing={() => {
          asset.editing = !asset.editing
        }}
        onDuplicate={() => editor.duplicate(asset)}
        onDelete={() => editor.remove(asset)}
      >
        {#snippet expandedContent()}
          <div class="flex items-center gap-2">
            <div class="flex flex-1 flex-col gap-2">
              <Label for="currentValue-{asset.id}"
                >{$_('page.setup.tangibleAssets.currentValue')}</Label
              >
              <SuffixedInput
                id="currentValue-{asset.id}"
                value={asset.value}
                suffix={currencyLabel}
                formatNumber={appStore.formatNumber}
                onValueChange={(v) => {
                  asset.value = v
                }}
              />
            </div>
            <div class="flex flex-1 flex-col gap-2">
              <Label for="status-{asset.id}">{$_('page.setup.tangibleAssets.status')}</Label>
              <SelectField
                id="status-{asset.id}"
                value={asset.status}
                items={statusItems}
                onValueChange={(v) => {
                  asset.status = v
                }}
              />
            </div>
          </div>

          {#if asset.status === 'financed'}
            <FormSection icon={HandCoins} title={$_('page.plan.financingDetails')} open>
              <div class="flex items-end gap-2">
                <div class="flex flex-1 flex-col gap-2">
                  <Label for="outstandingBalance-{asset.id}"
                    >{$_('page.setup.tangibleAssets.outstandingBalance')}</Label
                  >
                  <SuffixedInput
                    id="outstandingBalance-{asset.id}"
                    value={asset.outstanding_balance}
                    suffix={currencyLabel}
                    formatNumber={appStore.formatNumber}
                    onValueChange={(v) => {
                      enterBalance(asset, v, today())
                      rederiveLoanPair(asset, asset.derivedFrom)
                    }}
                  />
                </div>
                <BalanceDateField id="balanceDate-{asset.id}" bind:value={asset.balance_date} />
              </div>
              <RepaymentTypeField
                id="repaymentType-{asset.id}"
                value={asset.repayment_type}
                hasTerm={(asset.remaining_term ?? 0) > 0}
                onValueChange={(v) => {
                  asset.derivedFrom = 'term'
                  setRepaymentType(asset, v)
                }}
              />
              <div class="flex items-center gap-2">
                {#if asset.repayment_type !== 'accruing'}
                  <div class="flex flex-1 flex-col gap-2">
                    <Label for="installmentFrequency-{asset.id}"
                      >{$_('page.setup.tangibleAssets.installmentFrequency')}</Label
                    >
                    <SelectField
                      id="installmentFrequency-{asset.id}"
                      value={asset.installment_frequency}
                      items={frequencyItems}
                      onValueChange={(v) => {
                        asset.installment_frequency = v
                        // Another frequency keeps the end of the loan.
                        rederiveLoanPair(asset, 'term')
                      }}
                    />
                  </div>
                {/if}
                <div class="flex flex-1 flex-col gap-2">
                  <Label for="annualRate-{asset.id}"
                    >{$_('page.setup.tangibleAssets.annualRate')}</Label
                  >
                  <SuffixedInput
                    id="annualRate-{asset.id}"
                    value={asset.annual_rate}
                    suffix="%"
                    formatNumber={appStore.formatNumber}
                    onValueChange={(v) => {
                      asset.annual_rate = v
                      rederiveLoanPair(asset, asset.derivedFrom)
                    }}
                  />
                </div>
              </div>
              <div class="flex items-center gap-2">
                {#if hasInstallment(asset)}
                  <div class="flex flex-1 flex-col gap-2">
                    <Label for="installmentAmount-{asset.id}"
                      >{$_('page.setup.tangibleAssets.installmentAmount')}</Label
                    >
                    <SuffixedInput
                      id="installmentAmount-{asset.id}"
                      value={asset.installment_amount}
                      suffix={currencyLabel}
                      formatNumber={appStore.formatNumber}
                      onValueChange={(v) => {
                        asset.installment_amount = v
                        asset.derivedFrom = 'amount'
                        rederiveLoanPair(asset, asset.derivedFrom)
                      }}
                    />
                  </div>
                  <span class="inline-flex h-8 items-center text-muted-foreground">
                    <ArrowLeftRight class="size-4" />
                  </span>
                {:else if asset.repayment_type === 'interest_only'}
                  <InterestInstallment loan={asset} formatCurrency={appStore.formatCurrency} />
                {/if}
                <div class="flex flex-1 flex-col gap-2">
                  <Label for="remainingTerm-{asset.id}"
                    >{$_('page.setup.tangibleAssets.remainingTerm')}</Label
                  >
                  <div class="flex items-center gap-2">
                    <SuffixedInput
                      id="remainingTerm-{asset.id}"
                      value={asset.remaining_term}
                      formatNumber={appStore.formatNumber}
                      class="w-24"
                      onValueChange={(v) => {
                        asset.remaining_term = v
                        asset.derivedFrom = 'term'
                        rederiveLoanPair(asset, asset.derivedFrom)
                      }}
                    />
                    <SelectField
                      id="remainingTermUnit-{asset.id}"
                      value={asset.remaining_term_unit}
                      items={remainingTermUnitItems}
                      onValueChange={(v) => {
                        if (v) asset.remaining_term_unit = v
                        rederiveLoanPair(asset, asset.derivedFrom)
                      }}
                    />
                  </div>
                </div>
              </div>
              {#if asset.installment_frequency === 'yearly'}
                <LoanStartField
                  idPrefix={asset.id}
                  year={asset.taken_out_year}
                  month={asset.taken_out_month}
                  onYearChange={(v) => (asset.taken_out_year = v)}
                  onMonthChange={(v) => (asset.taken_out_month = v)}
                  onClear={() => {
                    asset.taken_out_year = undefined
                    asset.taken_out_month = undefined
                  }}
                />
              {/if}
            </FormSection>
          {/if}

          <FormSection icon={Percent} title={$_('page.plan.valueAndTax')} open={asset.showAdvanced}>
            <div class="flex items-end gap-2">
              <div class="flex flex-1 flex-col gap-2">
                <Label for="valueOverTime-{asset.id}">{$_('page.plan.valueOverTime')}</Label>
                <SelectField
                  id="valueOverTime-{asset.id}"
                  value={asset.value_over_time}
                  items={valueOverTimeItems}
                  onValueChange={(v) => {
                    if (v) asset.value_over_time = v
                  }}
                />
              </div>
              <div class="flex flex-1 flex-col gap-2">
                <Label for="valueRate-{asset.id}">{$_('page.plan.valueAnnualRate')}</Label>
                <SuffixedInput
                  id="valueRate-{asset.id}"
                  value={asset.value_rate}
                  suffix="%"
                  formatNumber={appStore.formatNumber}
                  onValueChange={(v) => {
                    asset.value_rate = v
                  }}
                />
              </div>
            </div>

            <div class="flex items-end gap-2">
              <div class="flex flex-1 flex-col gap-2">
                <Label for="propertyTax-{asset.id}">{$_('page.plan.propertyTax')}</Label>
                <SuffixedInput
                  id="propertyTax-{asset.id}"
                  value={asset.property_tax}
                  suffix={currencyLabel}
                  formatNumber={appStore.formatNumber}
                  onValueChange={(v) => {
                    asset.property_tax = v
                  }}
                />
              </div>
              <HelpTooltip text={$_('page.plan.propertyTaxDescription')} class="mb-2" />
            </div>
          </FormSection>
        {/snippet}
      </EditableItemCard>
      <EditorItemErrors messages={editor.errors[asset.id]} />
    </div>
  {/each}

  <div>
    <Button variant="secondary" onclick={editor.add}>
      <Plus class="size-4" />
      {$_('page.setup.tangibleAssets.addAsset')}
    </Button>
  </div>
</div>
