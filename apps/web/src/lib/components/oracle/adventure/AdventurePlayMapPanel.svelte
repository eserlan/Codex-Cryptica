<script lang="ts">
  import type { AdventureScenarioMapProjection } from "generator-engine/adventure-scenario-map";

  type MapComponent =
    (typeof import("#lib/components/seo/AdventureScenarioMap.svelte"))["default"];

  let {
    projection,
    title,
    compact = false,
    defaultOpen = false,
    heading = "Map",
  }: {
    projection: AdventureScenarioMapProjection | null;
    title?: string;
    compact?: boolean;
    defaultOpen?: boolean;
    heading?: string;
  } = $props();

  let userExpanded = $state<boolean | null>(null);
  const expanded = $derived(userExpanded ?? defaultOpen);
  let MapComponentRef = $state<MapComponent | null>(null);
  let loadStatus = $state<"idle" | "loading" | "ready" | "error">("idle");
  let retryAttempt = $state(0);

  $effect(() => {
    void retryAttempt;
    if (!expanded || !projection) return;
    if (MapComponentRef) {
      loadStatus = "ready";
      return;
    }
    let active = true;
    loadStatus = "loading";
    void import("#lib/components/seo/AdventureScenarioMap.svelte")
      .then((mod) => {
        if (!active) return;
        MapComponentRef = mod.default;
        loadStatus = "ready";
      })
      .catch(() => {
        if (!active) return;
        loadStatus = "error";
      });
    return () => {
      active = false;
    };
  });
</script>

{#if projection}
  <details
    class="group rounded-xl border border-theme-border/60 bg-theme-bg/50 text-theme-text"
    data-testid="adventure-play-map-panel"
    open={expanded}
    ontoggle={(event) => {
      userExpanded = event.currentTarget.open;
    }}
  >
    <summary
      class="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-theme-text transition-colors hover:bg-theme-surface/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-theme-primary [&::-webkit-details-marker]:hidden"
    >
      <span class="flex min-w-0 items-center gap-2">
        <span class="icon-[lucide--map] h-4 w-4 shrink-0" aria-hidden="true"
        ></span>
        <span class="truncate">{heading}</span>
      </span>
      <span
        class="icon-[lucide--chevron-down] h-4 w-4 shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
        aria-hidden="true"
      ></span>
    </summary>
    <div class="border-t border-theme-border/50 p-2.5">
      {#if loadStatus === "error"}
        <div
          class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-theme-border/60 bg-theme-surface/60 px-3 py-2 text-xs text-theme-text"
          role="alert"
        >
          <span>Couldn't load the map right now.</span>
          <button
            type="button"
            class="min-h-9 rounded-md border border-theme-primary px-2.5 py-1 text-xs font-medium text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
            onclick={() => (retryAttempt += 1)}
          >
            Retry
          </button>
        </div>
      {:else if MapComponentRef}
        {@const ScenarioMap = MapComponentRef}
        <ScenarioMap {projection} {title} {compact} />
      {:else if loadStatus === "loading"}
        <p class="py-3 text-center text-xs text-theme-text" role="status">
          Loading map…
        </p>
      {/if}
    </div>
  </details>
{/if}
