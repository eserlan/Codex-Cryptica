<script lang="ts">
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import type { ArtworkDisplayService } from "#lib/services/adventure/artwork/artwork-display-service.js";
  import { artworkPreferences } from "#lib/services/adventure/artwork/artwork-preferences.js";
  import { createDisplayService } from "#lib/services/adventure/artwork/create-display-service.js";
  import { defaultArtworkCatalogue } from "#lib/services/adventure/artwork/default-artwork-catalogue.js";
  import { computeTurnArtworkReveals } from "#lib/services/adventure/artwork/turn-artwork-reveals.js";
  import { themeStore } from "#lib/stores/theme.svelte.js";
  import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import AdventureTurnArtwork from "./artwork/AdventureTurnArtwork.svelte";
  import AdventureNarrativeTurn from "./AdventureNarrativeTurn.svelte";
  import AdventureOocTurn from "./AdventureOocTurn.svelte";
  import { computeTurnSceneTransitions } from "./adventure-scene-transitions.js";

  let { manager }: { manager: AdventureManager } = $props();

  let preferencesEnabled = $state(artworkPreferences.enabled);
  $effect(() => {
    preferencesEnabled = artworkPreferences.enabled;
    return artworkPreferences.subscribe((value) => {
      preferencesEnabled = value;
    });
  });

  const artworkEnabled = $derived(
    featureFlags.isEnabled("adventureArtwork") && preferencesEnabled,
  );
  let artworkDisplay = $state.raw<ArtworkDisplayService | null>(null);
  $effect(() => {
    if (!artworkEnabled) {
      artworkDisplay = null;
      return;
    }
    let resources: ReturnType<typeof createDisplayService> | undefined;
    try {
      resources = createDisplayService(artworkPreferences);
      artworkDisplay = resources.display;
    } catch {
      artworkDisplay = null;
    }
    return () => {
      resources?.destroy();
      artworkDisplay = null;
    };
  });
  let catalogue = $state.raw<readonly ArtworkAsset[] | undefined>(undefined);
  $effect(() => {
    if (!artworkEnabled) {
      catalogue = undefined;
      return;
    }
    const peeked = defaultArtworkCatalogue.peek();
    if (peeked !== null) {
      catalogue = peeked;
      return;
    }
    if (catalogue !== undefined) return;
    let cancelled = false;
    void defaultArtworkCatalogue
      .get()
      .then((assets) => {
        if (!cancelled && assets) catalogue = assets;
      })
      .catch(() => {
        // Optional artwork catalogue; skip silently if unavailable.
      });
    return () => {
      cancelled = true;
    };
  });
  const turnReveals = $derived(
    artworkEnabled
      ? computeTurnArtworkReveals({
          session: manager.session,
          activeVaultId: vault.activeVaultId,
          entities: vault.entities,
          enabled: artworkEnabled,
          theme: themeStore.worldThemeId,
          catalogue: catalogue ?? [],
        })
      : new Map(),
  );

  const sceneTransitions = $derived(
    computeTurnSceneTransitions(manager.session),
  );

  function rollFor(sequence: number) {
    return manager.rollHistory.find((entry) => entry.turn.sequence === sequence)
      ?.resolvedRoll;
  }

  let oocExchanges = $derived(
    manager.oocExchanges ?? manager.session?.oocExchanges ?? [],
  );

  function oocForTurnCount(turnCount: number, isLatestSlot: boolean) {
    return oocExchanges.filter((exchange) =>
      isLatestSlot
        ? exchange.afterTurnCount >= turnCount
        : exchange.afterTurnCount === turnCount,
    );
  }
</script>

{#snippet committedTurnBlock(
  turn: NonNullable<AdventureManager["transcript"]>["turns"][number],
  index: number,
  totalTurns: number,
)}
  {@const reveal = turnReveals.get(turn.sequence)}
  {@const sceneTransition = sceneTransitions.get(turn.sequence)}
  {@const turnCountAfter = index + 1}
  {@const isLastTurn = index === totalTurns - 1}
  <div class="space-y-3">
    {#if sceneTransition}
      <div
        class="flex items-center gap-3 py-1 motion-safe:transition-opacity motion-safe:duration-200 motion-reduce:transition-none"
        role="separator"
        aria-label={`Scene transition: ${sceneTransition}`}
        data-testid="adventure-scene-transition"
      >
        <div class="h-px flex-1 bg-theme-border/60" aria-hidden="true"></div>
        <span
          class="inline-flex max-w-[80%] items-center gap-1.5 rounded-full border border-theme-border/60 bg-theme-surface px-2.5 py-0.5 text-xs font-medium text-theme-text"
        >
          <span
            aria-hidden="true"
            class="icon-[lucide--map-pin] h-3.5 w-3.5 shrink-0 text-theme-primary"
          ></span>
          <span class="truncate">{sceneTransition}</span>
        </span>
        <div class="h-px flex-1 bg-theme-border/60" aria-hidden="true"></div>
      </div>
    {/if}
    <AdventureNarrativeTurn {turn} roll={rollFor(turn.sequence)} />
    {#if reveal && artworkDisplay}
      <AdventureTurnArtwork
        {reveal}
        display={artworkDisplay}
        resolve={(path) => vault.resolveImageUrl(path)}
      />
    {/if}
    {#each oocForTurnCount(turnCountAfter, isLastTurn) as exchange (exchange.id)}
      <AdventureOocTurn {exchange} {manager} />
    {/each}
  </div>
{/snippet}

<div
  class="space-y-5"
  aria-live="polite"
  aria-label="Adventure transcript"
  data-testid="adventure-narrative"
>
  {#each oocForTurnCount(0, (manager.transcript?.turns.length ?? 0) === 0) as exchange (exchange.id)}
    <AdventureOocTurn {exchange} {manager} />
  {/each}
  {#if manager.transcript}
    {#each manager.transcript.turns as turn, index (turn.sequence)}
      {@render committedTurnBlock(turn, index, manager.transcript.turns.length)}
    {/each}
  {/if}
  {#if manager.phase === "generating" && manager.consultingVault}
    <div
      class="flex items-center gap-2 px-3 py-1.5 text-xs text-theme-text"
      role="status"
      aria-live="polite"
      data-testid="adventure-vault-tool-status"
    >
      <span
        class="icon-[lucide--search] h-3.5 w-3.5 motion-safe:animate-pulse"
        aria-hidden="true"
      ></span>
      <span>Consulting vault…</span>
    </div>
  {/if}
  {#if manager.phase === "generating" && manager.streamedNarration}
    <!-- Same component as a committed turn, so committing swaps content in
         place instead of re-flowing the page (type size, "You" bubble). -->
    <span class="sr-only">Oracle is writing…</span>
    <AdventureNarrativeTurn
      testId="adventure-stream-preview"
      streaming={true}
      turn={{
        playerAction:
          manager.session?.pendingRoll?.playerAction ?? manager.draft ?? "",
        narration: manager.streamedNarration,
      }}
    />
  {/if}
</div>
