<!-- fallow-ignore-file css-broken-reference -- overflow-y-auto is a valid Tailwind utility; the class check misreads it. -->
<!-- fallow-ignore-file complexity -- the owner and member panels are tested in CloudBackupSettings.editor.test.ts. -->
<script lang="ts">
  /**
   * Cloud Backup settings (spec 162, issue #2593).
   *
   * The consent screen is the load-bearing part of this feature, not a
   * formality: nothing leaves the device until it is confirmed, and it has to
   * say plainly what is stored, who can read it — including the hosting
   * provider — and how to get rid of it.
   */
  import { cloudBackupStore } from "#lib/stores/cloud-backup.svelte.js";
  import { checkPendingChangesBeforeAction } from "#lib/stores/pending-changes-gate.js";
  import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
  import CloudBackupAttach from "#lib/components/settings/CloudBackupAttach.svelte";
  import AdventureBackupSettings from "#lib/components/settings/AdventureBackupSettings.svelte";
  import CloudBackupSharingSettings from "#lib/components/settings/CloudBackupSharingSettings.svelte";
  import CloudBackupRestorePointsSettings from "#lib/components/settings/CloudBackupRestorePointsSettings.svelte";
  import CloudBackupUnreadImages from "#lib/components/settings/CloudBackupUnreadImages.svelte";
  import CloudBackupTrashSettings from "#lib/components/settings/CloudBackupTrashSettings.svelte";
  import { parseRecoveryKey } from "@codex/cloud-backup-sync";
  import { mergeNoticeLines } from "#lib/stores/cloud-backup-merge-notice.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { mapRegistry } from "#lib/stores/map-registry.svelte.js";
  import { unreadImageOwners } from "#lib/services/cloud-backup-unread-images.js";
  import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { focusTrap } from "#lib/actions/focusTrap.js";
  import { sharedVaultIdentity } from "#lib/stores/shared-vault-identity.js";
  import {
    KEPT_LOCAL_MESSAGE,
    LINK_GONE_MESSAGE,
  } from "#lib/stores/shared-vault-messages.js";

  let showConsent = $state(false);
  let showRestore = $state(false);
  let restoreKey = $state("");
  let busy = $state(false);
  let isSaving = $state(false);
  let codeVisible = $state(false);
  let restoreError = $state<string | null>(null);

  const status = $derived(cloudBackupStore.status);
  const isOn = $derived(status !== "off");
  /** A member of a shared vault holds none of the owner's controls. */
  const isEditor = $derived(cloudBackupStore.role === "editor");
  const vaultId = $derived(vault.activeVaultId ?? "");

  const STATUS_LABEL: Record<string, string> = {
    off: "Off",
    idle: "Saved",
    syncing: "Saving…",
    error: "Last save failed",
  };

  const progress = $derived(cloudBackupStore.uploadProgress);
  const autoState = $derived(cloudBackupStore.autoState);
  const AUTO_STATUS_LABEL: Record<string, string> = {
    pending: "Changes pending…",
    saving: "Saving…",
    saved: "Saved to cloud",
    offline: "Offline — changes will sync later",
    retrying: "Sync failed — retrying…",
    conflict: "Sync paused — another device updated this backup",
  };
  /**
   * Media uploads one file at a time, so a big vault would otherwise sit on
   * "Saving…" with nothing moving. Automatic-sync states (#3189) take
   * precedence over the persisted status once automation has run.
   */
  const statusText = $derived(
    progress && progress.total > 0
      ? `Uploading ${progress.uploaded} of ${progress.total} new or changed files…`
      : (autoState !== "idle" && AUTO_STATUS_LABEL[autoState]) ||
          STATUS_LABEL[status],
  );

  /** Only what the open vault still refers to, so a repaired image drops off. */
  const unreadOwners = $derived(
    unreadImageOwners(
      cloudBackupStore.skippedAssets,
      cloudBackupStore.keptAssets,
      Object.values(vault.entities ?? {}),
      mapRegistry.allMaps ?? [],
    ),
  );

  const mergeLines = $derived(mergeNoticeLines(cloudBackupStore.mergeNotice));

  const handleConsentKeydown = (event: KeyboardEvent) => {
    // Escape must dismiss without consenting — the same contract every other
    // modal in the app honours.
    if (showConsent && event.key === "Escape") showConsent = false;
  };

  /** The name to list a backup under: the vault's current name wins. */
  function backupLabel(backup: { vaultId: string; vaultTitle: string | null }) {
    const live = vaultRegistry.availableVaults.find(
      (candidate) => candidate.id === backup.vaultId,
    );
    return live?.name ?? backup.vaultTitle ?? "Untitled vault";
  }

  /** Date and time: several saves a day are normal, so a date alone is ambiguous. */
  function savedAt(iso: string | null) {
    if (!iso) return "Not yet saved";
    const when = new Date(iso);
    return Number.isNaN(when.getTime())
      ? "Not yet saved"
      : `Saved ${when.toLocaleDateString()} ${when.toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        })}`;
  }

  /** The local name of the open vault, so an attached backup lists under it. */
  const currentVaultName = $derived(
    vaultRegistry.availableVaults.find((candidate) => candidate.id === vaultId)
      ?.name,
  );

  const lastPushed = $derived(
    cloudBackupStore.lastPushedAt
      ? new Date(cloudBackupStore.lastPushedAt).toLocaleString()
      : null,
  );

  async function confirmConsent() {
    if (!vaultId) return;
    busy = true;
    let ok: boolean;
    try {
      ok = await cloudBackupStore.enable(vaultId);
    } finally {
      // Reset in `finally`: a stuck flag leaves the confirm button dead until
      // the page is reloaded.
      busy = false;
    }
    showConsent = false;
    notificationStore.notify(
      ok
        ? "Cloud backup is on. Your vault has been backed up."
        : (cloudBackupStore.errorMessage ?? "Could not turn on cloud backup."),
      ok ? "success" : "error",
    );
  }

  async function turnOff() {
    if (!vaultId) return;
    await cloudBackupStore.disable(vaultId);
    notificationStore.notify(
      "Cloud backup is off. Your existing backup is still stored until you delete it.",
      "success",
    );
  }

  async function deleteBackup() {
    if (!vaultId) return;
    const confirmed = await notificationStore.confirm({
      title: "Delete your cloud backup?",
      message:
        "This permanently erases the copy stored in Codex Cryptica Cloud. It cannot be restored afterwards. Your local vault is not affected.",
      confirmLabel: "Delete it",
      cancelLabel: "Keep it",
      isDangerous: true,
    });
    if (!confirmed) return;

    busy = true;
    let ok: boolean;
    try {
      ok = await cloudBackupStore.deleteBackup(vaultId);
    } finally {
      busy = false;
    }
    notificationStore.notify(
      ok
        ? "Your cloud backup has been deleted."
        : (cloudBackupStore.errorMessage ?? "Could not delete the backup."),
      ok ? "success" : "error",
    );
  }

  async function saveToCloud() {
    isSaving = true;
    let ok: boolean;
    try {
      ok = await cloudBackupStore.backUpNow();
    } finally {
      isSaving = false;
    }
    const skipped = cloudBackupStore.skippedAssets.length;
    const skippedNotes = cloudBackupStore.skippedEntities.length;
    const partial = skipped + skippedNotes;
    const parts = [
      skipped > 0
        ? `${skipped} image${skipped === 1 ? "" : "s"} could not be read on this device (listed in the Cloud Backup panel)`
        : "",
      skippedNotes > 0
        ? `${skippedNotes} note${skippedNotes === 1 ? "" : "s"} could not be read and ${skippedNotes === 1 ? "is" : "are"} not in the backup`
        : "",
    ].filter(Boolean);
    notificationStore.notify(
      ok
        ? partial > 0
          ? `Vault saved, but ${parts.join(", and ")}.`
          : "Vault saved to Codex Cryptica Cloud."
        : (cloudBackupStore.errorMessage ?? "Could not save to the cloud."),
      ok ? (partial > 0 ? "info" : "success") : "error",
    );
  }

  async function copyCode() {
    // The recovery key, not the bare code: restoring needs the backup id too,
    // and copying only half of what is required is what made restore
    // impossible from this panel alone.
    const key = await cloudBackupStore.revealRecoveryKey(vaultId);
    if (!key) return;
    try {
      await navigator.clipboard.writeText(key);
      notificationStore.notify("Recovery key copied.", "success");
    } catch {
      // Clipboard refused (permissions, insecure context) — show it instead so
      // the user can still copy it by hand.
      codeVisible = true;
    }
  }

  /**
   * Opens the restore panel with whatever this device already knows.
   *
   * A key stored locally never has to be typed back in — the common case
   * (restoring a vault saved from this same machine) becomes one click.
   */
  async function openRestore() {
    showRestore = !showRestore;
    if (!showRestore) return;
    // Live vault names, so a backup saved before titles were recorded — or a
    // vault renamed since — still lists under the name the user knows it by.
    await vaultRegistry.listVaults();
    await cloudBackupStore.loadKnownBackups();
    if (!restoreKey.trim()) {
      const current = cloudBackupStore.knownBackups.find(
        (backup) => backup.vaultId === vaultId,
      );
      restoreKey = current?.recoveryKey ?? "";
    }
  }

  async function runRestore() {
    if (busy) return;
    restoreError = null;
    const parsed = parseRecoveryKey(restoreKey);
    if (!parsed) {
      notificationStore.notify(
        "That does not look like a recovery key. Copy it from the Settings of the device that made the backup.",
        "error",
      );
      return;
    }
    const targetVaultId = vault.activeVaultId ?? "";
    const targetVaultName = vaultRegistry.availableVaults.find(
      (candidate) => candidate.id === targetVaultId,
    )?.name;
    const targetLabel = targetVaultName
      ? `"${targetVaultName}"`
      : `vault "${targetVaultId}"`;
    const reportRestoreError = (message: string) => {
      restoreError = message;
      notificationStore.notify(message, "error");
    };
    busy = true;
    // Lands in a new vault, so whatever is open is never silently replaced
    // (FR-006a). Nothing is created until the download has succeeded.
    let restored: Awaited<
      ReturnType<typeof cloudBackupStore.restoreIntoNewVault>
    >;
    try {
      if (targetVaultId) {
        let gate: Awaited<ReturnType<typeof checkPendingChangesBeforeAction>>;
        try {
          gate = await checkPendingChangesBeforeAction(targetVaultId);
        } catch (error) {
          console.error(
            "[CloudBackup] Pending-changes preflight failed",
            error,
          );
          reportRestoreError(
            "Could not check for waiting chat-app changes. Try again before restoring a backup.",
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
            message: `${countText} still waiting to be saved in ${targetLabel}. Review them in Settings → AI first, or continue and leave them waiting.`,
            confirmLabel: "Continue and leave them waiting",
            cancelLabel: "Cancel",
          });
          if (!confirmed) return;
        }
        if ((vault.activeVaultId ?? "") !== targetVaultId) {
          reportRestoreError(
            `The active vault changed from ${targetLabel}. Restoring the backup was cancelled.`,
          );
          return;
        }
      }
      restored = await cloudBackupStore.restoreIntoNewVault(
        parsed.backupId,
        parsed.ownerCode,
      );
    } finally {
      busy = false;
    }

    if (!restored) {
      notificationStore.notify(
        cloudBackupStore.errorMessage ??
          "That backup could not be found. Check the recovery key.",
        "error",
      );
      return;
    }
    showRestore = false;
    restoreKey = "";
    notificationStore.notify(
      restored.missingAssets > 0
        ? `Restored "${restored.vaultTitle}" into a new vault, but ${restored.missingAssets} image${restored.missingAssets === 1 ? "" : "s"} could not be recovered.`
        : `Restored "${restored.vaultTitle}" into a new vault. Your other vaults are unchanged.`,
      restored.missingAssets > 0 ? "info" : "success",
    );
  }
