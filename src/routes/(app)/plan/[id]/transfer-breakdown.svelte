<script lang="ts">
  import { _, locale } from 'svelte-i18n'

  import ChevronsDownUp from '@lucide/svelte/icons/chevrons-down-up'
  import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down'
  import TrendingUp from '@lucide/svelte/icons/trending-up'

  import { Badge } from '$lib/components/ui/badge'
  import {
    Collapsible,
    CollapsibleContent,
    CollapsibleTrigger,
  } from '$lib/components/ui/collapsible'
  import { Separator } from '$lib/components/ui/separator'
  import type { PlanMonth, TransferBreakdown } from '$lib/plan-projection'
  import type { Transfer } from '$lib/schemas'

  interface Props {
    open: boolean
    /** What the transfer moves; undefined while the form cannot be projected. */
    breakdown: TransferBreakdown | undefined
    transfer: Pick<Transfer, 'schedule' | 'transfer_all' | 'amount_basis' | 'inflation_adjusted'>
    /** The endpoints' names; undefined for cash. */
    sourceName: string | undefined
    destinationName: string | undefined
    formatCurrency: (value: number) => string
  }

  let {
    open = $bindable(),
    breakdown,
    transfer,
    sourceName,
    destinationName,
    formatCurrency,
  }: Props = $props()

  const recurring = $derived(transfer.schedule === 'recurring')
  const total = $derived(recurring ? 'yes' : 'no')
  const inflated = $derived(transfer.inflation_adjusted === true && !transfer.transfer_all)
  const byDeposit = $derived(transfer.amount_basis === 'deposit')

  const monthYear = $derived(
    new Intl.DateTimeFormat($locale ?? undefined, { month: 'short', year: 'numeric' }),
  )
  const formatMonth = (at: PlanMonth) => monthYear.format(new Date(at.year, at.month - 1))
  const underOne = $derived(`<${formatCurrency(1)}`)
  // A cost that rounds to nothing is not listed: it would read "-0".
  const shown = (cost: number) => Math.round(cost) > 0
</script>

{#snippet figure(value: number, trending: boolean)}
  <span class="flex items-center gap-2">
    {#if trending}<TrendingUp class="size-4 shrink-0" />{/if}
    {formatCurrency(value)}
  </span>
{/snippet}

{#snippet row(label: string, value: string, muted: boolean)}
  <div class="flex justify-between gap-4">
    <span>{label}</span>
    <span class={muted ? 'text-muted-foreground' : ''}>{value}</span>
  </div>
{/snippet}

{#snippet note(text: string)}
  <span class="text-right text-muted-foreground">{text}</span>
{/snippet}

<!-- Figma section 1696:70173: what leaves the source, what it loses on the
     way and what arrives. Closed until the user opens it. -->
<Collapsible bind:open class="rounded-md border bg-muted/50 px-3 py-2 text-sm">
  <CollapsibleTrigger
    disabled={breakdown === undefined}
    class="group flex w-full items-center justify-between font-semibold disabled:opacity-50"
  >
    {$_('page.plan.transferBreakdown.title')}
    <ChevronsUpDown class="size-4 group-data-[state=open]:hidden" />
    <ChevronsDownUp class="hidden size-4 group-data-[state=open]:block" />
  </CollapsibleTrigger>
  {#if breakdown}
    <CollapsibleContent class="flex flex-col gap-1 pt-2 pb-1">
      {#if !breakdown.first || !breakdown.last}
        <span class="text-muted-foreground">{$_('page.plan.transferBreakdown.none')}</span>
      {:else}
        {#if recurring}
          <span class="flex flex-wrap items-center gap-2">
            {$_('page.plan.transferBreakdown.count', {
              values: {
                count: breakdown.occurrences,
                first: formatMonth(breakdown.first),
                last: formatMonth(breakdown.last),
              },
            })}
            {#if inflated}
              <Badge variant="outline">
                <TrendingUp />
                {$_('page.plan.transferBreakdown.inflationAdjusted')}
              </Badge>
            {/if}
          </span>
          <Separator />
        {:else if inflated && !byDeposit}
          {@const adjustment = breakdown.withdrawn - breakdown.withdrawnReal}
          {@render row(
            $_('page.plan.transferBreakdown.amountToday'),
            formatCurrency(breakdown.withdrawnReal),
            false,
          )}
          {@render row(
            $_('page.plan.transferBreakdown.inflationAdjustment'),
            Math.abs(adjustment) < 1
              ? underOne
              : `${adjustment > 0 ? '+' : ''}${formatCurrency(adjustment)}`,
            Math.abs(adjustment) < 1,
          )}
          <Separator />
        {/if}

        <div class="flex justify-between gap-4 font-medium">
          <span>
            {$_('page.plan.transferBreakdown.withdrawn', {
              values: { total, cash: sourceName === undefined ? 'yes' : 'no', name: sourceName },
            })}
          </span>
          {@render figure(breakdown.withdrawn, inflated)}
        </div>
        {#if transfer.transfer_all}
          {@render note($_('page.plan.transferBreakdown.maximum'))}
        {:else if recurring && inflated && !byDeposit}
          {@render note(
            $_('page.plan.transferBreakdown.todaysMoney', {
              values: { amount: formatCurrency(breakdown.withdrawnReal) },
            }),
          )}
        {/if}

        {#if !shown(breakdown.exitFee) && !shown(breakdown.tax) && !shown(breakdown.entryFee)}
          {@render row(
            $_('page.plan.transferBreakdown.fees', { values: { total } }),
            $_('page.plan.transferBreakdown.feesNone'),
            true,
          )}
        {:else}
          {#if shown(breakdown.exitFee)}
            {@render row(
              $_('page.plan.transferBreakdown.exitFee', { values: { total, name: sourceName } }),
              formatCurrency(-breakdown.exitFee),
              false,
            )}
          {/if}
          {#if shown(breakdown.tax)}
            {@render row(
              recurring
                ? $_('page.plan.transferBreakdown.taxTotal')
                : $_('page.plan.transferBreakdown.tax', {
                    values: { gain: formatCurrency(breakdown.gain) },
                  }),
              formatCurrency(-breakdown.tax),
              false,
            )}
          {/if}
          {#if shown(breakdown.entryFee)}
            {@render row(
              $_('page.plan.transferBreakdown.entryFee', {
                values: { total, name: destinationName },
              }),
              formatCurrency(-breakdown.entryFee),
              false,
            )}
          {/if}
        {/if}

        <Separator />
        <div class="flex justify-between gap-4 font-medium">
          <span>
            {$_('page.plan.transferBreakdown.deposited', {
              values: {
                total,
                cash: destinationName === undefined ? 'yes' : 'no',
                name: destinationName,
              },
            })}
          </span>
          {@render figure(breakdown.deposited, inflated)}
        </div>
        {#if inflated && (recurring || byDeposit)}
          {#if !recurring && Math.abs(breakdown.deposited - breakdown.depositedReal) < 1}
            {@render note(`${$_('page.plan.transferBreakdown.inflationAdjustment')} ${underOne}`)}
          {:else}
            {@render note(
              $_('page.plan.transferBreakdown.todaysMoney', {
                values: { amount: formatCurrency(breakdown.depositedReal) },
              }),
            )}
          {/if}
        {/if}
      {/if}
    </CollapsibleContent>
  {/if}
</Collapsible>
