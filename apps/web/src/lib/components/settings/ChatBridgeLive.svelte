<script lang="ts">
  import type { BridgeState } from "chat-bridge-engine";
  import { CHAT_BRIDGE_RELAY_URL } from "#lib/config/chat-bridge.js";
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
    clipboard,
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
    clipboard: Pick<Clipboard, "writeText">;
  } = $props();

  const serverUrl = CHAT_BRIDGE_RELAY_URL + "/mcp";
  let copied = $state<string | null>(null);

  const timeOf = (at: number) =>
    new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  const dateOf = (at: number) =>
    new Date(at).toLocaleDateString([], { day: "numeric", month: "long" });

  async function copy(text: string, what: string) {
    try {
      await clipboard.writeText(text);
      copied = what + " copied.";
    } catch {
      copied = "Could not copy. Select the text and copy it yourself.";
    }
  }
</script>

{#snippet copyRow(label: string, text: string)}
  <div>
    <span class="block text-xs font-semibold text-chrome-text">{label}</span>
    <div class="mt-1 flex items-center gap-2">
      <code
        class="min-w-0 flex-1 break-all rounded border border-chrome-border bg-chrome-bg px-3 py-2 text-xs text-chrome-text"
      >
        {text}
      </code>
      <button
        type="button"
        class="min-h-11 shrink-0 rounded border border-chrome-border px-3 text-xs font-semibold text-chrome-text hover:border-chrome-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
        aria-label="Copy {label}"
        onclick={() => copy(text, label)}
      >
        Copy
      </button>
    </div>
  </div>
{/snippet}

<div
  role="status"
  class="rounded-lg border border-chrome-border bg-chrome-surface p-4 text-sm text-chrome-text"
>
  {#if connection.paused}
    <strong>Paused.</strong> Another vault is open, and ChatGPT cannot use it.
    Open <strong>{vaultName}</strong> to continue.
    <span class="block text-xs text-chrome-muted">
      You do not need a new code.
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
      You do not need a new code.
    </span>
  {:else if connection.pairingCode}
    Waiting for ChatGPT. Nothing is shared yet.
  {:else}
    Connecting…
  {/if}
</div>

{#if connection.pairingCode}
  <ol class="list-decimal space-y-4 pl-5 text-sm text-chrome-text">
    <li class="space-y-2">
      In ChatGPT on the web, add a custom MCP server with this address and
      OAuth.
      {@render copyRow("Server address", serverUrl)}
    </li>
    <li class="space-y-2">
      Paste this code on the page ChatGPT opens. It works once, until
      {timeOf(connection.codeExpiresAt ?? 0)}. Do not give it to anyone.
      {@render copyRow("Pairing code", connection.pairingCode)}
    </li>
  </ol>
{/if}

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
<p class="text-xs text-chrome-muted" role="status">{copied ?? ""}</p>
