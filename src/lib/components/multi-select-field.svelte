<!--
  A labelled select that takes several choices, with a description beside it. No
  Figma frame draws one; it composes the stock Select, as SelectField does for
  a single choice.
-->
<script lang="ts">
  import type { SelectFieldItem } from '$lib/components/select-field.svelte'
  import { Label } from '$lib/components/ui/label'
  import * as Select from '$lib/components/ui/select'
  import { cn } from '$lib/utils'

  interface Props {
    id: string
    label: string
    /** Shown while nothing is picked. */
    placeholder: string
    description: string
    items: SelectFieldItem[]
    value: string[]
    onValueChange: (value: string[]) => void
  }

  let { id, label, placeholder, description, items, value, onValueChange }: Props = $props()

  const picked = $derived(items.filter((item) => value.includes(item.value)))
</script>

<div class="flex items-end gap-2">
  <div class="flex min-w-0 flex-1 flex-col gap-2">
    <Label for={id}>{label}</Label>
    <Select.Root type="multiple" {value} {items} {onValueChange}>
      <Select.Trigger {id} class="w-full">
        <span
          data-slot="select-value"
          class={cn('truncate', picked.length === 0 && 'text-muted-foreground')}
        >
          {picked.map((item) => item.label).join(', ') || placeholder}
        </span>
      </Select.Trigger>
      <Select.Content>
        {#each items as item (item.value)}
          <Select.Item value={item.value} label={item.label} disabled={item.disabled} />
        {/each}
      </Select.Content>
    </Select.Root>
  </div>
  <p class="flex min-h-8 flex-1 items-center text-xs text-muted-foreground">{description}</p>
</div>