</script>

<svelte:window onkeydown={handleConsentKeydown} />

{#snippet restorePanel()}
  {#if showRestore}
    <div class="flex flex-col gap-3 border border-theme-border p-4">
      {#if cloudBackupStore.knownBackups.length > 0}
        <div class="flex flex-col gap-2">
          <p class="text-sm text-theme-text">
            Backups this device already has the key to:
          </p>
          <ul class="flex flex-col gap-1">
            {#each cloudBackupStore.knownBackups as backup (backup.backupId)}
              <li>
                <button
                  type="button"
                  onclick={() => (restoreKey = backup.recoveryKey)}
                  class="flex w-full items-baseline justify-between gap-3 border border-theme-border px-3 py-2 text-left transition-colors hover:border-theme-primary/40"
                >
                  <span class="text-sm text-theme-text"
                    >{backupLabel(backup)}</span
                  >
                  <span class="font-mono text-micro uppercase text-theme-text">
                    {savedAt(backup.lastPushedAt)}
                  </span>
                </button>
              </li>
            {/each}
          </ul>
        </div>
      {/if}

      <p class="text-sm text-theme-text">
        Or paste a recovery key from another device — the "Copy recovery key"
        button in its Settings. The vault is loaded into a new vault, so nothing
        you have open is replaced.
      </p>
      <p
        class="border border-theme-danger/40 bg-theme-danger/10 px-3 py-2 text-xs text-theme-text empty:hidden"
        role="alert"
      >
        {restoreError ?? ""}
      </p>
      <label class="flex flex-col gap-1 text-xs text-theme-text">
        Recovery key
        <input
          bind:value={restoreKey}
          placeholder="backup-id:ownership-code"
          class="border border-theme-border bg-theme-bg px-3 py-2 font-mono text-sm text-theme-text"
        />
      </label>
      <button
        type="button"
        onclick={runRestore}
        disabled={busy || !restoreKey.trim()}
        class={busy || !restoreKey.trim()
          ? "self-start cursor-not-allowed border border-theme-text/70 bg-theme-surface px-4 py-2 text-xs font-bold uppercase tracking-wider text-theme-text"
          : "self-start border border-transparent bg-theme-primary px-4 py-2 text-xs font-bold uppercase tracking-wider text-theme-on-primary"}
      >
        Load from cloud
      </button>
    </div>
  {/if}
{/snippet}

{#snippet consentDialog()}
  {#if showConsent}
    <div class="fixed inset-0 z-[200] flex items-center justify-center p-4">
      <button
        type="button"
        class="absolute inset-0 h-full w-full bg-black/85 backdrop-blur-md"
        aria-label="Cancel cloud backup setup"
        onclick={() => (showConsent = false)}
      ></button>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cloud-consent-title"
        tabindex="-1"
        use:focusTrap
        class="relative flex max-h-[85vh] w-full max-w-lg flex-col overflow-y-auto border border-theme-border bg-theme-surface p-6"
      >
        <h2
          id="cloud-consent-title"
          class="font-header text-lg font-bold text-theme-text"
        >
          Before you turn on cloud backup
        </h2>

        <div
          class="mt-4 flex flex-col gap-3 text-sm leading-relaxed text-theme-text"
        >
          <p>
            <strong class="text-theme-text">What gets stored:</strong> your entities,
            labels, notes, maps, canvases, session journals, and the images they use.
            Adventures and their kept illustrations require a separate opt-in.
          </p>
          <p>
            <strong class="text-theme-text">Where:</strong> Codex Cryptica Cloud,
            which runs on third-party hosting infrastructure.
          </p>
          <p>
            <strong class="text-theme-text">Who can read it:</strong> the backup is
            not end-to-end encrypted, so Codex Cryptica and its hosting provider are
            technically able to read its contents. It is never sold, forwarded to
            anyone else, or used to train AI.
          </p>
          <p>
            <strong class="text-theme-text">Your recovery key:</strong> turning this
            on creates a key that is the only way back to your backup. There are no
            accounts and no password reset. Copy it somewhere safe — if you lose it,
            and cannot tell support your vault's title, the backup is unreachable
            for good.
          </p>
          <p>
            <strong class="text-theme-text">What we can see:</strong> Codex Cryptica
            keeps a list of stored backups showing each vault's title, size, number
            of entries and last backup time. We use it to run the service and to help
            you recover a lost key. Support can view backup contents only if you provide
            the recovery key for a support request. The support viewer shows entity
            titles and types, restore points and deleted-item summaries, and can download
            the full backup as JSON. The key is sent to the backup's read routes and
            cleared when the support panel closes.
          </p>
          <p>
            <strong class="text-theme-text">Turning it off:</strong> you can stop
            backing up, or permanently delete the stored copy, at any time from this
            screen.
          </p>
        </div>

        <div class="mt-6 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onclick={() => (showConsent = false)}
            class="px-4 py-2 text-xs font-bold uppercase tracking-wider text-theme-text transition-colors hover:text-theme-text"
          >
            Not now
          </button>
          <button
            type="button"
            onclick={confirmConsent}
            disabled={busy}
            class="bg-theme-primary px-5 py-2 text-xs font-bold uppercase tracking-wider text-theme-on-primary transition-colors hover:bg-theme-primary/90 disabled:opacity-50"
          >
            I understand — turn it on
          </button>
        </div>
      </div>
    </div>
  {/if}
{/snippet}

{#snippet activeBackupPanel()}
  <div class="flex flex-col gap-2 border border-theme-border p-4">
    {#if isEditor}
      <p class="text-sm text-theme-text">
        You joined this shared vault as {sharedVaultIdentity.displayName() ??
          "a member"}. The owner manages the link and the shared copy.
      </p>
      {#if lastPushed}
        <p class="text-sm text-theme-text">Last synced {lastPushed}.</p>
      {/if}
      {#if cloudBackupStore.linkGone}
        <p class="text-sm text-theme-danger" role="alert">
          {LINK_GONE_MESSAGE}
        </p>
      {:else if cloudBackupStore.syncStopped && cloudBackupStore.errorMessage}
        <p class="text-sm text-theme-danger" role="alert">
          {cloudBackupStore.errorMessage}
        </p>
      {/if}
      {#if cloudBackupStore.keptLocal}
        <p class="text-sm text-theme-text" role="status">
          {KEPT_LOCAL_MESSAGE}
        </p>
      {/if}
    {:else}
      <p class="text-sm text-theme-text">
        {#if lastPushed}
          Last saved {lastPushed}. Changes sync automatically while backup is on
          — Save to cloud pushes immediately.
        {:else}
          Not saved yet. Changes will sync automatically once the first save
          completes.
        {/if}
      </p>
    {/if}
    {#if (status === "error" || (autoState === "retrying" && status !== "syncing")) && cloudBackupStore.errorMessage}
      <p class="text-sm text-theme-danger" role="alert">
        {cloudBackupStore.errorMessage}
      </p>
    {/if}
    {#if !isEditor && autoState === "conflict"}
      <div class="border border-theme-danger/40 p-3">
        <p class="text-sm text-theme-danger" role="alert">
          {cloudBackupStore.errorMessage ??
            "Another device updated this backup. Automatic sync is paused so nothing is overwritten — both versions are preserved."}
        </p>
        <p class="mt-1 text-sm text-theme-text">
          Keep editing safely: nothing will upload until you choose. To see the
          cloud version, restore it into a new vault from the recovery key
          below.
        </p>
        <button
          type="button"
          onclick={() => void cloudBackupStore.resolveConflictKeepMine()}
          class="mt-2 bg-theme-primary px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-theme-on-primary transition-colors hover:bg-theme-primary/90"
        >
          Keep my version
        </button>
      </div>
    {/if}

    {#if !isEditor}
      <CloudBackupUnreadImages owners={unreadOwners} />
    {/if}

    {#if !isEditor && featureFlags.isEnabled("adventureArtwork")}
      <AdventureBackupSettings
        {vaultId}
        refreshKey={cloudBackupStore.artworkConsentVersion}
        read={(id) => cloudBackupStore.readAdventureBackup(id)}
        set={(id, enabled, confirmed) =>
          cloudBackupStore.setAdventureBackup(id, enabled, confirmed)}
        confirm={(options) => notificationStore.confirm(options)}
      />
    {/if}

    {#if !isEditor && codeVisible && cloudBackupStore.recoveryKey}
      <p class="break-all font-mono text-xs text-theme-text">
        {cloudBackupStore.recoveryKey}
      </p>
    {/if}

    <div class="mt-2 flex flex-wrap gap-2">
      {#if !isEditor}
        <button
          type="button"
          onclick={saveToCloud}
          disabled={isSaving || busy}
          class="bg-theme-primary px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-theme-on-primary transition-colors hover:bg-theme-primary/90 disabled:opacity-50"
        >
          {isSaving ? "Saving…" : "Save to cloud"}
        </button>
        <button
          type="button"
          onclick={copyCode}
          class="border border-theme-border px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-theme-text transition-colors hover:text-theme-text"
        >
          Copy recovery key
        </button>
      {/if}
      <button
        type="button"
        onclick={turnOff}
        class="border border-theme-border px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-theme-text transition-colors hover:text-theme-text"
      >
        Turn off
      </button>
      {#if !isEditor}
        <button
          type="button"
          onclick={deleteBackup}
          disabled={busy}
          class="border border-theme-danger/40 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-theme-danger transition-colors hover:bg-theme-danger/10 disabled:opacity-50"
        >
          Delete backup
        </button>
      {/if}
    </div>
  </div>
{/snippet}

<section class="flex flex-col gap-4" aria-labelledby="cloud-backup-heading">
  <div
    class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
  >
    <div>
      <h3
        id="cloud-backup-heading"
        class="font-header text-base font-bold text-theme-text"
      >
        Cloud Backup
      </h3>
      <p class="mt-1 text-sm text-theme-text">
        Keep a copy of this vault in Codex Cryptica Cloud, so you can get it
        back if you lose this device. Off unless you turn it on; while on, your
        changes sync automatically a few seconds after editing settles.
      </p>
    </div>

    {#if isOn}
      <span
        class="font-mono sm:shrink-0 text-micro uppercase tracking-wider {status ===
        'error'
          ? 'text-theme-danger'
          : 'text-theme-text'}"
        aria-live="polite"
      >
        {statusText}
      </span>
    {/if}
  </div>

  {#if isOn && mergeLines.length > 0}
    <div class="flex flex-col gap-1 text-sm text-theme-text" role="status">
      {#each mergeLines as line, index (index)}
        <p>{line}</p>
      {/each}
    </div>
  {/if}

  {#if !isOn}
    <button
      type="button"
      onclick={() => (showConsent = true)}
      disabled={busy || !vaultId}
      class="self-start bg-theme-primary px-4 py-2 text-xs font-bold uppercase tracking-wider text-theme-on-primary transition-colors hover:bg-theme-primary/90 disabled:opacity-50"
    >
      {cloudBackupStore.consented ? "Turn back on" : "Set up cloud backup"}
    </button>
  {:else}
    {@render activeBackupPanel()}
  {/if}

  {#if !isEditor}
    <CloudBackupSharingSettings
      {vaultId}
      backupOn={isOn}
      sharing={cloudBackupStore.sharing}
      enable={() => cloudBackupStore.enableSharing(vaultId)}
      replace={() => cloudBackupStore.replaceSharingLink(vaultId)}
      disable={() => cloudBackupStore.disableSharing(vaultId)}
      confirm={(options) => notificationStore.confirm(options)}
    />
  {/if}

  {#if isOn && (isEditor || cloudBackupStore.sharing)}
    <CloudBackupTrashSettings {vaultId} />
  {/if}

  {#if isOn && cloudBackupStore.role === "owner" && cloudBackupStore.sharing && cloudBackupStore.ownerCode}
    <CloudBackupRestorePointsSettings
      {vaultId}
      vaultName={currentVaultName}
      activeVaultId={() => vault.activeVaultId ?? null}
      onError={(message) => notificationStore.notify(message, "error")}
      confirm={(options) => notificationStore.confirm(options)}
    />
  {/if}

  {#if !isOn}
    <CloudBackupAttach
      {vaultId}
      vaultName={currentVaultName}
      activeVaultId={() => vault.activeVaultId ?? null}
    />
  {/if}

  <button
    type="button"
    onclick={openRestore}
    class="self-start text-xs text-theme-text underline underline-offset-4 transition-colors hover:text-theme-primary"
  >
    Load a vault from the cloud
  </button>

  {@render restorePanel()}
</section>
{@render consentDialog()}
