<script lang="ts">
  import type {
    ClientConnectionRecord,
    VaultGrantRecord,
    VaultGrantScope,
  } from "schema";
  import ChatBridgeGrantRow, {
    type VaultAvailability,
  } from "./ChatBridgeGrantRow.svelte";

  let {
    connection,
    grants,
    busy,
    multiVaultEnabled,
    detailsFor,
    onAddVault,
    onDisconnect,
    onChangeScope,
    onRevoke,
  }: {
    connection: ClientConnectionRecord;
    grants: VaultGrantRecord[];
    busy: boolean;
    multiVaultEnabled: boolean;
    detailsFor: (grant: VaultGrantRecord) => {
      name: string;
      availability: VaultAvailability;
    };
    onAddVault: () => void;
    onDisconnect: () => void;
    onChangeScope: (grantId: string, scope: VaultGrantScope) => void;
    onRevoke: (grantId: string) => void;
  } = $props();

  const dateOf = (at: number) =>
    new Date(at).toLocaleDateString([], {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
</script>

<section
  aria-label="Connection {connection.clientName}"
  data-testid="chat-bridge-connection-{connection.connectionId}"
  class="space-y-3 rounded-lg border border-theme-border bg-theme-surface p-4 text-sm text-theme-text"
>
  <div class="flex flex-wrap items-start justify-between gap-2">
    <div>
      <p class="font-semibold">
        <span class="break-words">{connection.clientName}</span>
      </p>
      <p class="text-xs text-theme-text">
        Connection expires {dateOf(connection.expiresAt)}
      </p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      {#if multiVaultEnabled}
        <button
          type="button"
          disabled={busy}
          onclick={onAddVault}
          class="min-h-11 rounded border border-theme-text/75 bg-theme-surface px-3 text-sm font-semibold text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
        >
          Add vault
        </button>
      {/if}
      <button
        type="button"
        disabled={busy}
        onclick={onDisconnect}
        class="min-h-11 rounded border border-theme-text/75 bg-theme-surface px-3 text-sm font-semibold text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
      >
        Disconnect
      </button>
    </div>
  </div>

  {#if grants.length === 0}
    <p class="text-xs text-theme-text">
      No vaults are currently authorised on this connection.
    </p>
  {:else}
    <ul class="space-y-2">
      {#each grants as grant (grant.grantId)}
        {@const details = detailsFor(grant)}
        <ChatBridgeGrantRow
          {grant}
          vaultName={details.name}
          availability={details.availability}
          oauthScopeCeiling={connection.oauthScopeCeiling}
          {busy}
          onChangeScope={(grantId, scope) => onChangeScope(grantId, scope)}
          onRevoke={(grantId) => onRevoke(grantId)}
        />
      {/each}
    </ul>
  {/if}
</section>
