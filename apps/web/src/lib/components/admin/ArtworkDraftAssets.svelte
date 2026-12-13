<script lang="ts">
  /**
   * Lists studio artwork added to the current vocabulary draft (#5922).
   * Removing an entry drops it from the next release only; published snapshots
   * and R2 image files remain intact.
   */
  import type {
    ArtworkVocabularyService,
    VocabularyDraft,
  } from "#lib/services/admin/artwork-vocabulary.js";
  import {
    failureOf,
    isReviewerName,
  } from "#lib/services/admin/artwork-vocabulary-labels.js";

  let {
    service,
    token,
    draft,
    reviewer,
    onchanged,
  }: {
    service: ArtworkVocabularyService;
    token: string;
    draft: VocabularyDraft;
    reviewer: string;
    onchanged: () => void | Promise<void>;
  } = $props();

  let removingId = $state<string | null>(null);
  let error = $state("");
  let issues = $state<string[]>([]);
  let notice = $state("");

  const canWrite = $derived(isReviewerName(reviewer));
  const assets = $derived(
    [...(draft.assets ?? [])].sort((a, b) =>
      a.assetId < b.assetId ? -1 : a.assetId > b.assetId ? 1 : 0,
    ),
  );

  async function remove(assetId: string, revision: number) {
    if (removingId || !canWrite) return;
    removingId = assetId;
    error = "";
    issues = [];
    notice = "";
    try {
      await service.removeAsset(token, assetId, {
        reviewer: reviewer.trim(),
        expectedRevision: revision,
      });
      notice = `Removed ${assetId} from the draft. Publish a release to ship this change.`;
      await onchanged();
    } catch (cause) {
      const parsed = failureOf(cause, "Could not remove artwork from draft.");
      error = parsed.message;
      issues = parsed.issues;
    } finally {
      removingId = null;
    }
  }
</script>

{#snippet errorBanner()}
  <div role="alert" class="flex flex-col gap-1">
    <p>{error}</p>
    {#if issues.length}
      <ul class="list-disc pl-4">
        {#each issues as item (item)}
          <li>{item}</li>
        {/each}
      </ul>
    {/if}
  </div>
{/snippet}

{#snippet assetRow(
  row: VocabularyDraft["assets"] extends (infer T)[] | undefined ? T : never,
)}
  <li
    class="flex items-center gap-3 rounded border border-theme-border p-2"
    data-testid="draft-asset-row"
  >
    <img
      src={row.asset.variants.preview.url}
      alt=""
      class="h-12 w-12 shrink-0 rounded object-cover"
    />
    <div class="flex min-w-0 flex-1 flex-col gap-0.5">
      <span class="font-mono font-semibold">{row.assetId}</span>
      <span>
        {row.asset.type} · {row.asset.genres.join(", ")} · {row.asset.alt}
      </span>
      <span class="text-theme-text">
        Added by {row.updatedBy} on {row.updatedAt.slice(0, 10)}
      </span>
    </div>
    <button
      type="button"
      class="inline-flex shrink-0 items-center gap-1 rounded border border-theme-text px-2 py-1 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
      disabled={removingId !== null || !canWrite}
      onclick={() => void remove(row.assetId, row.revision)}
    >
      <span class="icon-[lucide--trash-2] h-3 w-3" aria-hidden="true"></span>
      {removingId === row.assetId ? "Removing…" : "Remove"}
    </button>
  </li>
{/snippet}

<div class="flex flex-col gap-3 text-xs" data-testid="draft-assets">
  <p>
    Artwork added from the Studio is staged in the draft here. Publish a release
    to make it live; removing an entry takes it out of the next release only and
    leaves published image files intact.
  </p>
  {#if !canWrite}
    <p role="status">Enter your name above before removing artwork.</p>
  {/if}
  {#if error}{@render errorBanner()}{/if}
  {#if notice}<p role="status">{notice}</p>{/if}

  {#if assets.length === 0}
    <p>
      No artwork has been added to the draft yet. Open Studio on an approved
      proposal or unmet demand row to generate and publish one.
    </p>
  {:else}
    <ul class="flex flex-col gap-2">
      {#each assets as row (row.assetId)}
        {@render assetRow(row)}
      {/each}
    </ul>
  {/if}
</div>
