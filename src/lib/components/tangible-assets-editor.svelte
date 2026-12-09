<script lang="ts">
  import { onDestroy } from 'svelte'
  import { _ } from 'svelte-i18n'

  import Plus from '@lucide/svelte/icons/plus'

  import EditableItemCard from '$lib/components/editable-item-card.svelte'
  import EditorItemErrors from '$lib/components/editor-item-errors.svelte'
  import HelpTooltip from '$lib/components/help-tooltip.svelte'
  import LoanPairLink from '$lib/components/loan-pair-link.svelte'
  import LoanPairNote from '$lib/components/loan-pair-note.svelte'
  import SelectField from '$lib/components/select-field.svelte'
  import SuffixedInput from '$lib/components/suffixed-input.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Label } from '$lib/components/ui/label'
  import { Separator } from '$lib/components/ui/separator'
  import { createListEditor } from '$lib/list-editor.svelte'
  import { editLoanPair, openLoanPair, rederiveLoanPair, toggleLoanPair } from '$lib/loan-pair'
  import type { ProfileTangibleAsset } from '$lib/schemas'
  import {
    getFrequencyItems,
    getRemainingTermUnitItems,
    getTangibleAssetStatusItems,
    getValueOverTimeItems,
  } from '$lib/select-options'
  import { appStore } from '$lib/stores/app.svelte'
  import { type TangibleAssetUI, toStoredTangibleAsset } from '$lib/tangible-asset-form'

  const editor = createListEditor<ProfileTangibleAsset, TangibleAssetUI>({
    load: () => appStore.profile.tangible_assets ?? [],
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
        installment_frequency: a.installment_frequency ?? 'monthly',
        annual_rate: a.annual_rate !== undefined && a.annual_rate > 0 ? a.annual_rate : undefined,
        installment_amount:
          a.installment_amount !== undefined && a.installment_amount > 0
            ? a.installment_amount
            : undefined,
        remaining_term:
          a.remaining_term !== undefined && a.remaining_term > 0 ? a.remaining_term : undefined,
        remaining_term_unit: a.remaining_term_unit ?? 'years',
        interest_type: a.interest_type,
        compounding_frequency: a.compounding_frequency,
        value_over_time: a.value_over_time ?? 'appreciate',
        value_rate: a.value_rate,
        property_tax_rate: a.property_tax_rate,
        // Reveal the options when the asset already has them set, so values are
        // not hidden here.
        showAdvanced: a.value_rate !== undefined || a.property_tax_rate !== undefined,
        editing: false,
        pair: openLoanPair(a, 'recorded'),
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
      installment_frequency: 'monthly',
      annual_rate: undefined,
      installment_amount: undefined,
      remaining_term: undefined,
      remaining_term_unit: 'years',
      value_over_time: 'appreciate',
      value_rate: undefined,
      property_tax_rate: undefined,
      showAdvanced: false,
      editing: true,
      pair: openLoanPair({}, 'recorded'),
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
        tangible_assets: data,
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
        advancedChecked={asset.showAdvanced}
        onAdvancedChange={(checked) => {
          asset.showAdvanced = checked
        }}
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
            <div class="flex flex-col gap-2">
              <Label for="outstandingBalance-{asset.id}"
                >{$_('page.setup.tangibleAssets.outstandingBalance')}</Label
              >
              <SuffixedInput
                id="outstandingBalance-{asset.id}"
                value={asset.outstanding_balance}
                suffix={currencyLabel}
                formatNumber={appStore.formatNumber}
                onValueChange={(v) => {
                  asset.outstanding_balance = v
                  asset.pair = editLoanPair(asset, asset.pair)
                }}
              />
            </div>
            <div class="flex items-center gap-2">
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
                    asset.pair = editLoanPair(asset, asset.pair)
                  }}
                />
              </div>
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
                    asset.pair = editLoanPair(asset, asset.pair)
                  }}
                />
              </div>
            </div>
            <div class="flex items-end gap-2">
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
                    asset.pair = editLoanPair(asset, asset.pair, 'amount')
                  }}
                />
              </div>
              <LoanPairLink
                loan={asset}
                pair={asset.pair}
                onToggle={() => (asset.pair = toggleLoanPair(asset, asset.pair))}
              />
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
                      asset.pair = editLoanPair(asset, asset.pair, 'term')
                    }}
                  />
                  <SelectField
                    id="remainingTermUnit-{asset.id}"
                    value={asset.remaining_term_unit}
                    items={remainingTermUnitItems}
                    onValueChange={(v) => {
                      if (v) asset.remaining_term_unit = v
                      asset.pair = editLoanPair(asset, asset.pair)
                    }}
                  />
                </div>
              </div>
            </div>
            <LoanPairNote
              loan={asset}
              pair={asset.pair}
              formatCurrency={appStore.formatCurrencyCode}
            />
          {/if}

          {#if asset.showAdvanced}
            <Separator />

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
                  value={asset.property_tax_rate}
                  suffix="%"
                  formatNumber={appStore.formatNumber}
                  onValueChange={(v) => {
                    asset.property_tax_rate = v
                  }}
                />
              </div>
              <HelpTooltip text={$_('page.plan.propertyTaxDescription')} class="mb-2" />
            </div>
          {/if}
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
