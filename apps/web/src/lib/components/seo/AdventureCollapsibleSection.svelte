<script lang="ts">
  import type { Snippet } from "svelte";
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

<article
  data-testid="adventure-collapsible-{id}"
  class="group/section rounded-xl border border-theme-border/60 bg-theme-surface/20 {variant ===
  'rail'
    ? 'p-3'
    : 'p-3 md:p-4'}"
>
  <div class="flex items-center justify-between gap-2">
    <button
      type="button"
      aria-expanded={isOpen}
      aria-controls={panelId}
      onclick={() => (manualOpen = !isOpen)}
      class="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-lg text-left font-header font-bold text-theme-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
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
      <button
        type="button"
        onclick={() => onCopySection(id, markdownForCopy)}
        class="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-theme-text/75 bg-theme-surface px-2.5 py-1 text-nano font-bold uppercase tracking-wider text-theme-text transition-colors hover:bg-theme-primary/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
        aria-label="Copy {heading} as Markdown"
        title="Copy this section as Markdown"
      >
        <span
          class={copied
            ? "icon-[lucide--check] h-3.5 w-3.5"
            : "icon-[lucide--copy] h-3.5 w-3.5"}
          aria-hidden="true"
        ></span>
        {copied ? "Copied" : "Copy MD"}
      </button>
    {/if}
  </div>

  <div
    id={panelId}
    class={isOpen ? "mt-3 border-t border-theme-border/40 pt-3" : ""}
  >
    {#if isOpen}
      {@render children()}
    {/if}
  </div>
</article>
