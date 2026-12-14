<script lang="ts">
  /** Side-by-side comparison card for procedural vs. enriched portrait prompts. */
  let {
    title,
    active,
    buttonLabel,
    promptText,
    showButton = true,
    disabled = false,
    onapply,
  }: {
    title: string;
    active: boolean;
    buttonLabel: string;
    promptText: string;
    showButton?: boolean;
    disabled?: boolean;
    onapply: () => void;
  } = $props();
</script>

<div class="rounded border border-theme-border p-1.5">
  <div class="flex items-center justify-between gap-2">
    <span class="font-bold text-theme-text">
      {title}{active ? " (active)" : ""}
    </span>
    {#if showButton}
      <button
        type="button"
        {disabled}
        class="rounded border border-theme-text px-1.5 py-0.5 text-theme-text hover:underline disabled:cursor-not-allowed"
        onclick={onapply}
      >
        {buttonLabel}
      </button>
    {/if}
  </div>
  <p class="mt-1 whitespace-pre-wrap text-theme-text">
    {promptText}
  </p>
</div>
