<script lang="ts">
  import { _ } from 'svelte-i18n'

  import TriangleAlert from '@lucide/svelte/icons/triangle-alert'

  import { Button } from '$lib/components/ui/button'
  import { appStore } from '$lib/stores/app.svelte'

  interface Props {
    /** Date the balances were last confirmed (date-only ISO string). */
    lastUpdated: string
    onQuickUpdate: () => void
  }

  let { lastUpdated, onQuickUpdate }: Props = $props()
</script>

<!-- No Figma frame: the projection's "Missing funds" alert (1565:97314), for
     cash that could not cover what was paid since the balances were last
     recorded (docs/product/projections.md). It stands in for the "Last
     updated" notice and cannot be dismissed. -->
<div
  role="alert"
  class="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-2.5 py-2 text-sm text-destructive"
>
  <TriangleAlert class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
  <div class="flex min-w-0 flex-1 items-center gap-2">
    <div class="flex min-w-0 flex-1 flex-col gap-0.5">
      <p class="font-semibold">{$_('page.plan.missingFunds.title')}</p>
      <p>
        {$_('page.dashboard.finances.missingFunds.text', {
          values: { date: appStore.formatDateOnlyMedium(lastUpdated) },
        })}
      </p>
    </div>
    <Button onclick={onQuickUpdate}>
      {$_('page.dashboard.finances.stale.quickUpdate')}
    </Button>
  </div>
</div>
