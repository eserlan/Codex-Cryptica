<script lang="ts">
  /** Single draft catalogue asset row with edit, withdraw/reinstate, and delete actions. */
  import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
  import type { VocabularyAssetRow } from "#lib/services/admin/artwork-vocabulary.js";
  import ArtworkDraftAssetEditor from "./ArtworkDraftAssetEditor.svelte";

  let {
    row,
    editing,
    confirmingRemove,
    busy,
    canWrite,
    reviewerHint,
    ontoggleedit,
    ontogglewithdraw,
    onremove,
    oncancelremove,
    onsave,
    onvalidationerror,
  }: {
    row: VocabularyAssetRow;
    editing: boolean;
    confirmingRemove: boolean;
    busy: boolean;
    canWrite: boolean;
    reviewerHint: string | undefined;
    ontoggleedit: () => void;
    ontogglewithdraw: () => void;
    onremove: () => void;
    oncancelremove: () => void;
    onsave: (asset: ArtworkAsset) => Promise<void>;
    onvalidationerror: (message: string) => void;
  } = $props();

  const isSeed = $derived(row.source === "seed");
  const isWithdrawn = $derived(Boolean(row.asset.withdrawn));
  const withdrawIcon = $derived(
    isWithdrawn
      ? "icon-[lucide--rotate-ccw] h-3 w-3"
      : "icon-[lucide--eye-off] h-3 w-3",
  );
  const withdrawLabel = $derived(isWithdrawn ? "Reinstate" : "Withdraw");
  const metaLine = $derived(
    `${isSeed ? "Updated by" : "Added by"} ${row.updatedBy} on ${row.updatedAt.slice(0, 10)}`,
  );
</script>

<li
  class="flex flex-col gap-2 rounded border border-theme-border p-2"
  data-testid="draft-asset-row"
>
  <div class="flex items-center gap-3">
    <img
      src={row.asset.variants.preview.url}
      alt={row.asset.alt}
      class="h-16 w-auto rounded"
      loading="lazy"
    />
    <div class="flex min-w-0 flex-1 flex-col">
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="font-semibold">{row.assetId}</span>
        {#if row.source}
          <span
            class="rounded border border-theme-border px-1 py-0.5 text-xs uppercase"
            >{row.source}</span
          >
        {/if}
        {#if isWithdrawn}
          <span
            class="rounded border border-theme-text px-1 py-0.5 text-xs uppercase"
            >withdrawn</span
          >
        {/if}
      </div>
      <span>{row.asset.type} · {row.asset.genres.join(", ")}</span>
      <span class="truncate">{row.asset.alt}</span>
      <span>{metaLine}</span>
    </div>
    <div class="ml-auto flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded border border-theme-text px-2 py-1 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
        disabled={!canWrite}
        title={reviewerHint}
        onclick={ontoggleedit}
      >
        <span class="icon-[lucide--pencil] h-3 w-3" aria-hidden="true"></span>
        {editing ? "Close" : "Edit"}
      </button>
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded border border-theme-text px-2 py-1 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
        disabled={!canWrite}
        title={reviewerHint}
        onclick={ontogglewithdraw}
      >
        <span class={withdrawIcon} aria-hidden="true"></span>
        {withdrawLabel}
      </button>
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded border border-theme-text px-2 py-1 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
        disabled={!canWrite}
        title={reviewerHint}
        onclick={onremove}
      >
        <span class="icon-[lucide--trash-2] h-3 w-3" aria-hidden="true"></span>
        {busy ? "Removing…" : "Remove"}
      </button>
    </div>
  </div>

  {#if confirmingRemove}
    <div
      class="flex flex-wrap items-center justify-between gap-2 rounded border border-theme-border bg-theme-bg/60 p-2"
      data-testid="confirm-remove-seed"
    >
      <span>
        Remove seed asset {row.assetId} from the draft catalogue? Future releases
        will omit it.
      </span>
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="rounded border border-theme-text px-2 py-1 font-semibold hover:underline"
          disabled={!canWrite}
          onclick={onremove}
        >
          Confirm remove
        </button>
        <button
          type="button"
          class="rounded border border-theme-text px-2 py-1 hover:underline"
          onclick={oncancelremove}
        >
          Cancel
        </button>
      </div>
    </div>
  {/if}

  {#if editing}
    <ArtworkDraftAssetEditor
      {row}
      disabled={!canWrite}
      {onvalidationerror}
      {onsave}
      oncancel={ontoggleedit}
    />
  {/if}
</li>
