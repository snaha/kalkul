<script lang="ts">
  import type { Snippet } from 'svelte'
  import { _, locale } from 'svelte-i18n'

  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right'
  import FileText from '@lucide/svelte/icons/file-text'

  import DateAgeSelector from '$lib/components/date-age-selector.svelte'
  import FormSection from '$lib/components/form-section.svelte'
  import HelpTooltip from '$lib/components/help-tooltip.svelte'
  import InterestInstallment from '$lib/components/interest-installment.svelte'
  import LoanStartField from '$lib/components/loan-start-field.svelte'
  import MultiSelectField from '$lib/components/multi-select-field.svelte'
  import RepaymentTypeField from '$lib/components/repayment-type-field.svelte'
  import SecuredByField from '$lib/components/secured-by-field.svelte'
  import SelectField from '$lib/components/select-field.svelte'
  import SuffixedInput from '$lib/components/suffixed-input.svelte'
  import { Input } from '$lib/components/ui/input'
  import { Label } from '$lib/components/ui/label'
  import {
    liabilityTimingValid,
    payOffBeforeStart,
    payOffWithinPlan,
    storedLiabilityStart,
  } from '$lib/liability-form'
  import {
    type LoanPairAnchor,
    hasInstallment,
    rederiveLoanPair,
    setRepaymentType,
    storedRepayment,
  } from '$lib/loan-pair'
  import { nowStart } from '$lib/now-start'
  import {
    isImportedPlanItem,
    loanRepaying,
    removePlanItem,
    saveEditedPlanItem,
  } from '$lib/plan-items'
  import { loanRepayment, planLoanLinks } from '$lib/plan-projection'
  import { planRangeOf, planYearOptions } from '$lib/plan-range'
  import {
    type CashFlowStart,
    type Frequency,
    type LiabilityPayOff,
    type ProfileLiability,
    type RemainingTermUnit,
    type RepaymentType,
    type RepaysPrincipal,
    hasRepaymentTerms,
  } from '$lib/schemas'
  import {
    getFrequencyItems,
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
    repayment_type: RepaymentType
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
    // A loan the plan takes on only: the loans it pays off when it starts.
    repays_ids: string[]
    // Undefined on a loan that repays others: what secures those.
    secured_by: string[] | undefined
    repays_principal: RepaysPrincipal
  }

  function blankForm(): FormState {
    const counter = plan.liabilities.length + 1
    const now = nowStart(new Date())
    return {
      id: crypto.randomUUID(),
      name: $_('page.setup.liabilities.defaultName', { values: { index: counter } }),
      outstanding_balance: undefined,
      installment_frequency: 'monthly',
      annual_rate: undefined,
      repayment_type: 'amortizing',
      installment_amount: undefined,
      remaining_term: undefined,
      remaining_term_unit: 'years',
      // New liabilities start "Now" per the Figma: the current month, which
      // the start selector shows as "Now".
      start: now.start,
      start_year: now.year,
      start_month: now.month,
      start_age: undefined,
      pay_off: 'at_term',
      pay_off_year: undefined,
      pay_off_month: undefined,
      taken_out_year: undefined,
      taken_out_month: undefined,
      repays_ids: [],
      secured_by: undefined,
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
    f.repayment_type = src.repayment_type ?? 'amortizing'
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
    f.repays_ids = src.repays_ids ?? []
    f.secured_by = src.secured_by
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
      ...storedRepayment(f),
      remaining_term: f.remaining_term ?? 0,
      remaining_term_unit: f.remaining_term_unit,
      ...storedLiabilityStart(f, imported),
      // 'at_term' is the engine default, so it collapses to undefined.
      ...(f.pay_off === 'at_specific_date'
        ? { pay_off: f.pay_off, pay_off_year: f.pay_off_year, pay_off_month: f.pay_off_month }
        : {}),
      // A loan the plan takes on runs from its start; only debt the user
      // already carries says when it was taken out.
      ...(imported ? storedLoanStart(f) : {}),
      secured_by:
        f.repays_ids.length === 0 && f.secured_by?.length === 0 ? undefined : f.secured_by,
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

  // A pay-off dated before the plan's first month or before the loan's own
  // start month is said so under the field, and cannot be saved.
  const payOffBeforePlan = $derived(!payOffWithinPlan(range, form))
  const payOffBeforeLoanStart = $derived(payOffBeforeStart(range, form, imported))

  // The loans this one may repay: every other loan of the plan, a financed
  // asset standing for the loan behind it. One that another loan already
  // repays, or that repays this one, cannot be picked.
  let repaysItems = $derived.by(() => {
    const taken = (id: string) => {
      const by = loanRepaying(plan, id)
      return by !== undefined && by.id !== form.id
    }
    const repaysThis = (id: string, seen: string[] = []): boolean =>
      !seen.includes(id) &&
      (plan.liabilities.find((l) => l.id === id)?.repays_ids ?? []).some(
        (next) => next === form.id || repaysThis(next, [...seen, id]),
      )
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
      hasRepaymentTerms(form) &&
      liabilityTimingValid(range, form, imported),
  )

  function close(): void {
    onOpenChange(false)
  }

  function save(): void {
    saveEditedPlanItem(listKey, projectLiability(form), initial, plan)
    close()
  }

  // Deleting a loan another loan repays asks what becomes of that loan.
  let repaying = $derived(loanRepaying(plan, form.id))
  let deleteChoiceOpen = $state(false)

  function remove(): void {
    if (repaying) {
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

{#snippet payOffRow()}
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
        {#if payOffBeforePlan}
          <p class="text-xs text-destructive">
            {$_('validation.end_before_plan', {
              values: { start: `${months[range.startMonth - 1].label} ${range.startYear}` },
            })}
          </p>
        {:else if payOffBeforeLoanStart}
          <p class="text-xs text-destructive">{$_('validation.pay_off_before_start')}</p>
        {/if}
      {:else}
        <p class="flex min-h-8 flex-1 items-center text-xs text-muted-foreground">
          {$_('page.plan.payOffDescription')}
        </p>
      {/if}
    </div>
  {/if}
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
      <!-- No Figma frame: the loans this one pays off in the month it starts. -->
      <MultiSelectField
        id="{uid}-repays"
        label={$_('page.plan.repays')}
        placeholder={$_('page.plan.repaysNone')}
        description={$_('page.plan.repaysDescription')}
        items={repaysItems}
        value={form.repays_ids}
        onValueChange={(v) => {
          // What secures it starts over when it begins or stops repaying loans.
          if (v.length === 0 || form.repays_ids.length === 0) form.secured_by = undefined
          form.repays_ids = v
        }}
      />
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
  <RepaymentTypeField
    id="{uid}-repaymentType"
    value={form.repayment_type}
    hasTerm={(form.remaining_term ?? 0) > 0}
    onValueChange={(v) => {
      derivedFrom = 'term'
      setRepaymentType(form, v)
    }}
  />
  <div class="flex items-end gap-2">
    {#if form.repayment_type !== 'accruing'}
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
    {/if}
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
    {#if hasInstallment(form)}
      <div class="flex flex-1 flex-col gap-2">
        <Label for="{uid}-installmentAmount">{$_('page.setup.liabilities.installmentAmount')}</Label
        >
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
    {:else if form.repayment_type === 'interest_only'}
      <InterestInstallment loan={form} formatCurrency={appStore.formatCurrency} />
    {/if}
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
      onClear={() => {
        form.taken_out_year = undefined
        form.taken_out_month = undefined
      }}
    />
  {/if}

  {#if plan.tangible_assets.length > 0}
    <SecuredByField
      id="{uid}-securedBy"
      value={form.secured_by ?? repayment?.secured_by ?? []}
      assets={plan.tangible_assets}
      repaymentType={form.repayment_type}
      onValueChange={(v) => (form.secured_by = v)}
    />
  {/if}

  <FormSection
    icon={FileText}
    title={$_('page.plan.payOff')}
    open={form.pay_off !== 'at_term' || repaidBy !== undefined}
  >
    {@render payOffRow()}
  </FormSection>
</ItemEditDialogShell>

<RepaidLoanDeleteDialog
  bind:open={deleteChoiceOpen}
  name={form.name}
  {repaying}
  onRemove={() => removeRepaid('remove')}
  onKeep={() => removeRepaid('keep')}
/>
