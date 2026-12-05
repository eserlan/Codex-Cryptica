<script lang="ts">
  import type {
    ConflictResolution,
    PromotionCategory,
    VaultPromotionCandidate,
  } from "#lib/services/adventure/adventure-vault-promotion.js";
  import AdventurePromoteCandidateRow from "./AdventurePromoteCandidateRow.svelte";

  const CATEGORIES: {
    id: PromotionCategory;
    label: string;
    icon: string;
  }[] = [
    { id: "person", label: "People", icon: "icon-[lucide--user]" },
    { id: "place", label: "Places", icon: "icon-[lucide--map-pin]" },
    {
      id: "fact",
      label: "Facts & Discoveries",
      icon: "icon-[lucide--sparkles]",
    },
    { id: "chronicle", label: "Chronicle", icon: "icon-[lucide--scroll-text]" },
  ];

  let {
    candidates,
    selectedMap,
    resolutionMap,
    busy,
    onToggle,
    onResolutionChange,
  }: {
    candidates: VaultPromotionCandidate[];
    selectedMap: Record<string, boolean>;
    resolutionMap: Record<string, ConflictResolution>;
    busy: boolean;
    onToggle: (key: string) => void;
    onResolutionChange: (key: string, resolution: ConflictResolution) => void;
  } = $props();

  let activeCategory = $state<PromotionCategory | "all">("all");

  const visibleCategories = $derived(
    CATEGORIES.map((cat) => ({
      ...cat,
      count: candidates.filter((c) => c.category === cat.id).length,
    })).filter((cat) => cat.count > 0),
  );

  const groupedCandidates = $derived(
    CATEGORIES.filter(
      (group) => activeCategory === "all" || activeCategory === group.id,
    )
      .map((group) => ({
        ...group,
        items: candidates.filter((c) => c.category === group.id),
      }))
      .filter((group) => group.items.length > 0),
  );
</script>

{#if candidates.length === 0}
  <div
    class="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-12 text-center"
    data-testid="promote-empty-state"
  >
    <span
      aria-hidden="true"
      class="icon-[lucide--book-up] h-8 w-8 text-theme-muted"
    ></span>
    <p class="text-sm font-medium text-theme-text">
      Nothing new to promote from this adventure yet.
    </p>
    <p class="max-w-sm text-xs text-theme-text">
      Unlinked NPCs, visited places, player-visible discoveries, and your
      session chronicle will appear here as you play.
    </p>
  </div>
{:else}
  <div
    class="flex flex-wrap items-center gap-1.5 border-b border-theme-border px-5 py-2.5"
  >
    <button
      type="button"
      class={[
        "rounded-full px-2.5 py-1 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary",
        activeCategory === "all"
          ? "bg-theme-primary text-theme-on-primary"
          : "border border-theme-text bg-theme-bg text-theme-text hover:bg-theme-primary/10",
      ]}
      onclick={() => (activeCategory = "all")}
    >
      All ({candidates.length})
    </button>
    {#each visibleCategories as cat (cat.id)}
      <button
        type="button"
        class={[
          "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary",
          activeCategory === cat.id
            ? "bg-theme-primary text-theme-on-primary"
            : "border border-theme-text bg-theme-bg text-theme-text hover:bg-theme-primary/10",
        ]}
        onclick={() => (activeCategory = cat.id)}
      >
        <span aria-hidden="true" class="{cat.icon} h-3.5 w-3.5"></span>
        <span>{cat.label} ({cat.count})</span>
      </button>
    {/each}
  </div>

  <div class="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
    {#each groupedCandidates as group (group.id)}
      <section class="space-y-2.5">
        <h3
          class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-theme-text"
        >
          <span aria-hidden="true" class="{group.icon} h-3.5 w-3.5"></span>
          <span>{group.label}</span>
        </h3>
        <ul class="space-y-2">
          {#each group.items as candidate (candidate.key)}
            <AdventurePromoteCandidateRow
              {candidate}
              checked={Boolean(selectedMap[candidate.key])}
              resolution={resolutionMap[candidate.key] ?? "merge"}
              {busy}
              onToggle={() => onToggle(candidate.key)}
              onResolutionChange={(next) =>
                onResolutionChange(candidate.key, next)}
            />
          {/each}
        </ul>
      </section>
    {/each}
  </div>
{/if}
