<script lang="ts">
  /**
   * One private Cloud Backup. Delete and code reissue need only the admin
   * token (takedowns, lost codes). Reading anything inside the backup needs
   * its owner's vault key, which is held here only while the panel is open.
   */
  import ConfirmByTitle from "./ConfirmByTitle.svelte";
  import {
    AdminConsoleError,
    backupFileName,
    type AdminConsoleService,
    type BackupDetail,
  } from "#lib/services/admin/admin-console.js";
  import type { VaultInventoryRow } from "#lib/services/admin/vault-inventory.js";

  let {
    service,
    token,
    row,
    onclose,
    ondeleted,
  }: {
    service: AdminConsoleService;
    token: string;
    row: VaultInventoryRow;
    onclose: () => void;
    ondeleted: (id: string, auditFailed: boolean) => void;
  } = $props();

  const controller = new AbortController();
  let vaultKey = $state("");
  let opening = $state(false);
  let detail = $state<BackupDetail | null>(null);
  let keyError = $state("");
  let busy = $state(false);
  let actionError = $state("");
  let auditWarning = $state(false);
  let confirmingDelete = $state(false);
  let confirmingReissue = $state(false);
  let newCode = $state("");
  let copied = $state(false);

  $effect(() => () => {
    // Closing the panel drops in-flight reads and forgets every secret.
    controller.abort();
    vaultKey = "";
    newCode = "";
    detail = null;
  });

  function messageOf(cause: unknown, fallback: string) {
    return cause instanceof AdminConsoleError ? cause.message : fallback;
  }

  async function open() {
    const key = vaultKey.trim();
    if (!key || opening) return;
    opening = true;
    keyError = "";
    detail = null;
    try {
      detail = await service.openBackup(key, row.id, controller.signal);
    } catch (cause) {
      if (controller.signal.aborted) return;
      keyError = messageOf(cause, "Could not open this backup.");
    } finally {
      opening = false;
    }
  }

  function download() {
    if (!detail) return;
    const url = URL.createObjectURL(detail.download);
    const link = document.createElement("a");
    link.href = url;
    link.download = backupFileName(row.title, row.id);
    link.click();
    URL.revokeObjectURL(url);
  }

  async function run<T extends { auditFailed?: true }>(
    action: () => Promise<T>,
  ): Promise<T | null> {
    busy = true;
    actionError = "";
    auditWarning = false;
    try {
      const result = await action();
      auditWarning = result.auditFailed === true;
      return result;
    } catch (cause) {
      actionError = messageOf(cause, "The action failed.");
      return null;
    } finally {
      busy = false;
    }
  }

  async function reissue() {
    const result = await run(() => service.reissueBackupCode(token, row.id));
    confirmingReissue = false;
    if (result) newCode = result.ownerCode;
  }

  async function remove() {
    const result = await run(() => service.deleteBackup(token, row.id));
    if (result) ondeleted(row.id, result.auditFailed === true);
  }

  async function copyCode() {
    await navigator.clipboard?.writeText(newCode);
    copied = true;
  }
</script>

