<script lang="ts">
  import { vault } from "#lib/stores/vault.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { getFileSystemAccessUnsupportedMessage } from "#lib/utils/fs.js";
  import MirrorConflictsBanner from "./MirrorConflictsBanner.svelte";

  let sectionEl = $state<HTMLElement | null>(null);
  let isBusy = $state(false);

  const mirror = $derived(vault.folderMirror);
  const mirrorState = $derived(mirror?.state ?? "saved_in_browser");
  const vaultId = $derived(vault.activeVaultId);

  const STATUS_META = {
    pending: {
      icon: "icon-[lucide--loader-2] animate-spin",
      badgeClass: "border-theme-primary/40 bg-theme-primary/10 text-theme-text",
    },
    up_to_date: {
      icon: "icon-[lucide--folder-check]",
      badgeClass: "border-theme-primary/40 bg-theme-primary/10 text-theme-text",
    },
    permission_required: {
      icon: "icon-[lucide--lock]",
      badgeClass: "border-amber-500/30 bg-amber-500/5 text-theme-text",
    },
    conflict_or_error: {
      icon: "icon-[lucide--alert-triangle]",
      badgeClass: "border-theme-danger/40 bg-theme-danger/10 text-theme-text",
    },
    saved_in_browser: {
      icon: "icon-[lucide--folder-sync]",
      badgeClass: "border-theme-border bg-theme-surface text-theme-text",
    },
  } as const;

  const statusLabel = $derived.by(() => {
    switch (mirrorState) {
      case "pending":
        return `Pending disk writes (${mirror?.pendingCount ?? 0})`;
      case "up_to_date":
        return "Disk up to date";
      case "permission_required":
        return "Permission required";
      case "conflict_or_error":
        return "Mirror paused — conflict or error";
      default:
        return "Saved in browser";
    }
  });

  const statusMeta = $derived(STATUS_META[mirrorState]);
  const hasFolderHandle = $derived(mirror?.hasFolderHandle ?? false);
  const folderDisplayName = $derived(
    hasFolderHandle
      ? (mirror?.folderName ?? "Linked folder")
      : "No folder linked yet",
  );
  const linkButtonLabel = $derived(
    hasFolderHandle ? "Change folder" : "Link folder",
  );
  const showGrantAccess = $derived(
    mirrorState === "permission_required" && Boolean(vaultId),
  );
  const showBaselineHint = $derived(
    !hasFolderHandle || !(mirror?.baselineVerified ?? false),
  );

  const canToggleAutoMirror = $derived(
    Boolean(
      vaultId &&
      mirror?.supported &&
      hasFolderHandle &&
      mirror.baselineVerified &&
      !isBusy,
    ),
  );

  $effect(() => {
    if (vaultId) {
      void vault.folderMirror?.hydrate(vaultId);
    }
  });

  $effect(() => {
    if (
      modalUIStore.requestedSettingsSection === "local-folder-mirror" &&
      sectionEl
    ) {
      sectionEl.scrollIntoView?.({ behavior: "smooth", block: "start" });
      modalUIStore.requestedSettingsSection = null;
    }
  });

  async function runAction(action: () => Promise<void>) {
    if (isBusy) return;
    isBusy = true;
    try {
      await action();
    } catch (err) {
      notificationStore.notify(
        err instanceof Error ? err.message : "Folder action failed.",
        "error",
      );
    } finally {
      isBusy = false;
    }
  }

  function handleLinkFolder() {
    const activeId = vault.activeVaultId;
    if (!activeId) return;
    void runAction(async () => {
      await vault.folderMirror?.linkFolder(activeId);
    });
  }

  function handleGrantAccess() {
    const activeId = vault.activeVaultId;
    if (!activeId) return;
    void runAction(async () => {
      await vault.folderMirror?.grantAccess(activeId);
    });
  }

  function handleDrainNow() {
    const activeId = vault.activeVaultId;
    if (!activeId) return;
    void runAction(async () => {
      await vault.folderMirror?.drainNow(activeId);
    });
  }

  function handleToggleAutoMirror(event: Event) {
    const activeId = vault.activeVaultId;
    if (!activeId) return;
    const target = event.currentTarget as HTMLInputElement;
    const nextEnabled = target.checked;
    void runAction(async () => {
      const result = await vault.folderMirror?.setAutoMirror(
        activeId,
        nextEnabled,
      );
      if (nextEnabled && !result) {
        target.checked = false;
        notificationStore.notify(
          "Link a folder, finish one Save or Load, and grant folder permission before turning on automatic mirroring.",
          "info",
        );
      }
    });
  }

  async function handleUnlink() {
    const activeId = vault.activeVaultId;
    if (!activeId) return;
    const confirmed = await notificationStore.confirm({
      title: "Unlink local folder?",
      message:
        "This stops mirroring and disconnects the folder from this vault. Files already in your browser and on disk are kept.",
      confirmLabel: "Unlink folder",
      cancelLabel: "Cancel",
      isDangerous: true,
    });
    if (!confirmed) return;
    await runAction(async () => {
      await vault.folderMirror?.unlinkFolder(activeId);
    });
  }
