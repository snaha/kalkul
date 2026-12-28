<!--
  The day a loan's balance is from. No Figma frame draws it.
-->
<script lang="ts">
  import { _ } from 'svelte-i18n'

  import HelpTooltip from '$lib/components/help-tooltip.svelte'
  import { Input } from '$lib/components/ui/input'
  import { Label } from '$lib/components/ui/label'
  import { trackToday } from '$lib/today.svelte'
  import { toDateOnlyString } from '$lib/utils'

  interface Props {
    id: string
    value: string | undefined
  }

  let { id, value = $bindable() }: Props = $props()

  const clock = trackToday()
  const today = $derived(toDateOnlyString(clock.today))

  // A year being typed passes through the likes of 0202.
  const EARLIEST = '1900-01-01'
</script>

<div class="flex flex-1 flex-col gap-2">
  <div class="flex items-center gap-1.5">
    <Label for={id}>{$_('page.setup.common.balanceDate')}</Label>
    <HelpTooltip text={$_('page.setup.common.balanceDateHelp')} iconClass="size-3.5" />
  </div>
  <Input
    {id}
    type="date"
    min={EARLIEST}
    max={today}
    {value}
    onchange={({ currentTarget }) => {
      const typed = currentTarget.value
      if (typed >= EARLIEST && typed <= today) value = typed
    }}
    onblur={({ currentTarget }) => {
      currentTarget.value = value ?? ''
    }}
  />
</div>
