<script lang="ts">
  /**
   * Public generator shared results moderation view (#5985).
   * Metadata-only listing with status/generator/search filters and revoke.
   */
  import { untrack } from "svelte";
  import { basePath } from "#lib/utils/base-path.js";
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import type {
    AdminShareListItem,
    AdminShareModerationPatch,
    AdminSharesService,
    AdminShareStatus,
    AdminShareVisibilityFilter,
  } from "#lib/services/admin/admin-shares.js";
  import LoadMore from "./LoadMore.svelte";

  let {
    service,
    token,
    onbusychange,
  }: {
    service: AdminSharesService;
    token: string;
    onbusychange?: (busy: boolean) => void;
  } = $props();

  let items = $state<AdminShareListItem[]>([]);
  let cursor = $state<string | null>(null);
  let status = $state<AdminShareStatus>("all");
  let visibility = $state<AdminShareVisibilityFilter>("all");
  let generatorId = $state("");
  let q = $state("");
  let loading = $state(false);
  let error = $state("");
  let busyId = $state<string | null>(null);
  let confirmingId = $state<string | null>(null);
  let auditWarning = $state(false);

  let requestEpoch = 0;

  function formatError(cause: unknown, fallback: string): string {
    return cause instanceof AdminConsoleError ? cause.message : fallback;
  }

  function applyPage(
    page: { items: AdminShareListItem[]; cursor: string | null },
    append: boolean,
  ) {
    if (!append) {
      items = page.items;
    } else {
      const seen = new Set(items.map((item) => item.shareId));
      items = [
        ...items,
        ...page.items.filter((item) => !seen.has(item.shareId)),
      ];
    }
    cursor = page.cursor;
  }

  async function load(nextCursor: string | null) {
    if (nextCursor && (loading || busyId)) return;
    const epoch = ++requestEpoch;
    loading = true;
    error = "";
    confirmingId = nextCursor ? confirmingId : null;
    try {
      const page = await service.list(token, {
        status,
        visibility,
        generatorId,
        q,
        cursor: nextCursor,
      });
      if (epoch === requestEpoch) applyPage(page, Boolean(nextCursor));
    } catch (cause) {
      if (epoch === requestEpoch) {
        error = formatError(cause, "Could not load shared results.");
      }
    } finally {
      if (epoch === requestEpoch) loading = false;
    }
  }

  $effect(() => {
    void token;
    untrack(() => void load(null));
  });

  async function revoke(item: AdminShareListItem) {
    if (busyId) return;
    busyId = item.shareId;
    onbusychange?.(true);
    error = "";
    auditWarning = false;
    try {
      const result = await service.revoke(token, item.shareId);
      items = items.map((row) =>
        row.shareId === item.shareId
          ? {
              ...row,
              status: "revoked",
              revokedAt: result.revokedAt ?? new Date().toISOString(),
            }
          : row,
      );
      auditWarning = result.auditFailed === true;
      confirmingId = null;
    } catch (cause) {
      error = formatError(cause, "Could not revoke the shared result.");
    } finally {
      busyId = null;
      onbusychange?.(false);
    }
  }

  async function moderate(
    item: AdminShareListItem,
    patch: AdminShareModerationPatch,
  ) {
    if (busyId) return;
    busyId = item.shareId;
    onbusychange?.(true);
    error = "";
    auditWarning = false;
    try {
      const result = await service.moderate(token, item.shareId, patch);
      items = items.map((row) =>
        row.shareId === item.shareId
          ? {
              ...row,
              isPublic: result.isPublic,
              moderationStatus: result.moderationStatus,
              featured: result.featured,
              moderatedAt: result.moderatedAt,
            }
          : row,
      );
      auditWarning = result.auditFailed === true;
    } catch (cause) {
      error = formatError(cause, "Could not update the shared result.");
    } finally {
      busyId = null;
      onbusychange?.(false);
    }
  }

  function visibilityLabel(item: AdminShareListItem): string {
    if (item.moderationStatus === "hidden") return "Hidden";
    if (item.isPublic && item.moderationStatus === "approved") return "Public";
    if (item.isPublic && item.moderationStatus === "pending") {
      return "Pending review";
    }
    return "Unlisted";
  }
</script>

