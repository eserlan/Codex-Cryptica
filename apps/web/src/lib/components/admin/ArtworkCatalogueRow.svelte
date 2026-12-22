<script lang="ts">
  /**
   * Single catalogue row with inline tag/alt/genre/crop editor, withdraw/reinstate,
   * clone-to-studio, and delete (#5977).
   */
  import type { OpenCatalogueAsset } from "@codex/adventure-artwork-engine/gaps-contract";
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import {
    ArtworkCatalogueService,
    buildEditedCatalogueAsset,
    type CatalogueAssetRow,
  } from "#lib/services/admin/artwork-catalogue.js";

  let {
    row,
    catalogueService,
    token,
    reviewer,
    onchanged,
    onclone,
  }: {
    row: CatalogueAssetRow;
    catalogueService: ArtworkCatalogueService;
    token: string;
    reviewer: string;
    onchanged: () => Promise<void>;
    onclone: (asset: OpenCatalogueAsset) => void;
  } = $props();

  let editing = $state(false);
  let confirmingDelete = $state(false);
  let busy = $state(false);
  let rowError = $state("");

  let alt = $state("");
  let genresInput = $state("");
  let primaryInput = $state("");
  let settingInput = $state("");
  let moodInput = $state("");
  let timeInput = $state("");
  let demographicInput = $state("");
  let featureInput = $state("");
  let excludesInput = $state("");
  let cropX = $state("");
  let cropY = $state("");

  function beginEdit() {
    const a = row.asset;
    alt = a.alt;
    genresInput = a.genres.join(", ");
    primaryInput = a.primaryCues.join(", ");
    settingInput = a.settingCues.join(", ");
    moodInput = a.moodCues.join(", ");
    timeInput = a.timeCues.join(", ");
    demographicInput = (a.demographicCues ?? []).join(", ");
    featureInput = (a.featureCues ?? []).join(", ");
    excludesInput = a.excludes.join(", ");
    cropX = a.crop ? String(a.crop.x) : "";
    cropY = a.crop ? String(a.crop.y) : "";
    rowError = "";
    editing = true;
  }

  async function saveEdit() {
    if (busy) return;
    rowError = "";
    const built = buildEditedCatalogueAsset(row.asset, {
      alt,
      genresInput,
      primaryInput,
      settingInput,
      moodInput,
      timeInput,
      demographicInput,
      featureInput,
      excludesInput,
      cropX,
      cropY,
    });
    if (!built.ok) {
      rowError = built.error;
      return;
    }
    busy = true;
    try {
      await catalogueService.save(token, built.asset, {
        reviewer,
        expectedRevision: row.revision,
      });
      editing = false;
      await onchanged();
    } catch (cause) {
      rowError =
        cause instanceof AdminConsoleError
          ? cause.message
          : "Could not save asset.";
    } finally {
      busy = false;
    }
  }

  async function toggleWithdrawn() {
    if (busy) return;
    busy = true;
    rowError = "";
    try {
      const next: OpenCatalogueAsset = {
        ...row.asset,
        withdrawn: !row.asset.withdrawn,
      };
      if (!next.withdrawn) delete next.withdrawn;
      await catalogueService.save(token, next, {
        reviewer,
        expectedRevision: row.revision,
      });
      await onchanged();
    } catch (cause) {
      rowError =
        cause instanceof AdminConsoleError
          ? cause.message
          : "Could not update status.";
    } finally {
      busy = false;
    }
  }

  async function removeAsset() {
    if (busy) return;
    busy = true;
    rowError = "";
    try {
      await catalogueService.remove(token, row.assetId, {
        reviewer,
        expectedRevision: row.revision,
      });
      confirmingDelete = false;
      await onchanged();
    } catch (cause) {
      rowError =
        cause instanceof AdminConsoleError
          ? cause.message
          : "Could not delete asset.";
    } finally {
      busy = false;
    }
  }
  const badgeCues = $derived([
    ...row.asset.primaryCues,
    ...(row.asset.demographicCues ?? []),
    ...(row.asset.featureCues ?? []),
  ]);
  const editButtonLabel = $derived(editing ? "Close" : "Edit");
  const withdrawButtonLabel = $derived(
    row.asset.withdrawn ? "Reinstate" : "Withdraw",
  );
  const genreLabel = $derived(row.asset.genres.join(", "));
</script>

<li
  class="flex flex-col gap-2 rounded border border-theme-border bg-theme-surface p-3 text-xs"
  data-testid="catalogue-row"
