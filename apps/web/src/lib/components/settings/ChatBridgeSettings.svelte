<script lang="ts">
  import type { VaultAccessStatus } from "chat-bridge-engine";
  import ChatBridgeChanges from "./ChatBridgeChanges.svelte";
  import ChatBridgeConnections from "./ChatBridgeConnections.svelte";
  import type { VaultAvailability } from "./ChatBridgeGrantRow.svelte";
  import ChatBridgeLive from "./ChatBridgeLive.svelte";
  import ChatBridgePending from "./ChatBridgePending.svelte";
  import ChatBridgeStart from "./ChatBridgeStart.svelte";
  import {
    chatBridgeGrantsStore,
    type ChatBridgeGrantsStore,
  } from "#lib/stores/chat-bridge-grants.svelte.js";
  import {
    chatBridgeStore,
    endMessage,
    type ChatBridgeStore,
  } from "#lib/stores/chat-bridge.svelte.js";
  import { onConnectedElsewhere } from "#lib/services/chat-bridge-tabs.js";
  import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import { vault as defaultVault } from "#lib/stores/vault.svelte.js";
  import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";

  let {
    bridge = chatBridgeStore,
    grantsStore = chatBridgeGrantsStore,
    vault = defaultVault,
    policy = discoveryPolicyStore,
    clipboard = navigator.clipboard,
    flags = featureFlags,
    vaults = vaultRegistry,
    whenConnectedElsewhere = onConnectedElsewhere,
  }: {
    bridge?: Pick<
      ChatBridgeStore,
      | "state"
      | "isActive"
      | "disconnect"
      | "background"
      | "turnOnBackground"
      | "includesImages"
      | "clientName"
    > &
      Partial<
        Pick<ChatBridgeStore, "selectedVaultId" | "getVaultAvailability">
      >;
    grantsStore?: Pick<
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
    vault?: Pick<typeof defaultVault, "vaultName" | "isGuest"> &
      Partial<Pick<typeof defaultVault, "activeVaultId">>;
    policy?: { aiDisabled: boolean; aiDisabledSyncError?: string | null };
    clipboard?: Pick<Clipboard, "writeText">;
    flags?: Pick<typeof featureFlags, "isEnabled">;
    vaults?: Pick<typeof vaultRegistry, "availableVaults">;
    whenConnectedElsewhere?: typeof onConnectedElsewhere;
  } = $props();

  const available = $derived(
    flags.isEnabled("chatBridge") && !vault.isGuest && !policy.aiDisabled,
  );
  const multiVaultEnabled = $derived(flags.isEnabled("chatBridgeMultiVault"));
  const showSyncError = $derived(
    flags.isEnabled("chatBridge") &&
      !vault.isGuest &&
      policy.aiDisabled &&
      Boolean(policy.aiDisabledSyncError),
  );
  const connection = $derived(bridge.state);
  const selectedVaultId = $derived(
    bridge.selectedVaultId !== undefined
      ? bridge.selectedVaultId
      : connection.selectedVaultId,
  );
  // While paused, the connected vault is not the one that is open.
  const sharedVaultName = $derived(
    connection.paused
      ? (vaults.availableVaults.find(
          ({ id }) => id === connection.grant?.vaultId,
        )?.name ?? "the connected vault")
      : vault.vaultName,
  );
  const selectedVaultName = $derived(
    multiVaultEnabled && typeof selectedVaultId === "string"
      ? (vaults.availableVaults.find(({ id }) => id === selectedVaultId)
          ?.name ?? null)
      : null,
  );
  // fallow-ignore-next-line complexity -- Pre-existing multi-vault derived; shifted by ChatBridgePending import.
  const selectedVaultByConnection = $derived.by(() => {
    if (!multiVaultEnabled || selectedVaultId === undefined) return undefined;
    const activeConnectionId = connection.grant?.connectionId;
    if (activeConnectionId) {
      return { [activeConnectionId]: selectedVaultId };
    }
    if (bridge.isActive && grantsStore.activeConnections.length === 1) {
      return {
        [grantsStore.activeConnections[0].connectionId]: selectedVaultId,
      };
    }
    if (bridge.isActive && connection.grant?.vaultId) {
      const matched = grantsStore.activeConnections.find((conn) =>
        grantsStore
          .grantsForConnection(conn.connectionId)
          .some((g) => g.vaultId === connection.grant?.vaultId),
      );
      if (matched) return { [matched.connectionId]: selectedVaultId };
    }
    return undefined;
  });

  let availabilityByVault = $state.raw<Record<string, VaultAccessStatus>>({});
  $effect(() => {
    const getAvailability = bridge.getVaultAvailability;
    if (!multiVaultEnabled || !getAvailability) {
      availabilityByVault = {};
      return;
    }
    const ids = new Set<string>();
    if (typeof selectedVaultId === "string") ids.add(selectedVaultId);
    for (const conn of grantsStore.activeConnections) {
      for (const grant of grantsStore.grantsForConnection(conn.connectionId)) {
        ids.add(grant.vaultId);
      }
    }
    if (ids.size === 0) {
      availabilityByVault = {};
      return;
    }
    let cancelled = false;
    void Promise.all(
      [...ids].map(async (id) => [id, await getAvailability(id)] as const),
    ).then((entries) => {
      if (cancelled) return;
      availabilityByVault = Object.fromEntries(entries);
    });
    return () => {
      cancelled = true;
    };
  });

  const connectionsVaultAvailability = $derived.by(() => {
    if (!multiVaultEnabled) return undefined;
    const entries = Object.entries(availabilityByVault);
    if (entries.length === 0) return undefined;
    const mapped: Record<
      string,
      { availability: VaultAvailability; reason?: string }
    > = {};
    for (const [vaultId, status] of entries) {
      const availability: VaultAvailability =
        status.availability === "ready"
          ? "ready"
          : status.availability === "deleted"
            ? "deleted"
            : "unavailable";
      mapped[vaultId] = {
        availability,
        ...(status.reason ? { reason: status.reason } : {}),
      };
    }
    return mapped;
  });

  const selectedVaultStatus = $derived(
    multiVaultEnabled && typeof selectedVaultId === "string"
      ? (availabilityByVault[selectedVaultId] ?? null)
      : null,
  );
  const selectedVaultAvailability = $derived<
    "ready" | "paused" | "unavailable" | "permission_required" | null
  >(
    selectedVaultStatus
      ? selectedVaultStatus.availability === "deleted"
        ? "unavailable"
        : selectedVaultStatus.availability
      : null,
  );
  const selectedVaultReason = $derived(selectedVaultStatus?.reason ?? null);

  // The sign-in opens its own tab, so this one would otherwise keep asking.
  let connectedElsewhere = $state(false);
  $effect(() =>
    whenConnectedElsewhere(() => {
      if (!bridge.isActive) connectedElsewhere = true;
    }),
  );
  // Turning AI off must also stop a share that is already running.
  $effect(() => {
    if (!available && bridge.isActive) bridge.disconnect();
  });
