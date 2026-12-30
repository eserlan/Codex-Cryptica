<script lang="ts">
  import ChatBridgeChanges from "./ChatBridgeChanges.svelte";
  import ChatBridgeConnections from "./ChatBridgeConnections.svelte";
  import ChatBridgeLive from "./ChatBridgeLive.svelte";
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
      Partial<Pick<ChatBridgeStore, "activeConnectionId">>;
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
    vault?: Pick<typeof defaultVault, "vaultName" | "isGuest">;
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
  // While paused, the connected vault is not the one that is open.
  const sharedVaultName = $derived(
    connection.paused
      ? (vaults.availableVaults.find(
          ({ id }) => id === connection.grant?.vaultId,
        )?.name ?? "the connected vault")
      : vault.vaultName,
  );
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
    <ChatBridgeChanges {clipboard} />
    {#if bridge.isActive}
      <ChatBridgeLive
        {connection}
        client={bridge.clientName}
        vaultName={sharedVaultName}
        background={bridge.background}
        includesImages={bridge.includesImages}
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
          {endMessage(connection.endReason, bridge.clientName)}
        </p>
      {/if}
      <ChatBridgeStart vaultName={vault.vaultName} {clipboard} />
    {/if}
    {#if multiVaultEnabled}
      <ChatBridgeConnections
        {grantsStore}
        {vaults}
        {multiVaultEnabled}
        onDisconnectConnection={(connectionId) => {
          if (bridge.isActive && bridge.activeConnectionId === connectionId) {
            bridge.disconnect();
          }
        }}
      />
    {/if}
  </section>
{:else if showSyncError}
  <p
    role="alert"
    data-testid="ai-disabled-sync-error"
    class="border-l-2 border-theme-danger pl-3 text-sm text-chrome-text"
  >
    {policy.aiDisabledSyncError}
  </p>
{/if}
