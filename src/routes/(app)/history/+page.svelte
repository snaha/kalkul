<script lang="ts">
  import { _ } from 'svelte-i18n'

  import Plus from '@lucide/svelte/icons/plus'
  import X from '@lucide/svelte/icons/x'

  import { resolve } from '$app/paths'

  import HistoryChart from '$lib/components/history-chart.svelte'
  import PastTransferDialog from '$lib/components/past-transfer-dialog.svelte'
  import { Button } from '$lib/components/ui/button'
  import { getCurrentProfile } from '$lib/current-values'
  import { buildHistorySeries, hasHistoryToShow } from '$lib/history-series'
  import { withSavedOpening, withoutOpening } from '$lib/investment-openings'
  import { firstRecordedDate, investmentPerformance } from '$lib/investment-performance'
  import { withSavedPastInvestment, withoutPastInvestment } from '$lib/past-investments'
  import {
    transferEndpoints as endpointsOf,
    withSavedPastTransfer,
    withoutPastTransfer,
  } from '$lib/past-transfers'
  import routes from '$lib/routes'
  import type {
    InvestmentOpening,
    PastInvestment,
    PastTransfer,
    TransfersCompleteTo,
  } from '$lib/schemas'
  import { buildSnapshotRows } from '$lib/snapshot-rows'
  import { staleSince as staleSinceOf } from '$lib/snapshots'
  import { appStore } from '$lib/stores/app.svelte'
  import { trackToday } from '$lib/today.svelte'
  import { withCompleteTo, withoutCompleteTo } from '$lib/transfers-complete'
  import { toDateOnlyString } from '$lib/utils'

  import QuickUpdateDialog from '../quick-update-dialog.svelte'
  import { snapshotDialogState } from '../snapshot-dialog-state.svelte'
  import SnapshotDialog from '../snapshot-dialog.svelte'
  import StaleDataAlert from '../stale-data-alert.svelte'
  import InvestmentOpeningDialog from './investment-opening-dialog.svelte'
  import InvestmentPerformanceTable from './investment-performance-table.svelte'
  import PastInvestmentDialog from './past-investment-dialog.svelte'
  import PastTransfersTable from './past-transfers-table.svelte'
  import SnapshotsTable from './snapshots-table.svelte'
  import TransfersCompleteDialog from './transfers-complete-dialog.svelte'

  // One clock for the whole page, following the calendar past midnight.
  const clock = trackToday()
  const today = $derived(clock.today)
  const todayDate = $derived(toDateOnlyString(today))

  const storedProfile = $derived(appStore.profile.toJSON())
  const currentProfile = $derived(getCurrentProfile(storedProfile, today))
  // Recorded snapshots keep the page open on their own: a profile that spent
  // its way to zero has no balances left but a history worth reading.
  const hasHistory = $derived(!appStore.loading && hasHistoryToShow(storedProfile))

  const staleSince = $derived(staleSinceOf(storedProfile.snapshots, todayDate))

  const historyPoints = $derived(buildHistorySeries(storedProfile, today))
  const rows = $derived(buildSnapshotRows(storedProfile))
  let quickUpdateOpen = $state(false)
  const dialog = snapshotDialogState(
    () => storedProfile,
    () => todayDate,
  )

  function confirmDelete(date: string): void {
    const label = appStore.formatDateOnly(date)
    if (window.confirm($_('page.history.row.deleteConfirm', { values: { date: label } }))) {
      appStore.deleteSnapshot(date)
    }
  }

  const performance = $derived(investmentPerformance(storedProfile))
  const openings = $derived(storedProfile.investment_openings ?? [])
  const completeDates = $derived(storedProfile.past_transfers_complete_to ?? [])
  const heldInvestments = $derived(storedProfile.investments ?? [])
  // A past investment whose id is held again is the held one.
  const pastInvestments = $derived(
    (storedProfile.past_investments ?? []).filter(
      (past) => !heldInvestments.some((held) => held.id === past.id),
    ),
  )
  // Every investment gets a row, held ones first, so one not measured yet can
  // be given an opening balance.
  const performanceRows = $derived(
    [
      ...heldInvestments.map(({ id, name }) => ({ id, name, closed: false })),
      ...pastInvestments.map(({ id, name }) => ({ id, name, closed: true })),
    ].map((row) => ({
      ...row,
      performance: performance.find((measured) => measured.id === row.id),
      hasOpening: openings.some((opening) => opening.id === row.id),
      completeTo: completeDates.find((stated) => stated.id === row.id)?.date,
    })),
  )

  let completeOpen = $state(false)
  let completeInvestment = $state<{ id: string; name: string } | undefined>(undefined)
  const completeSource = $derived(
    completeDates.find((stated) => stated.id === completeInvestment?.id),
  )

  function openCompleteTo(id: string): void {
    const row = performanceRows.find((r) => r.id === id)
    if (!row) return
    completeInvestment = { id: row.id, name: row.name }
    completeOpen = true
  }

  function saveCompleteTo(stated: TransfersCompleteTo): void {
    appStore.updateProfile({ past_transfers_complete_to: withCompleteTo(completeDates, stated) })
  }

  function clearCompleteTo(id: string): void {
    appStore.updateProfile({ past_transfers_complete_to: withoutCompleteTo(completeDates, id) })
  }

  let openingOpen = $state(false)
  let openingInvestment = $state<{ id: string; name: string } | undefined>(undefined)
  const openingSource = $derived(openings.find((opening) => opening.id === openingInvestment?.id))
  const openingFirstRecorded = $derived(
    openingInvestment ? firstRecordedDate(storedProfile, openingInvestment.id) : undefined,
  )

  function openOpening(id: string): void {
    const row = performanceRows.find((r) => r.id === id)
    if (!row) return
    openingInvestment = { id: row.id, name: row.name }
    openingOpen = true
  }

  function saveOpening(opening: InvestmentOpening): void {
    appStore.updateProfile({ investment_openings: withSavedOpening(openings, opening) })
  }

  function removeOpening(id: string): void {
    appStore.updateProfile({ investment_openings: withoutOpening(openings, id) })
  }

  let pastOpen = $state(false)
  let pastSource = $state<PastInvestment | undefined>(undefined)
  const pastOpening = $derived(openings.find((opening) => opening.id === pastSource?.id))
  const pastFirstRecorded = $derived(
    pastSource ? firstRecordedDate(storedProfile, pastSource.id) : undefined,
  )

  function openAddPast(): void {
    pastSource = undefined
    pastOpen = true
  }

  function openEditPast(id: string): void {
    const past = pastInvestments.find((p) => p.id === id)
    if (!past) return
    pastSource = past
    pastOpen = true
  }

  function savePast(saved: { investment: PastInvestment; opening: InvestmentOpening }): void {
    appStore.updateProfile({
      past_investments: withSavedPastInvestment(storedProfile.past_investments, saved.investment),
      investment_openings: withSavedOpening(openings, saved.opening),
    })
  }

  function confirmDeletePast(id: string): void {
    const past = pastInvestments.find((p) => p.id === id)
    if (!past) return
    const values = { name: past.name }
    if (window.confirm($_('page.history.performance.deletePastConfirm', { values }))) {
      appStore.updateProfile({
        past_investments: withoutPastInvestment(storedProfile.past_investments, id),
        investment_openings: withoutOpening(openings, id),
      })
    }
  }
  // Newest first, like the snapshots.
  const pastTransfers = $derived([...(storedProfile.past_transfers ?? [])].reverse())
  // A transfer runs between cash and an investment, held or past, so there is
  // nothing to record without one.
  const transferEndpoints = $derived(endpointsOf(storedProfile, $_('page.plan.cashItem')))
  const hasInvestments = $derived(transferEndpoints.length > 1)

  const endpointName = (id: string) =>
    transferEndpoints.find((endpoint) => endpoint.id === id)?.name ??
    $_('page.history.transfers.removedInvestment')

  let transferOpen = $state(false)
  let transferSource = $state<PastTransfer | undefined>(undefined)

  function openAddTransfer(): void {
    transferSource = undefined
    transferOpen = true
  }

  function openEditTransfer(id: string): void {
    const transfer = pastTransfers.find((t) => t.id === id)
    if (!transfer) return
    transferSource = transfer
    transferOpen = true
  }

  function saveTransfer(transfer: PastTransfer): void {
    appStore.updateProfile({
      past_transfers: withSavedPastTransfer(storedProfile.past_transfers, transfer),
    })
  }

  function confirmDeleteTransfer(id: string): void {
    const transfer = pastTransfers.find((t) => t.id === id)
    if (!transfer) return
    const date = appStore.formatDateOnly(transfer.date)
    if (window.confirm($_('page.history.transfers.deleteConfirm', { values: { date } }))) {
      appStore.updateProfile({
        past_transfers: withoutPastTransfer(storedProfile.past_transfers, id),
      })
    }
  }
