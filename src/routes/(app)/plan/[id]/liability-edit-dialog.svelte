<script lang="ts">
  import type { Snippet } from 'svelte'
  import { _, locale } from 'svelte-i18n'

  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right'
  import FileText from '@lucide/svelte/icons/file-text'

  import DateAgeSelector from '$lib/components/date-age-selector.svelte'
  import FormSection from '$lib/components/form-section.svelte'
  import HelpTooltip from '$lib/components/help-tooltip.svelte'
  import LoanStartField from '$lib/components/loan-start-field.svelte'
  import SelectField from '$lib/components/select-field.svelte'
  import SuffixedInput from '$lib/components/suffixed-input.svelte'
  import { Input } from '$lib/components/ui/input'
  import { Label } from '$lib/components/ui/label'
  import { type LoanPairAnchor, rederiveLoanPair } from '$lib/loan-pair'
  import {
    isImportedPlanItem,
    loansRepaying,
    removePlanItem,
    saveEditedPlanItem,
  } from '$lib/plan-items'
  import { loanRepayment, planLoanLinks } from '$lib/plan-projection'
  import { planRangeOf, planYearOptions, timingWithinPlan } from '$lib/plan-range'
  import type {
    CashFlowStart,
    CompoundingFrequency,
    Frequency,
    InterestType,
    LiabilityPayOff,
    ProfileLiability,
    RemainingTermUnit,
    RepaysPrincipal,
  } from '$lib/schemas'
  import { timingComplete } from '$lib/schemas'
  import {
    getCompoundingFrequencyItems,
    getFrequencyItems,
    getInterestTypeItems,
    getLiabilityPayOffItems,
    getRemainingTermUnitItems,
    getRepaysPrincipalItems,
  } from '$lib/select-options'
  import { appStore } from '$lib/stores/app.svelte'
  import type { PortfolioStore } from '$lib/stores/portfolio.svelte'
  import {
    getMonthOptions,
    monthToOption,
    optionToMonth,
    storedLoanStart,
    yearItemsIncluding,
  } from '$lib/utils'

  import ItemEditDialogShell from './item-edit-dialog-shell.svelte'
  import LocalOverrideNotice from './local-override-notice.svelte'
  import RepaidLoanDeleteDialog from './repaid-loan-delete-dialog.svelte'
  import RepaysField from './repays-field.svelte'

  interface Props {
    open: boolean
    onOpenChange: (open: boolean) => void
    initial: ProfileLiability | undefined
    plan: PortfolioStore
    /** The "Missing funds" alert, when the projection stops at this item. */
    alert?: Snippet
  }

  const uid = $props.id()

  let { open = $bindable(), onOpenChange, initial, plan, alert }: Props = $props()

  const range = $derived(planRangeOf(plan, appStore.profile.birthDate))
  let months = $derived(getMonthOptions($locale ?? undefined))
  let currencyLabel = $derived(appStore.profile.currencyOrDefault)

  interface FormState {
    id: string
    name: string
    outstanding_balance: number | undefined
    installment_frequency: Frequency
    annual_rate: number | undefined
    installment_amount: number | undefined
    remaining_term: number | undefined
    remaining_term_unit: RemainingTermUnit
    start: CashFlowStart
    start_year: number | undefined
    start_month: number | undefined
    start_age: number | undefined
    pay_off: LiabilityPayOff
    pay_off_year: number | undefined
    pay_off_month: number | undefined
    // Debt the user already carries only: the month it was taken out.
    taken_out_year: number | undefined
    taken_out_month: number | undefined
    interest_type: InterestType
    compounding_frequency: CompoundingFrequency | undefined
    // A loan the plan takes on only: the loans it pays off when it starts.
    repays_ids: string[]
    repays_principal: RepaysPrincipal
  }

  function blankForm(): FormState {
    const counter = plan.liabilities.length + 1
    return {
      id: crypto.randomUUID(),
      name: $_('page.setup.liabilities.defaultName', { values: { index: counter } }),
      outstanding_balance: undefined,
      installment_frequency: 'monthly',
      annual_rate: undefined,
      installment_amount: undefined,
      remaining_term: undefined,
      remaining_term_unit: 'years',
      // New liabilities start "Now" per the Figma; an absent start on stored
      // data keeps meaning "from the plan's first year".
      start: 'now',
      start_year: undefined,
      start_month: undefined,
      start_age: undefined,
      pay_off: 'at_term',
      pay_off_year: undefined,
      pay_off_month: undefined,
      taken_out_year: undefined,
      taken_out_month: undefined,
      interest_type: 'simple',
      compounding_frequency: undefined,
      repays_ids: [],
      repays_principal: 'what_is_owed',
    }
  }

  function seedForm(src: ProfileLiability | undefined): FormState {
    const f = blankForm()
    if (!src) return f
    f.id = src.id
    f.name = src.name
    f.outstanding_balance = src.outstanding_balance > 0 ? src.outstanding_balance : undefined
    f.installment_frequency = src.installment_frequency
    f.annual_rate = src.annual_rate > 0 ? src.annual_rate : undefined
    f.installment_amount = src.installment_amount > 0 ? src.installment_amount : undefined
    f.remaining_term = src.remaining_term > 0 ? src.remaining_term : undefined
    f.remaining_term_unit = src.remaining_term_unit ?? 'years'
    f.start = src.start ?? 'immediately'
    f.start_year = src.start_year
    f.start_month = src.start_month
    f.start_age = src.start_age
    f.pay_off = src.pay_off ?? 'at_term'
    f.pay_off_year = src.pay_off_year
    f.pay_off_month = src.pay_off_month
    f.taken_out_year = src.taken_out_year
    f.taken_out_month = src.taken_out_month
    // Legacy rows omit interest_type (the engine then compounds at the
    // installment frequency); a stored compounding frequency means they were
    // compound, otherwise simple is the exact equivalent.
    f.interest_type = src.interest_type ?? (src.compounding_frequency ? 'compound' : 'simple')
    f.compounding_frequency = src.compounding_frequency
    f.repays_ids = src.repays_ids ?? []
    f.repays_principal = src.repays_principal ?? 'what_is_owed'
    return f
  }

  function projectLiability(f: FormState): ProfileLiability {
    return {
      id: f.id,
      name: f.name,
      outstanding_balance: f.outstanding_balance ?? 0,
      installment_frequency: f.installment_frequency,
      annual_rate: f.annual_rate ?? 0,
      installment_amount: f.installment_amount ?? 0,
      remaining_term: f.remaining_term ?? 0,
      remaining_term_unit: f.remaining_term_unit,
      // 'immediately' is the engine default, so it collapses to undefined.
      ...(f.start !== 'immediately'
        ? {
            start: f.start,
            start_year: f.start === 'at_specific_date' ? f.start_year : undefined,
            start_month: f.start === 'at_specific_date' ? f.start_month : undefined,
            start_age: f.start === 'when_age_is' ? f.start_age : undefined,
          }
        : {}),
      // 'at_term' is the engine default, so it collapses to undefined.
      ...(f.pay_off === 'at_specific_date'
        ? { pay_off: f.pay_off, pay_off_year: f.pay_off_year, pay_off_month: f.pay_off_month }
        : {}),
      // A loan the plan takes on runs from its start; only debt the user
      // already carries says when it was taken out.
      ...(imported ? storedLoanStart(f) : {}),
      interest_type: f.interest_type,
      compounding_frequency: f.interest_type === 'compound' ? f.compounding_frequency : undefined,
      // While the principal follows what is owed, the side of Installment ⇄
      // Term the user last edited is the one the loan keeps.
      ...(!imported && f.repays_ids.length > 0
        ? {
            repays_ids: f.repays_ids,
            repays_principal:
              f.repays_principal === 'specific_amount' ? f.repays_principal : undefined,
            repays_keeps:
              f.repays_principal === 'specific_amount'
                ? undefined
                : derivedFrom === 'amount'
                  ? ('installment' as const)
                  : ('term' as const),
          }
        : { repays_ids: undefined, repays_principal: undefined, repays_keeps: undefined }),
    }
  }

  let form = $state<FormState>(blankForm())
  let wasOpen = false
  $effect(() => {
    if (open && !wasOpen) {
      form = seedForm(initial)
      derivedFrom = initial?.repays_keeps === 'installment' ? 'amount' : 'term'
    }
    wasOpen = open
  })

  const isNew = $derived(initial === undefined)
  const imported = $derived(isImportedPlanItem(plan, 'liabilities', initial?.id))

  const listKey = 'liabilities'

  let frequencyItems = $derived(getFrequencyItems($_))
  let interestTypeItems = $derived(getInterestTypeItems($_))
  let compoundingFrequencyItems = $derived(getCompoundingFrequencyItems($_))
  let payOffItems = $derived(getLiabilityPayOffItems($_))
  let remainingTermUnitItems = $derived(getRemainingTermUnitItems($_))
  let yearItems = $derived(yearItemsIncluding(planYearOptions(range), form.pay_off_year))

  // Installment amount ⇄ Term: the field the user last edited is the
  // anchor; rederiveLoanPair derives the other from the principal, rate and
  // frequency whenever any of them changes.
  let derivedFrom = $state<LoanPairAnchor>('term')

  function rederiveFromAnchor(): void {
    rederiveLoanPair(form, derivedFrom)
  }

  function onInstallmentAmountChange(v: number | undefined): void {
    form.installment_amount = v
    derivedFrom = 'amount'
    rederiveFromAnchor()
  }

  function onTermChange(v: number | undefined): void {
    form.remaining_term = v
    derivedFrom = 'term'
    rederiveFromAnchor()
  }

  function onLoanInputChange(): void {
    rederiveFromAnchor()
  }

  // The loans this one may repay: every other loan of the plan, a financed
  // asset standing for the loan behind it. One that another loan already
  // repays, or that repays this one, cannot be picked.
  let repaysItems = $derived.by(() => {
    const taken = (id: string) =>
      plan.liabilities.some((l) => l.id !== form.id && l.repays_ids?.includes(id))
    const repaysThis = (id: string, seen: string[] = []): boolean => {
      if (seen.includes(id)) return false
      const ids = plan.liabilities.find((l) => l.id === id)?.repays_ids ?? []
      return ids.includes(form.id) || ids.some((next) => repaysThis(next, [...seen, id]))
    }
    return [
      ...plan.liabilities
        .filter((l) => l.id !== form.id)
        .map((l) => ({ value: l.id, label: l.name, disabled: taken(l.id) || repaysThis(l.id) })),
      ...plan.tangible_assets
        .filter((a) => a.status === 'financed')
        .map((a) => ({ value: a.id, label: a.name, disabled: taken(a.id) })),
    ]
  })
  let repaysPrincipalItems = $derived(getRepaysPrincipalItems($_))
  const repays = $derived(!imported && form.repays_ids.length > 0)
  const follows = $derived(repays && form.repays_principal === 'what_is_owed')
  // What the loans it repays owe in the month it starts, as the projection
  // will work it out once this is saved.
  const repayment = $derived(
    repays
      ? loanRepayment(projectLiability(form), plan.toJSON(), appStore.profile.toJSON())
      : undefined,
  )
  const monthLabel = (at: { year: number; month: number }) =>
    `${months[at.month - 1].label} ${at.year}`
  $effect(() => {
    if (!follows || repayment === undefined) return
    if ((form.outstanding_balance ?? 0) === repayment.principal) return
    form.outstanding_balance = repayment.principal > 0 ? repayment.principal : undefined
    rederiveFromAnchor()
  })

  // The loan that repays this one, and so sets its pay-off.
  const repaidBy = $derived(
    initial === undefined
      ? undefined
      : planLoanLinks(plan.toJSON(), appStore.profile.toJSON()).repaidBy.get(initial.id),
  )

  const canSave = $derived(
    // A principal that follows may read nothing owed yet, while the dates are set up.
    (follows || (form.outstanding_balance ?? 0) > 0) &&
      timingComplete(form.start, form.start_year, form.start_month, form.start_age) &&
      timingWithinPlan(range, 'start', form.start, form.start_year, form.start_age) &&
      (form.pay_off !== 'at_specific_date' ||
        (form.pay_off_year !== undefined &&
          form.pay_off_month !== undefined &&
          // The pay-off is an end: after the plan it just amortizes to the last year.
          timingWithinPlan(range, 'end', 'at_specific_date', form.pay_off_year, undefined))) &&
      // Compound interest must state its cadence.
      (form.interest_type !== 'compound' || form.compounding_frequency !== undefined),
  )

  function close(): void {
    onOpenChange(false)
  }

  function save(): void {
    saveEditedPlanItem(listKey, projectLiability(form), initial, plan)
    close()
  }

  // Deleting a loan another loan repays asks what becomes of that loan.
  let repaying = $derived(loansRepaying(plan, form.id))
  let deleteChoiceOpen = $state(false)

  function remove(): void {
    if (repaying.length > 0) {
      deleteChoiceOpen = true
      return
    }
    if (!window.confirm($_('page.plan.deleteLiabilityConfirm'))) return
    removePlanItem(listKey, form.id, plan)
    close()
  }

  function removeRepaid(then: 'remove' | 'keep'): void {
    removePlanItem(listKey, form.id, plan, { then, profile: appStore.profile.toJSON() })
    deleteChoiceOpen = false
    close()
  }
