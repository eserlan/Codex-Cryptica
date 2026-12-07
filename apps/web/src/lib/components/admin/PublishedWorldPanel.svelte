<script lang="ts">
  /**
   * One published world: what the public sees, its reports, and the
   * moderation actions. Published worlds are public, so the admin token is
   * enough; the owner's write token is never needed or shown.
   */
  import ConfirmByTitle from "./ConfirmByTitle.svelte";
  import EntityList from "./EntityList.svelte";
  import { basePath } from "#lib/utils/base-path.js";
  import {
    AdminConsoleError,
    type AdminConsoleService,
    type PublishedDetail,
    type SuspensionMode,
  } from "#lib/services/admin/admin-console.js";
  import type { VaultInventoryRow } from "#lib/services/admin/vault-inventory.js";

  let {
    service,
    token,
    row,
    onclose,
    onbusychange,
    onsuspension,
    ondeleted,
  }: {
    service: AdminConsoleService;
    token: string;
    row: VaultInventoryRow;
    onclose: () => void;
    onbusychange?: (busy: boolean) => void;
    onsuspension: (id: string, mode: SuspensionMode | null) => void;
    ondeleted: (id: string, auditFailed: boolean) => void;
  } = $props();

  type Pending = SuspensionMode | "restore" | "delete" | null;

  const controller = new AbortController();
  let detail = $state<PublishedDetail | null>(null);
  let loadError = $state("");
  let reason = $state("");
  let pending = $state<Pending>(null);
  let busy = $state(false);
  let actionError = $state("");
  let auditWarning = $state(false);

  const current = $derived(
    detail ? (detail.suspension?.mode ?? null) : (row.suspension ?? null),
  );

  $effect(() => {
    service
      .publishedDetail(token, row.id, controller.signal)
      .then((loaded) => (detail = loaded))
      .catch((cause) => {
        if (controller.signal.aborted) return;
        loadError =
          cause instanceof AdminConsoleError
            ? cause.message
            : "Could not load this world.";
      });
    return () => controller.abort();
  });

  const confirmText: Record<Exclude<Pending, null | "delete">, string> = {
    delist:
      "Hide it from the public directory. Its link keeps working for anyone who has it.",
    disable: "Make its link stop working. It also leaves the directory.",
    restore: "Make it live again.",
  };

  function recordSuspension(mode: SuspensionMode | null) {
    if (detail) {
      detail.suspension = mode
        ? {
            schemaVersion: 1,
            publishId: row.id,
            mode,
            createdAt: new Date().toISOString(),
          }
        : null;
    }
    onsuspension(row.id, mode);
    pending = null;
    reason = "";
  }

  async function runAction(action: Exclude<Pending, null>) {
    if (action === "delete") {
      const result = await service.deletePublished(token, row.id);
      ondeleted(row.id, result.auditFailed === true);
      return;
    }
    const result =
      action === "restore"
        ? await service.restorePublished(token, row.id)
        : await service.suspendPublished(
            token,
            row.id,
            action,
            reason.trim() || undefined,
          );
    auditWarning = result.auditFailed === true;
    recordSuspension(result.suspension);
  }

  async function apply() {
    const action = pending;
    if (!action || busy) return;
    busy = true;
    onbusychange?.(true);
    actionError = "";
    auditWarning = false;
    try {
      await runAction(action);
    } catch (cause) {
      actionError =
        cause instanceof AdminConsoleError
          ? cause.message
          : "The action failed.";
    } finally {
      busy = false;
      onbusychange?.(false);
    }
  }
</script>

{#snippet actionButton(
  action: Exclude<Pending, null>,
  label: string,
  icon: string,
  tone: string,
)}
  <button
    type="button"
    disabled={busy}
    class="inline-flex items-center gap-1 rounded border px-3 py-1 disabled:cursor-not-allowed disabled:border-dashed {tone}"
    onclick={() => (pending = action)}
  >
    <span class="{icon} h-4 w-4" aria-hidden="true"></span>
    {label}
  </button>
{/snippet}

