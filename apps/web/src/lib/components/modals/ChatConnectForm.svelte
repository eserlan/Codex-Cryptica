<script lang="ts">
  let {
    client,
    vaultName,
    replaced,
    error,
    needsPassword,
    isWorking,
    onAllow,
    onDecline,
  }: {
    /** It chose this name itself. */
    client: string;
    vaultName: string;
    /** The client that loses its connection to this vault. */
    replaced: string | null;
    error: string | null;
    needsPassword: boolean;
    isWorking: boolean;
    onAllow: (password?: string) => void;
    onDecline: () => void;
  } = $props();

  let password = $state("");

  function allow(event: SubmitEvent) {
    event.preventDefault();
    const secret = password.trim();
    if (needsPassword && !secret) return;
    password = "";
    onAllow(needsPassword ? secret : undefined);
  }
</script>

<p>
  <strong class="break-words">{client}</strong> wants to use
  <strong class="break-words">{vaultName}</strong>. If you allow it, it can:
</p>
<ul class="list-disc space-y-1 pl-5">
  <li>
    read every entry, including drafts, entries hidden from players and GM-only
    lore
  </li>
  <li>create and change entries at once, without asking you here first</li>
</ul>
<p>
  What it reads goes through our Cloudflare relay to OpenAI. You can disconnect
  at any time in Settings → AI.
</p>
{#if replaced}
  <p>
    This replaces the current connection with
    <strong class="break-words">{replaced}</strong>.
  </p>
{/if}
<p class="font-semibold">
  Continue only if you just started this in your own ChatGPT.
</p>

<form class="space-y-4" onsubmit={allow}>
  {#if error}
    <p role="alert" class="font-semibold">{error}</p>
  {/if}
  {#if needsPassword}
    <label class="block font-semibold">
      Trial password
      <input
        type="password"
        bind:value={password}
        autocomplete="off"
        disabled={isWorking}
        class="mt-1 min-h-11 w-full rounded border border-theme-text/75 bg-theme-bg px-3 font-normal text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      />
    </label>
  {/if}
  <div class="flex flex-wrap justify-end gap-2">
    <button
      type="button"
      disabled={isWorking}
      onclick={() => onDecline()}
      class="min-h-11 rounded-lg border border-theme-text/75 bg-theme-surface px-4 py-2 text-sm font-semibold text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
    >
      Cancel
    </button>
    <button
      type="submit"
      disabled={isWorking || (needsPassword && !password.trim())}
      class="min-h-11 rounded-lg bg-theme-primary px-4 py-2 text-sm font-bold text-theme-on-primary hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
    >
      {isWorking ? "Connecting…" : "Allow"}
    </button>
  </div>
</form>
