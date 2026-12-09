<script lang="ts">
  import { _ } from 'svelte-i18n'

  import { type LoanPairFields, type LoanPairState, loanPairOutcome } from '$lib/loan-pair'

  interface Props {
    loan: LoanPairFields
    pair: LoanPairState
    formatCurrency: (n: number) => string
  }

  let { loan, pair, formatCurrency }: Props = $props()

  // Only figures typed apart can disagree: a calculated side always fits.
  let outcome = $derived(
    pair.mode === 'recorded' && !pair.linked ? loanPairOutcome(loan) : undefined,
  )
</script>

{#if outcome?.kind === 'final_payment'}
  <p class="text-xs text-muted-foreground">
    {$_('page.setup.loanPair.finalPayment', {
      values: { amount: formatCurrency(outcome.amount) },
    })}
  </p>
{:else if outcome?.kind === 'repaid_early'}
  <p class="text-xs text-muted-foreground">
    {$_('page.setup.loanPair.repaidEarly', {
      values: { installment: outcome.installment, of: outcome.of },
    })}
  </p>
{/if}
