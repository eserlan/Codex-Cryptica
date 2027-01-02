<script lang="ts">
  import { vault } from "#lib/stores/vault.svelte.js";
  import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
  import type { VaultRecord } from "#lib/utils/idb.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import {
    checkPendingChangesBeforeAction,
    countPendingChangesForVault,
  } from "#lib/stores/pending-changes-gate.js";
  import { isVaultWriteLockTimeoutError } from "#lib/services/chat-bridge-vault-lock.js";
  import { withPendingChangesLock } from "#lib/stores/chat-bridge-changes-lock.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import ModalShell from "#lib/components/ui/ModalShell.svelte";
  import {
    isFileSystemAccessSupported,
    pickDirectory,
    pickFolderFilesFallback,
  } from "#lib/utils/fs.js";
  import { writeFolderFilesToVault } from "#lib/utils/vault-archive.js";

  let { onClose }: { onClose: () => void } = $props();

  let isLoading = $state(false);
  let showCreate = $state(false);

  // Quick Start is mounted once, globally, via GlobalModalProvider (not
  // duplicated inline here) so only one instance ever exists. Close this
  // switcher too once Quick Start finishes/cancels, matching the previous
  // "close both together" behavior.
  let wasQuickStartOpen = $state(false);
  $effect(() => {
    if (modalUIStore.showQuickStartModal) {
      wasQuickStartOpen = true;
    } else if (wasQuickStartOpen) {
      wasQuickStartOpen = false;
      onClose();
    }
  });

  // Honor the intent the switcher was opened with (e.g. from the welcome screen
  // "Create New Vault" action), then consume it so it doesn't re-fire.
  $effect(() => {
    if (modalUIStore.vaultSwitcherIntent === "create") {
      showCreate = true;
      modalUIStore.vaultSwitcherIntent = null;
    }
  });

  let newVaultName = $state("");
  let editingId = $state<string | null>(null);
  let editName = $state("");

  const handleFolderError = (e: unknown, fallbackMessage?: string) => {
    if (e instanceof Error && e.name === "AbortError") return;
    if (e instanceof Error && e.name === "NotSupportedError") {
      notificationStore.notify(e.message, "error", true);
      return;
    }
    console.error(e);
    if (fallbackMessage) {
      const msg =
        e instanceof Error && e.message
          ? `${fallbackMessage} ${e.message}`
          : fallbackMessage;
      notificationStore.notify(msg, "error", true);
    }
  };

  const ensureFallbackTarget = async (
    pickedName: string,
    options?: { vaultName?: string; targetVault?: VaultRecord },
  ) => {
    const existing = options?.targetVault;
    if (existing) {
      if (existing.id !== vaultRegistry.activeVaultId) {
        await vault.switchVault(existing.id);
      }
      return { vaultId: existing.id, name: existing.name };
    }
    const name = options?.vaultName?.trim() || pickedName;
    return { vaultId: await vault.createVault(name), name };
  };

  const importFolderViaFallback = async (options?: {
    vaultName?: string;
    targetVault?: VaultRecord;
  }) => {
    const picked = await pickFolderFilesFallback(() =>
      notificationStore.confirm({
        title: "Empty Folder Selection",
        message:
          "The browser returned no files. If you selected an empty folder, confirm to continue; otherwise cancel.",
        confirmLabel: "Continue",
        cancelLabel: "Cancel",
      }),
    );
    if (!picked) return;
    const { vaultId, name } = await ensureFallbackTarget(
      picked.folderName,
      options,
    );
    const count = await writeFolderFilesToVault(vaultId, picked.files);
    await vault.loadFiles(false);
    const suffix = count === 1 ? "" : "s";
    notificationStore.notify(
      `Loaded "${name}" into browser storage (${count} file${suffix}). Live folder sync requires Chrome or Edge.`,
      "info",
    );
    if (!options?.targetVault) onClose();
  };

  const handleLoadFromFolder = async () => {
    isLoading = true;
    try {
      if (!isFileSystemAccessSupported()) {
        await importFolderViaFallback();
        return;
      }
      const handle = await pickDirectory({ mode: "readwrite" });
      const success = await vault.importFromFolder(handle);
      if (success) {
        onClose();
      } else if (vault.errorMessage) {
        // Show the create/import view where vault.errorMessage is surfaced
        showCreate = true;
      }
    } catch (e) {
      handleFolderError(e, "Failed to load folder.");
    } finally {
      isLoading = false;
    }
  };

  const handleSwitch = async (id: string) => {
    if (isLoading || id === vaultRegistry.activeVaultId) return;
    isLoading = true;
    try {
      const currentId = vaultRegistry.activeVaultId;
      if (currentId) {
        const gate = await checkPendingChangesBeforeAction(currentId);
        if (gate.needsConfirmation) {
          const countText =
            gate.remaining === 1
              ? "1 chat-app change is"
              : `${gate.remaining} chat-app changes are`;
          notificationStore.notify(
            `${countText} still waiting in the previous vault. Review them in Settings → AI when you return.`,
            "info",
          );
        }
      }
      await vault.switchVault(id);
      onClose();
    } catch (e) {
      console.error(e);
      notificationStore.notify(
        "Could not switch vaults. Please try again.",
        "error",
      );
    } finally {
      isLoading = false;
    }
  };

  const handleRename = async () => {
    if (!editingId || !editName.trim()) return;
    isLoading = true;
    try {
      await vaultRegistry.renameVault(editingId, editName);
      editingId = null;
    } catch (e) {
      console.error(e);
    } finally {
      isLoading = false;
    }
  };

  const deleteVaultMessage = (
    vaultName: string,
    pendingCount: number,
    isActive: boolean,
  ): string => {
    const saveInstruction = isActive
      ? "To keep a copy first, cancel and use Save a copy under Settings → AI."
      : `To keep a copy first, cancel, open "${vaultName}" first, and use Save a copy under Settings → AI.`;
    const pendingWarning =
      pendingCount > 0
        ? ` ${pendingCount === 1 ? "1 waiting chat-app change" : `${pendingCount} waiting chat-app changes`} for this vault will also be deleted. Queued changes may include GM-only notes. ${saveInstruction}`
        : "";
    return `Are you sure you want to permanently delete "${vaultName}" and all its files?${pendingWarning} This action cannot be undone.`;
  };

  const handleDelete = async (id: string) => {
    if (isLoading) return;
    const v = vaultRegistry.availableVaults.find((v) => v.id === id);
    if (!v) return;

    isLoading = true;
    try {
      const gate = await checkPendingChangesBeforeAction(id);
      let shownCount = gate.remaining;

      const confirmDelete = (count: number) =>
        notificationStore.confirm({
          title: "Delete Vault",
          message: deleteVaultMessage(
            v.name,
            count,
            id === vaultRegistry.activeVaultId,
          ),
          confirmLabel: "Delete Forever",
          cancelLabel: "Cancel",
          isDangerous: true,
        });

      let confirmed = await confirmDelete(shownCount);
      while (confirmed) {
        const outcome = await withPendingChangesLock(id, async () => {
          const latestCount = await countPendingChangesForVault(id);
          if (latestCount !== shownCount) {
            return { reconfirmCount: latestCount };
          }
          await vault.deleteVault(id);
          // Finish queue, receipt, and share/grant cleanup before releasing the lock.
          try {
            const { ChatBridgeBackground } =
              await import("#lib/services/chat-bridge-background.js");
            await new ChatBridgeBackground().vaultDeleted(id);
          } catch (cleanupError) {
            console.warn(
              "[VaultSwitcherModal] Could not complete chat-bridge cleanup after deleting vault",
              cleanupError,
            );
          }
          return { reconfirmCount: null };
        });
        if (outcome.reconfirmCount === null) break;
        shownCount = outcome.reconfirmCount;
        confirmed = await confirmDelete(shownCount);
      }
    } catch (e) {
      console.error(e);
      notificationStore.notify(
        isVaultWriteLockTimeoutError(e)
          ? "Could not delete the vault because chat-app changes are still busy. Please try again."
          : "Could not delete the vault. Please try again.",
        "error",
      );
    } finally {
      isLoading = false;
    }
  };

  const startRename = (v: VaultRecord) => {
    editingId = v.id;
    editName = v.name;
  };

  const handleCreate = async () => {
    if (!newVaultName.trim()) return;
    isLoading = true;
    try {
      await vault.createVault(newVaultName);
      onClose();
    } catch (e) {
      console.error(e);
      const message =
        e instanceof Error && e.message
          ? e.message
          : "Failed to create vault. Your browser may be blocking storage access.";
      notificationStore.notify(message, "error", true);
    } finally {
      isLoading = false;
    }
  };

  const handleImport = async () => {
    if (!newVaultName.trim()) return;
    isLoading = true;
    try {
      if (!isFileSystemAccessSupported()) {
        await importFolderViaFallback({ vaultName: newVaultName });
        return;
      }
      // 1. Get handle immediately (must be user triggered)
      const handle = await pickDirectory({ mode: "read" });

      // 2. Create the vault
      await vault.createVault(newVaultName);

      // 3. Trigger import into that vault using the handle we already got
      // Note: vault.switchVault is called inside createVault,
      // so vault.importFromFolder will use the correct destination.
      const success = await vault.importFromFolder(handle);

      // Only close if we actually finished or the user didn't cancel/fail
      if (success) {
        onClose();
      }
    } catch (e) {
      handleFolderError(
        e,
        "Failed to import the selected folder. The import may be partial; retry it to continue.",
      );
    } finally {
      isLoading = false;
    }
  };

  const handleImportToVault = async (v: VaultRecord) => {
    isLoading = true;
    try {
      if (!isFileSystemAccessSupported()) {
        await importFolderViaFallback({ targetVault: v });
        return;
      }
      const handle = await pickDirectory({ mode: "read" });
      if (v.id !== vaultRegistry.activeVaultId) {
        await vault.switchVault(v.id);
      }
      await vault.importFromFolder(handle);
    } catch (e) {
      handleFolderError(
        e,
        "Failed to restore from the selected folder. The import may be partial; retry it to continue.",
      );
    } finally {
      isLoading = false;
    }
  };

  const formatDate = (ts: number) => {
    return new Date(ts).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const focusNode = (node: HTMLElement) => {
    node.focus();
  };

  const openCreate = () => {
    showCreate = true;
  };

  // ui-check-ignore: WCAG 1.4.3 exempts disabled controls; opacity provides a visible disabled cue on touch devices.
  const importButtonClass =
    "px-4 py-1.5 bg-theme-accent hover:bg-theme-accent-hover text-theme-on-primary font-bold text-sm rounded shadow-[0_0_15px_rgba(var(--theme-accent-rgb),0.3)] transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed";
</script>

<ModalShell
  open={true}
  {onClose}
  labelledBy="vault-selector-title"
  backdropClass="bg-black/50 backdrop-blur-sm"
  zIndexClass="z-[90]"
  class="bg-theme-surface border border-theme-border rounded-lg max-h-[80vh] flex flex-col"
  maxWidthClass="max-w-lg"
>
  <div data-testid="vault-switcher-modal" class="contents">
    <div
      class="p-4 border-b border-theme-border flex justify-between items-center bg-theme-bg"
    >
      <h2
        id="vault-selector-title"
        class="text-lg font-bold text-theme-primary tracking-wide"
      >
        SWITCH VAULT
      </h2>
      <button
        type="button"
        onclick={onClose}
        class="text-theme-muted hover:text-theme-text"
        title="Close Switch Vault"
        aria-label="Close Switch Vault"
      >
        <span aria-hidden="true" class="icon-[lucide--x] w-5 h-5"></span>
      </button>
    </div>

    <div class="overflow-y-auto p-2 space-y-1 flex-1 bg-theme-bg/50 relative">
      {#each vaultRegistry.availableVaults as v (v.id)}
        <div
          class="w-full text-left p-3 rounded border transition-all flex justify-between items-center group
            {v.id === vaultRegistry.activeVaultId
            ? 'bg-theme-primary/10 border-theme-primary text-theme-primary'
            : 'bg-theme-surface border-transparent hover:border-theme-border hover:bg-theme-surface/80 text-theme-text'}"
        >
          {#if editingId === v.id}
            <form
              class="flex-1 flex gap-2 items-center"
              onsubmit={(e) => {
                e.preventDefault();
                handleRename();
              }}
            >
              <input
                bind:value={editName}
                aria-label="New vault name"
                use:focusNode
                class="bg-theme-bg border border-theme-primary rounded px-2 py-1 text-sm flex-1 text-theme-text focus:outline-none"
                onclick={(e) => e.stopPropagation()}
              />
              <button
                type="submit"
                class="text-theme-primary px-2 hover:bg-theme-primary/10 rounded py-1"
                disabled={isLoading}
                title="Save Name"
                aria-label="Save Name"
              >
                <span aria-hidden="true" class="icon-[lucide--check] w-4 h-4"
                ></span>
              </button>
              <button
                type="button"
                class="text-theme-muted px-2 hover:bg-theme-border rounded py-1"
                onclick={() => (editingId = null)}
                title="Cancel Rename"
                aria-label="Cancel Rename"
              >
                <span aria-hidden="true" class="icon-[lucide--x] w-4 h-4"
                ></span>
              </button>
            </form>
          {:else}
            <button
              class="flex-1 text-left disabled:opacity-50"
              onclick={() => handleSwitch(v.id)}
              disabled={isLoading || !!editingId}
            >
              <div class="font-bold text-sm flex items-center gap-2">
                {v.name}
                {#if v.id === vaultRegistry.activeVaultId}
                  <span
                    class="text-micro bg-theme-primary text-theme-bg px-1.5 py-0.5 rounded-full font-header"
                    >ACTIVE</span
                  >
                  {#if (vault.status as string) === "needs-permission"}
                    <span
                      class="text-micro bg-amber-500/20 text-amber-500 border border-amber-500/40 px-1.5 py-0.5 rounded-full font-header flex items-center gap-1"
                      title="Folder permission required"
                      data-testid="needs-permission-badge"
                    >
                      <span
                        class="icon-[lucide--lock] w-3 h-3"
                        aria-hidden="true"
                      ></span>
                      LOCKED
                    </span>
                  {/if}
                {/if}
              </div>
              <div class="text-xs text-theme-muted mt-1 font-header">
                Last opened: {formatDate(v.lastOpenedAt)}
              </div>
            </button>

            <div class="text-right flex items-center gap-1 pl-2">
              <div
                class="text-xs font-header text-theme-secondary mr-2 hidden sm:block"
              >
                {v.entityCount || 0} Items
              </div>

              {#if v.id === vaultRegistry.activeVaultId}
                <button
                  type="button"
                  class="p-1.5 hover:bg-theme-border rounded text-theme-accent hover:text-theme-primary opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                  onclick={() => vault.reloadFromDisk()}
                  title="Reload from Disk - discards the fast-start cache and re-reads this vault from the internal archive. Use this if the app is showing older content than you expect."
                  aria-label="Reload from Disk"
                  disabled={isLoading || !!editingId}
                  data-testid="reload-from-disk-button"
                >
                  <span
                    aria-hidden="true"
                    class="icon-[lucide--refresh-cw] w-3.5 h-3.5"
                  ></span>
                </button>

                <button
                  type="button"
                  class="p-1.5 hover:bg-theme-border rounded text-theme-accent hover:text-theme-primary opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                  onclick={() => vault.loadFromFolder()}
                  title="Load from Folder - pulls changes from your linked folder into the archive."
                  aria-label="Load from Folder"
                  disabled={isLoading || !!editingId}
                >
                  <span
                    aria-hidden="true"
                    class="icon-[lucide--download-cloud] w-3.5 h-3.5"
                  ></span>
                </button>

                <button
                  type="button"
                  class="p-1.5 hover:bg-theme-border rounded text-theme-accent hover:text-theme-primary opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity disabled:opacity-30 disabled:cursor-not-allowed"
                  onclick={() => vault.saveToFolder()}
                  title={!vault.hasFolderHandle
                    ? "No folder linked - select a local folder to enable saving."
                    : vault.isDirty
                      ? "Save to folder - writes all changes from the internal archive to your linked folder."
                      : "Up to date with local folder."}
                  aria-label="Save to Folder"
                  aria-busy={vault.status === "saving"}
                  disabled={isLoading ||
                    !!editingId ||
                    vault.status === "saving" ||
                    (vault.hasFolderHandle && !vault.isDirty)}
                >
                  {#if vault.status === "saving"}
                    <span
                      aria-hidden="true"
                      class="icon-[lucide--loader-2] w-3.5 h-3.5 animate-spin"
                    ></span>
                  {:else if !vault.isDirty && vault.hasFolderHandle}
                    <span
                      aria-hidden="true"
                      class="icon-[lucide--cloud-check] w-3.5 h-3.5"
                    ></span>
                  {:else}
                    <span
                      aria-hidden="true"
                      class="icon-[lucide--upload-cloud] w-3.5 h-3.5"
                    ></span>
                  {/if}
                </button>
              {:else}
                <button
                  type="button"
                  class="p-1.5 hover:bg-theme-border rounded text-theme-muted hover:text-theme-primary opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                  onclick={() => handleImportToVault(v)}
                  title="Restore from Folder"
                  aria-label="Restore {v.name} from Folder"
                  disabled={isLoading || !!editingId}
                >
                  <span
                    aria-hidden="true"
                    class="icon-[lucide--folder-up] w-3.5 h-3.5"
                  ></span>
                </button>
              {/if}

              <button
                type="button"
                class="p-1.5 hover:bg-theme-border rounded text-theme-muted hover:text-theme-primary opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                onclick={() => startRename(v)}
                title="Rename {v.name}"
                aria-label="Rename {v.name}"
                disabled={isLoading || !!editingId}
              >
                <span
                  aria-hidden="true"
                  class="icon-[lucide--edit-2] w-3.5 h-3.5"
                ></span>
              </button>

              {#if v.id !== vaultRegistry.activeVaultId}
                <button
                  type="button"
                  class="p-1.5 hover:bg-red-900/20 rounded text-theme-muted hover:text-red-500 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                  onclick={() => handleDelete(v.id)}
                  title="Delete {v.name}"
                  aria-label="Delete {v.name}"
                  disabled={isLoading || !!editingId}
                >
                  <span
                    aria-hidden="true"
                    class="icon-[lucide--trash-2] w-3.5 h-3.5"
                  ></span>
                </button>
              {/if}
            </div>
          {/if}
        </div>
      {/each}
    </div>

    <div
      class="p-4 border-t border-theme-border bg-theme-surface flex flex-wrap justify-between gap-x-4 gap-y-2 items-center min-h-[4rem]"
    >
      {#if showCreate}
        <form
          class="flex flex-col sm:flex-row gap-2 flex-1 w-full animate-in fade-in slide-in-from-bottom-1"
          onsubmit={(e) => {
            e.preventDefault();
            handleCreate();
          }}
        >
          <input
            bind:value={newVaultName}
            aria-label="New Vault Name"
            placeholder="Vault Name..."
            class="border border-theme-border rounded px-3 py-1.5 text-sm flex-1 min-w-0 bg-theme-bg text-theme-text focus:outline-none focus:border-theme-primary"
          />
          {#if vault.errorMessage}
            <div
              class="p-2.5 bg-red-500/10 border border-red-500/20 rounded text-red-500 text-xs flex items-center gap-2 w-full"
            >
              <span
                class="icon-[lucide--alert-circle] w-4 h-4 shrink-0"
                aria-hidden="true"
              ></span>
              <p>{vault.errorMessage}</p>
            </div>
          {/if}

          <div class="flex flex-wrap items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              class="px-3 py-1.5 text-sm font-medium text-theme-text-muted hover:text-theme-text transition-colors"
              onclick={() => (showCreate = false)}
              disabled={isLoading}
            >
              CANCEL
            </button>
            <button
              type="submit"
              class="px-4 py-1.5 bg-theme-primary hover:bg-theme-primary-hover text-black font-bold text-sm rounded shadow-[0_0_15px_rgba(var(--theme-primary-rgb),0.3)] transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
              disabled={isLoading || !newVaultName.trim()}
              aria-busy={isLoading}
            >
              {#if isLoading}
                <span
                  class="icon-[lucide--loader-2] w-4 h-4 animate-spin"
                  aria-hidden="true"
                ></span>
                CREATING...
              {:else}
                CREATE
              {/if}
            </button>
            <button
              type="button"
              disabled={isLoading || !newVaultName.trim()}
              class={importButtonClass}
              onclick={handleImport}
            >
              {#if isLoading && vault.status === "loading"}
                <span
                  class="icon-[lucide--loader-2] w-3.5 h-3.5 animate-spin"
                  aria-hidden="true"
                ></span>
                IMPORTING...
              {:else}
                <span
                  class="icon-[lucide--folder-up] w-3.5 h-3.5"
                  aria-hidden="true"
                ></span>
                IMPORT
              {/if}
            </button>
          </div>
        </form>
      {:else}
        <div class="flex flex-wrap items-center gap-x-4 gap-y-2 min-w-0">
          <button
            type="button"
            class="text-theme-primary text-sm font-bold flex items-center gap-2 hover:text-theme-secondary transition-colors"
            onclick={openCreate}
            data-testid="empty-workspace-button"
          >
            <span class="icon-[lucide--plus] w-4 h-4" aria-hidden="true"></span> NEW
            VAULT
          </button>
          <button
            type="button"
            class="text-theme-primary text-sm font-bold flex items-center gap-2 hover:text-theme-secondary transition-colors"
            onclick={() => modalUIStore.openQuickStartModal()}
            data-testid="quick-start-world-button"
          >
            <span class="icon-[lucide--sparkles] w-4 h-4" aria-hidden="true"
            ></span> QUICK START WORLD
          </button>
          <button
            type="button"
            class="text-theme-accent text-sm font-bold flex items-center gap-2 hover:text-theme-secondary transition-colors"
            onclick={handleLoadFromFolder}
            disabled={isLoading}
            title="Open a local folder as a new vault"
          >
            <span class="icon-[lucide--folder-open] w-4 h-4" aria-hidden="true"
            ></span> OPEN FOLDER
          </button>
        </div>
        <button
          type="button"
          class="px-4 py-2 bg-theme-surface border border-theme-border rounded text-sm hover:text-theme-primary transition-colors shrink-0 ml-auto"
          onclick={onClose}
        >
          DONE
        </button>
      {/if}
    </div>
  </div>
</ModalShell>
