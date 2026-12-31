<script lang="ts">
  import { vault } from "#lib/stores/vault.svelte.js";
  import { bodyPortal } from "#lib/components/oracle/adventure/adventure-phone-surface.js";
  import {
    autoUpdate,
    computePosition,
    flip,
    offset,
    shift,
    size,
  } from "@floating-ui/dom";
  import { fade } from "svelte/transition";
  import {
    MAX_LABEL_FILTER_HEIGHT,
    clampLabelFilterMaxHeight,
    computeLabelFilterPadding,
    readLabelFilterViewportMetrics,
  } from "./label-filter-placement.js";

  let {
    activeLabels,
    onToggle,
    onClear,
    filterMode = "OR",
    onToggleMode,
  }: {
    activeLabels: Set<string>;
    onToggle: (label: string) => void;
    onClear: () => void;
    filterMode?: "AND" | "OR";
    onToggleMode?: () => void;
  } = $props();

  const panelId = "label-filter-listbox";

  let isOpen = $state(false);
  let labelQuery = $state("");
  let triggerEl = $state<HTMLButtonElement | undefined>(undefined);
  let panelEl = $state<HTMLDivElement | undefined>(undefined);
  let floatingX = $state(0);
  let floatingY = $state(0);
  let panelMaxHeight = $state(MAX_LABEL_FILTER_HEIGHT);

  const filteredLabels = $derived.by(() => {
    const query = labelQuery.trim().toLowerCase();
    if (!query) return vault.labelIndex;
    return vault.labelIndex.filter((l) => l.toLowerCase().includes(query));
  });

  function closeDropdown(restoreFocus = false) {
    if (!isOpen) return;
    isOpen = false;
    if (restoreFocus) {
      triggerEl?.focus();
    }
  }

  const toggleDropdown = () => {
    isOpen = !isOpen;
    if (isOpen) labelQuery = "";
  };

  async function updatePosition() {
    if (!triggerEl || !panelEl) return;
    const padding = computeLabelFilterPadding(readLabelFilterViewportMetrics());
    const { x, y } = await computePosition(triggerEl, panelEl, {
      strategy: "fixed",
      placement: "bottom-start",
      middleware: [
        offset(8),
        flip({ padding, fallbackStrategy: "bestFit" }),
        shift({ padding }),
        size({
          padding,
          apply({ availableHeight, availableWidth }) {
            panelMaxHeight = clampLabelFilterMaxHeight(availableHeight);
            if (panelEl) {
              panelEl.style.maxWidth = `${Math.max(0, Math.floor(availableWidth))}px`;
            }
          },
        }),
      ],
    });
    floatingX = x;
    floatingY = y;
  }

  $effect(() => {
    if (!isOpen || !triggerEl || !panelEl) return;

    const cleanupAutoUpdate = autoUpdate(triggerEl, panelEl, () => {
      void updatePosition();
    });

    const onViewportChange = () => {
      void updatePosition();
    };
    const vv = window.visualViewport;
    vv?.addEventListener("resize", onViewportChange);
    vv?.addEventListener("scroll", onViewportChange);

    const onOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelEl?.contains(target) || triggerEl?.contains(target)) return;
      closeDropdown(false);
    };
    document.addEventListener("pointerdown", onOutsidePointerDown, true);

    const onDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      closeDropdown(true);
    };
    document.addEventListener("keydown", onDocumentKeyDown, true);

    return () => {
      cleanupAutoUpdate();
      vv?.removeEventListener("resize", onViewportChange);
      vv?.removeEventListener("scroll", onViewportChange);
      document.removeEventListener("pointerdown", onOutsidePointerDown, true);
      document.removeEventListener("keydown", onDocumentKeyDown, true);
    };
  });

  function stopBubble(event: Event) {
    event.stopPropagation();
  }
</script>

