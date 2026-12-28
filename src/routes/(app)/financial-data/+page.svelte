<script lang="ts">
  import { _ } from 'svelte-i18n'

  import SquarePen from '@lucide/svelte/icons/square-pen'

  import { resolve } from '$app/paths'

  import { CATEGORY_COLORS } from '$lib/chart-colors'
  import BreakdownRow from '$lib/components/breakdown-row.svelte'
  import DonutChart from '$lib/components/donut-chart.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Separator } from '$lib/components/ui/separator'
  import {
    getCashTotal,
    getInvestmentsTotal,
    getLiabilitiesTotal,
    getNetWorth,
    getOverviewSegments,
    getTangibleAssetsTotal,
    getTotalAssets,
  } from '$lib/financial-totals'
  import routes from '$lib/routes'
  import { asLastRecorded } from '$lib/snapshots'
  import { appStore } from '$lib/stores/app.svelte'

  const profile = $derived(asLastRecorded(appStore.profile.toJSON()))
  const segments = $derived(getOverviewSegments(profile))
  const cash = $derived(getCashTotal(profile))
  const investments = $derived(getInvestmentsTotal(profile))
  const tangible = $derived(getTangibleAssetsTotal(profile))
  const liabilities = $derived(getLiabilitiesTotal(profile))
  const totalAssets = $derived(getTotalAssets(profile))
  const netWorth = $derived(getNetWorth(profile))

  const lastUpdatedDate = $derived(appStore.formatLastUpdated())
</script>

<div class="flex w-full flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-8">
  <DonutChart {segments} size={160} variant="pie" />
  <div class="flex flex-1 flex-col items-start gap-2">
    <p class="text-lg leading-7 font-medium">
      {$_('page.financialData.overview.netWorthLabel')}
    </p>
    <p class="text-3xl leading-9 font-bold">{appStore.formatCurrencyCode(netWorth)}</p>
    <div class="flex flex-wrap items-center gap-2 pt-1">
      <Button size="sm" variant="secondary" href={resolve(routes.FINANCES_EDIT)}>
        <SquarePen class="size-4" />
        {$_('page.financialData.overview.updateButton')}
      </Button>
      {#if lastUpdatedDate}
        <span class="text-xs leading-4 text-muted-foreground">
          {$_('page.financialData.overview.lastUpdated', { values: { date: lastUpdatedDate } })}
        </span>
      {/if}
    </div>
  </div>
</div>

<div class="flex w-full flex-col">
  <BreakdownRow
    label={$_('page.financialData.nav.cash')}
    amount={appStore.formatCurrencyCode(cash)}
    color={CATEGORY_COLORS.cash}
  />
  <BreakdownRow
    label={$_('page.financialData.nav.investments')}
    amount={appStore.formatCurrencyCode(investments)}
    color={CATEGORY_COLORS.investments[0]}
  />
  <BreakdownRow
    label={$_('page.financialData.nav.tangibleAssets')}
    amount={appStore.formatCurrencyCode(tangible)}
    color={CATEGORY_COLORS.tangibleAssets[0]}
  />
  <Separator />
  <BreakdownRow
    label={$_('page.financialData.overview.totalAssets')}
    amount={appStore.formatCurrencyCode(totalAssets)}
    bold
  />
  <Separator />
  <BreakdownRow
    label={$_('page.financialData.nav.liabilities')}
    amount={appStore.formatCurrencyCode(-liabilities)}
    color={CATEGORY_COLORS.liabilities[0]}
    negative={liabilities > 0}
  />
  <Separator />
  <BreakdownRow
    label={$_('page.financialData.overview.netWorth')}
    amount={appStore.formatCurrencyCode(netWorth)}
    bold
  />
</div>
