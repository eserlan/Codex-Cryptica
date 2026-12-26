<script lang="ts">
  import { tick, type Snippet } from "svelte";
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
  import AdventureLatestTurnActions from "./AdventureLatestTurnActions.svelte";
  import AdventureOocTurn from "./AdventureOocTurn.svelte";
  import AdventureTranscriptList from "./AdventureTranscriptList.svelte";
  import { computeTurnSceneTransitions } from "./adventure-scene-transitions.js";

  type TranscriptTurn = NonNullable<
    AdventureManager["transcript"]
  >["turns"][number];

  let {
    manager,
    getScrollContainer,
    latestTurnActions,
  }: {
    manager: AdventureManager;
    getScrollContainer?: () => HTMLElement | undefined;
    latestTurnActions?: Snippet<[turn: TranscriptTurn]>;
  } = $props();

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

  function isPhoneViewport(): boolean {
    return (
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(max-width: 639px)").matches)
    );
  }
</script>

{#snippet defaultLatestTurnActions(turn: TranscriptTurn)}
  <AdventureLatestTurnActions
    visible={Boolean(manager.canRewindLatestTurn)}
    busy={manager.phase === "generating" ||
      Boolean(manager.oocGenerating) ||
      Boolean(manager.rollMutationPending) ||
      Boolean(manager.rewinding)}
    readOnly={Boolean(manager.readOnly)}
    playerAction={turn.playerAction}
    testIdPrefix="adventure-rewind"
    onUndo={async () => {
      const ok = await manager.undoLatestTurn();
      if (ok && !isPhoneViewport()) {
        await tick();
        document
          .querySelector<HTMLTextAreaElement>("#adventure-action")
          ?.focus();
      }
    }}
    onEditAndRerun={(edited) => manager.editAndRerunLatestTurn(edited)}
    onRegenerate={() => manager.regenerateLatestTurn()}
  />
{/snippet}

<div
  class="space-y-5"
  aria-live="polite"
  aria-label="Adventure transcript"
  data-testid="adventure-narrative"
>
  <AdventureTranscriptList
    sessionId={manager.session?.id ?? manager.transcript?.sessionId ?? null}
    turns={manager.transcript?.turns ?? []}
    {oocExchanges}
    isGenerating={manager.phase === "generating"}
    streamedNarration={manager.streamedNarration ?? ""}
    pendingPlayerAction={manager.session?.pendingRoll?.playerAction ??
      manager.draft ??
      ""}
    getRoll={rollFor}
    getSceneTransition={(sequence) => sceneTransitions.get(sequence) ?? null}
    {getScrollContainer}
    latestTurnActions={latestTurnActions ?? defaultLatestTurnActions}
  >
    {#snippet turnArtwork(turn)}
      {@const reveal = turnReveals.get(turn.sequence)}
      {#if reveal && artworkDisplay}
        <AdventureTurnArtwork
          {reveal}
          display={artworkDisplay}
          resolve={(path) => vault.resolveImageUrl(path)}
        />
      {/if}
    {/snippet}
    {#snippet renderOoc(exchange)}
      <AdventureOocTurn {exchange} {manager} />
    {/snippet}
    {#snippet statusBanner()}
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
    {/snippet}
  </AdventureTranscriptList>
</div>
