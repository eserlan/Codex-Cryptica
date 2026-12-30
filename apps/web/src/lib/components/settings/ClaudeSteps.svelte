<script lang="ts">
  import {
    CHAT_BRIDGE_RELAY_URL,
    CLAUDE_CONNECTORS_HELP_URL,
    CLAUDE_CONNECTORS_URL,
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
    { label: "Server URL", value: CHAT_BRIDGE_RELAY_URL + "/mcp" },
  ];
</script>

<div class="space-y-1 text-sm text-chrome-text">
  <h4 class="font-semibold">Before you start</h4>
  <ul class="list-disc space-y-1 pl-5">
    <li>Use Claude on the web, in this browser.</li>
    <li>
      Every Claude plan can add a connector of its own. The free plan allows
      one. In a Team or Enterprise plan, an owner has to add it.
      <a
        href={CLAUDE_CONNECTORS_HELP_URL}
        target="_blank"
        rel="noopener noreferrer"
        class="font-semibold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
        >Read Claude's guide</a
      >.
    </li>
  </ul>
</div>

<ol class="list-decimal space-y-4 pl-5 text-sm text-chrome-text">
  <li>
    Open Claude's connectors, select <strong>Add</strong>, then
    <strong>Add custom connector</strong>.
    <a
      href={CLAUDE_CONNECTORS_URL}
      target="_blank"
      rel="noopener noreferrer"
      class="mt-2 flex min-h-11 w-fit items-center gap-2 rounded border border-chrome-accent px-4 font-semibold text-chrome-accent hover:bg-chrome-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
    >
      Open Claude connectors
      <span class="icon-[lucide--external-link] h-4 w-4" aria-hidden="true"
      ></span>
    </a>
  </li>
  <li class="space-y-2">
    <span>Copy these in, and select <strong>Continue</strong>.</span>
    {#each values as { label, value } (label)}
      <ChatSetupValue {label} {value} {onCopy} />
    {/each}
    <p class="text-xs text-chrome-muted" role="status">{copied}</p>
  </li>
  <li>
    If Claude asks how to sign in, choose <strong>OAuth</strong> with
    <strong>Automatic registration (DCR)</strong>. Select <strong>Add</strong>,
    then <strong>Connect</strong>.
  </li>
  <li>
    On the page that opens, choose
    <strong>Open Codex Cryptica to allow this</strong>. Check the vault name,
    then choose <strong>Allow</strong>.
  </li>
</ol>
