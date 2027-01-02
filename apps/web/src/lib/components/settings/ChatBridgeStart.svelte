<script lang="ts">
  import {
    chatClientCompany,
    CLAUDE_CAN_CONNECT,
  } from "#lib/config/chat-bridge.js";
  import ChatGptSteps from "./ChatGptSteps.svelte";
  import ClaudeSteps from "./ClaudeSteps.svelte";

  let {
    vaultName,
    clipboard,
    offersClaude = CLAUDE_CAN_CONNECT,
  }: {
    vaultName: string;
    clipboard: Pick<Clipboard, "writeText">;
    offersClaude?: boolean;
  } = $props();

  let client = $state("ChatGPT");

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

{#if offersClaude}
  <fieldset class="flex flex-wrap gap-x-6 text-sm text-chrome-text">
    <legend class="font-semibold">Which chat app do you use?</legend>
    {#each ["ChatGPT", "Claude"] as name (name)}
      <label class="flex min-h-11 cursor-pointer items-center gap-2">
        <input
          type="radio"
          name="chat-app"
          value={name}
          bind:group={client}
          onchange={() => (copied = "")}
          class="h-4 w-4 accent-theme-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
        />
        {name}
      </label>
    {/each}
  </fieldset>
{/if}
<p class="text-sm leading-relaxed text-chrome-text">
  {client} will be able to read every entry in <strong>{vaultName}</strong>,
  including drafts, entries hidden from players and GM-only lore, and its
  images. Its changes are saved at once, without asking you here first.
</p>
<details>
  <summary
    class="cursor-pointer py-3 text-sm font-semibold text-chrome-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
  >
    Where your data goes
  </summary>
  <ul class="list-disc space-y-2 pl-5 text-sm text-chrome-text">
    <li>
      What {client} reads goes through our Cloudflare relay to {chatClientCompany(
        client,
      )}. Your vault stays in this browser.
    </li>
    <li>
      {client} can create, change or remove relationships, and create, rename, move
      or edit entries and GM-only lore.
    </li>
    <li>
      {client} can see and download your images and add new ones, but only while Codex
      Cryptica is open in a browser tab with this vault. They pass through the relay's
      memory for up to 120 seconds.
    </li>
    <li>
      {client} can also use the vault while Codex Cryptica is in the background or
      closed, if you allow notifications. You get one each time.
    </li>
    <li>You can disconnect here at any time.</li>
  </ul>
</details>

{#if client === "Claude"}
  <ClaudeSteps {copied} onCopy={copy} />
{:else}
  <ChatGptSteps {copied} onCopy={copy} />
{/if}

<details>
  <summary
    class="cursor-pointer py-3 text-sm font-semibold text-chrome-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
  >
    If something goes wrong
  </summary>
  <dl class="space-y-3 text-sm text-chrome-text">
    <div>
      <dt class="font-semibold">
        {client} does not show {client === "Claude"
          ? "Add custom connector"
          : "Add custom MCP server"}
      </dt>
      <dd>
        Your plan or workspace probably does not allow it. In a workspace, ask
        your admin.
      </dd>
    </div>
    <div>
      <dt class="font-semibold">The request has expired</dt>
      <dd>It lasts ten minutes and works once. Connect again from {client}.</dd>
    </div>
    <div>
      <dt class="font-semibold">The page says 429 or too many attempts</dt>
      <dd>Wait a minute, then try again.</dd>
    </div>
    <div>
      <dt class="font-semibold">Allow says that a check could not run</dt>
      <dd>
        An ad or script blocker may stop it. Allow challenges.cloudflare.com,
        then choose Allow again.
      </dd>
    </div>
    <div>
      <dt class="font-semibold">Codex Cryptica opens without your vault</dt>
      <dd>
        {client} is open in another browser. Vaults stay in the browser you made them
        in, so use {client} there to connect.
      </dd>
    </div>
    <div>
      <dt class="font-semibold">{client} cannot reach the vault later</dt>
      <dd>
        Keep the connected tab open, or allow notifications here once you are
        connected.
      </dd>
    </div>
  </dl>
</details>
