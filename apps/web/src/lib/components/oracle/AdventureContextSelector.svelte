<script lang="ts">
  import type { OracleAdventureContextSelection } from "#lib/stores/oracle/adventure-context-selection.svelte.js";
  import AdventureContextMenu from "./AdventureContextMenu.svelte";

  let {
    selectionHelper,
    blocked = false,
  }: {
    selectionHelper: OracleAdventureContextSelection;
    blocked?: boolean;
  } = $props();

  let open = $state(false);
  let containerEl = $state<HTMLDivElement | null>(null);
  let triggerEl = $state<HTMLButtonElement | null>(null);

  const adventures = $derived(selectionHelper.availableAdventures);
  const selection = $derived(selectionHelper.selection);
  const adventureById = $derived(new Map(adventures.map((a) => [a.id, a])));
  const autoTarget = $derived(
    adventures.find((a) => a.isDefaultAuto) ?? adventures[0] ?? null,
  );
  const validSelectedIds = $derived(
    selection.selectedIds.filter((id) => adventureById.has(id)),
  );
  const selectedIdSet = $derived(new Set(validSelectedIds));

  const pillLabel = $derived.by(() => {
    if (selection.mode === "off") return "Adventure: Off";
    if (selection.mode === "auto") {
      return autoTarget ? `Auto: ${autoTarget.title}` : "Adventure: Auto";
    }
    if (validSelectedIds.length === 0) return "Adventure: Off";
    if (validSelectedIds.length === 1) {
      const match = adventureById.get(validSelectedIds[0]);
      return match ? match.title : "1 adventure";
    }
    return `${validSelectedIds.length} adventures`;
  });

  const isActive = $derived(
    selection.mode === "auto" ||
      (selection.mode === "custom" && validSelectedIds.length > 0),
  );

  function closeMenu(restoreFocus = false) {
    open = false;
    if (restoreFocus) {
      queueMicrotask(() => triggerEl?.focus());
    }
  }

  function togglePopover() {
    if (open) {
      closeMenu(true);
      return;
    }
    open = true;
    void selectionHelper.refreshAvailable();
  }

  $effect(() => {
    if (!open) return;
    function handleWindowClick(event: MouseEvent) {
      if (containerEl && !containerEl.contains(event.target as Node)) {
        closeMenu(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
      }
    }
    window.addEventListener("mousedown", handleWindowClick);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handleWindowClick);
      window.removeEventListener("keydown", handleKeyDown);
    };
  });
</script>

{#if !blocked && adventures.length > 0}
  <div
    bind:this={containerEl}
    class="relative mb-2 flex items-center"
    data-testid="oracle-adventure-context-selector"
  >
    <button
      bind:this={triggerEl}
      type="button"
      onclick={togglePopover}
      aria-expanded={open}
      aria-haspopup="menu"
      class="inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors {isActive
        ? 'border-theme-primary bg-theme-surface text-theme-text hover:border-theme-primary'
        : 'border-theme-text/75 bg-theme-bg/50 text-theme-text'}"
      title="Select which Adventure Play context the Oracle can read (provisional, read-only)"
    >
      <span
        class="icon-[lucide--scroll-text] h-3.5 w-3.5 shrink-0 {isActive
          ? 'text-theme-primary'
          : 'text-theme-muted'}"
        aria-hidden="true"
      ></span>
      <span class="truncate max-w-[14rem]">{pillLabel}</span>
      <span
        class="icon-[lucide--chevron-down] h-3.5 w-3.5 shrink-0 text-theme-muted"
        aria-hidden="true"
      ></span>
    </button>

    {#if open}
      <AdventureContextMenu
        {selectionHelper}
        {adventures}
        mode={selection.mode}
        {selectedIdSet}
        autoTitle={autoTarget ? `: ${autoTarget.title}` : ""}
        onClose={() => closeMenu(true)}
      />
    {/if}
  </div>
{/if}
