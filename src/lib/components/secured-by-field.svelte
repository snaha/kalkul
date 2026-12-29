<!-- The tangible assets that secure a liability. No Figma frame draws it. -->
<script lang="ts">
  import { _ } from 'svelte-i18n'

  import MultiSelectField from '$lib/components/multi-select-field.svelte'
  import { countsByBalance, securingAssets } from '$lib/loan-security'
  import type { RepaymentType } from '$lib/schemas'

  interface Props {
    id: string
    /** The ids of the assets that secure the loan. */
    value: string[]
    assets: { id: string; name: string }[]
    repaymentType: RepaymentType
    onValueChange: (value: string[]) => void
  }

  let { id, value, assets, repaymentType, onValueChange }: Props = $props()

  const held = $derived(securingAssets({ secured_by: value }, assets))
  const description = $derived.by(() => {
    if (held.length === 0) return $_('page.plan.securedByNothingDescription')
    return countsByBalance({ repayment_type: repaymentType }, true)
      ? $_('page.plan.securedByAtEndDescription')
      : $_('page.plan.securedByDescription')
  })
</script>

<MultiSelectField
  {id}
  label={$_('page.plan.securedBy')}
  placeholder={$_('page.plan.securedByNothing')}
  {description}
  items={assets.map((asset) => ({ value: asset.id, label: asset.name }))}
  value={held}
  {onValueChange}
/>
