<script lang="ts">
  import { _, locale } from 'svelte-i18n'

  import CircleHelp from '@lucide/svelte/icons/circle-help'
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert'

  import ChangeOverTimeSelector from '$lib/components/change-over-time-selector.svelte'
  import DateAgeSelector from '$lib/components/date-age-selector.svelte'
  import InflationAdjustToggle from '$lib/components/inflation-adjust-toggle.svelte'
  import SelectField, { type SelectFieldItem } from '$lib/components/select-field.svelte'
  import SuffixedInput from '$lib/components/suffixed-input.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Input } from '$lib/components/ui/input'
  import { Label } from '$lib/components/ui/label'
  import { Switch } from '$lib/components/ui/switch'
  import * as Tooltip from '$lib/components/ui/tooltip'
  import { isImportedPlanItem, removePlanItem, saveEditedPlanItem } from '$lib/plan-items'
  import { transferBreakdown } from '$lib/plan-projection'
  import { dateWithinPlan, planRangeOf, planYearOptions } from '$lib/plan-range'
  import { ageRangeEmpty, sameYearMonthsInverted, timingComplete } from '$lib/schemas'
  import type { Transfer, TransferSchedule } from '$lib/schemas'
  import { getFrequencyItems, getFrequencyShortLabel } from '$lib/select-options'
  import { appStore } from '$lib/stores/app.svelte'
  import type { PortfolioStore } from '$lib/stores/portfolio.svelte'
  import {
    type TransferFields,
    blankTransferFields,
    endMinMonth,
    transferFromFields,
    transferToFields,
    transferWithinPlan,
  } from '$lib/transfer-form'
  import { getMonthOptions, monthToOption, optionToMonth, yearItemsIncluding } from '$lib/utils'

  import ItemEditDialogShell from './item-edit-dialog-shell.svelte'
  import LocalOverrideNotice from './local-override-notice.svelte'
  import TransferBreakdown from './transfer-breakdown.svelte'

  interface Props {
    open: boolean
    onOpenChange: (open: boolean) => void
    initial: Transfer | undefined
    plan: PortfolioStore
  }

  const uid = $props.id()

  let { open = $bindable(), onOpenChange, initial, plan }: Props = $props()

  const range = $derived(planRangeOf(plan, appStore.profile.birthDate))
  let months = $derived(getMonthOptions($locale ?? undefined))
  let currencyLabel = $derived(appStore.profile.currencyOrDefault)

  // Transfers can only move between cash and investments. Tangible assets and
  // liabilities are intentionally excluded — selling/buying a house is more
  // naturally modelled as a one-off expense/income.
  // The plan's own investments, the same the projection sees.
  const assetOptions = $derived<{ id: string; name: string }[]>([
    // Cash is always an endpoint: every plan has a cash balance (#331), and
    // a transfer into an empty one is how it gets funded.
    { id: 'cash', name: $_('page.plan.cashItem') },
    ...plan.investments.map((inv) => ({
      id: inv.id,
      name: inv.name,
    })),
  ])

  function blankForm(): TransferFields {
    const counter = plan.transfers.length + 1
    return blankTransferFields(
      crypto.randomUUID(),
      $_('page.plan.defaultTransferName', { values: { index: counter } }),
      range,
    )
  }

  function seedForm(src: Transfer | undefined): TransferFields {
    return src ? transferToFields(src) : blankForm()
  }

  let form = $state<TransferFields>(blankForm())
  // Controlled state for the Max-helper tooltip. Hover/focus events still
  // open/close it via bits-ui's onOpenChange. Click toggles it manually so
  // touch devices (no hover) can show *and* dismiss it.
  let maxTooltipOpen = $state(false)
  // The breakdown starts closed each time the dialog opens.
  let breakdownOpen = $state(false)

  let wasOpen = false
  $effect(() => {
    if (open && !wasOpen) {
      form = seedForm(initial)
      maxTooltipOpen = false
      breakdownOpen = false
    }
    wasOpen = open
  })

  const isNew = $derived(initial === undefined)
  const imported = $derived(isImportedPlanItem(plan, 'transfers', initial?.id))

  let fromAssetItems = $derived(
    assetOptions.map((opt) => ({
      value: opt.id,
      label: opt.name,
      disabled: opt.id === form.to_asset_id,
    })),
  )
  let toAssetItems = $derived(
    assetOptions.map((opt) => ({
      value: opt.id,
      label: opt.name,
      disabled: opt.id === form.from_asset_id,
    })),
  )
  let scheduleItems: SelectFieldItem<TransferSchedule>[] = $derived([
    { value: 'one_time', label: $_('page.plan.scheduleOneTime') },
    { value: 'recurring', label: $_('page.plan.scheduleRecurring') },
  ])
  let frequencyItems = $derived(getFrequencyItems($_))
  let yearItems = $derived(yearItemsIncluding(planYearOptions(range), form.transaction_year))

  function close() {
    onOpenChange(false)
  }

  function save() {
    saveEditedPlanItem('transfers', transferFromFields(form), initial, plan)
    close()
  }

  function remove() {
    if (!window.confirm($_('page.plan.deleteTransferConfirm'))) return
    removePlanItem('transfers', form.id, plan)
    close()
  }

  // Same-year ranges can't end before they start: months before the start
  // month are disabled in the end dropdown, and an end month that a later
  // start/year change turned invalid is cleared so the user picks again
  // (Save stays disabled until they do).
  $effect(() => {
    if (
      sameYearMonthsInverted(
        form.start,
        form.start_year,
        form.start_month,
        form.end,
        form.end_year,
        form.end_month,
      )
    ) {
      form.end_month = undefined
    }
  })

  // Amount and timing alone decide what the transfer moves; From/To only
  // decide where. The summary needs the former, saving needs both.
  const amountAndTimingValid = $derived(
    (form.transfer_all || (form.amount ?? 0) > 0) &&
      transferWithinPlan(form, range) &&
      (form.schedule === 'one_time' ||
        (timingComplete(form.start, form.start_year, form.start_month, form.start_age) &&
          timingComplete(form.end, form.end_year, form.end_month, form.end_age) &&
          !sameYearMonthsInverted(
            form.start,
            form.start_year,
            form.start_month,
            form.end,
            form.end_year,
            form.end_month,
          ) &&
          !ageRangeEmpty(form.start, form.start_age, form.end, form.end_age))),
  )

  // The APY the tax estimate runs on, when the source is an investment.
  const sourceApy = $derived(plan.investments.find((i) => i.id === form.from_asset_id)?.apy)
  const taxRateValid = $derived(
    !form.deduct_tax || ((form.tax_rate ?? 0) >= 0 && (form.tax_rate ?? 0) <= 100),
  )

  const canSave = $derived(
    amountAndTimingValid &&
      taxRateValid &&
      form.from_asset_id !== '' &&
      form.to_asset_id !== '' &&
      form.from_asset_id !== form.to_asset_id,
  )

  // What the transfer moves, read off the projection run with the form in
  // place of the stored transfer: the figures the plan will show.
  const draft = $derived(transferFromFields(form))
  const breakdown = $derived(
    canSave ? transferBreakdown(draft, plan.toJSON(), appStore.profile.toJSON()) : undefined,
  )
  const endpointName = (id: string) => plan.investments.find((i) => i.id === id)?.name
  const monthYear = $derived(
    new Intl.DateTimeFormat($locale ?? undefined, { month: 'short', year: 'numeric' }),
  )

  // A recurring amount is a rate ("EUR/m"), a one-time one the bare currency.
  let amountUnit = $derived(
    form.schedule === 'recurring'
      ? `${currencyLabel}/${getFrequencyShortLabel($_, form.frequency ?? 'monthly')}`
      : currencyLabel,
  )
