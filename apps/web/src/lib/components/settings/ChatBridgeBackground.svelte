<script lang="ts">
  import type { ChatBridgeStore } from "#lib/stores/chat-bridge.svelte.js";

  let {
    client,
    background,
    onTurnOn,
    userAgent = navigator.userAgent,
  }: {
    client: string;
    background: ChatBridgeStore["background"];
    onTurnOn: () => void;
    userAgent?: string;
  } = $props();

  const isAndroid = $derived(/Android/i.test(userAgent));
</script>

<div class="space-y-2 text-xs text-chrome-text">
  {#if background.isOn}
    <p>
      {client} can also use this vault while Codex Cryptica is in the background or
      closed. You get a notification when it does. Its changes are kept on this device
      and added to your vault when you open it again.
    </p>
    {#if isAndroid}
      <p>
        Your phone may sleep too deeply to answer. To prevent that, open
        Android's settings for your browser app and set its battery use to
        <strong>Unrestricted</strong>. This uses a little more battery.
      </p>
    {/if}
  {:else}
    <p>
      Keep this tab open. On a phone, {client} can only connect while this tab is
      in front.
    </p>
    {#if background.isSupported}
      <p id="chat-bridge-background-help">
        To let {client} use this vault while Codex Cryptica is in the background or
        closed, allow notifications. Your browser needs them to wake the app. This
        ends any other chat connection in this browser.
      </p>
      <button
        type="button"
        disabled={background.isBusy}
        aria-describedby="chat-bridge-background-help"
        onclick={onTurnOn}
        class="min-h-11 rounded border border-chrome-accent px-4 text-sm font-semibold text-chrome-accent hover:bg-chrome-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent disabled:cursor-not-allowed"
      >
        {background.isBusy ? "Setting up…" : "Allow notifications"}
      </button>
    {/if}
  {/if}
  <p role="status">
    {#if background.failure === "blocked"}
      Your browser blocks notifications from this site. Allow them in its site
      settings, then try again.
    {:else if background.failure === "unavailable"}
      This could not be set up. Check your connection, then try again.
    {/if}
  </p>
</div>
