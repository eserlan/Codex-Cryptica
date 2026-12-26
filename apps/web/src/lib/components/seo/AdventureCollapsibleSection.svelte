<script lang="ts">
  import type { Snippet } from "svelte";
  import AdventureCopyButton from "./AdventureCopyButton.svelte";
  import {
    getIsDesktopViewport,
    subscribeDesktopViewport,
  } from "./adventure-module-sections.js";

  let {
    id,
    heading,
    itemCount = null,
    resetKey,
    variant = "default",
    markdownForCopy,
    copied = false,
    onCopySection,
    children,
  }: {
    id: string;
    heading: string;
    itemCount?: number | null;
    resetKey?: unknown;
    variant?: "default" | "rail";
    markdownForCopy?: string;
    copied?: boolean;
    onCopySection?: (sectionId: string, markdown: string) => void;
    children: Snippet;
  } = $props();

  let isDesktop = $state(getIsDesktopViewport());
  let manualOpen = $state<boolean | null>(null);

  $effect(() => subscribeDesktopViewport((desktop) => (isDesktop = desktop)));

  $effect(() => {
    void resetKey;
    manualOpen = null;
  });

  const isOpen = $derived(manualOpen ?? isDesktop);
  const panelId = $derived(`adventure-section-${id}-panel`);
</script>

<article data-testid="adventure-collapsible-{id}">
  <div
    class="flex items-center justify-between gap-2 border-b border-theme-border/35 pb-1"
  >
    <button
      type="button"
      aria-expanded={isOpen}
      aria-controls={panelId}
      onclick={() => (manualOpen = !isOpen)}
      class="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-lg py-2 text-left font-header font-bold text-theme-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
    >
      <span class="flex min-w-0 flex-wrap items-center gap-2">
        <span
          class={variant === "rail"
            ? "text-sm uppercase tracking-wider"
            : "text-base md:text-lg"}
        >
          {heading}
        </span>
        {#if itemCount !== null && itemCount !== undefined}
          <span
            data-testid="section-item-count"
            class="inline-flex items-center rounded-full border border-theme-border/70 bg-theme-surface px-2 py-0.5 font-mono text-xs font-bold text-theme-text"
          >
            {itemCount}
          </span>
        {/if}
      </span>
      <span
        class="icon-[lucide--chevron-down] h-4 w-4 shrink-0 transition-transform duration-200 {isOpen
          ? 'rotate-180'
          : ''}"
        aria-hidden="true"
      ></span>
    </button>
    {#if onCopySection && markdownForCopy}
      <AdventureCopyButton
        {heading}
        {copied}
        onCopy={() => onCopySection(id, markdownForCopy)}
      />
    {/if}
  </div>

  <div id={panelId} class={isOpen ? "mt-3" : ""}>
    {#if isOpen}
      {@render children()}
    {/if}
  </div>
</article>
