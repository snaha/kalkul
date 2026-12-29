<!-- The tangible assets that secure a liability. No Figma frame draws it. -->
<script lang="ts">
  import { _ } from 'svelte-i18n'

  import MultiSelectField from '$lib/components/multi-select-field.svelte'
  import { securingAssets } from '$lib/loan-security'

  interface Props {
    id: string
    /** The ids of the assets that secure the loan. */
    value: string[]
    assets: { id: string; name: string }[]
    onValueChange: (value: string[]) => void
  }

  let { id, value, assets, onValueChange }: Props = $props()

  const held = $derived(securingAssets({ secured_by: value }, assets))
</script>

<MultiSelectField
  {id}
  label={$_('page.plan.securedBy')}
  placeholder={$_('page.plan.securedByNothing')}
  description={held.length > 0
    ? $_('page.plan.securedByDescription')
    : $_('page.plan.securedByNothingDescription')}
  items={assets.map((asset) => ({ value: asset.id, label: asset.name }))}
  value={held}
  {onValueChange}
/>