{#snippet keyForm()}
  <form
    class="mt-2 flex max-w-md gap-2"
    onsubmit={(event) => {
      event.preventDefault();
      void open();
    }}
  >
    <input
      type="password"
      bind:value={vaultKey}
      placeholder="Vault key"
      aria-label="Vault key"
      autocomplete="off"
      class="flex-1 rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text placeholder-theme-muted focus:border-theme-primary focus:outline-none"
    />
    <button
      type="submit"
      disabled={opening || !vaultKey.trim()}
      class="rounded bg-theme-primary px-3 py-1 font-bold text-theme-on-primary disabled:cursor-not-allowed"
    >
      {opening ? "Opening…" : "Open"}
    </button>
  </form>
  {#if keyError}
    <p class="mt-2 text-theme-text" role="alert">{keyError}</p>
  {/if}
{/snippet}

{#snippet contents(backup: BackupDetail)}
  <div class="mt-3 grid gap-4 md:grid-cols-3" data-testid="backup-contents">
    <div>
      <h4 class="mb-1 text-xs font-bold text-theme-text">
        Entities ({backup.entities.length})
      </h4>
      <ul class="max-h-64 overflow-y-auto">
        {#each backup.entities as entity (entity.id)}
          <li>
            {entity.title}
            <span class="text-xs text-theme-text">{entity.type}</span>
          </li>
        {:else}
          <li class="text-theme-text">No entities.</li>
        {/each}
      </ul>
    </div>
    <div>
      <h4 class="mb-1 text-xs font-bold text-theme-text">Restore points</h4>
      <ul>
        {#each backup.restorePoints as point (point.date)}
          <li>
            {point.date}
            <span class="text-xs text-theme-text">rev {point.revision}</span>
          </li>
        {:else}
          <li class="text-theme-text">No restore points.</li>
        {/each}
      </ul>
    </div>
    <div>
      <h4 class="mb-1 text-xs font-bold text-theme-text">Deleted items</h4>
      <ul>
        {#each backup.deleted as item (item.id)}
          <li>
            {item.title ?? item.id}
            <span class="text-xs text-theme-text">{item.kind}</span>
          </li>
        {:else}
          <li class="text-theme-text">Nothing deleted.</li>
        {/each}
      </ul>
    </div>
  </div>
  <button
    type="button"
    class="mt-3 inline-flex items-center gap-1 rounded border border-theme-text px-3 py-1 hover:underline"
    onclick={download}
  >
    <span class="icon-[lucide--download] h-4 w-4" aria-hidden="true"></span>
    Download backup
  </button>
{/snippet}

{#snippet actions()}
  <div class="mt-4 flex flex-wrap gap-2 border-t border-theme-border pt-3">
    <button
      type="button"
      disabled={busy}
      class="inline-flex items-center gap-1 rounded border border-theme-text px-3 py-1 hover:underline disabled:cursor-not-allowed disabled:border-dashed"
      onclick={() => (confirmingReissue = true)}
    >
      <span class="icon-[lucide--key-round] h-4 w-4" aria-hidden="true"></span>
      Reissue code
    </button>
    <button
      type="button"
      disabled={busy}
      class="inline-flex items-center gap-1 rounded border border-theme-text px-3 py-1 text-theme-text disabled:cursor-not-allowed disabled:border-dashed"
      onclick={() => (confirmingDelete = true)}
    >
      <span class="icon-[lucide--trash-2] h-4 w-4" aria-hidden="true"></span>
      Delete backup
    </button>
  </div>
  {#if confirmingReissue}
    <div class="mt-3 rounded border border-theme-border p-3">
      <p class="text-xs text-theme-text">
        The owner's current code stops working and sharing is turned off.
      </p>
      <div class="mt-2 flex gap-2">
        <button
          type="button"
          disabled={busy}
          class="rounded bg-theme-primary px-3 py-1 font-bold text-theme-on-primary disabled:cursor-not-allowed"
          onclick={reissue}
        >
          {busy ? "Working…" : "Reissue"}
        </button>
        <button
          type="button"
          class="rounded px-3 py-1 text-theme-text hover:underline"
          onclick={() => (confirmingReissue = false)}
        >
          Cancel
        </button>
      </div>
    </div>
  {/if}
  {#if confirmingDelete}
    <ConfirmByTitle
      title={row.title}
      actionLabel="Delete backup"
      {busy}
      onconfirm={remove}
      oncancel={() => (confirmingDelete = false)}
    />
  {/if}
{/snippet}

<section
  class="mt-4 rounded border border-theme-border bg-theme-surface p-4"
  aria-label="Backup {row.title}"
  data-testid="backup-panel"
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

  <p class="mt-3 text-xs text-theme-text">
    Contents are private. Enter the vault key the owner gave you to view them.
  </p>
  {@render keyForm()}
  {#if detail}
    {@render contents(detail)}
  {/if}

  {@render actions()}

  {#if newCode}
    <div class="mt-3 rounded border border-theme-primary p-3" role="status">
      <p class="text-xs text-theme-text">
        New code. It is shown only now; send it to the owner.
      </p>
      <div class="mt-1 flex items-center gap-2">
        <code data-testid="new-owner-code">{newCode}</code>
        <button
          type="button"
          aria-label="Copy code"
          title="Copy code"
          class="text-theme-text hover:underline"
          onclick={copyCode}
        >
          <span
            class="{copied
              ? 'icon-[lucide--check]'
              : 'icon-[lucide--copy]'} h-4 w-4"
            aria-hidden="true"
          ></span>
        </button>
      </div>
    </div>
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
