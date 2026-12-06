<script lang="ts">
  import { REFUSAL_TEXT } from "./region-messages";
  import StateBanner from "#lib/components/ui/StateBanner.svelte";
  import type { RegionGenerationStore } from "#lib/stores/hex-crawl/region-generation.svelte.js";

  /** The result of the last accept or undo, with Undo while it is still safe. */
  let { store }: { store: RegionGenerationStore } = $props();

  const text = $derived.by(() => {
    const message = store.message;
    if (!message) return null;
    switch (message.kind) {
      case "refused":
        return REFUSAL_TEXT[message.reason];
      case "saved":
        return message.skipped > 0
          ? `Saved ${message.applied} hexes. ${message.skipped} changed since the preview and were skipped.`
          : `Saved ${message.applied} hexes.`;
      case "failed":
        return "Could not save. Nothing was changed.";
      case "undone":
        return "Region undone.";
      case "undo-blocked":
        return "Undo is no longer safe because those hexes changed since.";
    }
  });

  const variant = $derived.by(() => {
    if (store.undoAvailable) return "undo" as const;
    const kind = store.message?.kind;
    if (kind === "failed") return "error" as const;
    if (kind === "refused" || kind === "undo-blocked")
      return "warning" as const;
    return "info" as const;
  });
</script>

{#if text && !store.review}
  <StateBanner
    {variant}
    role="status"
    message={text}
    actionLabel={store.undoAvailable ? "Undo" : undefined}
    onAction={store.undoAvailable ? () => store.undo() : undefined}
    onDismiss={() => store.dismissMessage()}
    dismissLabel="Dismiss"
    data-testid="region-message"
    class="pointer-events-auto absolute bottom-2 left-1/2 z-40 max-w-[calc(100%-1rem)] -translate-x-1/2 rounded-xl shadow-xl"
  />
{/if}
