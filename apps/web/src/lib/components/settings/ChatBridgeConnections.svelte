<script lang="ts">
  import type {
    ClientConnectionRecord,
    VaultGrantRecord,
    VaultGrantScope,
  } from "schema";
  import {
    chatBridgeGrantsStore,
    type ChatBridgeGrantsStore,
  } from "#lib/stores/chat-bridge-grants.svelte.js";
  import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
  import ChatBridgeAddVaultDialog from "./ChatBridgeAddVaultDialog.svelte";
  import ChatBridgeGrantRow, {
    type VaultAvailability,
  } from "./ChatBridgeGrantRow.svelte";

  type GrantsStoreLike = Pick<
    ChatBridgeGrantsStore,
    | "activeConnections"
    | "corrupt"
    | "syncError"
    | "grantsForConnection"
    | "addGrant"
    | "updateGrantScope"
    | "revokeGrant"
    | "disconnectConnection"
    | "resetCorruptRegistry"
  >;

  let {
    grantsStore = chatBridgeGrantsStore,
    vaults = vaultRegistry,
    multiVaultEnabled = false,
    onDisconnectConnection,
  }: {
    grantsStore?: GrantsStoreLike;
    vaults?: Pick<typeof vaultRegistry, "availableVaults">;
    multiVaultEnabled?: boolean;
    onDisconnectConnection?: (connectionId: string) => Promise<void> | void;
  } = $props();

  let busyConnectionId = $state<string | null>(null);
  let addingForConnection = $state<ClientConnectionRecord | null>(null);
  let dialogError = $state<string | null>(null);

  const connections = $derived(grantsStore.activeConnections);
  const vaultMap = $derived(
    new Map(vaults.availableVaults.map((v) => [v.id, v])),
  );

  function vaultDetailsFor(grant: VaultGrantRecord): {
    name: string;
    availability: VaultAvailability;
  } {
    const record = vaultMap.get(grant.vaultId);
    if (!record) {
      return { name: grant.vaultId, availability: "deleted" };
    }
    return { name: record.name, availability: "ready" };
  }

  function ungrantedVaultsFor(connectionId: string) {
    const grantedIds = new Set(
      grantsStore.grantsForConnection(connectionId).map((g) => g.vaultId),
    );
    return vaults.availableVaults
      .filter((v) => !grantedIds.has(v.id))
      .map((v) => ({ id: v.id, name: v.name }));
  }

  const dateOf = (at: number) =>
    new Date(at).toLocaleDateString([], {
      day: "numeric",
      month: "long",
      year: "numeric",
    });

  async function handleScopeChange(
    connectionId: string,
    grantId: string,
    scope: VaultGrantScope,
  ) {
    busyConnectionId = connectionId;
    try {
      await grantsStore.updateGrantScope(grantId, scope, 1);
    } finally {
      busyConnectionId = null;
    }
  }

  async function handleRevokeGrant(connectionId: string, grantId: string) {
    busyConnectionId = connectionId;
    try {
      await grantsStore.revokeGrant(grantId, "user_revoked");
    } finally {
      busyConnectionId = null;
    }
  }

  async function handleDisconnect(connectionId: string) {
    busyConnectionId = connectionId;
    try {
      await grantsStore.disconnectConnection(
        connectionId,
        "connection_disconnected",
      );
      await onDisconnectConnection?.(connectionId);
    } finally {
      busyConnectionId = null;
    }
  }

  async function handleConfirmAddVault(
    vaultId: string,
    scope: VaultGrantScope,
  ) {
    const conn = addingForConnection;
    if (!conn) return;
    busyConnectionId = conn.connectionId;
    dialogError = null;
    try {
      await grantsStore.addGrant({
        connectionId: conn.connectionId,
        vaultId,
        scope,
        consentVersion: 1,
        imagesConsented: true,
      });
      addingForConnection = null;
    } catch (error) {
      dialogError =
        error instanceof Error
          ? error.message
          : "Could not authorise this vault.";
    } finally {
      busyConnectionId = null;
    }
  }
</script>

{#if grantsStore.corrupt}
  <div
    role="alert"
    data-testid="chat-bridge-grants-corrupt"
    class="space-y-3 rounded-lg border border-theme-border bg-theme-surface p-4 text-sm text-theme-text"
  >
    <p>
      Stored ChatGPT vault permissions could not be verified, so access has been
      blocked for safety.
    </p>
    <button
      type="button"
      onclick={() => void grantsStore.resetCorruptRegistry()}
      class="min-h-11 rounded border border-theme-text/75 bg-theme-surface px-4 text-sm font-semibold text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
    >
      Reset &amp; disconnect all
    </button>
  </div>
{:else if connections.length > 0}
  <div data-testid="chat-bridge-connections" class="space-y-4">
    {#if grantsStore.syncError}
      <p role="alert" class="text-sm font-semibold text-theme-text">
        {grantsStore.syncError}
      </p>
    {/if}

    {#each connections as conn (conn.connectionId)}
      {@const grants = grantsStore.grantsForConnection(conn.connectionId)}
      {@const isBusy = busyConnectionId === conn.connectionId}
      <section
        aria-label="Connection {conn.clientName}"
        data-testid="chat-bridge-connection-{conn.connectionId}"
        class="space-y-3 rounded-lg border border-theme-border bg-theme-surface p-4 text-sm text-theme-text"
      >
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p class="font-semibold">
              <span class="break-words">{conn.clientName}</span>
            </p>
            <p class="text-xs text-theme-text">
              Connection expires {dateOf(conn.expiresAt)}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            {#if multiVaultEnabled}
              <button
                type="button"
                disabled={isBusy}
                onclick={() => {
                  dialogError = null;
                  addingForConnection = conn;
                }}
                class="min-h-11 rounded border border-theme-text/75 bg-theme-surface px-3 text-sm font-semibold text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
              >
                Add vault
              </button>
            {/if}
            <button
              type="button"
              disabled={isBusy}
              onclick={() => void handleDisconnect(conn.connectionId)}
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
              {@const details = vaultDetailsFor(grant)}
              <ChatBridgeGrantRow
                {grant}
                vaultName={details.name}
                availability={details.availability}
                oauthScopeCeiling={conn.oauthScopeCeiling}
                busy={isBusy}
                onChangeScope={(grantId, scope) =>
                  void handleScopeChange(conn.connectionId, grantId, scope)}
                onRevoke={(grantId) =>
                  void handleRevokeGrant(conn.connectionId, grantId)}
              />
            {/each}
          </ul>
        {/if}
      </section>
    {/each}
  </div>
{/if}

{#if multiVaultEnabled && addingForConnection}
  <ChatBridgeAddVaultDialog
    clientName={addingForConnection.clientName}
    oauthScopeCeiling={addingForConnection.oauthScopeCeiling}
    availableVaults={ungrantedVaultsFor(addingForConnection.connectionId)}
    busy={busyConnectionId === addingForConnection.connectionId}
    error={dialogError}
    onConfirm={(vaultId, scope) => void handleConfirmAddVault(vaultId, scope)}
    onCancel={() => {
      if (busyConnectionId === null) {
        dialogError = null;
        addingForConnection = null;
      }
    }}
  />
{/if}
