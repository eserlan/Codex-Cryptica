<script lang="ts">
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";

  let { entityId }: { entityId: string } = $props();
</script>

<button
  type="button"
  onclick={() => modalUIStore.openGeneratorWorkflowForEntity(entityId)}
  data-help-target="generate-related-button"
  class="touch-target text-xs font-bold border border-theme-border-interactive bg-theme-surface text-theme-text hover:bg-theme-primary/10 px-4 py-2 rounded-xl flex items-center gap-1.5 transition cursor-pointer"
>
  <span aria-hidden="true" class="icon-[lucide--sparkles] w-4 h-4"></span>
  Generate related
</button>
