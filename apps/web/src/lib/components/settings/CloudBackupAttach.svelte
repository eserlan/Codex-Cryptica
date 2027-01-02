<script lang="ts">
  /**
   * Attach-to-existing-backup panel (Cloud Backup third path).
   *
   * Beside "set up" (a new backup) and "load into a new vault" (restore): a
   * vault that is already on this device adopts the cloud copy identified by
   * a recovery key, so the next save pushes there instead of forking a second
   * backup. Split out of `CloudBackupSettings` so that panel's template stays
   * under its complexity budget.
   */
  import { cloudBackupStore } from "#lib/stores/cloud-backup.svelte.js";
  import {
    checkPendingChangesBeforeAction,
    createVaultActionGuard,
  } from "#lib/stores/pending-changes-gate.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { parseRecoveryKey } from "@codex/cloud-backup-sync";

  interface Props {
    /** The open vault that will adopt the cloud copy. */
    vaultId: string;
    /** Local name, so the adopted backup lists under a familiar title. */
    vaultName?: string;
    /** Live active vault reader to detect switches during async dialogs. */
    activeVaultId?: () => string | null;
  }

  const { vaultId, vaultName, activeVaultId }: Props = $props();

  let showAttach = $state(false);
  let attachKey = $state("");
  let busy = $state(false);
  let actionError = $state<string | null>(null);

  async function runAttach() {
    if (busy) return;
    actionError = null;
    const parsed = parseRecoveryKey(attachKey);
    if (!parsed) {
      notificationStore.notify(
        "That does not look like a recovery key. Copy it from the Settings of the device that made the backup.",
        "error",
      );
      return;
    }
    const targetVaultId = vaultId;
    const targetVaultName = vaultName;
    const reportError = (message: string) => {
      actionError = message;
      notificationStore.notify(message, "error");
    };
    const guard = createVaultActionGuard({
      vaultId: targetVaultId,
      vaultName: targetVaultName,
      getPropVaultId: () => vaultId,
      getActiveVaultId: activeVaultId,
      onError: reportError,
    });
    busy = true;
    let ok: boolean;
    try {
      let gate: Awaited<ReturnType<typeof checkPendingChangesBeforeAction>>;
      try {
        gate = await checkPendingChangesBeforeAction(targetVaultId);
      } catch (error) {
        console.error("[CloudBackup] Pending-changes preflight failed", error);
        reportError(
          "Could not check for waiting chat-app changes. Try again before attaching to a backup.",
        );
        return;
      }
      if (gate.needsConfirmation) {
        const countText =
          gate.remaining === 1
            ? "1 chat-app change is"
            : `${gate.remaining} chat-app changes are`;
        const confirmed = await notificationStore.confirm({
          title: "Waiting Chat-App Changes",
          message: `${countText} still waiting to be saved for ${guard.label}. Review them in Settings → AI first, or continue and leave them waiting.`,
          confirmLabel: "Continue and leave them waiting",
          cancelLabel: "Cancel",
        });
        if (!confirmed) return;
      }
      if (guard.abortIfChanged("Attaching to the backup")) return;
      ok = await cloudBackupStore.attachToExistingBackup(
        targetVaultId,
        parsed.backupId,
        parsed.ownerCode,
        targetVaultName,
      );
    } finally {
      busy = false;
    }
    if (!ok) {
      notificationStore.notify(
        cloudBackupStore.errorMessage ??
          "That backup could not be reached. Check the recovery key.",
        "error",
      );
      return;
    }
    showAttach = false;
    attachKey = "";
    notificationStore.notify(
      "This vault is now linked to the cloud backup. Press Save to cloud to push your changes.",
      "success",
    );
  }
</script>

<button
  type="button"
  onclick={() => (showAttach = !showAttach)}
  class="self-start text-xs text-theme-muted underline underline-offset-4 transition-colors hover:text-theme-primary"
>
  Attach this vault to an existing backup
</button>

{#if showAttach}
  <div class="flex flex-col gap-3 border border-theme-border p-4">
    <p class="text-sm text-theme-muted">
      Already saving this vault from another device? Paste that backup's
      recovery key to link this vault to the same cloud copy, instead of
      starting a second one. The next save replaces the cloud copy with what is
      here.
    </p>
    <p
      class="border border-theme-danger/40 bg-theme-danger/10 px-3 py-2 text-xs text-theme-text empty:hidden"
      role="alert"
    >
      {actionError ?? ""}
    </p>
    <label class="flex flex-col gap-1 text-xs text-theme-muted">
      Recovery key
      <input
        bind:value={attachKey}
        placeholder="backup-id:ownership-code"
        class="border border-theme-border bg-theme-bg px-3 py-2 font-mono text-sm text-theme-text"
      />
    </label>
    <button
      type="button"
      onclick={runAttach}
      disabled={busy || !attachKey.trim()}
      class={busy || !attachKey.trim()
        ? "self-start cursor-not-allowed border border-theme-text/70 bg-theme-surface px-4 py-2 text-xs font-bold uppercase tracking-wider text-theme-text"
        : "self-start border border-transparent bg-theme-primary px-4 py-2 text-xs font-bold uppercase tracking-wider text-theme-on-primary"}
    >
      Attach to this backup
    </button>
  </div>
{/if}