</script>

<div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
  <div class="flex items-center gap-4 p-8">
    <h1 class="flex-1 text-2xl leading-8 font-bold">{$_('page.history.title')}</h1>
    <Button
      variant="ghost"
      size="icon"
      href={resolve(routes.HOME)}
      aria-label={$_('page.history.close')}
    >
      <X class="size-4" />
    </Button>
  </div>

  <div class="flex flex-1 justify-center px-8 pb-8">
    <div class="flex w-full max-w-[576px] flex-col gap-8">
      {#if hasHistory}
        <div class="flex flex-col gap-4">
          {#if staleSince}
            <StaleDataAlert
              lastUpdated={staleSince}
              onQuickUpdate={() => (quickUpdateOpen = true)}
            />
          {/if}

          <div class="flex flex-col gap-1">
            <h2 class="text-base font-bold">{$_('page.history.heading')}</h2>
            <p class="text-base">{$_('page.history.description')}</p>
          </div>

          <HistoryChart
            points={historyPoints}
            formatValue={appStore.formatCompactCurrency}
            formatAmount={appStore.formatCurrency}
            formatDate={appStore.formatDateOnly}
            formatPercent={appStore.formatPercent}
            formatNumber={appStore.formatNumber}
            nowLabel={$_('page.history.now')}
            ariaLabel={$_('page.history.chartLabel')}
            onSelect={rows.length > 0 ? dialog.openEdit : undefined}
            onAdd={dialog.openAdd}
            legend
            class="h-96"
          />
        </div>

        <div class="flex flex-col gap-4">
          <div class="flex items-center gap-2">
            <h2 class="flex-1 text-base font-bold">{$_('page.history.snapshots')}</h2>
            <!-- Not drawn in the spec, which shows the Add snapshot dialog
                 without an entry point to it. -->
            <Button variant="outline" size="sm" onclick={dialog.openAdd}>
              <Plus />
              {$_('page.history.addSnapshot')}
            </Button>
          </div>

          {#if rows.length > 0}
            <SnapshotsTable
              {rows}
              onEdit={dialog.openEdit}
              onDuplicate={dialog.openDuplicate}
              onDelete={confirmDelete}
            />
          {:else}
            <p class="text-sm text-muted-foreground">{$_('page.history.emptyDescription')}</p>
          {/if}
        </div>

        <!-- No Figma frame covers the two sections below. -->
        <div class="flex flex-col gap-4">
          <div class="flex items-start gap-2">
            <div class="flex flex-1 flex-col gap-1">
              <h2 class="text-base font-bold">{$_('page.history.performance.title')}</h2>
              <p class="text-sm text-muted-foreground">
                {$_('page.history.performance.description')}
              </p>
            </div>
            <Button variant="outline" size="sm" onclick={openAddPast}>
              <Plus />
              {$_('page.history.performance.addPast')}
            </Button>
          </div>

          {#if performanceRows.length > 0}
            <InvestmentPerformanceTable
              rows={performanceRows}
              onEditOpening={openOpening}
              onRemoveOpening={removeOpening}
              onEditPast={openEditPast}
              onDeletePast={confirmDeletePast}
              onEditCompleteTo={openCompleteTo}
              onClearCompleteTo={clearCompleteTo}
            />
          {/if}
          {#if performance.some((row) => !row.recurringRecorded)}
            <p class="text-sm text-muted-foreground">
              {$_('page.history.performance.recurringUnrecorded')}
            </p>
          {/if}
        </div>

        {#if hasInvestments}
          <div class="flex flex-col gap-4">
            <div class="flex items-start gap-2">
              <div class="flex flex-1 flex-col gap-1">
                <h2 class="text-base font-bold">{$_('page.history.transfers.title')}</h2>
                <p class="text-sm text-muted-foreground">
                  {$_('page.history.transfers.description')}
                </p>
              </div>
              <Button variant="outline" size="sm" onclick={openAddTransfer}>
                <Plus />
                {$_('page.history.transfers.add')}
              </Button>
            </div>

            {#if pastTransfers.length > 0}
              <PastTransfersTable
                transfers={pastTransfers}
                nameOf={endpointName}
                onEdit={openEditTransfer}
                onDelete={confirmDeleteTransfer}
              />
            {:else}
              <p class="text-sm text-muted-foreground">{$_('page.history.transfers.empty')}</p>
            {/if}
          </div>
        {/if}
      {:else if !appStore.loading}
        <!-- Not drawn in the spec, which only covers a populated history. -->
        <div class="flex flex-col gap-2 pt-8 text-center">
          <h2 class="text-xl font-bold">{$_('page.history.emptyTitle')}</h2>
          <p class="text-base text-muted-foreground">{$_('page.history.emptyDescription')}</p>
          <div class="flex justify-center pt-4">
            <Button variant="secondary" size="sm" href={resolve(routes.FINANCES_EDIT)}>
              {$_('page.dashboard.finances.addFinancialData')}
            </Button>
          </div>
        </div>
      {/if}
    </div>
  </div>
</div>

{#if staleSince}
  <QuickUpdateDialog
    bind:open={quickUpdateOpen}
    {storedProfile}
    projectedProfile={currentProfile}
    lastUpdated={staleSince}
  />
{/if}

<SnapshotDialog
  bind:open={dialog.open}
  mode={dialog.mode}
  source={dialog.source}
  originalDate={dialog.originalDate}
  takenDates={dialog.takenDates}
  today={todayDate}
  seedOn={dialog.seedOn}
  onConfirm={(snapshot, original) => appStore.saveSnapshot(snapshot, original)}
/>

<InvestmentOpeningDialog
  bind:open={openingOpen}
  investment={openingInvestment}
  source={openingSource}
  firstRecorded={openingFirstRecorded}
  today={todayDate}
  onConfirm={saveOpening}
/>

<TransfersCompleteDialog
  bind:open={completeOpen}
  investment={completeInvestment}
  source={completeSource}
  today={todayDate}
  onConfirm={saveCompleteTo}
/>

<PastInvestmentDialog
  bind:open={pastOpen}
  source={pastSource}
  opening={pastOpening}
  firstRecorded={pastFirstRecorded}
  today={todayDate}
  onConfirm={savePast}
/>

<PastTransferDialog
  bind:open={transferOpen}
  source={transferSource}
  today={todayDate}
  endpoints={transferEndpoints}
  nameOf={endpointName}
  onConfirm={saveTransfer}
/>
