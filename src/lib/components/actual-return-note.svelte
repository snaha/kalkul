<script lang="ts">
  import { _ } from 'svelte-i18n'

  import type { ActualReturn } from '$lib/actual-returns'
  import { appStore } from '$lib/stores/app.svelte'

  interface Props {
    actual: ActualReturn
  }

  let { actual }: Props = $props()

  const values = $derived({
    percent: appStore.formatPercent(actual.percent, 1, true),
    date: appStore.formatDateOnly(actual.from),
  })
</script>

<p class="-mt-2 text-xs text-muted-foreground">
  {#if actual.annualized}
    {$_('page.plan.actualReturns.perYearSince', { values })}
  {:else}
    {$_('page.plan.actualReturns.soFarSince', { values })}
  {/if}
</p>
