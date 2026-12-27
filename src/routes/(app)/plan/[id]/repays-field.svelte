<script lang="ts">
  import { _ } from 'svelte-i18n'

  import type { SelectFieldItem } from '$lib/components/select-field.svelte'
  import { Label } from '$lib/components/ui/label'
  import * as Select from '$lib/components/ui/select'
  import { cn } from '$lib/utils'

  interface Props {
    id: string
    /** The ids of the loans this one repays. Bindable. */
    value: string[]
    /** The other loans of the plan; one another loan already repays is disabled. */
    items: SelectFieldItem[]
  }

  let { id, value = $bindable(), items }: Props = $props()

  let selectedLabel = $derived(
    items
      .filter((item) => value.includes(item.value))
      .map((item) => item.label)
      .join(', '),
  )
</script>

<!-- No Figma frame. The loans a new loan pays off in the month it starts
     (docs/product/projections.md, "A loan may repay other loans"): several
     may be picked, so the stock Select is composed here in place of the
     single-choice SelectField. -->
<div class="flex items-end gap-2">
  <div class="flex min-w-0 flex-1 flex-col gap-2">
    <Label for={id}>{$_('page.plan.repays')}</Label>
    <Select.Root type="multiple" bind:value {items}>
      <Select.Trigger {id} class="w-full">
        <span
          data-slot="select-value"
          class={cn('truncate', !selectedLabel && 'text-muted-foreground')}
        >
          {selectedLabel || $_('page.plan.repaysNone')}
        </span>
      </Select.Trigger>
      <Select.Content>
        {#each items as item (item.value)}
          <Select.Item value={item.value} label={item.label} disabled={item.disabled} />
        {/each}
      </Select.Content>
    </Select.Root>
  </div>
  <p class="flex min-h-8 flex-1 items-center text-xs text-muted-foreground">
    {$_('page.plan.repaysDescription')}
  </p>
</div>
