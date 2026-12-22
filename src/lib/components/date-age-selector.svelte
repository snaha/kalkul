<script lang="ts" generics="T extends string">
  import { _ } from 'svelte-i18n'

  import SelectField, { type SelectFieldItem } from '$lib/components/select-field.svelte'
  import SuffixedInput from '$lib/components/suffixed-input.svelte'
  import { Label } from '$lib/components/ui/label'
  import { isNowStart, nowStart } from '$lib/now-start'
  import { type PlanRange, planYearOptions, timingWithinPlan } from '$lib/plan-range'
  import { type CashFlowEnd, type CashFlowStart, ageRangeEmpty } from '$lib/schemas'
  import { monthToOption, optionToMonth, yearItemsIncluding } from '$lib/utils'

  interface Props {
    mode: 'start' | 'end'
    // The timing enum of the caller's field (CashFlowStart for mode 'start',
    // CashFlowEnd for mode 'end') — onValueChange fires with that type so
    // call sites need no casts.
    value: T
    year: number | undefined
    month: number | undefined
    age: number | undefined
    months: { value: string; label: string }[]
    /**
     * Whether the profile has a birth date. Age-based timing ('when_age_is')
     * can't resolve to a year without one, so the option is disabled when this
     * is false to avoid a transfer/cash-flow silently starting at plan year 1.
     */
    birthDateSet?: boolean
    /** Overrides the field label ("Start"/"End"), e.g. "Exit" on investments. */
    label?: string
    /** Overrides the 'never' option label, e.g. "Hold — no planned exit". */
    neverLabel?: string
    /**
     * Overrides the option-aware description. When omitted, the description
     * derives from the selected option using shared i18n keys (matches the
     * Figma spec at node 233:6637).
     */
    description?: string
    /**
     * Disables month options before this month. Passed to an end selector
     * when the start is a specific date in the same year, so a range that
     * ends before it starts can't be picked.
     */
    minMonth?: number
    /**
     * The start age, passed to an end selector when the start is an age. An
     * end at that age or an earlier one has no month to run, so it shows an
     * error (`ageRangeEmpty`).
     */
    afterAge?: number
    /**
     * The plan's years, offered in the year list. A start after them or an
     * end before them shows an error.
     */
    range: PlanRange
    onValueChange: (v: T) => void
    onYearChange: (v: number | undefined) => void
    onMonthChange: (v: number | undefined) => void
    onAgeChange: (v: number | undefined) => void
    formatNumber: (n: number) => string
  }

  const uid = $props.id()

  let {
    mode,
    value,
    year,
    month,
    age,
    months,
    birthDateSet = true,
    label: labelOverride,
    neverLabel,
    description,
    minMonth,
    afterAge,
    range,
    onValueChange,
    onYearChange,
    onMonthChange,
    onAgeChange,
    formatNumber,
  }: Props = $props()

  let label = $derived(
    labelOverride ??
      (mode === 'start' ? $_('page.setup.common.start') : $_('page.setup.common.end')),
  )

  // "Now" is not stored: picking it stores the current month as a date, and a
  // start dated in the current month shows as "Now" until another option is
  // picked.
  let pickedNow = $state<boolean | undefined>(undefined)
  let shown = $derived<T | 'now'>(
    mode === 'start' && (pickedNow ?? isNowStart(value, year, month, new Date())) ? 'now' : value,
  )

  function pick(v: T | 'now') {
    if (v !== 'now') {
      pickedNow = false
      onValueChange(v)
      return
    }
    pickedNow = true
    const now = nowStart(new Date())
    // 'at_specific_date' is a CashFlowStart member, the type of a start's T.
    onValueChange(now.start as T)
    onYearChange(now.year)
    onMonthChange(now.month)
  }

  // Option-aware description: shown next to the dropdown when the selected
  // option doesn't have its own input (i.e. not 'at_specific_date' or
  // 'when_age_is'). Callers can override via the `description` prop.
  let computedDescription = $derived.by(() => {
    if (shown === 'immediately') return $_('page.setup.common.immediatelyDescription')
    if (shown === 'now') return $_('page.setup.common.nowDescription')
    if (shown === 'never') return $_('page.setup.common.neverDescription')
    return ''
  })
  let effectiveDescription = $derived(description ?? computedDescription)

  let yearString = $derived(year !== undefined ? String(year) : '')
  let monthString = $derived(month !== undefined ? monthToOption(month) : '')

  // Age-based timing needs a birth date to resolve to a year; disable it when
  // none is set so the flow can't silently start at the plan's first year.
  let whenAgeIsItem = $derived({
    value: 'when_age_is',
    label: $_('page.setup.common.whenAgeIs'),
    disabled: !birthDateSet,
  })
  // The literals below are the CashFlowStart/CashFlowEnd members for the
  // respective mode; TypeScript can't correlate `mode` with `T`, so this one
  // cast stands in for the per-call-site casts it removes.
  let modeItems = $derived(
    (mode === 'start'
      ? [
          { value: 'immediately', label: $_('page.setup.common.immediately') },
          { value: 'now', label: $_('page.setup.common.now') },
          { value: 'at_specific_date', label: $_('page.setup.common.atSpecificDate') },
          whenAgeIsItem,
        ]
      : [
          { value: 'never', label: neverLabel ?? $_('page.setup.common.never') },
          { value: 'at_specific_date', label: $_('page.setup.common.atSpecificDate') },
          whenAgeIsItem,
        ]) as SelectFieldItem<T | 'now'>[],
  )
  // `value` is a CashFlowStart/CashFlowEnd member for the mode (see modeItems).
  let outsidePlan = $derived(
    !timingWithinPlan(range, mode, value as CashFlowStart | CashFlowEnd, year, age, month),
  )
  let emptyAgeRange = $derived(mode === 'end' && ageRangeEmpty('when_age_is', afterAge, value, age))
  // The plan's years plus the stored one.
  let yearItems = $derived(yearItemsIncluding(planYearOptions(range), year))
  let monthItems = $derived(
    minMonth === undefined
      ? months
      : months.map((m) => ({ ...m, disabled: optionToMonth(m.value) < minMonth })),
  )