<div class="relative">
  <button
    bind:this={triggerEl}
    type="button"
    onclick={toggleDropdown}
    aria-expanded={isOpen}
    aria-haspopup="listbox"
    aria-controls={isOpen ? panelId : undefined}
    data-testid="label-filter-trigger"
    class="flex min-h-11 md:min-h-0 items-center gap-2 px-3 py-1.5 bg-theme-surface/80 backdrop-blur border border-theme-text/70 rounded text-micro font-mono tracking-widest text-theme-text shadow-lg uppercase transition-all hover:border-theme-primary"
    title="Filter by Labels"
  >
    <span aria-hidden="true" class="icon-[lucide--tag] w-3.5 h-3.5"></span>
    <span>Labels ({activeLabels.size})</span>
    <span
      class="icon-[lucide--chevron-down] w-3 h-3 transition-transform {isOpen
        ? 'rotate-180'
        : ''}"
    ></span>
  </button>

  {#if isOpen}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      use:bodyPortal={true}
      data-testid="label-filter-backdrop"
      aria-hidden="true"
      class="fixed inset-0 z-[110]"
      onclick={() => closeDropdown(false)}
    ></div>

    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      bind:this={panelEl}
      use:bodyPortal={true}
      data-testid="label-filter-panel"
      style="transform: translate({floatingX}px, {floatingY}px); max-height: {panelMaxHeight}px;"
      class="fixed left-0 top-0 z-[115] flex w-56 max-w-[calc(100vw-1rem)] max-h-80 min-h-0 flex-col overflow-hidden rounded border border-theme-border bg-theme-surface shadow-2xl"
      transition:fade={{ duration: 100 }}
      onpointerdown={stopBubble}
      ontouchstart={stopBubble}
      ontouchmove={stopBubble}
      onwheel={stopBubble}
      onkeydown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          event.preventDefault();
          closeDropdown(true);
        }
      }}
    >
      {#if vault.labelIndex.length > 5}
        <div
          class="shrink-0 p-2 border-b border-theme-border/50 bg-theme-bg/30"
        >
          <div class="relative">
            <input
              type="text"
              bind:value={labelQuery}
              placeholder="Search labels..."
              class="w-full bg-theme-bg border border-theme-border rounded px-7 py-1.5 text-micro text-theme-text outline-none focus:border-theme-primary transition-all placeholder-theme-muted/50"
            />
            <span
              class="icon-[lucide--search] absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-theme-muted"
            ></span>
            {#if labelQuery}
              <button
                type="button"
                onclick={() => (labelQuery = "")}
                class="absolute right-2 top-1/2 -translate-y-1/2 text-theme-muted hover:text-theme-text"
                aria-label="Clear search"
              >
                <span aria-hidden="true" class="icon-[lucide--x] w-3 h-3"
                ></span>
              </button>
            {/if}
          </div>
        </div>
      {/if}

      {#if activeLabels.size > 1 && onToggleMode}
        <div
          class="px-2 py-1.5 border-b border-theme-border/50 bg-theme-primary/5 flex items-center justify-between shrink-0"
        >
          <span
            class="text-nano font-bold text-theme-primary uppercase tracking-tighter"
            >Logic Mode</span
          >
          <button
            type="button"
            onclick={onToggleMode}
            class="flex items-center gap-1 bg-theme-surface border border-theme-border rounded px-1.5 py-0.5 text-nano font-bold text-theme-text hover:border-theme-primary transition-colors"
          >
            <span
              class={filterMode === "AND"
                ? "text-theme-primary"
                : "text-theme-muted"}>AND</span
            >
            <span class="text-theme-muted/30">/</span>
            <span
              class={filterMode === "OR"
                ? "text-theme-primary"
                : "text-theme-muted"}>OR</span
            >
          </button>
        </div>
      {/if}

      <div
        id={panelId}
        role="listbox"
        aria-multiselectable="true"
        aria-label="Labels"
        data-testid="label-filter-list"
        class="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain touch-pan-y custom-scrollbar p-2"
      >
        {#each filteredLabels as label}
          <button
            type="button"
            role="option"
            aria-selected={activeLabels.has(label)}
            onclick={() => onToggle(label)}
            class="w-full min-h-11 md:min-h-0 flex items-center gap-2 px-2 py-1.5 rounded text-left text-micro font-mono uppercase tracking-wider transition-colors {activeLabels.has(
              label,
            )
              ? 'bg-theme-primary/20 text-theme-primary'
              : 'text-theme-muted hover:bg-theme-primary/10 hover:text-theme-text'}"
          >
            <span
              class="w-3 h-3 shrink-0 flex items-center justify-center border border-theme-border rounded-sm {activeLabels.has(
                label,
              )
                ? 'bg-theme-primary border-theme-primary'
                : ''}"
            >
              {#if activeLabels.has(label)}
                <span
                  aria-hidden="true"
                  class="icon-[heroicons--check] w-2.5 h-2.5 text-theme-bg"
                ></span>
              {/if}
            </span>
            <span class="truncate flex-1 min-w-0">{label}</span>
            <span
              class="text-nano text-theme-muted/80 font-mono font-bold shrink-0"
              >({vault.labelCounts[label] ?? 0})</span
            >
          </button>
        {:else}
          <div class="px-2 py-4 text-center text-micro text-theme-muted italic">
            {labelQuery ? "No matching labels" : "No labels indexed"}
          </div>
        {/each}
      </div>

      {#if activeLabels.size > 0}
        <div class="p-2 border-t border-theme-border shrink-0">
          <button
            type="button"
            data-testid="label-filter-clear"
            onclick={() => {
              onClear();
            }}
            class="w-full min-h-11 md:min-h-0 py-1 text-nano font-bold text-theme-text hover:underline uppercase font-header tracking-tighter transition-colors"
          >
            Clear All
          </button>
        </div>
      {/if}
    </div>
  {/if}
</div>
