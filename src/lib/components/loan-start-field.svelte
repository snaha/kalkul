<script lang="ts">
  import { _, locale } from 'svelte-i18n'

  import X from '@lucide/svelte/icons/x'

  import SelectField from '$lib/components/select-field.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Label } from '$lib/components/ui/label'
  import { getMonthOptions, loanStartYearItems, monthToOption, optionToMonth } from '$lib/utils'

  interface Props {
    /** Namespaces the input ids, since several of these can be on one page. */
    idPrefix: string
    year: number | undefined
    month: number | undefined
    onYearChange: (v: number) => void
    onMonthChange: (v: number) => void
    /** Empties both fields. */
    onClear: () => void
  }

  let { idPrefix, year, month, onYearChange, onMonthChange, onClear }: Props = $props()

  let months = $derived(getMonthOptions($locale ?? undefined))
  let years = $derived(loanStartYearItems(new Date(), year))
</script>

<!-- No Figma frame: the month a recorded loan was taken out, asked for when
     its installments are yearly, since they fall on its anniversary
     (docs/product/projections.md). -->
<div class="flex items-end gap-2">
  <div class="flex flex-1 flex-col gap-2">
    <Label for="{idPrefix}-loanStartYear">{$_('page.setup.liabilities.loanStart')}</Label>
    <div class="flex items-center gap-2">
      <SelectField
        id="{idPrefix}-loanStartYear"
        class="max-w-24"
        placeholder={$_('page.setup.aboutYou.selectYear')}
        value={year !== undefined ? String(year) : ''}
        items={years}
        onValueChange={(v) => {
          if (v) onYearChange(Number(v))
        }}
      />
      <SelectField
        placeholder={$_('page.setup.aboutYou.selectMonth')}
        aria-label={$_('page.setup.aboutYou.selectMonth')}
        value={month !== undefined ? monthToOption(month) : ''}
        items={months}
        onValueChange={(v) => {
          if (v) onMonthChange(optionToMonth(v))
        }}
      />
      {#if year !== undefined || month !== undefined}
        <Button
          variant="ghost"
          size="icon"
          aria-label={$_('page.setup.liabilities.clearLoanStart')}
          onclick={onClear}
        >
          <X />
        </Button>
      {/if}
    </div>
  </div>
  <p class="flex min-h-8 flex-1 items-center text-xs text-muted-foreground">
    {$_('page.setup.liabilities.loanStartDescription')}
  </p>
</div>
