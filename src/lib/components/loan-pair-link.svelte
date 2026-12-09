<script lang="ts">
  import { _ } from 'svelte-i18n'

  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right'

  import { Button } from '$lib/components/ui/button'
  import { type LoanPairState, calculatedSide } from '$lib/loan-pair'
  import { cn } from '$lib/utils'

  interface Props {
    pair: LoanPairState
    /** Links or unlinks a recorded loan's pair. */
    onToggle: () => void
  }

  let { pair, onToggle }: Props = $props()

  let label = $derived(
    pair.linked
      ? $_('page.setup.loanPair.keepAsTyped')
      : calculatedSide(pair) === 'amount'
        ? $_('page.setup.loanPair.calculateInstallment')
        : $_('page.setup.loanPair.calculateTerm'),
  )
</script>

<!-- Installment amount ⇄ Term. A loan being designed always has one side
     follow the other, so the arrows only say so. A loan being recorded keeps
     its figures as typed, and the arrows are the switch that calculates one. -->
{#if pair.mode === 'designed'}
  <span class="flex h-8 shrink-0 items-center text-muted-foreground" aria-hidden="true">
    <ArrowLeftRight class="size-4" />
  </span>
{:else}
  <Button
    type="button"
    variant={pair.linked ? 'secondary' : 'outline'}
    size="icon"
    class={cn('shrink-0', pair.linked ? 'text-foreground' : 'text-muted-foreground')}
    aria-pressed={pair.linked}
    aria-label={label}
    title={label}
    onclick={onToggle}
  >
    <ArrowLeftRight class="size-4" />
  </Button>
{/if}