</script>

{#if available}
  <section
    aria-labelledby="chat-bridge-heading"
    data-testid="chat-bridge-settings"
    class="space-y-4"
  >
    <h3
      id="chat-bridge-heading"
      class="text-sm font-bold text-chrome-accent uppercase font-header tracking-widest"
    >
      Share this vault with a chat app (trial)
    </h3>
    <ChatBridgeChanges
      {clipboard}
      activeVaultId={vault.activeVaultId ?? null}
    />
    {#if bridge.isActive}
      <ChatBridgeLive
        {connection}
        client={bridge.clientName}
        vaultName={sharedVaultName}
        background={bridge.background}
        includesImages={bridge.includesImages}
        {multiVaultEnabled}
        {selectedVaultName}
        {selectedVaultAvailability}
        {selectedVaultReason}
        onTurnOnBackground={() => void bridge.turnOnBackground()}
        onDisconnect={() => bridge.disconnect()}
      />
    {:else if connectedElsewhere}
      <p
        role="status"
        class="rounded-lg border border-chrome-border bg-chrome-surface p-4 text-sm text-chrome-text"
      >
        <strong>Connected.</strong> A chat app was connected in another Codex Cryptica
        tab. Keep that tab open, and manage the connection there.
      </p>
    {:else}
      {#if connection.endReason}
        <p role="status" class="text-sm text-chrome-text">
          {endMessage(
            connection.endReason,
            bridge.clientName,
            connection.endDetail,
          )}
        </p>
      {/if}
      <ChatBridgeStart vaultName={vault.vaultName} {clipboard} />
    {/if}
    {#if multiVaultEnabled}
      <ChatBridgeConnections
        {grantsStore}
        {vaults}
        {multiVaultEnabled}
        {selectedVaultByConnection}
        vaultAvailability={connectionsVaultAvailability}
        onDisconnectConnection={(connectionId) => {
          if (bridge.isActive) {
            bridge.disconnect(connectionId);
          }
        }}
      />
    {/if}
    <ChatBridgePending {vault} {bridge} />
  </section>
{:else if !vault.isGuest}
  {#if showSyncError}
    <p
      role="alert"
      data-testid="ai-disabled-sync-error"
      class="border-l-2 border-theme-danger pl-3 text-sm text-chrome-text"
    >
      {policy.aiDisabledSyncError}
    </p>
  {/if}
  <!-- Changes made before AI was turned off still belong to the user. -->
  <ChatBridgeChanges {clipboard} activeVaultId={vault.activeVaultId ?? null} />
  <ChatBridgePending {vault} {bridge} />
{/if}
