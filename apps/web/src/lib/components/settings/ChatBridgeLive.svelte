<script lang="ts">
  import type { BridgeState } from "chat-bridge-engine";
  import type { ChatBridgeStore } from "#lib/stores/chat-bridge.svelte.js";
  import ChatBridgeBackground from "./ChatBridgeBackground.svelte";

  let {
    connection,
    vaultName,
    background,
    directImageTransfer = false,
    outboundImageExport = false,
    onBackgroundChange,
    onDirectImageTransferChange,
    onOutboundImageExportChange,
    onDisconnect,
  }: {
    connection: BridgeState;
    vaultName: string;
    background: ChatBridgeStore["background"];
    directImageTransfer?: boolean;
    outboundImageExport?: boolean;
    onBackgroundChange: (on: boolean) => void;
    onDirectImageTransferChange?: (on: boolean) => void;
    onOutboundImageExportChange?: (on: boolean) => void;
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
    <strong>Paused.</strong> Another vault is open, and ChatGPT cannot use it.
    Open <strong>{vaultName}</strong> to continue.
    <span class="block text-xs text-chrome-muted">
      You do not need to connect again.
    </span>
  {:else if connection.status === "paired"}
    <strong>{connection.client}</strong> can read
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
      It chose that name itself. If you did not just connect it, disconnect.
    </span>
  {:else if connection.status === "reconnecting"}
    Connection lost. Trying again…
    <span class="block text-xs text-chrome-muted">
      You do not need to connect again.
    </span>
  {:else if connection.status === "waiting-for-client"}
    Waiting for ChatGPT. Nothing is shared yet.
  {:else}
    Connecting…
  {/if}
</div>

<ChatBridgeBackground
  {background}
  until={dateOf(connection.grant?.expiresAt ?? 0)}
  onChange={onBackgroundChange}
/>

<div class="space-y-2">
  <label
    class="flex min-h-11 items-center gap-3 text-sm font-semibold text-chrome-text"
  >
    <input
      type="checkbox"
      class="h-5 w-5 shrink-0 accent-chrome-accent"
      checked={directImageTransfer}
      aria-describedby="chat-bridge-direct-image-help"
      onchange={(event) => {
        onDirectImageTransferChange?.(event.currentTarget.checked);
      }}
    />
    Allow direct image transfers from ChatGPT
  </label>
  <p id="chat-bridge-direct-image-help" class="text-xs text-chrome-muted">
    Off by default. When on and this tab is open in front, images you share in
    ChatGPT are fetched by our Cloudflare relay and held temporarily in memory
    for up to 120 seconds until this tab pulls them once. Local image uploads
    from your device always stay in your browser.
  </p>
</div>

<div class="space-y-2">
  <label
    class="flex min-h-11 items-center gap-3 text-sm font-semibold text-chrome-text"
  >
    <input
      type="checkbox"
      class="h-5 w-5 shrink-0 accent-chrome-accent"
      checked={outboundImageExport}
      aria-describedby="chat-bridge-outbound-image-help"
      onchange={(event) => {
        onOutboundImageExportChange?.(event.currentTarget.checked);
      }}
    />
    Allow outbound image previews and exports
  </label>
  <p id="chat-bridge-outbound-image-help" class="text-xs text-chrome-muted">
    Off by default. When on and this tab is open in front, selected vault images
    pass temporarily through Cloudflare in-memory relay buffers (for up to 120
    seconds for exports) to the connected AI client. Local-only browsing stays
    on your device.
  </p>
</div>

<p class="text-xs text-chrome-muted">
  Opening another vault pauses ChatGPT until you open this one again.
</p>
<button
  type="button"
  class="min-h-11 rounded border border-chrome-accent px-4 text-sm font-semibold text-chrome-accent hover:bg-chrome-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
  onclick={onDisconnect}
>
  Disconnect
</button>
