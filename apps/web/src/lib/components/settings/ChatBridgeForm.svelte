<script lang="ts">
  let {
    vaultName,
    hasPassword,
    onStart,
    onForget,
  }: {
    vaultName: string;
    /** The password is saved on this device, so it need not be typed again. */
    hasPassword: boolean;
    onStart: (password?: string) => void;
    onForget: () => void;
  } = $props();

  let password = $state("");

  function start(event: SubmitEvent) {
    event.preventDefault();
    if (hasPassword) return onStart();
    const secret = password.trim();
    if (!secret) return;
    password = "";
    onStart(secret);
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

<form class="space-y-4" onsubmit={start}>
  {#if !hasPassword}
    <label class="block text-sm font-semibold text-chrome-text">
      Trial password
      <input
        type="password"
        bind:value={password}
        autocomplete="off"
        class="mt-1 min-h-11 w-full rounded border border-chrome-border bg-chrome-bg px-3 text-sm font-normal text-chrome-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
      />
      <span class="mt-1 block text-xs font-normal text-chrome-muted">
        Saved on this device once it works, so you only type it once.
      </span>
    </label>
  {/if}

  <button
    type="submit"
    disabled={!hasPassword && !password.trim()}
    class="min-h-11 rounded border border-chrome-accent px-4 text-sm font-semibold text-chrome-accent hover:bg-chrome-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent disabled:cursor-not-allowed disabled:opacity-50"
  >
    Get a pairing code
  </button>
  {#if hasPassword}
    <button
      type="button"
      onclick={onForget}
      class="min-h-11 px-3 text-xs font-semibold text-chrome-muted underline hover:text-chrome-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
    >
      Forget the saved password
    </button>
  {/if}
</form>
