<script lang="ts">
  import type {
    AdventureContextEntrySummary,
    AdventureContextMode,
    OracleAdventureContextSelection,
  } from "#lib/stores/oracle/adventure-context-selection.svelte.js";

  const PAGE_SIZE = 20;

  let {
    selectionHelper,
    adventures,
    mode,
    selectedIdSet,
    autoTitle,
    onClose,
  }: {
    selectionHelper: OracleAdventureContextSelection;
    adventures: AdventureContextEntrySummary[];
    mode: AdventureContextMode;
    selectedIdSet: ReadonlySet<string>;
    autoTitle: string;
    onClose: () => void;
  } = $props();

  let menuEl = $state<HTMLDivElement | null>(null);
  let visibleCount = $state(PAGE_SIZE);

  const visibleAdventures = $derived(adventures.slice(0, visibleCount));
  const remainingCount = $derived(
    Math.max(0, adventures.length - visibleAdventures.length),
  );

  $effect(() => {
    const firstItem =
      menuEl?.querySelector<HTMLButtonElement>('[role^="menuitem"]');
    firstItem?.focus();
  });

  function handleMenuKeyDown(event: KeyboardEvent) {
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    const items = Array.from(
      menuEl?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [],
    );
    if (items.length === 0) return;

    event.preventDefault();
    const currentIndex = items.indexOf(
      document.activeElement as HTMLButtonElement,
    );
    let nextIndex = 0;
    if (event.key === "ArrowDown") {
      nextIndex = currentIndex >= 0 ? (currentIndex + 1) % items.length : 0;
    } else if (event.key === "ArrowUp") {
      nextIndex =
        currentIndex >= 0
          ? (currentIndex - 1 + items.length) % items.length
          : items.length - 1;
    } else if (event.key === "End") {
      nextIndex = items.length - 1;
    }
    items[nextIndex]?.focus();
  }
</script>

<div
  bind:this={menuEl}
  role="menu"
  aria-label="Adventure Play Context"
  tabindex="-1"
  onkeydown={handleMenuKeyDown}
  class="absolute bottom-full left-0 z-30 mb-1.5 w-72 rounded-lg border border-theme-border bg-theme-surface p-1.5 shadow-xl"
>
  <div class="px-2 py-1 text-xs font-medium text-theme-text">
    Adventure Play context (read-only)
  </div>

  <button
    type="button"
    role="menuitemradio"
    aria-checked={mode === "auto"}
    onclick={() => {
      selectionHelper.setMode("auto");
      onClose();
    }}
    class="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs text-theme-text hover:bg-theme-bg/50"
  >
    <span class="truncate">Auto (most recent{autoTitle})</span>
    {#if mode === "auto"}
      <span
        class="icon-[lucide--check] h-3.5 w-3.5 shrink-0 text-theme-primary"
        aria-hidden="true"
      ></span>
    {/if}
  </button>

  <button
    type="button"
    role="menuitemradio"
    aria-checked={mode === "off"}
    onclick={() => {
      selectionHelper.setMode("off");
      onClose();
    }}
    class="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs text-theme-text hover:bg-theme-bg/50"
  >
    <span>Off (Vault canon only)</span>
    {#if mode === "off"}
      <span
        class="icon-[lucide--check] h-3.5 w-3.5 shrink-0 text-theme-primary"
        aria-hidden="true"
      ></span>
    {/if}
  </button>

  <div class="my-1 border-t border-theme-border"></div>

  <div class="max-h-48 overflow-y-auto">
    {#each visibleAdventures as adv (adv.id)}
      {@const checked = mode === "custom" && selectedIdSet.has(adv.id)}
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={checked}
        onclick={() => selectionHelper.toggleAdventure(adv.id)}
        class="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs text-theme-text hover:bg-theme-bg/50"
      >
        <span class="truncate">{adv.title}</span>
        <span class="flex shrink-0 items-center gap-1.5">
          <span class="text-xs text-theme-text">{adv.status}</span>
          {#if checked}
            <span
              class="icon-[lucide--check] h-3.5 w-3.5 text-theme-primary"
              aria-hidden="true"
            ></span>
          {/if}
        </span>
      </button>
    {/each}
    {#if remainingCount > 0}
      <button
        type="button"
        role="menuitem"
        onclick={() => (visibleCount += PAGE_SIZE)}
        class="mt-1 flex w-full items-center justify-center rounded px-2 py-1 text-xs font-medium text-theme-text hover:bg-theme-bg/50"
      >
        Show more ({remainingCount} remaining)
      </button>
    {/if}
  </div>
</div>
