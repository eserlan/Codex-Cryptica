<script lang="ts">
  import { CHAT_BRIDGE_RELAY_URL } from "#lib/config/chat-bridge.js";

  let {
    vaultName,
    hasPassword,
    onForget,
    clipboard,
  }: {
    vaultName: string;
    /** The trial password is saved on this device. */
    hasPassword: boolean;
    onForget: () => void;
    clipboard: Pick<Clipboard, "writeText">;
  } = $props();

  const serverUrl = CHAT_BRIDGE_RELAY_URL + "/mcp";
  let copied = $state("");

  async function copy() {
    try {
      await clipboard.writeText(serverUrl);
      copied = "Server address copied.";
    } catch {
      copied = "Could not copy. Select the text and copy it yourself.";
    }
  }
</script>

<p class="text-sm leading-relaxed text-chrome-text/70">
  Let ChatGPT search and read every entry and connection in
  <strong>{vaultName}</strong>, including drafts, entries hidden from players
  and GM-only lore. If you grant write access, ChatGPT can immediately create
  entries and relationships and rename or edit existing entries and GM-only lore
  without further review in CC. What it reads goes through our Cloudflare relay
  to OpenAI. Local image uploads stay in your browser; if you later enable
  direct image transfers from ChatGPT, those images pass temporarily through our
  Cloudflare relay in memory for up to 120 seconds. If you turn on outbound
  image previews or exports, selected vault images also pass temporarily through
  our Cloudflare relay in memory (for up to 120 seconds for exports) to the
  connected client.
</p>

<ol class="list-decimal space-y-3 pl-5 text-sm text-chrome-text">
  <li>
    In ChatGPT on the web, add a custom MCP server with this address and OAuth.
    <div class="mt-2 flex items-center gap-2">
      <code
        class="min-w-0 flex-1 break-all rounded border border-chrome-border bg-chrome-bg px-3 py-2 text-xs text-chrome-text"
      >
        {serverUrl}
      </code>
      <button
        type="button"
        class="min-h-11 shrink-0 rounded border border-chrome-muted px-3 text-xs font-semibold text-chrome-text hover:border-chrome-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
        aria-label="Copy server address"
        onclick={copy}
      >
        Copy
      </button>
    </div>
  </li>
  <li>
    Connect it there, in this browser. On the page that opens, choose
    <strong>Open Codex Cryptica to allow this</strong>.
  </li>
  <li>Check the vault name, then choose <strong>Allow</strong>.</li>
</ol>
<p class="text-xs text-chrome-muted" role="status">{copied}</p>

{#if hasPassword}
  <button
    type="button"
    onclick={onForget}
    class="min-h-11 px-3 text-xs font-semibold text-chrome-muted underline hover:text-chrome-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
  >
    Forget the saved trial password
  </button>
{/if}