</script>

{#snippet advancedRows()}
  <!-- Pay-off -->
  {#if repaidBy}
    <!-- No Figma frame: the loan that repays this one sets its pay-off. -->
    <div class="flex flex-col gap-2">
      <Label>{$_('page.plan.payOff')}</Label>
      <p class="flex min-h-8 items-center text-sm">
        {$_('page.plan.repaidBy', {
          values: { month: monthLabel(repaidBy), name: repaidBy.name },
        })}
      </p>
    </div>
  {:else}
    <div class="flex items-end gap-2">
      <div class="flex flex-1 flex-col gap-2">
        <Label for="{uid}-payOff">{$_('page.plan.payOff')}</Label>
        <SelectField
          id="{uid}-payOff"
          value={form.pay_off}
          items={payOffItems}
          onValueChange={(v) => {
            if (v) form.pay_off = v
          }}
        />
      </div>
      {#if form.pay_off === 'at_specific_date'}
        <div class="flex flex-1 items-center gap-2">
          <SelectField
            class="max-w-24"
            placeholder={$_('page.setup.aboutYou.selectYear')}
            aria-label={$_('page.setup.aboutYou.selectYear')}
            value={form.pay_off_year !== undefined ? String(form.pay_off_year) : ''}
            items={yearItems}
            onValueChange={(v) => {
              if (v) form.pay_off_year = Number(v)
            }}
          />
          <SelectField
            placeholder={$_('page.setup.aboutYou.selectMonth')}
            aria-label={$_('page.setup.aboutYou.selectMonth')}
            value={form.pay_off_month !== undefined ? monthToOption(form.pay_off_month) : ''}
            items={months}
            onValueChange={(v) => {
              if (v) form.pay_off_month = optionToMonth(v)
            }}
          />
          <HelpTooltip text={$_('page.plan.payOffDescription')} />
        </div>
        {#if !timingWithinPlan(range, 'end', 'at_specific_date', form.pay_off_year, undefined)}
          <p class="text-xs text-destructive">
            {$_('validation.end_before_plan', { values: { start: String(range.startYear) } })}
          </p>
        {/if}
      {:else}
        <p class="flex min-h-8 flex-1 items-center text-xs text-muted-foreground">
          {$_('page.plan.payOffDescription')}
        </p>
      {/if}
    </div>
  {/if}

  <!-- Interest type | Compounding frequency -->
  <div class="flex items-end gap-2">
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{uid}-interestType">{$_('page.plan.interestType')}</Label>
      <SelectField
        id="{uid}-interestType"
        value={form.interest_type}
        items={interestTypeItems}
        onValueChange={(v) => {
          if (v) {
            form.interest_type = v
            onLoanInputChange()
          }
        }}
      />
    </div>
    {#if form.interest_type === 'compound'}
      <div class="flex flex-1 flex-col gap-2">
        <Label for="{uid}-compoundingFrequency">{$_('page.plan.compoundingFrequency')}</Label>
        <SelectField
          id="{uid}-compoundingFrequency"
          value={form.compounding_frequency}
          items={compoundingFrequencyItems}
          placeholder={$_('page.plan.compoundingDefault')}
          onValueChange={(v) => {
            if (v) {
              form.compounding_frequency = v
              onLoanInputChange()
            }
          }}
        />
      </div>
    {:else}
      <div class="flex-1"></div>
    {/if}
    <HelpTooltip text={$_('page.plan.interestDescription')} class="mb-2" />
  </div>
{/snippet}

<ItemEditDialogShell
  bind:open
  {onOpenChange}
  name={form.name}
  {isNew}
  newTitle={$_('page.setup.liabilities.addLiability')}
  footerClass="bg-muted"
  saveDisabled={!canSave}
  onSave={save}
  onDelete={remove}
  {alert}
>
  {#if imported}
    <!-- Figma 1366/1383: existing debt has no start and no principal, only
         what is owed at the projection's start. -->
    <LocalOverrideNotice />

    <div class="flex flex-col gap-2">
      <Label for="{uid}-outstandingBalance">
        {$_('page.setup.liabilities.outstandingBalance')}
      </Label>
      <SuffixedInput
        id="{uid}-outstandingBalance"
        value={form.outstanding_balance}
        suffix={currencyLabel}
        formatNumber={appStore.formatNumber}
        onValueChange={(v) => {
          form.outstanding_balance = v
          onLoanInputChange()
        }}
      />
      <p class="text-xs text-muted-foreground">{$_('page.plan.atProjectionStart')}</p>
    </div>
  {:else}
    <!-- Label -->
    <div class="flex flex-col gap-2">
      <Label for="{uid}-liabilityLabel">{$_('page.plan.liabilityLabel')}</Label>
      <Input
        id="{uid}-liabilityLabel"
        value={form.name}
        oninput={(e) => (form.name = (e.target as HTMLInputElement).value)}
      />
    </div>

    {#if repaysItems.length > 0}
      <RepaysField id="{uid}-repays" bind:value={form.repays_ids} items={repaysItems} />
    {/if}

    <!-- Principal -->
    {#if repays}
      <!-- No Figma frame: what is owed on the loans it repays, or a typed
           amount: less leaves cash to pay the rest, more is left in cash. -->
      <div class="flex flex-col gap-2">
        <div class="flex items-end gap-2">
          <div class="flex flex-1 flex-col gap-2">
            <Label for="{uid}-principalKind">{$_('page.plan.principal')}</Label>
            <SelectField
              id="{uid}-principalKind"
              value={form.repays_principal}
              items={repaysPrincipalItems}
              onValueChange={(v) => {
                if (v) form.repays_principal = v
              }}
            />
          </div>
          <div class="flex flex-1 flex-col gap-2">
            <SuffixedInput
              id="{uid}-principal"
              aria-label={$_('page.plan.principal')}
              value={form.outstanding_balance}
              suffix={currencyLabel}
              disabled={follows}
              formatNumber={appStore.formatNumber}
              onValueChange={(v) => {
                form.outstanding_balance = v
                onLoanInputChange()
              }}
            />
          </div>
        </div>
        {#if repayment}
          {@const names = repaysItems
            .filter((item) => form.repays_ids.includes(item.value))
            .map((item) => item.label)
            .join(', ')}
          <p class={['text-xs', repayment.owed > 0 ? 'text-muted-foreground' : 'text-destructive']}>
            {repayment.owed > 0
              ? $_('page.plan.repaysOwed', {
                  values: {
                    amount: appStore.formatCurrencyCode(repayment.owed),
                    names,
                    month: monthLabel(repayment),
                  },
                })
              : $_('page.plan.repaysNothingOwed', {
                  values: { names, month: monthLabel(repayment) },
                })}
          </p>
        {/if}
      </div>
    {:else}
      <div class="flex items-end gap-2">
        <div class="flex flex-1 flex-col gap-2">
          <Label for="{uid}-principal">{$_('page.plan.principal')}</Label>
          <SuffixedInput
            id="{uid}-principal"
            value={form.outstanding_balance}
            suffix={currencyLabel}
            formatNumber={appStore.formatNumber}
            onValueChange={(v) => {
              form.outstanding_balance = v
              onLoanInputChange()
            }}
          />
        </div>
        <p class="flex min-h-8 flex-1 items-center text-xs text-muted-foreground">
          {$_('page.plan.principalDescription')}
        </p>
      </div>
    {/if}
    <!-- Start -->
    <DateAgeSelector
      mode="start"
      value={form.start}
      year={form.start_year}
      month={form.start_month}
      age={form.start_age}
      {range}
      {months}
      birthDateSet={appStore.profile.birth_date !== undefined}
      description={$_('page.plan.liabilityStartDescription')}
      formatNumber={appStore.formatNumber}
      onValueChange={(v) => (form.start = v)}
      onYearChange={(v) => (form.start_year = v)}
      onMonthChange={(v) => (form.start_month = v)}
      onAgeChange={(v) => (form.start_age = v)}
    />
  {/if}

  <!-- Installment frequency | Annual percentage rate -->
  <div class="flex items-end gap-2">
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{uid}-installmentFrequency"
        >{$_('page.setup.liabilities.installmentFrequency')}</Label
      >
      <SelectField
        id="{uid}-installmentFrequency"
        value={form.installment_frequency}
        items={frequencyItems}
        onValueChange={(v) => {
          if (v) {
            form.installment_frequency = v
            onLoanInputChange()
          }
        }}
      />
    </div>
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{uid}-annualRate">{$_('page.setup.liabilities.annualRate')}</Label>
      <SuffixedInput
        id="{uid}-annualRate"
        value={form.annual_rate}
        suffix="%"
        formatNumber={appStore.formatNumber}
        onValueChange={(v) => {
          form.annual_rate = v
          onLoanInputChange()
        }}
      />
    </div>
  </div>

  <!-- Installment amount ⇄ Term -->
  <div class="flex items-end gap-2">
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{uid}-installmentAmount">{$_('page.setup.liabilities.installmentAmount')}</Label>
      <SuffixedInput
        id="{uid}-installmentAmount"
        value={form.installment_amount}
        suffix={currencyLabel}
        formatNumber={appStore.formatNumber}
        onValueChange={onInstallmentAmountChange}
      />
    </div>
    <span class="flex h-8 shrink-0 items-center text-muted-foreground" aria-hidden="true">
      <ArrowLeftRight class="size-4" />
    </span>
    <div class="flex flex-1 flex-col gap-2">
      <Label for="{uid}-term">
        {imported ? $_('page.setup.liabilities.remainingTerm') : $_('page.plan.term')}
      </Label>
      <!-- Figma 1382/1383: the number and its unit share the half equally. -->
      <div class="grid grid-cols-2 gap-2">
        <SuffixedInput
          id="{uid}-term"
          value={form.remaining_term}
          formatNumber={appStore.formatNumber}
          onValueChange={onTermChange}
        />
        <SelectField
          id="{uid}-termUnit"
          value={form.remaining_term_unit}
          items={remainingTermUnitItems}
          onValueChange={(v) => {
            if (v) form.remaining_term_unit = v
            rederiveFromAnchor()
          }}
        />
      </div>
    </div>
  </div>

  {#if imported && form.installment_frequency === 'yearly'}
    <LoanStartField
      idPrefix={uid}
      year={form.taken_out_year}
      month={form.taken_out_month}
      onYearChange={(v) => (form.taken_out_year = v)}
      onMonthChange={(v) => (form.taken_out_month = v)}
    />
  {/if}

  <FormSection
    icon={FileText}
    title={$_('page.plan.payOffAndInterest')}
    open={form.pay_off !== 'at_term' || form.interest_type !== 'simple' || repaidBy !== undefined}
  >
    {@render advancedRows()}
  </FormSection>
</ItemEditDialogShell>

<RepaidLoanDeleteDialog
  bind:open={deleteChoiceOpen}
  name={form.name}
  {repaying}
  onRemove={() => removeRepaid('remove')}
  onKeep={() => removeRepaid('keep')}
/>
