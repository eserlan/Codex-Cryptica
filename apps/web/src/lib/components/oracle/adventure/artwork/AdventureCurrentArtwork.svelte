<script lang="ts">
  import {
    type ArtworkPlaceEntity,
    type ArtworkPlaceSession,
    type PlaceSelectionResult,
  } from "#lib/services/adventure/artwork/current-place-selection.js";
  import { resolveEnvironmentArtwork } from "#lib/services/adventure/artwork/environment-artwork.js";
  import type { ArtworkPreferences } from "#lib/services/adventure/artwork/artwork-preferences.js";
  import type { ArtworkDisplayObservation } from "#lib/services/adventure/artwork/artwork-cue-assessment.js";
  import type {
    ArtworkDisplayStatus,
    ArtworkAsset,
  } from "@codex/adventure-artwork-engine";
  import type { ArtworkDisplayService } from "#lib/services/adventure/artwork/artwork-display-service.js";
  import AdventureSceneArtwork from "./AdventureSceneArtwork.svelte";

  let {
    session,
    entities,
    activeVaultId,
    preferences,
    resolve,
    catalogue = [],
    display,
    theme,
    onDisplayStatus,
  }: {
    session: (ArtworkPlaceSession & { id?: string }) | null;
    entities: Readonly<Record<string, ArtworkPlaceEntity>>;
    activeVaultId: string | null | undefined;
    preferences: ArtworkPreferences;
    resolve: (path: string) => Promise<string | null | undefined>;
    catalogue?: readonly ArtworkAsset[];
    display?: Pick<ArtworkDisplayService, "load">;
    theme?: string;
    onDisplayStatus?: (
      sessionId: string,
      observation: ArtworkDisplayObservation,
    ) => void;
  } = $props();
  let enabled = $state(false);
  $effect(() => {
    enabled = preferences.enabled;
    return preferences.subscribe((value) => {
      enabled = value;
    });
  });
  const selected = $derived(
    resolveEnvironmentArtwork(
      session,
      activeVaultId,
      entities,
      enabled,
      catalogue,
      theme,
    )?.selection,
  );

  function observer(selection: PlaceSelectionResult) {
    const sessionId = session?.id;
    return (status: ArtworkDisplayStatus) =>
      sessionId &&
      onDisplayStatus?.(sessionId, {
        subjectKey: selection.subjectKey,
        match:
          selection.kind === "catalogue"
            ? selection.asset.id
            : `${selection.kind}:custom`,
        status,
      });
  }

  async function load(path: string, signal: AbortSignal) {
    const url = await resolve(path);
    return signal.aborted || !url ? null : { url, release: () => {} };
  }
</script>

{#if selected?.kind === "catalogue" && display}
  {#key `${session?.vaultId}:${session?.id}:${selected.subjectKey}:${selected.asset.id}:${selected.asset.variants.display.sha256}`}
    <AdventureSceneArtwork
      onDisplayStatus={observer(selected)}
      subjectKey={selected.subjectKey}
      alt={selected.alt}
      title={selected.asset.type === "atmosphere"
        ? "Atmosphere illustration"
        : selected.asset.type === "scene"
          ? "Scene illustration"
          : "Location illustration"}
      credit={selected.asset.provenance.attribution}
      load={(signal) => display.load(selected.asset, signal, "preview")}
      loadFull={(signal) => display.load(selected.asset, signal, "display")}
    />
  {/key}
{:else if selected && selected.kind !== "catalogue"}
  {#key `${session?.vaultId}:${session?.id}:${selected.subjectKey}:${selected.image}`}
    <AdventureSceneArtwork
      onDisplayStatus={observer(selected)}
      subjectKey={selected.subjectKey}
      alt={selected.alt}
      credit=""
      aiIllustration={false}
      load={(signal) => load(selected.image, signal)}
    />
  {/key}
{/if}