</script>

<div class="flex items-end gap-2">
  <div class="flex flex-1 flex-col gap-2">
    <Label for="{uid}-mode">{label}</Label>
    <SelectField
      id="{uid}-mode"
      value={shown}
      items={modeItems}
      onValueChange={(v) => {
        if (v) pick(v)
      }}
    />
  </div>
  {#if shown === 'at_specific_date'}
    <div class="flex flex-1 items-center gap-2">
      <SelectField
        class="max-w-24"
        placeholder={$_('page.setup.aboutYou.selectYear')}
        aria-label={$_('page.setup.aboutYou.selectYear')}
        value={yearString}
        items={yearItems}
        onValueChange={(v) => {
          if (v) onYearChange(Number(v))
        }}
      />
      <SelectField
        placeholder={$_('page.setup.aboutYou.selectMonth')}
        aria-label={$_('page.setup.aboutYou.selectMonth')}
        value={monthString}
        items={monthItems}
        onValueChange={(v) => {
          if (v) onMonthChange(optionToMonth(v))
        }}
      />
    </div>
  {:else if shown === 'when_age_is'}
    <div class="flex flex-1 flex-col gap-2">
      <SuffixedInput
        value={age}
        aria-label={$_('page.setup.common.whenAgeIs')}
        suffix={$_('page.setup.common.yearsOld')}
        {formatNumber}
        onValueChange={onAgeChange}
      />
    </div>
  {:else}
    <p class="flex min-h-8 flex-1 items-center text-xs text-muted-foreground">
      {effectiveDescription}
    </p>
  {/if}
</div>
{#if outsidePlan}
  <p class="text-xs text-destructive">
    {mode === 'start'
      ? $_('validation.start_after_plan', { values: { end: String(range.endYear) } })
      : $_('validation.end_before_plan', {
          values: { start: `${months[range.startMonth - 1].label} ${range.startYear}` },
        })}
  </p>
{/if}
{#if emptyAgeRange}
  <p class="text-xs text-destructive">{$_('validation.end_age_not_after_start_age')}</p>
{/if}
