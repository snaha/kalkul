<!--
  The tangible assets that secure a liability. No Figma frame draws it. Several
  may be picked, so it composes the stock Select in place of SelectField.
-->
<script lang="ts">
  import { _ } from 'svelte-i18n'

  import { Label } from '$lib/components/ui/label'
  import * as Select from '$lib/components/ui/select'
  import { cn } from '$lib/utils'

  interface Props {
    id: string
    /** The ids of the assets that secure the loan. */
    value: string[]
    assets: { id: string; name: string }[]
    onValueChange: (value: string[]) => void
  }

  let { id, value, assets, onValueChange }: Props = $props()

  const items = $derived(assets.map((asset) => ({ value: asset.id, label: asset.name })))
  const picked = $derived(items.filter((item) => value.includes(item.value)))
</script>

<div class="flex items-end gap-2">
  <div class="flex min-w-0 flex-1 flex-col gap-2">
    <Label for={id}>{$_('page.plan.securedBy')}</Label>
    <Select.Root type="multiple" value={picked.map((item) => item.value)} {items} {onValueChange}>
      <Select.Trigger {id} class="w-full">
        <span
          data-slot="select-value"
          class={cn('truncate', picked.length === 0 && 'text-muted-foreground')}
        >
          {picked.map((item) => item.label).join(', ') || $_('page.plan.securedByNothing')}
        </span>
      </Select.Trigger>
      <Select.Content>
        {#each items as item (item.value)}
          <Select.Item value={item.value} label={item.label} />
        {/each}
      </Select.Content>
    </Select.Root>
  </div>
  <p class="flex min-h-8 flex-1 items-center text-xs text-muted-foreground">
    {picked.length > 0
      ? $_('page.plan.securedByDescription')
      : $_('page.plan.securedByNothingDescription')}
  </p>
</div>
