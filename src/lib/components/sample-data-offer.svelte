<script lang="ts">
  import { _ } from 'svelte-i18n'

  import FileDown from '@lucide/svelte/icons/file-down'

  import { browser } from '$app/env'
  import { goto } from '$app/navigation'
  import { resolve } from '$app/paths'

  import { Button } from '$lib/components/ui/button'
  import * as Dialog from '$lib/components/ui/dialog'
  import downloadBackup from '$lib/download-backup'
  import routes from '$lib/routes'
  import { SAMPLE_OFFER_BASE, sampleOffer, sampleOfferShown } from '$lib/sample-offer.svelte'
  import storageKeys from '$lib/storage-keys'
  import { appStore } from '$lib/stores/app.svelte'

  const basePath: string | undefined = import.meta.env.VITE_BASE_URL
  let open = $state(
    browser &&
      sampleOfferShown(
        basePath,
        localStorage.getItem(storageKeys.SAMPLE_OFFER_DISMISSED) ?? undefined,
      ),
  )

  const hasData = $derived(appStore.hasData)

  // Answered either way, the offer is not made again in this browser.
  function dismiss(): void {
    localStorage.setItem(storageKeys.SAMPLE_OFFER_DISMISSED, SAMPLE_OFFER_BASE)
    open = false
  }

  function load(): void {
    dismiss()
    sampleOffer.request()
    goto(resolve(routes.DEV))
  }
</script>

<Dialog.Root
  bind:open
  onOpenChange={(next) => {
    if (!next) dismiss()
  }}
>
  <Dialog.Content class="sm:max-w-[576px]">
    <Dialog.Header>
      <Dialog.Title>{$_('sampleOffer.title')}</Dialog.Title>
      <Dialog.Description class="text-base text-foreground">
        {$_('sampleOffer.description')}
      </Dialog.Description>
    </Dialog.Header>
    {#if hasData}
      <p class="text-base font-bold text-foreground">{$_('sampleOffer.warning')}</p>
    {/if}
    <Dialog.Footer class="sm:justify-start">
      <Button variant="outline" onclick={dismiss}>{$_('sampleOffer.dismiss')}</Button>
      {#if hasData}
        <Button variant="outline" onclick={downloadBackup}>
          <FileDown class="size-4" />
          {$_('sampleOffer.export')}
        </Button>
      {/if}
      <Button variant={hasData ? 'destructive' : 'default'} onclick={load}>
        {$_('sampleOffer.load')}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
