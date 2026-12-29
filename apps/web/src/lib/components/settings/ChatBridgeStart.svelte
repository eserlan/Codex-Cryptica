<script lang="ts">
  import {
    CHAT_BRIDGE_RELAY_URL,
    CHATGPT_PLUGINS_HELP_URL,
    CHATGPT_PLUGINS_URL,
  } from "#lib/config/chat-bridge.js";
  import ChatSetupValue from "./ChatSetupValue.svelte";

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

  const values = [
    { label: "Name", value: "Codex Cryptica" },
    { label: "Description", value: "Read and edit my Codex Cryptica vault." },
    { label: "Server URL", value: CHAT_BRIDGE_RELAY_URL + "/mcp" },
  ];
  let copied = $state("");

  async function copy(text: string, label: string) {
    try {
      await clipboard.writeText(text);
      copied = label + " copied.";
    } catch {
      copied = "Could not copy. Select the text and copy it yourself.";
    }
  }
</script>

<p class="text-sm leading-relaxed text-chrome-text">
  ChatGPT will be able to read every entry in <strong>{vaultName}</strong>,
  including drafts, entries hidden from players and GM-only lore. Its changes
  are saved at once, without asking you here first.
</p>
<details>
  <summary
    class="cursor-pointer py-3 text-sm font-semibold text-chrome-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
  >
    Where your data goes
  </summary>
  <ul class="list-disc space-y-2 pl-5 text-sm text-chrome-text">
    <li>
      What ChatGPT reads goes through our Cloudflare relay to OpenAI. Your vault
      stays in this browser.
    </li>
    <li>
      ChatGPT can create entries and relationships, and rename, move or edit
      entries and GM-only lore.
    </li>
    <li>
      Images you upload here stay in your browser. Two settings change that, and
      both are off until you turn them on: direct image transfers from ChatGPT,
      and outbound image previews or exports. Those images pass through the
      relay's memory for up to 120 seconds.
    </li>
    <li>You can disconnect here at any time.</li>
  </ul>
</details>

<div class="space-y-1 text-sm text-chrome-text">
  <h4 class="font-semibold">Before you start</h4>
  <ul class="list-disc space-y-1 pl-5">
    <li>Use ChatGPT on the web, in this browser.</li>
    <li>
      Not every ChatGPT plan can add a custom MCP server. If you see that option
      in step 1, yours can. In a workspace, an admin may have to allow it.
      <a
        href={CHATGPT_PLUGINS_HELP_URL}
        target="_blank"
        rel="noopener noreferrer"
        class="font-semibold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
        >Check OpenAI's current rules</a
      >.
    </li>
    {#if !hasPassword}
      <li>Have the trial password ready. You only type it once.</li>
    {/if}
  </ul>
</div>

<ol class="list-decimal space-y-4 pl-5 text-sm text-chrome-text">
  <li>
    Open ChatGPT's plugins, select the plus button, then
    <strong>Add custom MCP server</strong>.
    <a
      href={CHATGPT_PLUGINS_URL}
      target="_blank"
      rel="noopener noreferrer"
      class="mt-2 flex min-h-11 w-fit items-center gap-2 rounded border border-chrome-accent px-4 font-semibold text-chrome-accent hover:bg-chrome-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
    >
      Open ChatGPT plugins
      <span class="icon-[lucide--external-link] h-4 w-4" aria-hidden="true"
      ></span>
    </a>
  </li>
  <li class="space-y-2">
    <span>Copy these in, and choose <strong>OAuth</strong> to sign in.</span>
    {#each values as { label, value } (label)}
      <ChatSetupValue {label} {value} onCopy={copy} />
    {/each}
    <p class="text-xs text-chrome-muted" role="status">{copied}</p>
  </li>
  <li>
    Select <strong>I understand and want to continue</strong>, then
    <strong>Create as a plugin</strong>. Install or connect it when ChatGPT
    offers to.
  </li>
  <li>
    On the page that opens, choose
    <strong>Open Codex Cryptica to allow this</strong>. Check the vault name,
    then choose <strong>Allow</strong>.
  </li>
</ol>

<details>
  <summary
    class="cursor-pointer py-3 text-sm font-semibold text-chrome-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
  >
    If something goes wrong
  </summary>
  <dl class="space-y-3 text-sm text-chrome-text">
    <div>
      <dt class="font-semibold">ChatGPT does not show Add custom MCP server</dt>
      <dd>
        Your plan or workspace probably does not allow it. In a workspace, ask
        your admin.
      </dd>
    </div>
    <div>
      <dt class="font-semibold">The request has expired</dt>
      <dd>It lasts ten minutes and works once. Connect again from ChatGPT.</dd>
    </div>
    <div>
      <dt class="font-semibold">The page says 429 or too many attempts</dt>
      <dd>Wait a minute, then try again.</dd>
    </div>
    <div>
      <dt class="font-semibold">Codex Cryptica opens without your vault</dt>
      <dd>
        ChatGPT is open in another browser. Vaults stay in the browser you made
        them in, so use ChatGPT there to connect.
      </dd>
    </div>
    <div>
      <dt class="font-semibold">ChatGPT cannot reach the vault later</dt>
      <dd>
        Keep the connected tab open, or turn on background answers here once you
        are connected.
      </dd>
    </div>
  </dl>
</details>

{#if hasPassword}
  <button
    type="button"
    onclick={onForget}
    class="min-h-11 px-3 text-xs font-semibold text-chrome-muted underline hover:text-chrome-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
  >
    Forget the saved trial password
  </button>
{/if}
