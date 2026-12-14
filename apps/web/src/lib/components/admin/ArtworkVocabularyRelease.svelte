<script lang="ts">
  /** The draft against what is live, its impact, and the publish controls. */
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import {
    compileArtworkVocabulary,
    type ArtworkVocabulary,
  } from "@codex/adventure-artwork-engine/vocabulary";
  import type {
    ArtworkVocabularyService,
    VocabularyDraft,
    VocabularyEnvironment,
  } from "#lib/services/admin/artwork-vocabulary.js";
  import { describeReleaseChanges } from "#lib/services/admin/artwork-vocabulary-labels.js";
  import ArtworkReleaseActions from "./ArtworkReleaseActions.svelte";
  import ArtworkReleaseImpact from "./ArtworkReleaseImpact.svelte";

  let {
    service,
    token,
    draft,
    assets,
    rows,
    reviewer,
    onchanged,
  }: {
    service: ArtworkVocabularyService;
    token: string;
    draft: VocabularyDraft;
    assets: readonly ArtworkAsset[];
    rows: readonly unknown[];
    reviewer: string;
    onchanged: () => void | Promise<void>;
  } = $props();

  let compareWith = $state<VocabularyEnvironment | "bundled">("staging");
  let from = $state<ArtworkVocabulary | null>(null);
  let loadError = $state("");

  const to = $derived.by(() => {
    try {
      return compileArtworkVocabulary(draft.document);
    } catch {
      return null;
    }
  });
  const fingerprintOf = (choice: typeof compareWith) =>
    choice === "bundled"
      ? null
      : (draft.environments.find((e) => e.environment === choice)
          ?.fingerprint ?? null);
  const changes = $derived(
    from && to ? describeReleaseChanges(from, to, assets) : null,
  );
  const extraArtworkLines = $derived(
    changes
      ? (
          [
            ["Edited artwork", changes.editedArtwork],
            ["Withdrawn artwork", changes.withdrawnArtwork],
            ["Reinstated artwork", changes.reinstatedArtwork],
            ["Removed artwork", changes.removedArtwork],
          ] as const
        ).filter(([, ids]) => ids.length > 0)
      : [],
  );

  let latest = 0;
  $effect(() => {
    const fingerprint = fingerprintOf(compareWith);
    const request = ++latest;
    loadError = "";
    from = null;
    service
      .vocabularyFor(token, fingerprint)
      .then((vocabulary) => {
        if (request === latest) from = vocabulary;
      })
      .catch(() => {
        if (request === latest)
          loadError = "The live release could not be read.";
      });
  });

  const label = (environment: VocabularyEnvironment) => {
    const state = draft.environments.find((e) => e.environment === environment);
    if (!state || state.fingerprint === null) return "Built-in vocabulary";
    return `Release ${state.release ?? "?"}`;
  };
</script>

<div class="flex flex-col gap-4 text-xs" data-testid="vocabulary-release">
  <section class="flex flex-col gap-1">
    <h3 class="font-semibold">Live now</h3>
    {#each draft.environments as state (state.environment)}
      <p data-testid="environment-{state.environment}">
        {state.environment === "prod" ? "Production" : "Staging"}: {label(
          state.environment,
        )}
        {#if !state.healthy}
          — this release no longer fits the catalogue. Roll back.
        {/if}
      </p>
    {/each}
  </section>

  <section class="flex flex-col gap-2">
    <label class="flex items-center gap-1"
      >Compare the draft with
      <select
        bind:value={compareWith}
        class="rounded border border-theme-text bg-theme-bg px-1 py-1 text-theme-text"
      >
        <option value="staging">Staging</option>
        <option value="prod">Production</option>
        <option value="bundled">Built-in vocabulary</option>
      </select>
    </label>
    {#if loadError}<p role="alert">{loadError}</p>{/if}
    {#if changes}
      <ul data-testid="release-changes">
        <li>Added words: {changes.added.join(", ") || "none"}</li>
        <li>
          Renamed words: {changes.renamed
            .map((r) => `${r.from} to ${r.to}`)
            .join(", ") || "none"}
        </li>
        <li>Retired words: {changes.retired.join(", ") || "none"}</li>
        <li>Retagged assets: {changes.retagged.join(", ") || "none"}</li>
        <li>New artwork: {changes.newArtwork.join(", ") || "none"}</li>
        {#each extraArtworkLines as [heading, ids] (heading)}
          <li>{heading}: {ids.join(", ")}</li>
        {/each}
      </ul>
    {/if}
  </section>

  <ArtworkReleaseImpact {service} {token} {assets} {rows} {from} {to} />
  <ArtworkReleaseActions {service} {token} {draft} {reviewer} {onchanged} />
</div>