{#snippet overview(world: PublishedDetail)}
  <div class="mt-3 grid gap-4 md:grid-cols-2">
    <div>
      <h4 class="mb-1 text-xs font-bold text-theme-text">Directory listing</h4>
      {#if world.listing}
        <p class="font-bold">{world.listing.title}</p>
        <p class="whitespace-pre-line">{world.listing.description}</p>
        <p class="text-xs text-theme-text">
          {world.listing.labels.join(", ")}
        </p>
      {:else}
        <p class="text-theme-text">Not listed in the directory.</p>
      {/if}
      {#if world.notice?.fanContent}
        <p class="mt-2 text-xs text-theme-text">Marked as fan content.</p>
      {/if}
    </div>
    <div>
      <h4 class="mb-1 text-xs font-bold text-theme-text">
        Reports ({world.reports.length}{world.reportsMore ? "+" : ""})
      </h4>
      {#if world.reportsMore}
        <p class="mb-1 text-xs text-theme-text">
          Showing the {world.reports.length} newest. The Reports tab lists them all.
        </p>
      {/if}
      <ul>
        {#each world.reports as report (report.reportId)}
          <li>
            {report.receivedAt.slice(0, 10)}
            <span class="text-xs text-theme-text">{report.status}</span>
          </li>
        {:else}
          <li class="text-theme-text">No reports.</li>
        {/each}
      </ul>
    </div>
  </div>
  <h4 class="mt-4 mb-1 text-xs font-bold text-theme-text">
    Entities ({world.entities.length})
  </h4>
  <EntityList
    items={world.entities.map((entity) => ({ ...entity, label: entity.type }))}
    empty="No entities."
  />
  <a
    href="{basePath()}/guest/{world.id}"
    target="_blank"
    rel="noopener"
    class="mt-2 inline-flex items-center gap-1 text-theme-text underline"
  >
    Open the public view
    <span class="icon-[lucide--external-link] h-3 w-3" aria-hidden="true"
    ></span>
  </a>
{/snippet}

{#snippet actions()}
  <div class="mt-4 flex flex-wrap gap-2 border-t border-theme-border pt-3">
    {#if current !== "delist"}
      {@render actionButton(
        "delist",
        "Delist",
        "icon-[lucide--eye-off]",
        "border-theme-text hover:underline",
      )}
    {/if}
    {#if current !== "disable"}
      {@render actionButton(
        "disable",
        "Disable",
        "icon-[lucide--ban]",
        "border-theme-text hover:underline",
      )}
    {/if}
    {#if current}
      {@render actionButton(
        "restore",
        "Restore",
        "icon-[lucide--rotate-ccw]",
        "border-theme-text hover:underline",
      )}
    {/if}
    {@render actionButton(
      "delete",
      "Delete world",
      "icon-[lucide--trash-2]",
      "border-theme-text text-theme-text",
    )}
  </div>
  {#if pending === "delete"}
    <ConfirmByTitle
      title={row.title}
      actionLabel="Delete world"
      {busy}
      onconfirm={apply}
      oncancel={() => (pending = null)}
    />
  {:else if pending}
    <div class="mt-3 rounded border border-theme-border p-3">
      <p class="text-xs text-theme-text">{confirmText[pending]}</p>
      {#if pending !== "restore"}
        <label class="mt-2 block text-xs" for="published-action-reason">
          Reason (optional, kept in the log)
        </label>
        <select
          id="published-action-reason"
          bind:value={reason}
          class="mt-1 w-full rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text focus:border-theme-primary focus:outline-none"
        >
          <option value="">No reason</option>
          <option value="Copyright concern">Copyright concern</option>
          <option value="Policy review">Policy review</option>
          <option value="Owner request">Owner request</option>
        </select>
      {/if}
      <div class="mt-2 flex gap-2">
        <button
          type="button"
          disabled={busy}
          class="rounded bg-theme-primary px-3 py-1 font-bold text-theme-on-primary disabled:cursor-not-allowed"
          onclick={apply}
        >
          {busy ? "Working…" : "Confirm"}
        </button>
        <button
          type="button"
          class="rounded px-3 py-1 text-theme-text hover:underline"
          onclick={() => (pending = null)}
        >
          Cancel
        </button>
      </div>
    </div>
  {/if}
{/snippet}

<section
  class="mt-4 rounded border border-theme-border bg-theme-surface p-4"
  aria-label="Published world {row.title}"
  data-testid="published-panel"
>
  <header class="flex items-start justify-between gap-2">
    <div>
      <h3 class="font-bold">{row.title}</h3>
      <p class="text-xs text-theme-text">{row.id}</p>
    </div>
    <button
      type="button"
      aria-label="Close"
      title="Close"
      class="text-theme-text hover:underline"
      onclick={onclose}
    >
      <span class="icon-[lucide--x] h-4 w-4" aria-hidden="true"></span>
    </button>
  </header>

  {#if loadError}
    <p class="mt-3 text-theme-text" role="alert">{loadError}</p>
  {:else if detail}
    {@render overview(detail)}
    <!-- Actions wait for the detail, so a late load cannot overwrite a change. -->
    {@render actions()}
  {:else}
    <p class="mt-3 text-theme-text">Loading…</p>
  {/if}

  {#if actionError}
    <p class="mt-3 text-theme-text" role="alert">{actionError}</p>
  {/if}
  {#if auditWarning}
    <p class="mt-3 inline-flex items-center gap-1" role="status">
      <span class="icon-[lucide--triangle-alert] h-4 w-4" aria-hidden="true"
      ></span>
      Done, but the audit log could not record it.
    </p>
  {/if}
</section>
