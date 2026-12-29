<script lang="ts">
  import { _ } from 'svelte-i18n'

  import { Button } from '$lib/components/ui/button'
  import * as Dialog from '$lib/components/ui/dialog'

  interface Props {
    open: boolean
    /** The loan being deleted. */
    name: string
    /** The loans that repay it. */
    repaying: { name: string }[]
    /** Delete it together with the loans that repay it. */
    onRemove: () => void
    /** Delete it alone: the loans that repaid it stay as ordinary loans. */
    onKeep: () => void
  }

  let { open = $bindable(), name, repaying, onRemove, onKeep }: Props = $props()
</script>

<!-- No Figma frame. Deleting a loan another loan repays asks what becomes of
     that loan (docs/product/projections.md, "A loan may repay another loan"). -->
<Dialog.Root bind:open>
  <Dialog.Content class="sm:max-w-md">
    <Dialog.Header>
      <Dialog.Title>{$_('page.plan.deleteRepaidLoanTitle', { values: { name } })}</Dialog.Title>
      <Dialog.Description>
        {$_('page.plan.deleteRepaidLoanDescription', {
          values: { count: repaying.length, names: repaying.map((l) => l.name).join(', ') },
        })}
      </Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer class="flex flex-row flex-wrap gap-2 sm:justify-start">
      <Button variant="destructive" onclick={onRemove}>
        {$_('page.plan.deleteRepaidLoanRemove')}
      </Button>
      <Button variant="outline" onclick={onKeep}>{$_('page.plan.deleteRepaidLoanKeep')}</Button>
      <Button variant="ghost" onclick={() => (open = false)}>{$_('page.plan.cancel')}</Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