</script>

<section id="local-folder-mirror" bind:this={sectionEl} class="space-y-4">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <h3
      class="text-base font-bold text-theme-text uppercase font-header tracking-widest"
    >
      Local Folder Mirror
    </h3>
    <span
      data-testid="folder-mirror-status-pill"
      class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold {statusMeta.badgeClass}"
    >
      <span class="{statusMeta.icon} w-3.5 h-3.5" aria-hidden="true"></span>
      {statusLabel}
    </span>
  </div>

  <div
    class="bg-theme-bg/50 border border-theme-border p-4 rounded-lg space-y-4 max-md:panel-flat"
  >
    {#if !mirror?.supported}
      <div class="space-y-2 text-xs text-theme-text leading-relaxed">
        <p>{getFileSystemAccessUnsupportedMessage()}</p>
        <p class="text-theme-text">
          Your vault stays saved in browser storage on this device, and Portable
          Backup below works in every browser.
        </p>
      </div>
    {:else}
      <div
        class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-theme-border/30"
      >
        <div>
          <span
            class="block text-xs font-semibold text-theme-text uppercase tracking-wider"
          >
            Linked Folder
          </span>
          <span class="text-sm font-medium text-theme-text">
            {folderDisplayName}
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isBusy || !vaultId}
            onclick={handleLinkFolder}
            class="px-3 py-1.5 rounded border border-theme-text/70 bg-theme-surface text-xs font-semibold text-theme-text hover:border-theme-primary transition-colors disabled:cursor-not-allowed"
          >
            {linkButtonLabel}
          </button>
          <button
            type="button"
            disabled={isBusy}
            onclick={() => runAction(() => vault.saveToFolder())}
            class="px-3 py-1.5 rounded bg-theme-primary text-theme-on-primary text-xs font-semibold hover:brightness-110 transition-all disabled:cursor-not-allowed"
          >
            Save to folder
          </button>
          <button
            type="button"
            disabled={isBusy}
            onclick={() => runAction(() => vault.loadFromFolder())}
            class="px-3 py-1.5 rounded border border-theme-text/70 bg-theme-surface text-xs font-semibold text-theme-text hover:border-theme-primary transition-colors disabled:cursor-not-allowed"
          >
            Load from folder
          </button>
          {#if showGrantAccess}
            <button
              type="button"
              disabled={isBusy}
              onclick={handleGrantAccess}
              class="px-3 py-1.5 rounded border border-amber-500/60 bg-amber-500/10 text-xs font-semibold text-theme-text hover:bg-amber-500/20 transition-colors disabled:cursor-not-allowed"
            >
              Grant access
            </button>
          {/if}
          {#if hasFolderHandle}
            <button
              type="button"
              disabled={isBusy}
              onclick={handleUnlink}
              class="px-3 py-1.5 rounded border border-theme-text/70 bg-theme-danger/15 text-xs font-semibold text-theme-text hover:bg-theme-danger/25 transition-colors disabled:cursor-not-allowed"
            >
              Unlink folder
            </button>
          {/if}
        </div>
      </div>

      <div class="space-y-2">
        <label class="flex items-start gap-3 cursor-pointer">
          <input
            id="auto-mirror-toggle"
            type="checkbox"
            checked={mirror.autoMirrorEnabled}
            disabled={!canToggleAutoMirror}
            aria-describedby="auto-mirror-help"
            onchange={handleToggleAutoMirror}
            class="mt-0.5 w-4 h-4 accent-theme-primary disabled:cursor-not-allowed"
          />
          <span class="text-sm font-semibold text-theme-text">
            Mirror edits to linked folder automatically
          </span>
        </label>

        {#if showBaselineHint}
          <p class="text-xs text-theme-text pl-7">
            Link a folder and run Save to folder or Load from folder once first
            so Codex Cryptica has a verified copy to compare against.
          </p>
        {/if}

        <p
          id="auto-mirror-help"
          class="text-xs text-theme-text leading-relaxed pl-7"
        >
          Only changes saved in Codex Cryptica are written to your folder. Files
          modified, added, or deleted outside the app are paused instead of
          overwritten. Browser folder access cannot lock files against another
          editor saving at the exact same instant, so pause automatic mirroring
          before editing the same notes elsewhere.
        </p>
      </div>

      <MirrorConflictsBanner
        conflicts={mirror.conflicts}
        errors={mirror.errors}
        {isBusy}
        onLoadFromFolder={() => runAction(() => vault.loadFromFolder())}
        onSaveToFolder={() => runAction(() => vault.saveToFolder())}
        onRetryPending={handleDrainNow}
        onDismiss={vaultId
          ? (filePath) =>
              runAction(
                () =>
                  vault.folderMirror?.dismissIssue(vaultId, filePath) ??
                  Promise.resolve(),
              )
          : undefined}
      />
    {/if}
  </div>
</section>