{#snippet filterBar()}
  <form
    class="flex flex-wrap items-end gap-2 rounded border border-theme-border bg-theme-surface p-3 text-xs"
    onsubmit={(event) => {
      event.preventDefault();
      void load(null);
    }}
  >
    <label class="flex flex-col gap-1">
      <span>Status</span>
      <select
        bind:value={status}
        onchange={() => void load(null)}
        disabled={busyId !== null}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      >
        <option value="all">All</option>
        <option value="active">Active</option>
        <option value="revoked">Revoked</option>
      </select>
    </label>
    <label class="flex flex-col gap-1">
      <span>Visibility</span>
      <select
        bind:value={visibility}
        onchange={() => void load(null)}
        disabled={busyId !== null}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      >
        <option value="all">All</option>
        <option value="public">Public / Opted-in</option>
        <option value="pending">Pending review</option>
        <option value="approved">Approved</option>
        <option value="hidden">Hidden</option>
        <option value="unlisted">Unlisted</option>
        <option value="featured">Featured</option>
      </select>
    </label>
    <label class="flex flex-col gap-1">
      <span>Generator</span>
      <input
        type="text"
        bind:value={generatorId}
        placeholder="e.g. npc"
        disabled={busyId !== null}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      />
    </label>
    <label class="flex min-w-44 flex-1 flex-col gap-1">
      <span>Search</span>
      <input
        type="search"
        bind:value={q}
        placeholder="Title or share ID"
        disabled={busyId !== null}
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      />
    </label>
    <button
      type="submit"
      disabled={loading || busyId !== null}
      class="inline-flex items-center gap-1 rounded border border-theme-text px-3 py-1 font-bold text-theme-text hover:underline disabled:cursor-not-allowed"
    >
      <span class="icon-[lucide--refresh-cw] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Apply
    </button>
  </form>
{/snippet}

{#snippet rowActions(item: AdminShareListItem)}
  <div class="inline-flex items-center justify-end gap-2">
    <a
      href="{basePath()}/share/{item.shareId}"
      target="_blank"
      rel="noopener noreferrer"
      class="inline-flex items-center gap-1 text-theme-text underline"
      aria-label="Open {item.title} share page"
    >
      Open
      <span class="icon-[lucide--external-link] h-3 w-3" aria-hidden="true"
      ></span>
    </a>
    {#if item.status === "active"}
      {#if item.moderationStatus === "hidden"}
        <button
          type="button"
          disabled={busyId !== null}
          class="rounded border border-theme-text px-2 py-0.5 text-theme-text hover:underline disabled:cursor-not-allowed disabled:border-dashed"
          onclick={() => void moderate(item, { moderationStatus: "approved" })}
        >
          Restore
        </button>
      {:else if item.moderationStatus === "pending"}
        <button
          type="button"
          disabled={busyId !== null}
          class="rounded border border-theme-text px-2 py-0.5 font-bold text-theme-text hover:underline disabled:cursor-not-allowed disabled:border-dashed"
          onclick={() => void moderate(item, { moderationStatus: "approved" })}
        >
          Approve
        </button>
        <button
          type="button"
          disabled={busyId !== null}
          class="rounded border border-theme-text px-2 py-0.5 text-theme-text hover:underline disabled:cursor-not-allowed disabled:border-dashed"
          onclick={() => void moderate(item, { moderationStatus: "hidden" })}
        >
          Hide
        </button>
      {:else}
        <button
          type="button"
          disabled={busyId !== null}
          class="rounded border border-theme-text px-2 py-0.5 text-theme-text hover:underline disabled:cursor-not-allowed disabled:border-dashed"
          onclick={() => void moderate(item, { moderationStatus: "hidden" })}
        >
          Hide
        </button>
      {/if}
      <button
        type="button"
        disabled={busyId !== null}
        class="rounded border border-theme-text px-2 py-0.5 text-theme-text hover:underline disabled:cursor-not-allowed disabled:border-dashed"
        onclick={() => void moderate(item, { featured: !item.featured })}
      >
        {item.featured ? "Unfeature" : "Feature"}
      </button>
      {#if confirmingId === item.shareId}
        <span
          class="inline-flex items-center gap-1"
          data-testid="share-revoke-confirmation"
        >
          <button
            type="button"
            disabled={busyId === item.shareId}
            class="rounded bg-theme-primary px-2 py-0.5 font-bold text-theme-on-primary disabled:cursor-not-allowed"
            onclick={() => void revoke(item)}
          >
            {busyId === item.shareId ? "Revoking…" : "Confirm"}
          </button>
          <button
            type="button"
            disabled={busyId === item.shareId}
            class="rounded px-2 py-0.5 text-theme-text hover:underline disabled:cursor-not-allowed"
            onclick={() => (confirmingId = null)}
          >
            Cancel
          </button>
        </span>
      {:else}
        <button
          type="button"
          disabled={busyId !== null}
          class="rounded border border-theme-text px-2 py-0.5 text-theme-text hover:underline disabled:cursor-not-allowed disabled:border-dashed"
          onclick={() => (confirmingId = item.shareId)}
        >
          Revoke
        </button>
      {/if}
    {/if}
  </div>
{/snippet}

{#snippet shareRow(item: AdminShareListItem)}
  <tr class="border-b border-theme-border/40" data-testid="shared-result-row">
    <td class="px-2 py-2">
      <div class="font-bold text-theme-text">{item.title}</div>
      <div class="font-mono text-xs text-theme-text">{item.shareId}</div>
    </td>
    <td class="px-2 py-2 whitespace-nowrap text-theme-text">
      {item.generatorId}
    </td>
    <td class="px-2 py-2 whitespace-nowrap text-theme-text">
      {item.theme ?? "—"}
    </td>
    <td class="px-2 py-2 whitespace-nowrap text-theme-text">
      {item.createdAt.slice(0, 16).replace("T", " ")}
    </td>
    <td class="px-2 py-2 text-right whitespace-nowrap text-theme-text">
      {item.viewCount}
    </td>
    <td class="px-2 py-2 whitespace-nowrap">
      <div class="inline-flex flex-wrap items-center gap-1">
        <span
          class="inline-block rounded border px-1.5 py-0.5 text-xs {item.moderationStatus ===
          'hidden'
            ? 'border-theme-danger font-bold text-theme-text'
            : item.isPublic
              ? 'border-theme-text font-bold text-theme-text'
              : 'border-theme-border text-theme-text'}"
        >
          {visibilityLabel(item)}
        </span>
        {#if item.featured}
          <span
            class="inline-flex items-center gap-1 rounded border border-theme-primary px-1.5 py-0.5 text-xs font-bold text-theme-text"
          >
            <span class="icon-[lucide--star] h-3 w-3" aria-hidden="true"></span>
            Featured
          </span>
        {/if}
      </div>
    </td>
    <td class="px-2 py-2 whitespace-nowrap">
      <span
        class="inline-block rounded border px-1.5 py-0.5 text-xs {item.status ===
        'revoked'
          ? 'border-theme-border text-theme-text'
          : 'border-theme-text font-bold text-theme-text'}"
      >
        {item.status === "revoked" ? "Revoked" : "Active"}
      </span>
    </td>
    <td class="px-2 py-2 text-right whitespace-nowrap">
      {@render rowActions(item)}
    </td>
  </tr>
{/snippet}

<div class="mt-3 flex flex-col gap-3" data-testid="shared-results-view">
  {@render filterBar()}

  {#if error}
    <p class="text-theme-text" role="alert">{error}</p>
  {/if}
  {#if auditWarning}
    <p class="inline-flex items-center gap-1 text-theme-text" role="status">
      <span class="icon-[lucide--triangle-alert] h-4 w-4" aria-hidden="true"
      ></span>
      Done, but the audit log could not record it.
    </p>
  {/if}

  {#if items.length === 0 && !loading && !error}
    <p class="mt-2 text-theme-text">No shared results match these filters.</p>
  {:else if items.length > 0}
    <div class="overflow-x-auto">
      <table class="w-full border-collapse text-left text-xs">
        <thead>
          <tr class="border-b border-theme-border text-theme-text">
            <th scope="col" class="px-2 py-2 font-bold">Title / Share ID</th>
            <th scope="col" class="px-2 py-2 font-bold">Generator</th>
            <th scope="col" class="px-2 py-2 font-bold">Theme</th>
            <th scope="col" class="px-2 py-2 font-bold">Created</th>
            <th scope="col" class="px-2 py-2 text-right font-bold">Views</th>
            <th scope="col" class="px-2 py-2 font-bold">Visibility</th>
            <th scope="col" class="px-2 py-2 font-bold">Status</th>
            <th scope="col" class="px-2 py-2 text-right font-bold">Actions</th>
          </tr>
        </thead>
        <tbody>
          {#each items as item (item.shareId)}
            {@render shareRow(item)}
          {/each}
        </tbody>
      </table>
    </div>
  {/if}

  <LoadMore
    {loading}
    hasMore={cursor !== null}
    onmore={() => void load(cursor)}
  />
</div>
