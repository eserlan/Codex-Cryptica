<script lang="ts">
  import AdventureClockReadout from "#lib/components/oracle/adventure/AdventureClockReadout.svelte";
  import AdventureHorizonBadge from "#lib/components/oracle/adventure/AdventureHorizonBadge.svelte";
  import AdventurePlayMapPanel from "#lib/components/oracle/adventure/AdventurePlayMapPanel.svelte";
  import AdventureTurnArtwork from "#lib/components/oracle/adventure/artwork/AdventureTurnArtwork.svelte";
  import type { ArtworkDisplayService } from "#lib/services/adventure/artwork/artwork-display-service.js";
  import { toTurnArtworkReveal } from "./solo-adventure-artwork.svelte.js";
  import type { SoloPlayerView } from "./solo-player-types.js";

  // Takes only the sanitised player view: never the session or the manager.
  let {
    view,
    display,
  }: { view: SoloPlayerView; display: ArtworkDisplayService | null } = $props();

  /** The picture last shown on arriving at the place the player is in now. */
  const locationArtwork = $derived.by(() => {
    const here = view.location?.toLowerCase();
    if (!here) return null;
    const latest = Object.entries(view.artworkByTurn)
      .sort(([a], [b]) => Number(b) - Number(a))
      .find(([, item]) => item.location)?.[1].location;
    return latest?.name.toLowerCase() === here
      ? toTurnArtworkReveal({ location: latest, npcs: [], monsters: [] })
      : null;
  });
  const people = $derived(
    view.knownPeople.filter((person) => person.presentHere),
  );
  const goals = $derived([
    ...view.objectives,
    ...view.leads
      .filter((lead) => lead.status === "open")
      .map((lead) => ({ id: lead.id, text: lead.title })),
  ]);
</script>

{#snippet list(title: string, items: Array<{ id: string; text: string }>)}
  <section class="space-y-1.5">
    <h3 class="text-xs font-semibold tracking-wide text-theme-text uppercase">
      {title}
    </h3>
    <ul class="space-y-1 text-sm text-theme-text">
      {#each items as item (item.id)}
        <li class="break-words">{item.text}</li>
      {/each}
    </ul>
  </section>
{/snippet}

<aside
  aria-label="Current scene"
  data-testid="solo-scene-panel"
  class="adventure-scrollbar hidden space-y-4 @4xl:block @4xl:w-80 @4xl:shrink-0 @4xl:overflow-y-auto @4xl:border-r @4xl:border-theme-border @4xl:bg-theme-surface/40 @4xl:p-4 @6xl:w-96"
>
  {#if locationArtwork && display}
    <AdventureTurnArtwork
      reveal={locationArtwork}
      {display}
      resolve={() => undefined}
      alwaysShowCards
    />
  {:else if view.location}
    <h3 class="font-header text-base font-bold text-theme-text">
      {view.location}
    </h3>
  {/if}
  {#if view.situation}
    <p class="text-sm leading-relaxed text-theme-text">{view.situation}</p>
  {/if}
  {#if view.clock || view.isUnexpandedHorizon}
    <div class="flex flex-wrap items-center gap-2">
      {#if view.clock}<AdventureClockReadout clock={view.clock} />{/if}
      {#if view.isUnexpandedHorizon}<AdventureHorizonBadge />{/if}
    </div>
  {/if}
  {#if people.length}
    {@render list(
      "People here",
      people.map((person) => ({ id: person.id, text: person.name })),
    )}
  {/if}
  {#if goals.length}{@render list("Objectives", goals)}{/if}
  <AdventurePlayMapPanel
    projection={view.scenarioMap}
    title={view.location ?? undefined}
    compact
  />
</aside>
