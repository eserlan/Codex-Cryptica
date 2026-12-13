<script lang="ts">
  /** The tags of one catalogue asset: seed on the left, draft on the right. */
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import type { ArtworkVocabulary } from "@codex/adventure-artwork-engine/vocabulary";
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import type {
    ArtworkVocabularyService,
    VocabularyTagRow,
  } from "#lib/services/admin/artwork-vocabulary.js";
  import {
    TAG_FIELDS,
    wordsForField,
    type TagField,
  } from "#lib/services/admin/artwork-vocabulary-labels.js";

  let {
    service,
    token,
    asset,
    override,
    vocabulary,
    reviewer,
    onchanged,
  }: {
    service: ArtworkVocabularyService;
    token: string;
    asset: ArtworkAsset;
    override: VocabularyTagRow | undefined;
    vocabulary: ArtworkVocabulary;
    reviewer: string;
    onchanged: () => void | Promise<void>;
  } = $props();

  const fields = $derived(
    TAG_FIELDS.filter((f) => !f.npcOnly || asset.type === "npc"),
  );
  const seedOf = (field: TagField): string[] => [
    ...((asset as unknown as Record<string, string[] | undefined>)[field] ??
      []),
  ];
  // The parent keys this component on the asset and its saved revision, so the
  // working copy starts fresh whenever either changes.
  // svelte-ignore state_referenced_locally
  let working = $state<Record<TagField, string[]>>(
    Object.fromEntries(
      TAG_FIELDS.map(({ field }) => [
        field,
        [...(override?.tags[field] ?? seedOf(field))],
      ]),
    ) as Record<TagField, string[]>,
  );
  let saving = $state(false);
  let error = $state("");

  const offered = (field: TagField) =>
    wordsForField(vocabulary, field, asset.type).filter(
      (word) => !working[field].includes(word),
    );
  const add = (field: TagField, word: string) => {
    if (word) working[field] = [...working[field], word];
  };
  const remove = (field: TagField, word: string) =>
    (working[field] = working[field].filter((w) => w !== word));

  async function run(action: () => Promise<unknown>, failure: string) {
    saving = true;
    error = "";
    try {
      await action();
      await onchanged();
    } catch (cause) {
      error = cause instanceof AdminConsoleError ? cause.message : failure;
    } finally {
      saving = false;
    }
  }

  const save = () =>
    run(
      () =>
        service.saveTags(token, asset.id, {
          version: asset.version,
          reviewer,
          expectedRevision: override?.revision,
          ...Object.fromEntries(
            fields.map(({ field }) => [field, working[field]]),
          ),
        }),
      "Could not save the tags.",
    );
  const reset = () =>
    run(
      () =>
        service.resetTags(token, asset.id, asset.version, {
          reviewer,
          expectedRevision: override?.revision,
        }),
      "Could not reset the tags.",
    );
</script>

<div class="flex flex-col gap-3 text-xs" data-testid="asset-tags">
  <div class="flex items-start gap-3">
    <img
      src={asset.variants.preview.url}
      alt={asset.alt}
      class="h-24 w-auto rounded border border-theme-border"
    />
    <div>
      <p class="font-semibold">{asset.id}</p>
      <p>{asset.alt}</p>
      <p>
        {override
          ? `Draft tags saved by ${override.updatedBy}.`
          : "No draft tags: this asset uses its built-in tags."}
      </p>
    </div>
  </div>
  {#each fields as { field, label } (field)}
    <div class="grid grid-cols-2 gap-3 border-b border-theme-border pb-2">
      <div>
        <p class="font-semibold">{label} (built in)</p>
        <p>{seedOf(field).join(", ") || "none"}</p>
      </div>
      <div>
        <p class="font-semibold">{label} (draft)</p>
        <ul class="flex flex-wrap gap-1">
          {#each working[field] as word (word)}
            <li
              class="flex items-center gap-1 rounded border border-theme-text px-1"
            >
              {word}
              <button
                type="button"
                aria-label="Remove {word} from {label}"
                disabled={saving}
                onclick={() => remove(field, word)}
                ><span class="icon-[lucide--x] h-3 w-3"></span></button
              >
            </li>
          {/each}
        </ul>
        <select
          aria-label="Add to {label}"
          disabled={saving}
          class="mt-1 rounded border border-theme-text bg-theme-bg px-1 py-1 text-theme-text"
          onchange={(event) => {
            add(field, event.currentTarget.value);
            event.currentTarget.value = "";
          }}
        >
          <option value="">Add a word…</option>
          {#each offered(field) as word (word)}
            <option value={word}>{word}</option>
          {/each}
        </select>
      </div>
    </div>
  {/each}
  {#if error}
    <p role="alert">{error}</p>
  {/if}
  <div class="flex gap-2">
    <button
      type="button"
      class="rounded border border-theme-text px-2 py-1 disabled:opacity-50"
      disabled={saving || !reviewer}
      onclick={save}>Save tags</button
    >
    <button
      type="button"
      class="rounded border border-theme-text px-2 py-1 disabled:opacity-50"
      disabled={saving || !reviewer || !override}
      onclick={reset}>Reset to built-in tags</button
    >
  </div>
</div>
