<script lang="ts">
  /**
   * Names the shape an adventure was built on (#6099), for example "Clue web".
   * Adventures saved before shapes existed have none, so nothing is shown.
   */
  let { metadata }: { metadata?: Record<string, unknown> | null } = $props();

  const label = $derived.by(() => {
    const shape = metadata?.shape as { label?: unknown } | undefined;
    return typeof shape?.label === "string" ? shape.label.trim() : "";
  });
</script>

{#if label}
  <div
    class="inline-flex max-w-xs items-center gap-1.5 rounded-xl border border-theme-text/75 bg-theme-surface/95 px-2 py-1 text-xs font-semibold text-theme-text shadow-lg backdrop-blur-md"
    data-testid="adventure-shape-badge"
  >
    <span
      class="icon-[lucide--git-fork] h-4 w-4 shrink-0 text-theme-primary"
      aria-hidden="true"
    ></span>
    <span>Shape: {label}</span>
  </div>
{/if}
