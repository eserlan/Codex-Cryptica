<script lang="ts">
  import { basePath } from "#lib/utils/base-path.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { buildReturnToSoloUrl } from "./solo-full-gm-handoff.js";
  import {
    loadActiveWorkspaceAdventure,
    startSoloResumeEffect,
    type ActiveAdventureSummary,
    type ActiveSoloResumeSummary,
  } from "./solo-resume-lookup.js";

  // Read-only lookup (no lease is taken) so the hub can offer to resume an
  // Oracle adventure instead of presenting it as something to start.
  let activeAdventure = $state<ActiveAdventureSummary | null>(null);
  let activeSoloAdventure = $state<ActiveSoloResumeSummary | null>(null);

  $effect(() => {
    const vaultId = vault.activeVaultId;
    let cancelled = false;
    activeAdventure = null;
    if (!vaultId || discoveryPolicyStore.aiDisabled || !vault.isInitialized) {
      return;
    }
    void loadActiveWorkspaceAdventure(vaultId)
      .then((entry) => {
        if (!cancelled) activeAdventure = entry;
      })
      .catch(() => {
        if (!cancelled) activeAdventure = null;
      });
    return () => {
      cancelled = true;
    };
  });

  $effect(() =>
    startSoloResumeEffect(sessionModeStore.isGuestMode, (entry) => {
      activeSoloAdventure = entry;
    }),
  );

  const soloAdventureHref = $derived(
    activeSoloAdventure
      ? buildReturnToSoloUrl(basePath(), {
          vaultId: activeSoloAdventure.vaultId,
          sessionId: activeSoloAdventure.sessionId,
        })
      : `${basePath()}/play/solo`,
  );

  const soloDescription = $derived.by(() => {
    if (activeSoloAdventure) {
      const aiSuffix = discoveryPolicyStore.aiDisabled
        ? " (AI is off; re-enable inside or read your saved story)."
        : "";
      return `Resume “${activeSoloAdventure.title}”${aiSuffix}`;
    }
    if (discoveryPolicyStore.aiDisabled) {
      return "AI is currently off — open Solo Adventure Mode to turn it back on or browse saved runs.";
    }
    return "AI GM in a distraction-free story reader with device-local saves.";
  });
</script>

<div class="space-y-2">
  {#if discoveryPolicyStore.aiDisabled}
    <div
      class="rounded-lg border border-dashed border-theme-border p-4"
      data-testid="play-adventure-mode"
    >
      <span class="font-header text-base text-theme-text"
        >Let the Oracle run the game</span
      >
      <span class="mt-1 block text-sm text-theme-text">
        Off because AI is disabled. Solo Tabletop Companion still works, and you
        can turn AI back on inside Solo Adventure Mode.
      </span>
    </div>
  {:else}
    <a
      href="{basePath()}/adventure"
      class="block rounded-lg border border-theme-border p-4 hover:border-theme-primary/60"
      data-testid="play-adventure-mode"
    >
      {#if activeAdventure}
        <span class="font-header text-base text-theme-text"
          >Resume your adventure</span
        >
        <span class="mt-1 block text-sm text-theme-text">
          Pick up “{activeAdventure.title}” where you left off in Adventure Mode
          (AI GM in your full workspace).
        </span>
      {:else}
        <span class="font-header text-base text-theme-text"
          >Let the Oracle run the game</span
        >
        <span class="mt-1 block text-sm text-theme-text">
          Adventure Mode uses the AI GM inside your full workspace grounded in
          Vault canon. Solo Tabletop Companion does not need AI.
        </span>
      {/if}
    </a>
  {/if}

  <a
    href={soloAdventureHref}
    class="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-theme-text/75 bg-theme-surface p-4 text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
    data-testid="play-solo-adventure"
  >
    <span class="min-w-0">
      <span class="font-header block text-base font-bold text-theme-text">
        Solo Adventure Mode
      </span>
      <span class="mt-1 block text-sm text-theme-text">
        {soloDescription}
      </span>
    </span>
    <span aria-hidden="true" class="icon-[lucide--arrow-right] h-4 w-4 shrink-0"
    ></span>
  </a>
</div>