>
  <div
    class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between"
  >
    <div class="flex gap-3">
      <img
        src={row.asset.variants.preview.url}
        alt={row.asset.alt}
        loading="lazy"
        class="h-16 w-16 shrink-0 rounded border border-theme-border object-cover"
      />
      <div class="flex flex-col gap-1">
        <div class="flex flex-wrap items-center gap-1.5">
          <code class="font-bold text-theme-text">{row.assetId}</code>
          <span
            class="rounded border border-theme-border bg-theme-bg px-1.5 py-0.5 text-theme-text"
          >
            {row.source} · rev {row.revision}
          </span>
          {#if row.asset.withdrawn}
            <span
              class="rounded border border-theme-danger bg-theme-bg px-1.5 py-0.5 font-bold text-theme-text"
            >
              withdrawn
            </span>
          {/if}
        </div>
        <p class="text-theme-text">
          {row.asset.type} · {genreLabel} — {row.asset.alt}
        </p>
        <div class="flex flex-wrap gap-1">
          {#each badgeCues as cue (cue)}
            <span
              class="rounded border border-theme-border bg-theme-bg px-1 py-0.5 font-mono text-theme-text"
            >
              {cue}
            </span>
          {/each}
        </div>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        disabled={busy}
        onclick={() => (editing ? (editing = false) : beginEdit())}
        class="rounded border border-theme-text px-2 py-1 text-theme-text hover:underline"
      >
        {editButtonLabel}
      </button>
      <button
        type="button"
        disabled={busy}
        onclick={() => void toggleWithdrawn()}
        class="rounded border border-theme-text px-2 py-1 text-theme-text hover:underline"
      >
        {withdrawButtonLabel}
      </button>
      <button
        type="button"
        disabled={busy}
        onclick={() => onclone(row.asset)}
        class="rounded border border-theme-text px-2 py-1 text-theme-text hover:underline"
      >
        Clone
      </button>
      {#if row.revision > 0}
        {#if confirmingDelete}
          <button
            type="button"
            disabled={busy}
            onclick={() => void removeAsset()}
            class="rounded border border-theme-danger bg-theme-bg px-2 py-1 font-bold text-theme-text"
          >
            Confirm Delete
          </button>
        {:else}
          <button
            type="button"
            disabled={busy}
            onclick={() => (confirmingDelete = true)}
            class="rounded border border-theme-text px-2 py-1 text-theme-text hover:underline"
          >
            Delete
          </button>
        {/if}
      {/if}
    </div>
  </div>

  {#if rowError}
    <p class="font-medium text-theme-text" role="alert">{rowError}</p>
  {/if}

  {#if editing}
    <div class="grid gap-2 border-t border-theme-border pt-2 sm:grid-cols-2">
      <label class="flex flex-col gap-1">
        <span>Alt text</span>
        <input
          bind:value={alt}
          maxlength="240"
          class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
        />
      </label>
      <label class="flex flex-col gap-1">
        <span>Genres (comma-separated)</span>
        <input
          bind:value={genresInput}
          class="rounded border border-theme-text bg-theme-bg px-2 py-1 font-mono text-theme-text"
        />
      </label>
      <label class="flex flex-col gap-1">
        <span>Primary cues</span>
        <input
          bind:value={primaryInput}
          class="rounded border border-theme-text bg-theme-bg px-2 py-1 font-mono text-theme-text"
        />
      </label>
      <label class="flex flex-col gap-1">
        <span>Setting cues</span>
        <input
          bind:value={settingInput}
          class="rounded border border-theme-text bg-theme-bg px-2 py-1 font-mono text-theme-text"
        />
      </label>
      <label class="flex flex-col gap-1">
        <span>Mood cues</span>
        <input
          bind:value={moodInput}
          class="rounded border border-theme-text bg-theme-bg px-2 py-1 font-mono text-theme-text"
        />
      </label>
      <label class="flex flex-col gap-1">
        <span>Time / lighting / weather</span>
        <input
          bind:value={timeInput}
          class="rounded border border-theme-text bg-theme-bg px-2 py-1 font-mono text-theme-text"
        />
      </label>
      {#if row.asset.type === "npc"}
        <label class="flex flex-col gap-1">
          <span>Demographic cues</span>
          <input
            bind:value={demographicInput}
            class="rounded border border-theme-text bg-theme-bg px-2 py-1 font-mono text-theme-text"
          />
        </label>
        <label class="flex flex-col gap-1">
          <span>Feature cues</span>
          <input
            bind:value={featureInput}
            class="rounded border border-theme-text bg-theme-bg px-2 py-1 font-mono text-theme-text"
          />
        </label>
      {/if}
      <label class="flex flex-col gap-1">
        <span>Excludes</span>
        <input
          bind:value={excludesInput}
          class="rounded border border-theme-text bg-theme-bg px-2 py-1 font-mono text-theme-text"
        />
      </label>
      <label class="flex flex-col gap-1">
        <span>Crop X / Y (0–1)</span>
        <div class="grid grid-cols-2 gap-1">
          <input
            bind:value={cropX}
            placeholder="x"
            aria-label="Crop X"
            class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
          />
          <input
            bind:value={cropY}
            placeholder="y"
            aria-label="Crop Y"
            class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
          />
        </div>
      </label>
      <div class="flex items-center gap-2 sm:col-span-2">
        <button
          type="button"
          disabled={busy}
          onclick={() => void saveEdit()}
          class="rounded bg-theme-primary px-3 py-1 font-bold text-theme-on-primary hover:underline"
        >
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  {/if}
</li>
