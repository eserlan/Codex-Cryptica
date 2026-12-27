<script lang="ts">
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

  let {
    bridge = chatBridgeStore,
    vault = defaultVault,
    policy = discoveryPolicyStore,
    clipboard = navigator.clipboard,
    flags = featureFlags,
  }: {
    bridge?: Pick<
      ChatBridgeStore,
      | "state"
      | "isActive"
      | "writesEnabled"
      | "hasPassword"
      | "start"
      | "disconnect"
      | "forgetPassword"
    >;
    vault?: Pick<typeof defaultVault, "vaultName" | "isGuest">;
    policy?: { aiDisabled: boolean };
    clipboard?: Pick<Clipboard, "writeText">;
    flags?: Pick<typeof featureFlags, "isEnabled">;
  } = $props();

  const available = $derived(
    flags.isEnabled("chatBridge") && !vault.isGuest && !policy.aiDisabled,
  );
  const connection = $derived(bridge.state);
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
    {#if bridge.isActive}
      <ChatBridgeLive
        {connection}
        vaultName={vault.vaultName}
        {clipboard}
        onDisconnect={() => bridge.disconnect()}
      />
      {#if connection.status === "paired" && connection.canWrite}
        <label class="flex items-start gap-2 text-sm text-chrome-text">
          <input type="checkbox" bind:checked={bridge.writesEnabled} />
          Allow ChatGPT to save edits to existing notes immediately, including GM-only
          lore. No per-edit review. Reloading this tab turns editing off.
        </label>
      {/if}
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
{/if}
