<script lang="ts">
  import type { Entity } from "schema";
  import { oracle } from "#lib/stores/oracle.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { isPortraitEntity } from "#lib/services/portraits/vault-portrait-snapshot.js";

  let {
    entity,
    artDirectionPrompt,
    isVisualizing,
    canGenerateImage,
    compactActionClass,
  }: {
    entity: Entity;
    artDirectionPrompt: string;
    isVisualizing: boolean;
    canGenerateImage: boolean;
    compactActionClass: string;
  } = $props();
  const drawAriaLabel = $derived(
    canGenerateImage
      ? `Generate image for ${entity.title}`
      : `Generate image prompt for ${entity.title}`,
  );
  const drawIconClass = $derived(
    isVisualizing
      ? "icon-[lucide--loader-2] animate-spin"
      : "icon-[lucide--palette]",
  );
  const drawBusyLabel = $derived(
    oracle.activeStyleTitle
      ? `STYLE: ${oracle.activeStyleTitle.toUpperCase()}`
      : canGenerateImage
        ? "VISUALIZING..."
        : "GENERATING...",
  );
  const drawIdleLabel = $derived(
    canGenerateImage ? "GENERATE AI ART" : "GENERATE PROMPT",
  );
</script>

{#if isPortraitEntity(entity)}
  <button
    type="button"
    onclick={() => modalUIStore.openPortraitPicker(entity)}
    data-testid="detail-pick-portrait-button"
    class={compactActionClass}
  >
    <span aria-hidden="true" class="icon-[lucide--images] h-3.5 w-3.5"></span>
    Pick portrait
  </button>
{/if}
{#if discoveryPolicyStore.aiDisabled}
  <button
    type="button"
    onclick={async () => {
      await navigator.clipboard.writeText(artDirectionPrompt);
      notificationStore.notify("Copied image prompt to clipboard", "success");
    }}
    class={compactActionClass}
    title={artDirectionPrompt}
  >
    <span aria-hidden="true" class="icon-[lucide--copy] h-3.5 w-3.5"></span>
    Copy image prompt
  </button>
{:else}
  <button
    type="button"
    onclick={() => oracle.drawEntity(entity.id)}
    disabled={isVisualizing}
    class={compactActionClass}
    aria-label={drawAriaLabel}
    aria-busy={isVisualizing}
  >
    <span aria-hidden="true" class="{drawIconClass} h-3.5 w-3.5"></span>
    {#if isVisualizing}
      <span aria-live="polite">{drawBusyLabel}</span>
    {:else}
      {drawIdleLabel}
    {/if}
  </button>
{/if}
