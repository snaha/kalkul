<script lang="ts">
  import { _ } from 'svelte-i18n'

  import { type LoanPairFields, type LoanPairState, loanPairNote } from '$lib/loan-pair'

  interface Props {
    loan: LoanPairFields
    pair: LoanPairState
    formatCurrency: (n: number) => string
  }

  let { loan, pair, formatCurrency }: Props = $props()

  let outcome = $derived(loanPairNote(loan, pair))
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
