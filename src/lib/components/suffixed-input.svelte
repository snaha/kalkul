<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements'

  import { Input } from '$lib/components/ui/input'
  import {
    decimalSeparatorOf,
    evaluateNumberInput,
    formatNumberInput,
    numberDraft,
  } from '$lib/parse-number-input'
  import { cn } from '$lib/utils'

  interface Props {
    value: number | undefined
    suffix?: string
    placeholder?: string
    id?: string
    'aria-label'?: string
    'aria-invalid'?: HTMLInputAttributes['aria-invalid']
    class?: string
    disabled?: boolean
    // Required so no call site can accidentally fall back to the OS locale —
    // pass appStore.formatNumber (or a wrapper around it).
    formatNumber: (n: number) => string
    onValueChange: (value: number | undefined) => void
  }

  let {
    value,
    suffix = '',
    placeholder = '0',
    id,
    'aria-label': ariaLabel,
    'aria-invalid': ariaInvalid,
    class: className,
    disabled = false,
    formatNumber,
    onValueChange,
  }: Props = $props()

  let focused = $state(false)
  // What the user typed since focusing the field; undefined until they type.
  let draft = $state<string>()

  // Characters the user may type while editing.
  // Digits, both decimal separators, and the operators of a sum (+ - * /)
  // with spaces around them.
  const TYPING_RE = /[^0-9.,+\-*/ ]/g

  // Parsing derives its decimal separator from the same formatter the
  // unfocused field displays with, so whatever the field shows always parses
  // back to the same value.
  const decimalSep = $derived(decimalSeparatorOf(formatNumber))

  function parseDraft(raw: string): number | undefined {
    return evaluateNumberInput(raw, decimalSep)
  }

  // What the input should show given focus state. A focused field starts from
  // the raw number so the user sees exactly what they can edit.
  let displayValue = $derived.by(() => {
    if (!focused) return formatNumberInput(value, formatNumber)
    return draft ?? (value === undefined ? '' : numberDraft(value, decimalSep))
  })

  function handleFocus() {
    focused = true
    draft = undefined
  }

  function handleBlur() {
    focused = false
    if (draft === undefined) return
    const parsed = parseDraft(draft)
    if (parsed !== value) onValueChange(parsed)
  }

  function handleInput(e: Event & { currentTarget: HTMLInputElement }) {
    const raw = e.currentTarget.value
    const cleaned = raw.replace(TYPING_RE, '')
    if (cleaned !== raw) {
      // Reflect the stripped value back into the input
      e.currentTarget.value = cleaned
    }
    draft = cleaned
    const parsed = parseDraft(cleaned)
    onValueChange(parsed)
  }
</script>

<div class="relative">
  <Input
    {placeholder}
    {id}
    aria-label={ariaLabel}
    aria-invalid={ariaInvalid}
    {disabled}
    value={displayValue}
    inputmode="decimal"
    onfocus={handleFocus}
    onblur={handleBlur}
    oninput={handleInput}
    class={cn(suffix.length > 3 ? 'pr-20' : suffix.length > 1 ? 'pr-14' : 'pr-8', className)}
  />
  <span
    class="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-sm font-medium text-muted-foreground"
  >
    {suffix}
  </span>
</div>
