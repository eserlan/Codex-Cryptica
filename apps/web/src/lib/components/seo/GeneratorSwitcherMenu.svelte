<script lang="ts">
  import { basePath } from "#lib/utils/base-path.js";
  import { browser } from "$app/env";
  import { fade } from "svelte/transition";
  import { publicThemeStore } from "#lib/stores/public-theme.svelte.js";
  import { readStoredWorldThemeId } from "#lib/theme/theme-dom.js";
  import {
    generatorPath,
    groupGeneratorCatalogue,
  } from "#lib/content/generator-catalogue.js";

  const cleanBase = basePath();
  let { canonicalPath, eyebrow }: { canonicalPath?: string; eyebrow: string } =
    $props();

  // Paths that only make sense in a fantasy context
  const FANTASY_ONLY = new Set([
    "/generators/dnd-npc",
    "/generators/fantasy-names",
    "/generators/item",
    "/generators/magic-item",
    "/generators/kingdom",
    "/generators/pantheon-generator",
    "/generators/god-generator",
    "/generators/tavern",
    "/generators/dark-fantasy-faction",
  ]);

  // Paths specific to the horror/vampire theme
  const HORROR_ONLY = new Set(["/generators/vampire-clan"]);

  // Nomad clans are a cyberpunk road-faction concept, not a nautical or
  // cosmic-horror one.
  const NOMAD_CLAN_EXCLUDED_THEMES = new Set(["pirate", "cosmic_horror"]);

  const GENERATOR_GROUPS = groupGeneratorCatalogue().map((group) => ({
    label: group.label,
    items: group.items.map((entry) => ({
      label: entry.label,
      path: generatorPath(entry.slug),
    })),
  }));

  const visibleGroups = $derived.by(() => {
    const themeId = publicThemeStore.themeId ?? readStoredWorldThemeId();
    const isFantasy = themeId === "fantasy" || themeId === "workspace";
    const isHorror = themeId === "horror" || themeId === "vampire";

    // ⚡ Bolt Optimization: Replace chained .map().filter() with an imperative loop
    // to avoid intermediate array allocations during reactive updates.
    const result: typeof GENERATOR_GROUPS = [];
    for (const group of GENERATOR_GROUPS) {
      const filteredItems: (typeof GENERATOR_GROUPS)[number]["items"] = [];
      for (const item of group.items) {
        let keep = true;
        if (!isFantasy) {
          if (FANTASY_ONLY.has(item.path)) keep = false;
          else if (HORROR_ONLY.has(item.path)) keep = isHorror;
          else if (
            item.path === "/generators/nomad-clan" &&
            NOMAD_CLAN_EXCLUDED_THEMES.has(themeId)
          ) {
            keep = false;
          }
        }
        if (keep) filteredItems.push(item);
      }
      if (filteredItems.length > 0) {
        result.push({ ...group, items: filteredItems });
      }
    }
    return result;
  });

  let showGeneratorMenu = $state(false);
  let menuButtonEl = $state<HTMLButtonElement | null>(null);
  let menuEl = $state<HTMLDivElement | null>(null);

  function handleMenuKeydown(e: KeyboardEvent) {
    if (e.key === "Escape") showGeneratorMenu = false;
  }

  function handleOutsideClick(e: MouseEvent) {
    if (
      menuButtonEl &&
      menuEl &&
      !menuButtonEl.contains(e.target as Node) &&
      !menuEl.contains(e.target as Node)
    ) {
      showGeneratorMenu = false;
    }
  }

  $effect(() => {
    if (browser && showGeneratorMenu) {
      document.addEventListener("click", handleOutsideClick);
      document.addEventListener("keydown", handleMenuKeydown);
      return () => {
        document.removeEventListener("click", handleOutsideClick);
        document.removeEventListener("keydown", handleMenuKeydown);
      };
    }
  });
</script>

<div class="relative mb-4">
  <button
    type="button"
    id="generator-switcher-btn"
    bind:this={menuButtonEl}
    onclick={() => (showGeneratorMenu = !showGeneratorMenu)}
    aria-haspopup="true"
    aria-expanded={showGeneratorMenu}
    class="inline-flex items-center gap-2 px-3 py-2 rounded-full text-sm font-mono font-medium bg-theme-primary/10 border border-theme-primary/20 text-theme-text hover:bg-theme-primary/20 transition-colors"
  >
    <span class="icon-[lucide--wand-sparkles] w-4 h-4" aria-hidden="true"
    ></span>
    {eyebrow}
    <span
      class="icon-[lucide--chevron-down] w-4 h-4 transition-transform {showGeneratorMenu
        ? 'rotate-180'
        : ''}"
      aria-hidden="true"
    ></span>
  </button>

  {#if showGeneratorMenu}
    <div
      bind:this={menuEl}
      transition:fade={{ duration: 100 }}
      class="absolute left-0 top-full mt-1.5 z-50 w-64 max-h-[70vh] overflow-y-auto rounded-xl border border-theme-border/60 bg-theme-surface shadow-xl backdrop-blur-sm"
      role="menu"
      aria-labelledby="generator-switcher-btn"
    >
      {#each visibleGroups as group (group.label)}
        <div class="px-3 pt-3 pb-1">
          <p
            class="text-xs font-bold uppercase tracking-wider text-theme-text font-header mb-1.5"
          >
            {group.label}
          </p>
          {#each group.items as item (item.path)}
            {@const isCurrent =
              canonicalPath === item.path ||
              canonicalPath?.startsWith(item.path + "/")}
            <a
              href="{cleanBase}{item.path}"
              role="menuitem"
              onclick={() => (showGeneratorMenu = false)}
              class="flex items-center gap-2 px-2 py-2 rounded-lg text-base font-medium transition-colors {isCurrent
                ? 'text-theme-text bg-theme-primary/10'
                : 'text-theme-text hover:bg-theme-surface/80'}"
            >
              {#if isCurrent}
                <span
                  class="icon-[lucide--check] w-4 h-4 text-theme-text shrink-0"
                  aria-hidden="true"
                ></span>
              {:else}
                <span class="w-4 h-4 shrink-0"></span>
              {/if}
              {item.label}
            </a>
          {/each}
        </div>
      {/each}
      <div class="px-3 py-2 mt-1 border-t border-theme-border/40">
        <a
          href="{cleanBase}/generators"
          role="menuitem"
          onclick={() => (showGeneratorMenu = false)}
          class="flex items-center gap-2 px-2 py-2 rounded-lg text-base font-medium text-theme-text hover:bg-theme-surface/80 transition-colors"
        >
          <span
            class="icon-[lucide--layout-grid] w-4 h-4 shrink-0"
            aria-hidden="true"
          ></span>
          All generators
        </a>
      </div>
    </div>
  {/if}
</div>
