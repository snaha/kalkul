<!--
  The installment of an interest-only loan, worked out from its balance and rate.
-->
<script lang="ts">
  import { _ } from 'svelte-i18n'

  import { nextInstallment } from '$lib/plan-projection'
  import type { Frequency } from '$lib/schemas'

  interface Props {
    loan: {
      outstanding_balance: number | undefined
      annual_rate: number | undefined
      installment_frequency: Frequency
    }
    formatCurrency: (value: number) => string
  }

  let { loan, formatCurrency }: Props = $props()

  const amount = $derived(
    nextInstallment({
      outstanding_balance: loan.outstanding_balance,
      annual_rate: loan.annual_rate,
      installment_frequency: loan.installment_frequency,
      repayment_type: 'interest_only',
    }).toNumber(),
  )
</script>

<div class="flex flex-1 flex-col gap-2">
  <p class="text-sm leading-none font-medium">
    {$_('page.setup.liabilities.installmentAmount')}
  </p>
  <p class="flex h-8 items-center text-sm text-muted-foreground">{formatCurrency(amount)}</p>
</div>
