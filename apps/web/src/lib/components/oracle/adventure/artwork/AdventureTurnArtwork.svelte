<script lang="ts">
  import type { ArtworkDisplayService } from "#lib/services/adventure/artwork/artwork-display-service.js";
  import type { NpcPortraitSelection } from "#lib/services/adventure/artwork/npc-portrait-selection.js";
  import type {
    TurnArtworkReveal,
    TurnNpcReveal,
  } from "#lib/services/adventure/artwork/turn-artwork-reveals.js";
  import AdventureInlineNpcPortrait from "./AdventureInlineNpcPortrait.svelte";
  import AdventureSceneArtwork from "./AdventureSceneArtwork.svelte";
  import AdventureTurnArtworkCallout from "./AdventureTurnArtworkCallout.svelte";

  let {
    reveal,
    display,
    resolve,
    alwaysShowCards = false,
  }: {
    reveal: TurnArtworkReveal;
    display: ArtworkDisplayService;
    resolve: (path: string) => Promise<string | undefined> | string | undefined;
    alwaysShowCards?: boolean;
  } = $props();

  const noop = () => {};

  type ArtworkSelection =
    | NonNullable<TurnArtworkReveal["location"]>["selection"]
    | NpcPortraitSelection;

  function makeLoader(
    selection: ArtworkSelection,
    variant: "preview" | "display",
  ) {
    return async (signal: AbortSignal) => {
      if (selection.kind === "catalogue") {
        return display.load(selection.asset, signal, variant);
      }
      const url = await resolve(selection.image);
      return url ? { url, release: noop } : null;
    };
  }

  function locationProps(loc: NonNullable<TurnArtworkReveal["location"]>) {
    const isCat = loc.selection.kind === "catalogue";
    return {
      subjectKey: loc.selection.subjectKey,
      title: loc.name,
      alt: loc.selection.alt,
      credit:
        loc.selection.kind === "catalogue"
          ? loc.selection.asset.provenance.attribution
          : undefined,
      aiIllustration: isCat,
      load: makeLoader(loc.selection, "preview"),
      loadFull: isCat ? makeLoader(loc.selection, "display") : undefined,
    };
  }

  function npcProps(npc: TurnNpcReveal) {
    const sel = npc.selection;
    const isCat = sel.kind === "catalogue";
    return {
      name: sel.name,
      subjectType: sel.subjectType,
      subjectKey: sel.subjectType === "monster" ? sel.subjectKey : undefined,
      alt: sel.alt,
      aiLabel: isCat ? sel.aiLabel : undefined,
      credits: isCat ? sel.credits : undefined,
      description: sel.description,
      load: makeLoader(sel, "preview"),
      loadFull: isCat ? makeLoader(sel, "display") : undefined,
    };
  }

  const characters = $derived([...reveal.npcs, ...(reveal.monsters ?? [])]);
  const hasArtwork = $derived(
    Boolean(reveal.location) || characters.length > 0,
  );
</script>

{#snippet locationCard(loc: NonNullable<TurnArtworkReveal["location"]>)}
  {@const scene = locationProps(loc)}
  <div class="space-y-1">
    <p class="text-xs font-medium text-theme-text">
      {loc.name}
    </p>
    <div class="max-w-[260px] sm:max-w-md">
      {#key scene.subjectKey}
        <AdventureSceneArtwork {...scene} compact />
      {/key}
    </div>
  </div>
{/snippet}

{#snippet locationCallout(loc: NonNullable<TurnArtworkReveal["location"]>)}
  {@const scene = locationProps(loc)}
  {#key scene.subjectKey}
    <AdventureTurnArtworkCallout
      kind="location"
      name={loc.name}
      alt={scene.alt}
      title={scene.title}
      subtitle={scene.aiIllustration
        ? `AI illustration${scene.credit ? ` · ${scene.credit}` : ""}`
        : undefined}
      preview={scene.load}
      loadFull={scene.loadFull}
    />
  {/key}
{/snippet}

{#snippet npcCallout(npc: TurnNpcReveal)}
  {@const props = npcProps(npc)}
  <AdventureTurnArtworkCallout
    kind={props.subjectType ?? "npc"}
    subjectKey={props.subjectKey}
    name={props.name}
    alt={props.alt}
    title={props.name}
    subtitle={[props.aiLabel, props.credits]
      .filter((part) => Boolean(part))
      .join(" · ") || undefined}
    description={props.description}
    cue={npc.reason === "entered" ? "enters" : "returns"}
    preview={props.load}
    loadFull={props.loadFull}
  />
{/snippet}

{#snippet compactCallouts()}
  <div
    class="hidden flex-wrap items-center pt-1 @4xl:flex"
    data-testid="adventure-turn-artwork-compact"
  >
    {#if reveal.location}
      {@render locationCallout(reveal.location)}
    {/if}
    {#each characters as npc (npc.id)}
      {@render npcCallout(npc)}
    {/each}
  </div>
{/snippet}

{#snippet fullArtworkCards()}
  <div
    class={alwaysShowCards
      ? "space-y-2.5 pt-1"
      : "space-y-2.5 pt-1 @4xl:hidden"}
    data-testid="adventure-turn-artwork"
  >
    {#if reveal.location}
      {@render locationCard(reveal.location)}
    {/if}
    {#if characters.length > 0}
      <div class="flex flex-wrap gap-2">
        {#each characters as npc (npc.id)}
          <AdventureInlineNpcPortrait {...npcProps(npc)} />
        {/each}
      </div>
    {/if}
  </div>
{/snippet}

{#if hasArtwork}
  {@render fullArtworkCards()}
  {#if !alwaysShowCards}
    {@render compactCallouts()}
  {/if}
{/if}
