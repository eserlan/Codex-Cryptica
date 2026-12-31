<script lang="ts">
  import type { VaultGrantScope } from "schema";
  import { chatClientCompany, CLAUDE_CODE } from "#lib/config/chat-bridge.js";
  import { CONNECT_CHALLENGE_ID } from "#lib/services/publishing/turnstile.js";

  let {
    client,
    vaultName,
    replaced,
    error,
    isWorking,
    multiVaultEnabled = false,
    selectedScope = "read_write" as VaultGrantScope,
    onChangeScope,
    onUseSample,
    onAllow,
    onDecline,
  }: {
    client: string;
    vaultName: string;
    /** The client that loses its connection to this vault. */
    replaced: string | null;
    error: string | null;
    isWorking: boolean;
    multiVaultEnabled?: boolean;
    selectedScope?: VaultGrantScope;
    onChangeScope?: (scope: VaultGrantScope) => void;
    /** Set when the vault is empty. */
    onUseSample: (() => void) | null;
    onAllow: () => void;
    onDecline: () => void;
  } = $props();

  function allow(event: SubmitEvent) {
    event.preventDefault();
    onAllow();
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
  <li>
    see and download the images in your vault, including ones hidden from
    players{selectedScope === "read_write" ? ", and add new ones" : ""}
  </li>
  {#if selectedScope === "read_write"}
    <li>create and change entries at once, without asking you here first</li>
  {/if}
  <li>
    do this while Codex Cryptica is in the background or closed. You get a
    notification each time, so your browser may ask you to allow them
  </li>
</ul>
{#if multiVaultEnabled}
  <fieldset class="space-y-2">
    <legend class="text-xs font-semibold text-theme-text">
      Permission level for {vaultName}
    </legend>
    <label class="flex cursor-pointer items-center gap-2">
      <input
        type="radio"
        name="initial-vault-scope"
        value="read"
        checked={selectedScope === "read"}
        disabled={isWorking}
        onchange={() => onChangeScope?.("read")}
      />
      <span>Read only</span>
    </label>
    <label class="flex cursor-pointer items-center gap-2">
      <input
        type="radio"
        name="initial-vault-scope"
        value="read_write"
        checked={selectedScope === "read_write"}
        disabled={isWorking}
        onchange={() => onChangeScope?.("read_write")}
      />
      <span>Read &amp; write</span>
    </label>
  </fieldset>
{/if}
<p>
  What it reads goes through our Cloudflare relay to {chatClientCompany(
    client,
  )}. Images stay in the relay's memory for up to 120 seconds, and are only sent
  while Codex Cryptica is open in front. This ends any other chat connection in
  this browser. You can disconnect at any time in Settings → AI.
</p>
{#if replaced}
  <p>
    This replaces the current connection with
    <strong class="break-words">{replaced}</strong>.
  </p>
{/if}
{#if onUseSample}
  <div class="space-y-2 rounded-lg border border-theme-border p-3">
    <p>
      This vault is empty. To try {client} with something in it, use a sample world.
      It becomes a new vault, and this one stays as it is.
    </p>
    <button
      type="button"
      disabled={isWorking}
      onclick={() => onUseSample()}
      class="min-h-11 rounded-lg border border-theme-text/75 bg-theme-surface px-4 py-2 text-sm font-semibold text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
    >
      Use a sample world
    </button>
  </div>
{/if}
<p class="font-semibold">
  Continue only if you just started this in your own {client}.
</p>
{#if client === CLAUDE_CODE}
  <p>
    The answer goes to a program on this computer. We cannot check that it is
    {client}.
  </p>
{/if}

<form class="space-y-4" onsubmit={allow}>
  {#if error}
    <p role="alert" class="font-semibold">{error}</p>
  {/if}
  <div id={CONNECT_CHALLENGE_ID} class="empty:hidden"></div>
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
      disabled={isWorking}
      class="min-h-11 rounded-lg bg-theme-primary px-4 py-2 text-sm font-bold text-theme-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
    >
      {isWorking ? "Connecting…" : "Allow"}
    </button>
  </div>
</form>
