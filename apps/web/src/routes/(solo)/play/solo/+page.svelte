<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { page } from "$app/state";
  import { basePath } from "#lib/utils/base-path.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { guestVault } from "#lib/stores/guest-vault.svelte.js";
  import SoloAdventureShell from "#lib/components/solo/SoloAdventureShell.svelte";
  import SoloAdventureSessionView from "#lib/components/solo/SoloAdventureSessionView.svelte";
  import { SoloAdventureSessionController } from "#lib/components/solo/solo-adventure-session.svelte.js";
  import { parseSoloSessionIdentity } from "#lib/components/solo/solo-adventure-eligibility.js";
  import { resolveSoloGuestReturnHref } from "#lib/components/solo/solo-adventure-menu.js";

  const controller = new SoloAdventureSessionController();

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

  onMount(() => {
    return () => {
      void controller.destroy();
    };
  });

  $effect(() => {
    if (isGuest) {
      untrack(() => {
        if (controller.session) {
          void controller.closeSession().catch(() => {});
        }
      });
      return;
    }
    const _key = targetKey;
    const target = untrack(() => targetIdentity);
    untrack(() => {
      void controller.boot({ target });
    });
  });
</script>

<svelte:head>
  <title>Solo Adventures | Codex Cryptica</title>
</svelte:head>

<SoloAdventureShell
  status={controller.status}
  {isGuest}
  {guestReturnHref}
  playHubHref="{basePath()}/play"
  capabilities={controller.capabilities}
  activeTitle={controller.activeTitle}
  errorMessage={controller.loadError}
  onRetry={() => void controller.retryBoot()}
  onExitSession={() => controller.closeSession()}
>
  {#snippet activeView()}
    <SoloAdventureSessionView {controller} />
  {/snippet}
</SoloAdventureShell>
