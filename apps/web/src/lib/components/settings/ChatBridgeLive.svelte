<script lang="ts">
  import type { BridgeState } from "chat-bridge-engine";
  import type { ChatBridgeStore } from "#lib/stores/chat-bridge.svelte.js";
  import ChatBridgeBackground from "./ChatBridgeBackground.svelte";

  let {
    connection,
    client,
    vaultName,
    background,
    includesImages,
    onTurnOnBackground,
    onDisconnect,
  }: {
    connection: BridgeState;
    client: string;
    vaultName: string;
    background: ChatBridgeStore["background"];
    includesImages: boolean;
    onTurnOnBackground: () => void;
    onDisconnect: () => void;
  } = $props();

  const dateOf = (at: number) =>
    new Date(at).toLocaleDateString([], { day: "numeric", month: "long" });
</script>

<div
  role="status"
  class="rounded-lg border border-chrome-border bg-chrome-surface p-4 text-sm text-chrome-text"
>
  {#if connection.paused}
    <strong>Paused.</strong> Another vault is open, and {client} cannot use it. Open
    <strong>{vaultName}</strong>
    to continue.
    <span class="block text-xs text-chrome-muted">
      You do not need to connect again.
    </span>
  {:else if connection.status === "paired"}
    <strong>{client}</strong> can read
    {connection.canWrite ? "and edit " : ""}<strong>{vaultName}</strong> until
    {dateOf(connection.grant?.expiresAt ?? 0)}. Each use moves that date
    forward.
    {#if connection.canWrite}
      <span class="block">
        New entries, relationships and edits to entries and GM-only lore are
        saved immediately.
      </span>
    {/if}
    <span class="block text-xs text-chrome-muted">
      If you do not recognise this connection, disconnect.
    </span>
  {:else if connection.status === "reconnecting"}
    Connection lost. Trying again…
    <span class="block text-xs text-chrome-muted">
      You do not need to connect again.
    </span>
  {:else if connection.status === "waiting-for-client"}
    Waiting for the chat app. Nothing is shared yet.
  {:else}
    Connecting…
  {/if}
</div>

<ChatBridgeBackground {client} {background} onTurnOn={onTurnOnBackground} />

{#if !includesImages}
  <p class="text-sm text-chrome-text">
    This connection was made before images were included, so {client} may not see
    or add them. To include them, disconnect and connect {client} again.
  </p>
{/if}

<p class="text-xs text-chrome-muted">
  Opening another vault pauses {client} until you open this one again.
</p>
<button
  type="button"
  class="min-h-11 rounded border border-chrome-accent px-4 text-sm font-semibold text-chrome-accent hover:bg-chrome-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
  onclick={onDisconnect}
>
  Disconnect
</button>
