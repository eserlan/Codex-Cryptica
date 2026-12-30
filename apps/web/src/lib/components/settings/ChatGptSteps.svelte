<script lang="ts">
  import {
    CHAT_BRIDGE_RELAY_URL,
    CHATGPT_PLUGINS_HELP_URL,
    CHATGPT_PLUGINS_URL,
  } from "#lib/config/chat-bridge.js";
  import ChatSetupValue from "./ChatSetupValue.svelte";

  let {
    copied,
    onCopy,
  }: {
    /** What came of the last copy. */
    copied: string;
    onCopy: (value: string, label: string) => void;
  } = $props();

  const values = [
    { label: "Name", value: "Codex Cryptica" },
    { label: "Description", value: "Read and edit my Codex Cryptica vault." },
    { label: "Server URL", value: CHAT_BRIDGE_RELAY_URL + "/mcp" },
  ];
</script>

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
      <ChatSetupValue {label} {value} {onCopy} />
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
