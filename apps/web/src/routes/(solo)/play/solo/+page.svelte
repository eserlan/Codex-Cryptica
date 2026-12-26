<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { basePath } from "#lib/utils/base-path.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { guestVault } from "#lib/stores/guest-vault.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { isLiveSessionGuest } from "#lib/components/layout/live-session.js";
  import { pendingAdventurePackageService } from "#lib/services/adventure/pending-adventure-package.js";
  import { isEntityHidden } from "#lib/services/adventure/adventure-context-service.js";
  import { characterChoices } from "#lib/services/solo-characters.js";
  import SoloAdventureShell from "#lib/components/solo/SoloAdventureShell.svelte";
  import SoloAdventureCatalog from "#lib/components/solo/SoloAdventureCatalog.svelte";
  import SoloAdventureLibraryPanel from "#lib/components/solo/SoloAdventureLibraryPanel.svelte";
  import SoloAdventureSessionView from "#lib/components/solo/SoloAdventureSessionView.svelte";
  import SoloAdventureStartForm from "#lib/components/solo/SoloAdventureStartForm.svelte";
  import { parseSoloLaunchIntent } from "#lib/components/solo/solo-adventure-launch.js";
  import { resolveVaultStructuredCharacter } from "#lib/components/solo/solo-character-sheet-adapter.js";
  import { buildReturnToSoloUrl } from "#lib/components/solo/solo-full-gm-handoff.js";
  import { downloadSoloBackupFile } from "#lib/components/solo/solo-adventure-saves.js";
  import { SoloAdventureSessionController } from "#lib/components/solo/solo-adventure-session.svelte.js";
  import { parseSoloSessionIdentity } from "#lib/components/solo/solo-adventure-eligibility.js";
  import { resolveSoloGuestReturnHref } from "#lib/components/solo/solo-adventure-menu.js";

  const controller = new SoloAdventureSessionController({
    isGuest: () => sessionModeStore.isGuestMode,
  });

  const isGuest = $derived(sessionModeStore.isGuestMode);
  const guestReturnHref = $derived(
    resolveSoloGuestReturnHref(basePath(), guestVault.publishId),
  );
  const targetIdentity = $derived(
    parseSoloSessionIdentity(page.url.searchParams),
  );
  const targetKey = $derived(
    targetIdentity
      ? `${targetIdentity.vaultId}:${targetIdentity.sessionId}`
      : "",
  );
  const launchIntent = $derived(parseSoloLaunchIntent(page.url.searchParams));
  const launchKey = $derived(
    launchIntent
      ? `${launchIntent.kind}:${launchIntent.kind === "published" ? launchIntent.packageId : ""}`
      : "",
  );
  const stagedPendingForGuest = $derived.by(() => {
    if (!isGuest) return null;
    void launchKey;
    return pendingAdventurePackageService.peek();
  });
  const pendingGuestExport = $derived(
    stagedPendingForGuest
      ? {
          title: stagedPendingForGuest.pkg.title,
          canExport: stagedPendingForGuest.gmRevealed === true,
        }
      : null,
  );
  const vaultCharacters = $derived(
    !vault.isGuest && vault.isInitialized
      ? characterChoices(vault.entities, isEntityHidden)
      : [],
  );
  const structuredCharacter = $derived(
    resolveVaultStructuredCharacter(controller.session, vault),
  );

  onMount(() => {
    return () => {
      void controller.destroy();
    };
  });

  $effect(() => {
    if (isGuest) {
      untrack(() => {
        void controller.enterGuestMode().catch(() => {});
      });
      return;
    }
    const _key = targetKey;
    const _launch = launchKey;
    const target = untrack(() => targetIdentity);
    const incomingLaunch = untrack(() => launchIntent);
    untrack(() => {
      void controller.boot({ target, incomingLaunch });
    });
  });

  $effect(() => {
    const active = controller.session;
    if (
      typeof window === "undefined" ||
      controller.status !== "playing" ||
      !active ||
      !new URLSearchParams(window.location.search).has("launch")
    ) {
      return;
    }
    const resumeUrl = buildReturnToSoloUrl(basePath(), {
      vaultId: active.vaultId,
      sessionId: active.id,
    });
    window.history.replaceState(window.history.state, "", resumeUrl);
  });

  async function handleExportBackup(
    vaultId: string,
    sessionId: string,
  ): Promise<void> {
    const payload = await controller.exportBackup(vaultId, sessionId);
    downloadSoloBackupFile(payload);
  }

  async function handleExitGuestAndPlay(): Promise<void> {
    if (isLiveSessionGuest()) {
      const { p2pGuestService } =
        await import("#lib/cloud-bridge/p2p/guest-service.js");
      await p2pGuestService.leaveSession();
    }
    guestVault.clear();
    sessionModeStore.guestUsername = null;
    sessionModeStore.isGuestMode = false;
  }

  async function handleExportPendingGuest(): Promise<void> {
    const staged = pendingAdventurePackageService.peek();
    if (!staged || staged.gmRevealed !== true) return;
    const { exportAdventurePackageFile } =
      await import("#lib/services/adventure/compiled-adventure-package.js");
    exportAdventurePackageFile({ package: staged.pkg });
  }
</script>

<svelte:head>
  <title
    >{controller.playerView?.pageTitle ??
      "Solo Adventures | Codex Cryptica"}</title
  >
</svelte:head>

<SoloAdventureShell
  status={controller.status}
  {isGuest}
  {guestReturnHref}
  {pendingGuestExport}
  onExitGuestAndPlay={handleExitGuestAndPlay}
  onExportPendingGuest={handleExportPendingGuest}
  playHubHref="{basePath()}/play"
  capabilities={controller.capabilities}
  activeTitle={controller.activeTitle}
  errorMessage={controller.loadError}
  noticeMessage={controller.closeError}
  showStartForm={controller.startViewOpen}
  onCloseStartForm={() => controller.closeStartForm()}
  showChooser={controller.chooserOpen}
  onCloseChooser={() => controller.closeChooser()}
  onRetry={() => void controller.retryBoot()}
  onExitSession={() => controller.closeSession()}
>
  {#snippet startView()}
    <SoloAdventureStartForm {controller} />
  {/snippet}
  {#snippet chooserView()}
    <SoloAdventureCatalog {controller} {vaultCharacters} />
  {/snippet}
  {#snippet libraryFooter()}
    <SoloAdventureLibraryPanel
      items={controller.savedAdventures}
      missingSave={controller.missingSave}
      hasMore={controller.hasMoreSavedAdventures}
      loadingMore={controller.loadingMoreSavedAdventures}
      loadMoreError={controller.loadMoreError}
      hasContinueCard={Boolean(
        controller.capabilities.continueAdventure?.available,
      )}
      onResume={(vaultId, sessionId) =>
        void controller.openSession(vaultId, sessionId)}
      onExportBackup={handleExportBackup}
      onDismissMissingSave={() => controller.dismissMissingSave()}
      onRetryLibrary={() => void controller.retryBoot()}
      onLoadMore={() => void controller.loadMoreSavedAdventures()}
    />
  {/snippet}
  {#snippet activeView()}
    <SoloAdventureSessionView
      {controller}
      {structuredCharacter}
      onNavigateToFullGm={(url) => goto(url)}
    />
  {/snippet}
</SoloAdventureShell>
