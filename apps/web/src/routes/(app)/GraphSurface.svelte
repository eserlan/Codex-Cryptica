<script lang="ts">
  import { resolve } from "$app/paths";
  import { readVaultBootSnapshot } from "#lib/stores/vault/boot-diagnostics.svelte.js";
  import { themeStore } from "#lib/stores/theme.svelte.js";
  import VaultStartupRecovery from "#lib/components/vault/VaultStartupRecovery.svelte";
  import { vault } from "#lib/stores/vault.svelte.js";
  import type { PageComponents } from "./page-components.svelte.js";
  let {
    components,
    isGuestMode,
  }: { components: PageComponents; isGuestMode: boolean } = $props();
  const boot = $derived(readVaultBootSnapshot(vault.bootDiagnostics));
  const chunkDiagnosticSummary = $derived(
    components.graphChunkReason
      ? `${boot.summary ?? "Area: graph"}\nGraph chunk error: ${components.graphChunkReason}`
      : (boot.summary ?? "Area: graph"),
  );
</script>

{#if !isGuestMode && !vault.isInitialized && (boot.status === "failed" || boot.status === "timed_out")}
  <div
    class="absolute inset-0 bg-chrome-bg flex items-center justify-center p-4"
  >
    <VaultStartupRecovery
      mode={boot.status === "timed_out" ? "vault-stalled" : "vault-failed"}
      area="graph"
      phase={boot.phase}
      errorCode={boot.errorCode}
      isRetrying={false}
      diagnosticSummary={boot.summary}
      onRetry={() => vault.retryInit?.()}
    />
  </div>
{:else if components.graphChunkStatus === "error"}
  <div
    class="absolute inset-0 bg-chrome-bg flex items-center justify-center p-4"
  >
    <VaultStartupRecovery
      mode="chunk-failed"
      area="graph"
      errorCode={components.graphChunkReason}
      isRetrying={false}
      diagnosticSummary={chunkDiagnosticSummary}
      onRetry={() => components.loadGraphView()}
      secondaryHref={resolve("/(app)/table")}
      secondaryLabel="Open Entity Table"
    />
  </div>
{:else if components.GraphView && (vault.isInitialized || isGuestMode)}
  {#key vault.activeVaultId}
    <components.GraphView bind:selectedId={vault.selectedEntityId} />
  {/key}
{:else}
  <div
    class="absolute inset-0 bg-chrome-bg flex items-center justify-center"
    aria-hidden="true"
  >
    <div
      class="text-theme-text font-mono text-xs animate-pulse uppercase tracking-widest"
    >
      {themeStore.resolveJargon("graph_loading")}
    </div>
  </div>
{/if}
