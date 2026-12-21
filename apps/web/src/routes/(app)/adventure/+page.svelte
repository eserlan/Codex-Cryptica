<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import AdventureSurface from "#lib/components/oracle/adventure/AdventureSurface.svelte";
  import { parseFullAiGmTarget } from "#lib/components/solo/solo-full-gm-handoff.js";
  import { oracle } from "#lib/stores/oracle.svelte.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { basePath } from "#lib/utils/base-path.js";

  const target = $derived(parseFullAiGmTarget(page.url.searchParams));
  const targetVaultId = $derived(target?.identity.vaultId ?? null);
  let vaultSwitchError = $state<string | null>(null);
  let lastSwitchedVaultId: string | null = null;

  onMount(() => {
    void oracle.init();
  });

  function canSwitchToVault(nextVaultId: string | null): nextVaultId is string {
    return (
      Boolean(nextVaultId) &&
      !sessionModeStore.isGuestMode &&
      vault.isInitialized
    );
  }

  function syncTargetVault(nextVaultId: string | null): void {
    if (!nextVaultId) {
      vaultSwitchError = null;
      return;
    }
    if (sessionModeStore.isGuestMode) {
      vaultSwitchError =
        "Saved solo adventures aren't available in guest mode. Leave guest mode to open this adventure.";
      return;
    }
    if (!canSwitchToVault(nextVaultId)) return;
    if (vault.activeVaultId === nextVaultId) {
      vaultSwitchError = null;
      lastSwitchedVaultId = nextVaultId;
      return;
    }
    if (lastSwitchedVaultId === nextVaultId) return;
    lastSwitchedVaultId = nextVaultId;
    vaultSwitchError = null;
    void vault.switchVault(nextVaultId).catch(() => {
      vaultSwitchError =
        "Unable to open that adventure's saved vault right now.";
    });
  }

  $effect(() => {
    syncTargetVault(targetVaultId);
  });
</script>

<svelte:head>
  <title>Play | Codex Cryptica</title>
  <meta
    name="description"
    content="Play a solo adventure guided by your campaign world."
  />
</svelte:head>

<div
  class="flex min-h-0 flex-1 flex-col overflow-hidden bg-theme-bg"
  data-testid="adventure-workspace"
>
  {#if vaultSwitchError}
    <div
      class="m-4 space-y-3 rounded-xl border border-theme-danger bg-theme-surface p-4 text-sm text-theme-text"
      role="alert"
      data-testid="adventure-vault-switch-error"
    >
      <p>{vaultSwitchError}</p>
      <a
        href="{basePath()}/play/solo"
        class="inline-flex min-h-11 items-center gap-2 rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      >
        Back to solo adventures
      </a>
    </div>
  {/if}
  <AdventureSurface
    targetSession={target?.identity ?? null}
    fromSolo={Boolean(target?.fromSolo)}
    skipAutoResumeRoll={Boolean(target?.skipAutoResumeRoll)}
    {vaultSwitchError}
    onNavigateToSolo={(url) => goto(url)}
  />
</div>
