<script lang="ts" module>
  let nextId = 0;
</script>

<script lang="ts">
  import { vault } from "#lib/stores/vault.svelte.js";
  import { fade } from "svelte/transition";
  import { untrack, onMount } from "svelte";

  let {
    entityId,
    placeholder = "Add label...",
    ariaLabel = "",
  }: {
    entityId: string;
    placeholder?: string;
    ariaLabel?: string;
  } = $props();

  let inputValue = $state("");
  let showSuggestions = $state(false);
  let selectedIndex = $state(-1);
  let statusMessage = $state("");

  // Stable ID for ARIA association
  let id = $state("");
  onMount(() => {
    id = `label-input-${nextId++}`;
  });

  let suggestions = $derived.by(() => {
    const query = inputValue.trim().toLowerCase();
    if (!query) return [];

    // ⚡ Bolt Optimization: Use a Set for O(1) membership checks instead of an array.
    const currentLabelsSet = new Set(
      (vault.entities[entityId]?.labels || []).map((l) => l.toLowerCase()),
    );

    const maxResults = 5;
    const matches: string[] = [];
    const labels = vault.labelIndex;

    for (let i = 0; i < labels.length; i++) {
      const l = labels[i];
      const lowerL = l.toLowerCase();
      if (lowerL.includes(query) && !currentLabelsSet.has(lowerL)) {
        matches.push(l);
        if (matches.length === maxResults) break;
      }
    }
    return matches;
  });

  $effect(() => {
    const trimmed = inputValue.trim();
    const count = suggestions.length;

    untrack(() => {
      if (trimmed) {
        showSuggestions = true;
        if (count > 0) {
          statusMessage = `${count} suggestion${count === 1 ? "" : "s"} available. Use arrow keys to navigate.`;
        } else {
          statusMessage = "";
        }
      } else {
        statusMessage = "";
      }
      selectedIndex = -1;
    });
  });

  /** Clears the box before saving, so that it can't wipe what is typed next. */
  const addLabel = async (label: string) => {
    const target = entityId;
    inputValue = "";
    showSuggestions = false;
    selectedIndex = -1;
    try {
      await vault.addLabel(target, label);
    } catch (error) {
      if (!inputValue && entityId === target) inputValue = label;
      throw error;
    }
  };

  const handleKeydown = async (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const label =
        selectedIndex >= 0 && selectedIndex < suggestions.length
          ? suggestions[selectedIndex]
          : inputValue.trim();
      if (label) {
        await addLabel(label);
      }
    } else if (e.key === "Tab") {
      if (showSuggestions && suggestions.length > 0) {
        e.preventDefault();
        // Use selected item or first item if none selected
        const label =
          selectedIndex >= 0 && selectedIndex < suggestions.length
            ? suggestions[selectedIndex]
            : suggestions[0];
        await addLabel(label);
      }
    } else if (e.key === "ArrowDown") {
      if (showSuggestions && suggestions.length > 0) {
        e.preventDefault();
        selectedIndex = (selectedIndex + 1) % suggestions.length;
      }
    } else if (e.key === "ArrowUp") {
      if (showSuggestions && suggestions.length > 0) {
        e.preventDefault();
        selectedIndex =
          selectedIndex === -1
            ? suggestions.length - 1
            : (selectedIndex - 1 + suggestions.length) % suggestions.length;
      }
    } else if (e.key === "Escape") {
      showSuggestions = false;
      selectedIndex = -1;
    }
  };
</script>

<div class="relative flex-1">
  <div class="sr-only" role="status" aria-live="polite">
    {statusMessage}
  </div>
  <input
    type="text"
    {id}
    data-shortcuts="ignore"
    bind:value={inputValue}
    {placeholder}
    aria-label={ariaLabel || placeholder}
    role="combobox"
    aria-autocomplete="list"
    aria-expanded={showSuggestions && suggestions.length > 0}
    aria-controls={showSuggestions && suggestions.length > 0
      ? `${id}-listbox`
      : undefined}
    aria-activedescendant={showSuggestions && selectedIndex >= 0
      ? `${id}-option-${selectedIndex}`
      : undefined}
    onkeydown={handleKeydown}
    onfocus={() => (showSuggestions = true)}
    onblur={() => setTimeout(() => (showSuggestions = false), 200)}
    class="touch-target w-full bg-theme-bg/50 border border-theme-border rounded px-2 py-1.5 text-xs text-theme-text outline-none focus:border-theme-primary focus:ring-2 focus:ring-theme-primary/20 transition-all font-mono placeholder-theme-muted/50"
  />

  {#if showSuggestions && suggestions.length > 0}
    <div
      id="{id}-listbox"
      role="listbox"
      class="absolute bottom-full left-0 mb-1 w-full bg-theme-surface border border-theme-border rounded shadow-xl z-30 overflow-hidden"
      transition:fade={{ duration: 100 }}
    >
      {#each suggestions as _label, i}
        <button
          type="button"
          id="{id}-option-{i}"
          role="option"
          aria-selected={i === selectedIndex}
          onclick={() => addLabel(_label)}
          class="w-full px-2 py-2 text-left text-xs font-mono transition-colors border-b border-theme-border/50 last:border-0
            {i === selectedIndex
            ? 'bg-theme-primary/20 text-theme-primary'
            : 'text-theme-muted hover:bg-theme-primary/10 hover:text-theme-primary'}"
        >
          {_label}
        </button>
      {/each}
    </div>
  {/if}
</div>
