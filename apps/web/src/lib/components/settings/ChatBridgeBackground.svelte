<script lang="ts">
  import type { ChatBridgeStore } from "#lib/stores/chat-bridge.svelte.js";

  let {
    background,
    until,
    onChange,
    userAgent = navigator.userAgent,
  }: {
    background: ChatBridgeStore["background"];
    until: string;
    onChange: (on: boolean) => void;
    userAgent?: string;
  } = $props();

  const isAndroid = $derived(/Android/i.test(userAgent));
</script>

{#if background.isSupported}
  <div class="space-y-2">
    <label
      class="flex min-h-11 items-center gap-3 text-sm font-semibold text-chrome-text"
    >
      <input
        type="checkbox"
        class="h-5 w-5 shrink-0 accent-chrome-accent"
        checked={background.isOn}
        disabled={background.isBusy}
        aria-describedby="chat-bridge-background-help"
        onchange={(event) => {
          const box = event.currentTarget;
          onChange(box.checked);
          // It only shows as on once it really is.
          box.checked = background.isOn;
        }}
      />
      Answer while this page is in the background
    </label>
    <div id="chat-bridge-background-help" class="space-y-2">
      <p class="text-xs text-chrome-muted">
        ChatGPT can then use this vault until {until}, even after you close
        Codex Cryptica. You get a notification when it does. Its changes are
        kept on this device and added to your vault when you open it again. Only
        one connection in this browser can do this. Turning it on here ends the
        other one.
      </p>
      {#if isAndroid}
        <p class="text-xs text-chrome-muted">
          Your phone may sleep too deeply to answer. To prevent that, open
          Android's settings for your browser app and set its battery use to
          <strong>Unrestricted</strong>. This uses a little more battery.
        </p>
      {/if}
    </div>
    <p class="text-xs text-chrome-text" role="status">
      {#if background.isBusy}
        Setting up…
      {:else if background.failure === "blocked"}
        Your browser blocks notifications from this site. Allow them in its site
        settings, then try again.
      {:else if background.failure === "unavailable"}
        This could not be set up. Check your connection, then try again.
      {/if}
    </p>
  </div>
{/if}

{#if !background.isOn}
  <p class="text-xs text-chrome-muted">
    Keep this tab open. On a phone, ChatGPT can only connect while this tab is
    in front.
  </p>
{/if}
