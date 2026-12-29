<script lang="ts">
  import ChatBridgeChanges from "./ChatBridgeChanges.svelte";
  import ChatBridgeForm from "./ChatBridgeForm.svelte";
  import ChatBridgeLive from "./ChatBridgeLive.svelte";
  import {
    chatBridgeStore,
    END_MESSAGES,
    type ChatBridgeStore,
  } from "#lib/stores/chat-bridge.svelte.js";
  import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import { vault as defaultVault } from "#lib/stores/vault.svelte.js";
  import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";

  let {
    bridge = chatBridgeStore,
    vault = defaultVault,
    policy = discoveryPolicyStore,
    clipboard = navigator.clipboard,
    flags = featureFlags,
    vaults = vaultRegistry,
  }: {
    bridge?: Pick<
      ChatBridgeStore,
      | "state"
      | "isActive"
      | "hasPassword"
      | "start"
      | "disconnect"
      | "forgetPassword"
      | "background"
      | "setBackground"
      | "directImageTransfer"
      | "setDirectImageTransfer"
      | "outboundImageExport"
      | "setOutboundImageExport"
    >;
    vault?: Pick<typeof defaultVault, "vaultName" | "isGuest">;
    policy?: { aiDisabled: boolean; aiDisabledSyncError?: string | null };
    clipboard?: Pick<Clipboard, "writeText">;
    flags?: Pick<typeof featureFlags, "isEnabled">;
    vaults?: Pick<typeof vaultRegistry, "availableVaults">;
  } = $props();

  const available = $derived(
    flags.isEnabled("chatBridge") && !vault.isGuest && !policy.aiDisabled,
  );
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
      Share this vault with ChatGPT (trial)
    </h3>
    <ChatBridgeChanges {clipboard} />
    {#if bridge.isActive}
      <ChatBridgeLive
        {connection}
        vaultName={sharedVaultName}
        {clipboard}
        background={bridge.background}
        directImageTransfer={bridge.directImageTransfer}
        outboundImageExport={bridge.outboundImageExport}
        onBackgroundChange={(on) => void bridge.setBackground(on)}
        onDirectImageTransferChange={(on) => bridge.setDirectImageTransfer(on)}
        onOutboundImageExportChange={(on) => bridge.setOutboundImageExport(on)}
        onDisconnect={() => bridge.disconnect()}
      />
    {:else}
      {#if connection.endReason}
        <p role="status" class="text-sm text-chrome-text">
          {END_MESSAGES[connection.endReason]}
        </p>
      {/if}
      <ChatBridgeForm
        vaultName={vault.vaultName}
        hasPassword={bridge.hasPassword}
        onStart={(password) => void bridge.start(password)}
        onForget={() => bridge.forgetPassword()}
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