</script>

{#snippet timeline()}
  <DateAgeSelector
    mode="start"
    value={form.start}
    year={form.start_year}
    month={form.start_month}
    age={form.start_age}
    {range}
    {months}
    birthDateSet={appStore.profile.birthDate !== undefined}
    description={$_('page.plan.transferStartDescription')}
    formatNumber={appStore.formatNumber}
    onValueChange={(v) => (form.start = v)}
    onYearChange={(v) => (form.start_year = v)}
    onMonthChange={(v) => (form.start_month = v)}
    onAgeChange={(v) => (form.start_age = v)}
  />

  <DateAgeSelector
    mode="end"
    value={form.end}
    year={form.end_year}
    month={form.end_month}
    age={form.end_age}
    {range}
    {months}
    minMonth={endMinMonth(form)}
    afterAge={form.start === 'when_age_is' ? form.start_age : undefined}
    birthDateSet={appStore.profile.birthDate !== undefined}
    neverLabel={$_('page.plan.transferEndNever')}
    description={$_('page.plan.transferEndDescription')}
    formatNumber={appStore.formatNumber}
    onValueChange={(v) => (form.end = v)}
    onYearChange={(v) => (form.end_year = v)}
    onMonthChange={(v) => (form.end_month = v)}
    onAgeChange={(v) => (form.end_age = v)}
  />

  <ChangeOverTimeSelector
    value={form.change_over_time}
    percentage={form.change_percentage}
    noneLabel={$_('page.plan.transferChangeNone')}
    changeDescription={$_('page.plan.transferChangeDescription')}
    formatNumber={appStore.formatNumber}
    onValueChange={(v) => (form.change_over_time = v)}
    onPercentageChange={(v) => (form.change_percentage = v)}
  />
{/snippet}

<ItemEditDialogShell
  bind:open
  {onOpenChange}
  name={form.name}
  {isNew}
  newTitle={$_('page.plan.newTransfer')}
  saveDisabled={!canSave}
  footerClass="bg-muted"
  onSave={save}
  onDelete={remove}
>
  <!-- Figma frames 1705:58666 and 1705:59526. The frames say the projection
       stops there; it does not (#67), so this says what happens: the
       transfer is skipped. -->
  {#if breakdown?.firstSkipped}
    {@const source = endpointName(form.from_asset_id)}
    <div
      role="status"
      class="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-2.5 py-2 text-sm text-destructive"
    >
      <TriangleAlert class="mt-0.5 size-4 shrink-0" />
      <div class="flex flex-col gap-0.5">
        <p class="font-medium">{$_('page.plan.transferMissingFundsTitle')}</p>
        <p>
          {$_('page.plan.transferMissingFunds', {
            values: {
              cash: source === undefined ? 'yes' : 'no',
              source,
              name: form.name,
              month: monthYear.format(
                new Date(breakdown.firstSkipped.year, breakdown.firstSkipped.month - 1),
              ),
            },
          })}
        </p>
      </div>
    </div>
  {/if}

  {#if imported}
    <LocalOverrideNotice kind="cashFlow" />
  {:else}
    <div class="flex flex-col gap-2">
      <Label for="{uid}-transferName">{$_('page.plan.transferLabelLabel')}</Label>
      <Input
        id="{uid}-transferName"
        value={form.name}
        oninput={(e) => (form.name = (e.target as HTMLInputElement).value)}
      />
    </div>
  {/if}

  <!-- From + To -->
  <div class="flex items-end gap-2">
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{uid}-transferFromLabel">{$_('page.plan.transferFromLabel')}</Label>
      <SelectField
        id="{uid}-transferFromLabel"
        value={form.from_asset_id}
        items={fromAssetItems}
        placeholder={$_('page.plan.pickAsset')}
        onValueChange={(v) => {
          if (!v) return
          form.from_asset_id = v
          if (!plan.investments.some((i) => i.id === v)) form.deduct_tax = false
        }}
      />
    </div>
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{uid}-transferToLabel">{$_('page.plan.transferToLabel')}</Label>
      <SelectField
        id="{uid}-transferToLabel"
        value={form.to_asset_id}
        items={toAssetItems}
        placeholder={$_('page.plan.pickAsset')}
        onValueChange={(v) => {
          if (v) form.to_asset_id = v
        }}
      />
    </div>
  </div>

  <!-- Amount. One-time (frame 1387): full width with the Max switch beside it;
       Max has no amount of its own, so the field is disabled and reads "Auto".
       Recurring (frame 1345): half width with Adjust for inflation beside it. -->
  <div class="flex flex-col gap-2">
    <!-- The amount is what leaves the source or what reaches the destination;
         the link switches between the two. Max sweeps the source either way. -->
    <div class="flex items-center gap-1 text-sm">
      <Label for="{uid}-transferAmount">
        {form.amount_basis === 'deposit'
          ? $_('page.plan.transferAmountToDeposit')
          : $_('page.plan.transferAmountToWithdraw')}
      </Label>
      {#if !form.transfer_all}
        <span class="text-muted-foreground">—</span>
        <Button
          variant="link"
          class="h-auto p-0 font-normal text-muted-foreground underline hover:text-foreground"
          onclick={() =>
            (form.amount_basis = form.amount_basis === 'deposit' ? 'withdraw' : 'deposit')}
        >
          {form.amount_basis === 'deposit'
            ? $_('page.plan.transferSetWithdrawInstead')
            : $_('page.plan.transferSetDepositInstead')}
        </Button>
      {/if}
    </div>
    <div class="flex items-center gap-2">
      <div class="flex-1">
        <SuffixedInput
          id="{uid}-transferAmount"
          value={form.transfer_all ? undefined : form.amount}
          placeholder={form.transfer_all ? $_('page.plan.transferAuto') : undefined}
          disabled={form.transfer_all}
          suffix={amountUnit}
          formatNumber={appStore.formatNumber}
          onValueChange={(v) => {
            if (!form.transfer_all) form.amount = v
          }}
        />
      </div>
      {#if form.schedule === 'one_time'}
        <label class="flex shrink-0 cursor-pointer items-center gap-2">
          <Switch
            checked={form.transfer_all}
            onCheckedChange={(v) => (form.transfer_all = v === true)}
          />
          <span class="text-sm font-medium">{$_('page.plan.transferMax')}</span>
        </label>
        <Tooltip.Provider delayDuration={150}>
          <Tooltip.Root bind:open={maxTooltipOpen} disableCloseOnTriggerClick>
            <Tooltip.Trigger
              type="button"
              aria-label={$_('page.plan.transferMaxDescription')}
              onclick={() => (maxTooltipOpen = !maxTooltipOpen)}
              class="text-muted-foreground hover:text-foreground shrink-0"
            >
              <CircleHelp class="size-4" />
            </Tooltip.Trigger>
            <Tooltip.Content>
              {$_('page.plan.transferMaxDescription')}
            </Tooltip.Content>
          </Tooltip.Root>
        </Tooltip.Provider>
      {:else}
        <div class="flex flex-1 items-center">
          <InflationAdjustToggle
            checked={form.inflation_adjusted}
            onCheckedChange={(v) => (form.inflation_adjusted = v)}
          />
        </div>
      {/if}
    </div>
  </div>

  <!-- One-time: on its own row under the amount (frames 1340 and 1344). Max
       moves whatever the source holds, so there is no amount to adjust and
       the switch is hidden. -->
  {#if form.schedule === 'one_time' && !form.transfer_all}
    <InflationAdjustToggle
      checked={form.inflation_adjusted}
      onCheckedChange={(v) => (form.inflation_adjusted = v)}
    />
  {/if}

  <!-- Deduct estimated tax (Figma section 1696:70173): the switch under the
       amount and its inflation switch, and the rate with its note once it is
       on. Only an investment has a gain to tax, so cash gets no switch. -->
  {#if sourceApy !== undefined}
    <label class="flex cursor-pointer items-center gap-2">
      <Switch checked={form.deduct_tax} onCheckedChange={(v) => (form.deduct_tax = v === true)} />
      <span class="text-sm font-medium">{$_('page.plan.deductTax')}</span>
    </label>
    {#if form.deduct_tax}
      <div class="flex items-end gap-2">
        <div class="flex flex-1 flex-col gap-2">
          <Label for="{uid}-taxRate">{$_('page.plan.taxRateOnGain')}</Label>
          <SuffixedInput
            id="{uid}-taxRate"
            value={form.tax_rate}
            suffix="%"
            formatNumber={appStore.formatNumber}
            aria-invalid={!taxRateValid || undefined}
            onValueChange={(v) => (form.tax_rate = v)}
          />
        </div>
        <p class="flex min-h-8 flex-1 items-center text-xs text-muted-foreground">
          {$_('page.plan.taxRateOnGainDescriptionApy', {
            values: { apy: appStore.formatNumber(sourceApy) },
          })}
        </p>
      </div>
    {/if}
  {/if}

  <!-- Type + (one-time) Date  /  (recurring) Frequency -->
  <div class="flex items-end gap-2">
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{uid}-scheduleLabel">{$_('page.plan.scheduleLabel')}</Label>
      <SelectField
        id="{uid}-scheduleLabel"
        value={form.schedule}
        items={scheduleItems}
        onValueChange={(v) => {
          if (v) {
            form.schedule = v
            // `transfer_all` (Max) only applies to one-time transfers.
            if (form.schedule !== 'one_time') form.transfer_all = false
          }
        }}
      />
    </div>
    {#if form.schedule === 'one_time'}
      <div class="flex flex-1 flex-col gap-2">
        <Label for="{uid}-transactionYear">{$_('page.plan.transactionDateLabel')}</Label>
        <div class="flex items-center gap-2">
          <SelectField
            id="{uid}-transactionYear"
            class="max-w-24"
            placeholder={$_('page.setup.aboutYou.selectYear')}
            aria-label={$_('page.setup.aboutYou.selectYear')}
            value={form.transaction_year !== undefined ? String(form.transaction_year) : ''}
            items={yearItems}
            onValueChange={(v) => {
              if (v) form.transaction_year = Number(v)
            }}
          />
          <SelectField
            placeholder={$_('page.setup.aboutYou.selectMonth')}
            aria-label={$_('page.setup.aboutYou.selectMonth')}
            value={form.transaction_month !== undefined
              ? monthToOption(form.transaction_month)
              : ''}
            items={months}
            onValueChange={(v) => {
              if (v) form.transaction_month = optionToMonth(v)
            }}
          />
        </div>
        {#if !dateWithinPlan(range, form.transaction_year, form.transaction_month)}
          <p class="text-xs text-destructive">
            {$_('validation.outside_plan', {
              values: {
                start: `${months[range.startMonth - 1].label} ${range.startYear}`,
                end: String(range.endYear),
              },
            })}
          </p>
        {/if}
      </div>
    {:else}
      <div class="flex flex-1 flex-col gap-2">
        <Label for="{uid}-transferFrequencyLabel">{$_('page.plan.transferFrequencyLabel')}</Label>
        <SelectField
          id="{uid}-transferFrequencyLabel"
          value={form.frequency}
          items={frequencyItems}
          onValueChange={(v) => {
            if (v) form.frequency = v
          }}
        />
      </div>
    {/if}
  </div>

  <!-- Start, End and Change over time sit in the form itself (frame
       1705:47715): a transfer's dialog has no Timeline section. -->
  {#if form.schedule === 'recurring'}
    {@render timeline()}
  {/if}

  <TransferBreakdown
    bind:open={breakdownOpen}
    {breakdown}
    transfer={draft}
    sourceName={endpointName(form.from_asset_id)}
    destinationName={endpointName(form.to_asset_id)}
    formatCurrency={appStore.formatCurrencyCode}
  />
</ItemEditDialogShell>
