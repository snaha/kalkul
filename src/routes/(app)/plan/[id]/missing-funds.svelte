<script lang="ts">
  import { _, locale } from 'svelte-i18n'

  import TriangleAlert from '@lucide/svelte/icons/triangle-alert'

  import { missingFundsParts } from '$lib/missing-funds'
  import type { ProjectionError } from '$lib/plan-projection'
  import { cn } from '$lib/utils'

  interface Props {
    error: ProjectionError
    /** An alert above a list or a form, or the panel that stands in for a year's figures. */
    variant?: 'alert' | 'panel'
    /** What opens the dialog of an item, by its id; a name without one is plain text. */
    opener?: (id: string) => (() => void) | undefined
  }

  let { error, variant = 'alert', opener }: Props = $props()

  const parts = $derived(missingFundsParts($_, $locale ?? undefined, error))
</script>

{#snippet sentence()}
  {#each parts as part, i (i)}
    {@const open = part.opens === undefined ? undefined : opener?.(part.opens)}
    {#if open}
      <button type="button" class="inline text-left font-medium underline" onclick={open}
        >{part.text}</button
      >
    {:else}{part.text}{/if}
  {/each}
{/snippet}

<!-- Figma 1565:97314 (alert) and 1565:101838 (panel): the projection stopped
     at the first thing the plan could not pay for. -->
<div
  role="alert"
  class={cn(
    'rounded-lg bg-destructive/10 text-sm text-destructive',
    variant === 'alert'
      ? 'flex items-start gap-2 border border-destructive/20 px-2.5 py-2'
      : 'flex flex-1 flex-col items-center justify-center gap-1 p-4 text-center text-base',
  )}
>
  <TriangleAlert class={cn('shrink-0', variant === 'alert' ? 'mt-0.5 size-4' : 'size-6')} />
  <div class="flex flex-col gap-0.5">
    <p class="font-semibold">{$_('page.plan.missingFunds.title')}</p>
    <p>{@render sentence()}</p>
  </div>
</div>
