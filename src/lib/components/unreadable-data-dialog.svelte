<script lang="ts">
  import { _ } from 'svelte-i18n'

  import Download from '@lucide/svelte/icons/download'

  import { Button } from '$lib/components/ui/button'
  import * as Dialog from '$lib/components/ui/dialog'
  import { downloadUnreadableData } from '$lib/download-backup'
  import { appStore } from '$lib/stores/app.svelte'

  // Mounted once in the root layout. The stored data could not be read, and
  // nothing is saved until the user downloads it or discards it, so the
  // dialog cannot be closed any other way.

  // The text last downloaded. Compared with what is held now, so a copy that
  // another tab has since replaced counts as not downloaded.
  let downloadedText = $state<string | undefined>(undefined)
  const downloaded = $derived(
    appStore.unreadableData !== undefined && downloadedText === appStore.unreadableData,
  )

  function download(): void {
    downloadUnreadableData()
    downloadedText = appStore.unreadableData
  }
</script>

<Dialog.Root open={appStore.unreadableData !== undefined}>
  <Dialog.Content
    class="sm:max-w-[576px]"
    showCloseButton={false}
    interactOutsideBehavior="ignore"
    escapeKeydownBehavior="ignore"
  >
    <Dialog.Header>
      <Dialog.Title>{$_('common.unreadableData.title')}</Dialog.Title>
      <Dialog.Description>{$_('common.unreadableData.description')}</Dialog.Description>
    </Dialog.Header>
    <p class="text-base text-foreground">
      {downloaded
        ? $_('common.unreadableData.downloaded')
        : $_('common.unreadableData.discardWarning')}
    </p>
    <Dialog.Footer>
      <Button
        variant={downloaded ? 'default' : 'outline'}
        onclick={() => appStore.discardUnreadableData()}
      >
        {downloaded ? $_('common.unreadableData.startOver') : $_('common.unreadableData.discard')}
      </Button>
      <Button variant={downloaded ? 'outline' : 'default'} onclick={download}>
        <Download class="size-4" />
        {$_('common.unreadableData.download')}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
