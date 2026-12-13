<script lang="ts">
  /**
   * Artwork the studio added to the draft. The next release ships it; removing
   * it here only affects releases published after that.
   */
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import type {
    ArtworkVocabularyService,
    VocabularyDraft,
  } from "#lib/services/admin/artwork-vocabulary.js";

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

  let removing = $state<string | null>(null);
  let error = $state("");

  const rows = $derived(draft.assets ?? []);

  async function remove(assetId: string, revision: number) {
    if (removing) return;
    removing = assetId;
    error = "";
    try {
      await service.removeAsset(token, assetId, {
        reviewer,
        expectedRevision: revision,
      });
      await onchanged();
    } catch (cause) {
      error =
        cause instanceof AdminConsoleError
          ? cause.message
          : "Could not remove the artwork.";
    } finally {
      removing = null;
    }
  }
</script>

<section class="flex flex-col gap-2" data-testid="draft-assets">
  <p>
    Artwork published from the studio joins the catalogue with the next release.
    Removing it here leaves the images in place and only affects releases
    published afterwards.
  </p>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if rows.length === 0}
    <p>No new artwork in this draft.</p>
  {:else}
    <ul class="flex flex-col gap-2">
      {#each rows as row (row.assetId)}
        <li
          class="flex items-center gap-3 rounded border border-theme-border p-2"
        >
          <img
            src={row.asset.variants.preview.url}
            alt={row.asset.alt}
            class="h-16 w-auto rounded"
            loading="lazy"
          />
          <div class="flex min-w-0 flex-col">
            <span class="font-semibold">{row.assetId}</span>
            <span>{row.asset.type} · {row.asset.genres.join(", ")}</span>
            <span class="truncate">{row.asset.alt}</span>
            <span>Added by {row.updatedBy} on {row.updatedAt.slice(0, 10)}</span
            >
          </div>
          <button
            type="button"
            class="ml-auto inline-flex items-center gap-1 rounded border border-theme-text px-2 py-1 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
            disabled={removing !== null || !reviewer.trim()}
            title={reviewer.trim() ? undefined : "Enter your reviewer name"}
            onclick={() => void remove(row.assetId, row.revision)}
          >
            <span class="icon-[lucide--trash-2] h-3 w-3" aria-hidden="true"
            ></span>
            {removing === row.assetId ? "Removing…" : "Remove"}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</section>
