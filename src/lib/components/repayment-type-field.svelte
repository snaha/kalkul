<!--
  How a loan is repaid, and when its balance falls due. No Figma frame draws it.
-->
<script lang="ts">
  import { _ } from 'svelte-i18n'

  import SelectField from '$lib/components/select-field.svelte'
  import { Label } from '$lib/components/ui/label'
  import type { RepaymentType } from '$lib/schemas'
  import { getRepaymentTypeItems } from '$lib/select-options'

  interface Props {
    id: string
    value: RepaymentType
    /** Whether the loan has a term its balance falls due at the end of. */
    hasTerm: boolean
    onValueChange: (value: RepaymentType) => void
  }

  let { id, value, hasTerm, onValueChange }: Props = $props()

  const items = $derived(getRepaymentTypeItems($_))

  const description = $derived.by(() => {
    if (value === 'interest_only')
      return hasTerm
        ? $_('page.plan.repaymentInterestOnlyDescription')
        : $_('page.plan.repaymentInterestOnlyOpenDescription')
    if (value === 'accruing')
      return hasTerm
        ? $_('page.plan.repaymentAccruingDescription')
        : $_('page.plan.repaymentAccruingOpenDescription')
    return $_('page.plan.repaymentAmortizingDescription')
  })
</script>

<div class="flex items-end gap-2">
  <div class="flex flex-1 flex-col gap-2">
    <Label for={id}>{$_('page.plan.repayment')}</Label>
    <SelectField
      {id}
      {value}
      {items}
      onValueChange={(v) => {
        if (v) onValueChange(v)
      }}
    />
  </div>
  <p class="flex min-h-8 flex-1 items-center text-xs text-muted-foreground">{description}</p>
</div>
