<script lang="ts">
  /** Tags several catalogue assets with one vocabulary word. */
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import type {
    ArtworkVocabularyService,
    VocabularyDraft,
  } from "#lib/services/admin/artwork-vocabulary.js";
  import {
    type TagField,
    tagTargetFor,
    tagsWithWord,
  } from "#lib/services/admin/artwork-vocabulary-labels.js";

  let {
    service,
    token,
    draft,
    assets,
    reviewer,
    onchanged,
    initialWord = "",
  }: {
    service: ArtworkVocabularyService;
    token: string;
    draft: VocabularyDraft;
    assets: readonly ArtworkAsset[];
    reviewer: string;
    onchanged: () => void | Promise<void>;
    initialWord?: string;
  } = $props();

  // svelte-ignore state_referenced_locally
  let word = $state(initialWord);
  let picked = $state<string[]>([]);
  let saving = $state(false);
  let error = $state("");
  let done = $state("");

  const target = $derived.by(() => {
    const entry = draft.entries.find((e) => e.word === word);
    return entry ? tagTargetFor(entry.facets) : null;
  });
  const candidates = $derived(
    target ? assets.filter((a) => target.types.includes(a.type)) : [],
  );
  const overrideOf = (asset: ArtworkAsset) =>
    draft.tags.find(
      (t) => t.assetId === asset.id && t.version === asset.version,
    );

  async function tagOne(id: string, field: TagField, chosen: string) {
    const asset = assets.find((a) => a.id === id)!;
    const override = overrideOf(asset);
    await service.saveTags(token, id, {
      version: asset.version,
      reviewer,
      expectedRevision: override?.revision,
      ...tagsWithWord(asset as never, override?.tags, field, chosen),
    });
  }

  async function tagPicked() {
    if (!target) return;
    // The run uses what was chosen when it started, whatever changes after.
    const ids = [...picked];
    const field = target.field;
    const chosen = word;
    saving = true;
    error = "";
    done = "";
    let count = 0;
    for (const id of ids) {
      try {
        await tagOne(id, field, chosen);
        count++;
      } catch (cause) {
        const reason =
          cause instanceof AdminConsoleError
            ? cause.message
            : "Could not save the tags.";
        error = `${id}: ${reason}`;
        break;
      }
    }
    saving = false;
    if (count) {
      done = `Tagged ${count} ${count === 1 ? "asset" : "assets"} with ${chosen}.`;
      picked = [];
      await onchanged();
    }
  }
</script>

<section class="flex flex-col gap-2 border-t border-theme-border pt-3 text-xs">
  <h3 class="font-semibold">Tag several assets with one word</h3>
  <label class="flex flex-col gap-1"
    >Word
    <select
      bind:value={word}
      disabled={saving}
      onchange={() => (picked = [])}
      class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
    >
      <option value="">Choose a word…</option>
      {#each draft.entries as entry (entry.word)}
        <option value={entry.word}>{entry.word}</option>
      {/each}
    </select>
  </label>
  {#if target}
    <ul
      class="flex max-h-40 flex-col overflow-y-auto"
      aria-label="Assets to tag"
    >
      {#each candidates as asset (asset.id)}
        <li>
          <label class="flex items-center gap-1">
            <input
              type="checkbox"
              value={asset.id}
              bind:group={picked}
              disabled={saving}
            />
            {asset.id}
          </label>
        </li>
      {/each}
    </ul>
    <button
      type="button"
      class="w-fit rounded border border-theme-text px-2 py-1 disabled:opacity-50"
      disabled={saving || picked.length === 0 || !reviewer}
      onclick={tagPicked}
      >Tag {picked.length} {picked.length === 1 ? "asset" : "assets"}</button
    >
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
  {#if done}<p role="status">{done}</p>{/if}
</section>
