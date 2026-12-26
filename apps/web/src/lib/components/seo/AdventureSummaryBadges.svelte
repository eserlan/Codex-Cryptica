<script lang="ts">
  import type {
    AdventureBadgeClockView,
    AdventureBadgeDiscoveryItem,
    AdventureBadgeLocationItem,
    AdventureBadgeView,
  } from "generator-engine/adventure-scenario-map";

  let {
    badges,
    groups,
  }: {
    badges: AdventureBadgeView | null;
    groups?: readonly ("clock" | "locations" | "discoveries")[];
  } = $props();

  const showClock = $derived(
    Boolean(badges?.clock) && (!groups || groups.includes("clock")),
  );
  const showLocations = $derived(
    Boolean(badges?.locations.length) &&
      (!groups || groups.includes("locations")),
  );
  const showDiscoveries = $derived(
    Boolean(badges?.discoveries.length) &&
      (!groups || groups.includes("discoveries")),
  );
  const hasAnyVisible = $derived(showClock || showLocations || showDiscoveries);

  function clockChips(clock: AdventureBadgeClockView): string[] {
    return [
      clock.lengthLabel ? `Length: ${clock.lengthLabel}` : "",
      clock.fastestRouteLabel
        ? `Fastest route: ${clock.fastestRouteLabel}`
        : "",
      clock.spareBudgetLabel ? `Spare budget: ${clock.spareBudgetLabel}` : "",
      clock.delayCostLabel ? `Long delay: ${clock.delayCostLabel}` : "",
      clock.stepsLabel ?? "",
      clock.trigger ? `Trigger: ${clock.trigger}` : "",
      clock.note ?? "",
    ].filter(Boolean);
  }
</script>

{#snippet clockGroup(clock: AdventureBadgeClockView)}
  <div
    class="flex flex-wrap items-center gap-2 rounded-xl border border-theme-border/50 bg-theme-bg/50 px-3 py-2 text-xs text-theme-text"
    data-adventure-badge-group="clock"
    aria-label="Adventure clock summary"
  >
    <span
      class="inline-flex items-center gap-1 rounded-full border border-theme-primary/40 bg-theme-primary/10 px-2.5 py-0.5 font-header font-bold uppercase tracking-wider text-theme-text"
    >
      <span class="icon-[lucide--clock] h-3.5 w-3.5" aria-hidden="true"></span>
      {clock.modeLabel}
    </span>
    {#each clockChips(clock) as chip (chip)}
      <span
        class="rounded-full border border-theme-border/60 bg-theme-surface/50 px-2.5 py-0.5"
      >
        {chip}
      </span>
    {/each}
  </div>
{/snippet}

{#snippet locationGroup(locations: AdventureBadgeLocationItem[])}
  <div
    class="grid gap-2 sm:grid-cols-2"
    data-adventure-badge-group="locations"
    aria-label="Key locations summary"
  >
    {#each locations as loc (loc.id)}
      <div
        class="flex flex-col gap-1.5 rounded-xl border border-theme-border/50 bg-theme-bg/50 p-3 text-xs text-theme-text"
      >
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="font-header font-bold text-sm">{loc.name}</span>
          <span
            class="rounded-full border border-theme-border/60 px-2 py-0.5 text-nano"
          >
            Act {loc.act}
          </span>
          {#if loc.isEntry}
            <span
              class="inline-flex items-center gap-1 rounded-full border border-theme-primary/50 bg-theme-primary/10 px-2 py-0.5 text-nano text-theme-text"
            >
              <span class="icon-[lucide--map-pin] h-3 w-3" aria-hidden="true"
              ></span>
              Entry
            </span>
          {/if}
          {#if loc.isCrucible}
            <span
              class="inline-flex items-center gap-1 rounded-full border border-theme-accent/50 bg-theme-accent/10 px-2 py-0.5 text-nano text-theme-text"
            >
              <span class="icon-[lucide--flame] h-3 w-3" aria-hidden="true"
              ></span>
              Climax
            </span>
          {/if}
          {#if loc.detailState === "horizon"}
            <span
              class="rounded-full border border-dashed border-theme-border px-2 py-0.5 text-nano"
            >
              Horizon
            </span>
          {/if}
        </div>
        {#if loc.gatedBy}
          <div class="inline-flex items-center gap-1 text-theme-text">
            <span
              class="icon-[lucide--lock] h-3.5 w-3.5 shrink-0"
              aria-hidden="true"
            ></span>
            <span>Gated by: {loc.gatedBy}</span>
          </div>
        {/if}
        {#if loc.connectsTo.length > 0}
          <div class="inline-flex items-center gap-1 text-theme-text">
            <span
              class="icon-[lucide--compass] h-3.5 w-3.5 shrink-0"
              aria-hidden="true"
            ></span>
            <span>Connects to: {loc.connectsTo.join(", ")}</span>
          </div>
        {/if}
      </div>
    {/each}
  </div>
{/snippet}

{#snippet discoveryGroup(discoveries: AdventureBadgeDiscoveryItem[])}
  <div
    class="space-y-1.5 rounded-xl border border-theme-border/50 bg-theme-bg/50 p-3 text-xs text-theme-text"
    data-adventure-badge-group="discoveries"
    aria-label="Discovery wiring summary"
  >
    {#each discoveries as disc (disc.id)}
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span class="inline-flex items-center gap-1 font-header font-bold">
          <span
            class="icon-[lucide--key-round] h-3.5 w-3.5 text-theme-text"
            aria-hidden="true"
          ></span>
          {disc.title}
        </span>
        {#if disc.foundAt.length > 0}
          <span class="text-theme-text">
            Found at: {disc.foundAt.join(", ")}
          </span>
        {/if}
        {#if disc.opens}
          <span class="text-theme-text">Opens: {disc.opens}</span>
        {/if}
      </div>
    {/each}
  </div>
{/snippet}

{#if badges && hasAnyVisible}
  <section
    class="mb-6 space-y-3"
    aria-label="Adventure summary badges"
    data-testid="adventure-summary-badges"
  >
    {#if showClock && badges.clock}
      {@render clockGroup(badges.clock)}
    {/if}
    {#if showLocations}
      {@render locationGroup(badges.locations)}
    {/if}
    {#if showDiscoveries}
      {@render discoveryGroup(badges.discoveries)}
    {/if}
  </section>
{/if}
