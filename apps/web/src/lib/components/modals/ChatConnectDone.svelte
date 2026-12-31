<script lang="ts">
  import { CLAUDE_CODE } from "#lib/config/chat-bridge.js";

  let {
    client,
    vaultName,
    address,
    clipboard,
  }: {
    client: string;
    vaultName: string;
    /** Continues the sign-in if the page that opened this one is gone. */
    address: string;
    clipboard: Pick<Clipboard, "writeText">;
  } = $props();

  const prompt =
    "Look through my Codex Cryptica vault and tell me which people and places matter most.";
  let copied = $state("");

  async function copy() {
    try {
      await clipboard.writeText(prompt);
      copied = "Prompt copied.";
    } catch {
      copied = "Could not copy. Select the text and copy it yourself.";
    }
  }
</script>

<p>
  <strong class="break-words">{client}</strong> can now use
  <strong class="break-words">{vaultName}</strong>. Go back to {client} to continue.
</p>
<div>
  <p>
    {#if client === "Claude"}
      To try it, start a new chat, turn on the connector under the plus button
      and send this:
    {:else if client === CLAUDE_CODE}
      To try it, send this:
    {:else}
      To try it, start a new chat, type <strong>@</strong>, pick the plugin and
      send this:
    {/if}
  </p>
  <div class="mt-2 flex items-center gap-2">
    <p
      class="min-w-0 flex-1 rounded border border-theme-border bg-theme-bg px-3 py-2"
    >
      {prompt}
    </p>
    <button
      type="button"
      aria-label="Copy prompt"
      onclick={copy}
      class="min-h-11 shrink-0 rounded-lg border border-theme-text/75 bg-theme-surface px-3 font-semibold text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
    >
      Copy
    </button>
  </div>
  <p class="mt-1 text-xs" role="status">{copied}</p>
</div>
<p>
  If you allowed notifications, {client} can also use the vault while Codex Cryptica
  is in the background or closed.
</p>
<p>
  Did {client} not continue by itself?
  <a
    href={address}
    target="_blank"
    rel="noopener noreferrer"
    class="font-semibold underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
    >Finish in {client}</a
  >
</p>
