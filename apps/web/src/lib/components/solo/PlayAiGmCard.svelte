<script lang="ts">
  import { basePath } from "#lib/utils/base-path.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { adventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
  import { configureAdventureRepository } from "#lib/services/adventure/configure-adventure-repository.js";

  // Read-only lookup (no lease is taken) so the hub can offer to resume an
  // Oracle adventure instead of presenting it as something to start.
  let activeAdventure = $state<{ id: string; title: string } | null>(null);
  $effect(() => {
    const vaultId = vault.activeVaultId;
    let cancelled = false;
    activeAdventure = null;
    if (!vaultId || discoveryPolicyStore.aiDisabled) return;
    // The storage handle only exists once the Vault has finished loading.
    if (!vault.isInitialized) return;
    void Promise.resolve()
      .then(() => {
        configureAdventureRepository(vault);
        return adventureSessionRepository.list(vaultId);
      })
      .then(({ effectiveActiveId, entries }) => {
        if (cancelled) return;
        const entry = entries.find((item) => item.id === effectiveActiveId);
        activeAdventure =
          entry && entry.status === "active"
            ? { id: entry.id, title: entry.title }
            : null;
      })
      .catch(() => {
        if (!cancelled) activeAdventure = null;
      });
    return () => {
      cancelled = true;
    };
  });
</script>

{#if discoveryPolicyStore.aiDisabled}
  <div
    class="rounded-lg border border-dashed border-theme-border p-4"
    data-testid="play-adventure-mode"
  >
    <span class="font-header text-base text-theme-text"
      >Let the Oracle run the game</span
    >
    <span class="mt-1 block text-sm text-theme-text">
      Off because AI is disabled. Solo sessions still work.
    </span>
  </div>
{:else}
  <div class="space-y-2">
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
          Pick up “{activeAdventure.title}” where you left off.
        </span>
      {:else}
        <span class="font-header text-base text-theme-text"
          >Let the Oracle run the game</span
        >
        <span class="mt-1 block text-sm text-theme-text">
          Optional. Adventure Mode uses the Oracle as game master. Solo sessions
          do not need it.
        </span>
      {/if}
    </a>
    <a
      href="{basePath()}/play/solo"
      class="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-theme-text/75 bg-theme-surface p-4 text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      data-testid="play-solo-adventure"
    >
      <span class="min-w-0">
        <span class="font-header block text-base font-bold text-theme-text">
          Solo Adventure Mode
        </span>
        <span class="mt-1 block text-sm text-theme-text">
          Play in a dedicated story view without the workspace.
        </span>
      </span>
      <span
        aria-hidden="true"
        class="icon-[lucide--arrow-right] h-4 w-4 shrink-0"
      ></span>
    </a>
  </div>
{/if}
