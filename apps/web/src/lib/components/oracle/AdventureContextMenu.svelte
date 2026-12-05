<script lang="ts">
  import type {
    AdventureContextEntrySummary,
    AdventureContextMode,
    OracleAdventureContextSelection,
  } from "#lib/stores/oracle/adventure-context-selection.svelte.js";

  let {
    selectionHelper,
    adventures,
    mode,
    selectedIds,
    autoTitle,
    onClose,
  }: {
    selectionHelper: OracleAdventureContextSelection;
    adventures: AdventureContextEntrySummary[];
    mode: AdventureContextMode;
    selectedIds: string[];
    autoTitle: string;
    onClose: () => void;
  } = $props();
</script>

<div
  role="menu"
  aria-label="Adventure Play Context"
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
    {#each adventures as adv (adv.id)}
      {@const checked = mode === "custom" && selectedIds.includes(adv.id)}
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
  </div>
</div>
