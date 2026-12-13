<script lang="ts">
  /**
   * What publishing would change, worked out in this browser from the demand
   * rows the console already loaded and the stored releases. The Worker does
   * no replay work. A test subject covers words with no demand yet.
   */
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import {
    compareArtworkReleaseImpact,
    type ArtworkVocabulary,
    type ImpactSide,
    type ReleaseImpact,
  } from "@codex/adventure-artwork-engine/vocabulary";
  import { failureOf } from "#lib/services/admin/artwork-vocabulary-labels.js";
  import ArtworkTestSubject from "./ArtworkTestSubject.svelte";
  import {
    rowVocabularyVersions,
    type ArtworkVocabularyService,
  } from "#lib/services/admin/artwork-vocabulary.js";

  let {
    service,
    token,
    assets,
    rows,
    from,
    to,
  }: {
    service: ArtworkVocabularyService;
    token: string;
    assets: readonly ArtworkAsset[];
    rows: readonly unknown[];
    from: ArtworkVocabulary | null;
    to: ArtworkVocabulary | null;
  } = $props();

  let impact = $state<ReleaseImpact | null>(null);
  let working = $state(false);
  let error = $state("");

  const describe = (side: ImpactSide) =>
    side.candidateId ? `${side.candidateId} (${side.quality})` : "no match";

  async function preview() {
    if (!from || !to) return;
    working = true;
    error = "";
    try {
      const named = await service.vocabulariesFor(
        token,
        rowVocabularyVersions(rows),
      );
      named.set(from.fingerprint, from);
      named.set(to.fingerprint, to);
      impact = await compareArtworkReleaseImpact(rows, assets, from, to, named);
    } catch (cause) {
      error = failureOf(cause, "Could not work out the impact.").message;
    } finally {
      working = false;
    }
  }
</script>

<div class="flex flex-col gap-3 text-xs" data-testid="release-impact">
  <section class="flex flex-col gap-2">
    <h3 class="font-semibold">Impact on past demand</h3>
    <p>
      Replays the {rows.length} demand rows under the live release and under this
      draft, and lists what would match differently.
    </p>
    <button
      type="button"
      class="w-fit rounded border border-theme-text px-2 py-1 disabled:opacity-50"
      disabled={working || !from || !to}
      onclick={preview}>Preview impact</button
    >
    {#if error}<p role="alert">{error}</p>{/if}
    {#if impact}
      {#if impact.changed.length === 0}
        <p>No demand subject would match differently.</p>
      {:else}
        <table class="w-full border-collapse text-left">
          <thead>
            <tr class="border-b border-theme-border">
              <th class="py-1">Subject</th>
              <th>Hits</th>
              <th>Before</th>
              <th>After</th>
            </tr>
          </thead>
          <tbody>
            {#each impact.changed as change (change.signature)}
              <tr class="border-b border-theme-border" data-testid="impact-row">
                <td class="py-1"
                  >{change.type} · {change.genre} · {change.knownCues.join(
                    ", ",
                  ) || "no cues"}</td
                >
                <td>{change.hits}</td>
                <td>{describe(change.before)}</td>
                <td>{describe(change.after)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
      <p>{impact.unchanged} subjects stay the same.</p>
      {#if impact.retiredCues.length}
        <div data-testid="impact-retired">
          <p class="font-semibold">Rows that use a word this draft retires</p>
          <ul>
            {#each impact.retiredCues as row (row.signature)}
              <li>{row.cues.join(", ")} ({row.hits} hits)</li>
            {/each}
          </ul>
        </div>
      {/if}
    {/if}
  </section>

  <ArtworkTestSubject {assets} {from} {to} />
</div>
