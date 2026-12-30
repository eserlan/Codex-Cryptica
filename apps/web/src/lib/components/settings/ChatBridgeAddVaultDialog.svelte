<script lang="ts">
  import type { VaultGrantScope } from "schema";
  import ModalShell from "#lib/components/ui/ModalShell.svelte";

  export interface AvailableVaultOption {
    id: string;
    name: string;
  }

  let {
    clientName,
    oauthScopeCeiling,
    availableVaults,
    isFramed = typeof window !== "undefined" && window.self !== window.top,
    busy = false,
    error = null,
    onConfirm,
    onCancel,
  }: {
    clientName: string;
    oauthScopeCeiling: VaultGrantScope;
    availableVaults: AvailableVaultOption[];
    isFramed?: boolean;
    busy?: boolean;
    error?: string | null;
    onConfirm: (vaultId: string, scope: VaultGrantScope) => void;
    onCancel: () => void;
  } = $props();

  let heading: HTMLElement | undefined = $state();
  let selectedVaultId = $state("");
  // Least privilege: always default to "read", never auto-select "read_write".
  let selectedScope = $state<VaultGrantScope>("read");

  $effect(() => {
    if (!selectedVaultId && availableVaults.length > 0) {
      selectedVaultId = availableVaults[0].id;
    }
  });

  // Focus goes to the dialog heading so the confirm/submit button is never pre-focused.
  $effect(() => {
    heading?.focus();
  });

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (isFramed || busy || !selectedVaultId) return;
    onConfirm(selectedVaultId, selectedScope);
  }
</script>

<ModalShell
  open
  onClose={onCancel}
  dismissible={!busy}
  labelledBy="chat-bridge-add-vault-title"
  maxWidthClass="max-w-md"
  class="flex max-h-[90dvh] flex-col overflow-y-auto rounded-xl border border-theme-border bg-theme-surface p-5 text-left font-sans text-sm text-theme-text"
>
  <h2
    bind:this={heading}
    id="chat-bridge-add-vault-title"
    tabindex="-1"
    class="text-base font-bold focus:outline-none"
  >
    Authorise another vault
  </h2>

  {#if isFramed}
    <p role="alert" class="mt-3 text-sm font-semibold text-theme-text">
      Open Codex Cryptica in its own tab to authorise another vault.
    </p>
    <div class="mt-4 flex justify-end">
      <button
        type="button"
        onclick={onCancel}
        class="min-h-11 rounded-lg border border-theme-text/75 bg-theme-surface px-4 py-2 text-sm font-semibold text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      >
        Close
      </button>
    </div>
  {:else if availableVaults.length === 0}
    <p class="mt-3 text-sm text-theme-text">
      Every local vault is already authorised for
      <strong class="break-words">{clientName}</strong>.
    </p>
    <div class="mt-4 flex justify-end">
      <button
        type="button"
        onclick={onCancel}
        class="min-h-11 rounded-lg border border-theme-text/75 bg-theme-surface px-4 py-2 text-sm font-semibold text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      >
        Close
      </button>
    </div>
  {:else}
    <form class="mt-3 space-y-4" onsubmit={handleSubmit}>
      <p>
        Choose a local vault to share with
        <strong class="break-words">{clientName}</strong>.
      </p>

      <div class="space-y-1">
        <label
          for="add-vault-select"
          class="block text-xs font-semibold text-theme-text"
        >
          Vault
        </label>
        <select
          id="add-vault-select"
          bind:value={selectedVaultId}
          disabled={busy}
          class="min-h-11 w-full rounded-lg border border-theme-text/75 bg-theme-bg px-3 text-sm text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
        >
          {#each availableVaults as item (item.id)}
            <option value={item.id}>{item.name}</option>
          {/each}
        </select>
      </div>

      <fieldset class="space-y-2">
        <legend class="text-xs font-semibold text-theme-text">
          Permission level
        </legend>

        <label
          class="flex cursor-pointer items-start gap-2 rounded-lg border border-theme-border bg-theme-bg p-3"
        >
          <input
            type="radio"
            name="vault-grant-scope"
            value="read"
            checked={selectedScope === "read"}
            disabled={busy}
            onchange={() => {
              selectedScope = "read";
            }}
            class="mt-1"
          />
          <span>
            <strong class="block">Read only</strong>
            <span class="text-xs text-theme-text">
              Can read every entry in this vault, including drafts, entries
              hidden from players, and GM-only lore. Cannot create or edit
              entries.
            </span>
          </span>
        </label>

        <label
          class="flex items-start gap-2 rounded-lg border border-theme-border bg-theme-bg p-3 {oauthScopeCeiling ===
          'read'
            ? 'cursor-not-allowed'
            : 'cursor-pointer'}"
        >
          <input
            type="radio"
            name="vault-grant-scope"
            value="read_write"
            checked={selectedScope === "read_write"}
            disabled={busy || oauthScopeCeiling === "read"}
            onchange={() => {
              selectedScope = "read_write";
            }}
            class="mt-1"
          />
          <span>
            <strong class="block">Read &amp; write</strong>
            <span class="text-xs text-theme-text">
              Can read drafts, hidden entries, and GM-only lore, and create,
              move, or change entries and GM lore immediately without individual
              review.
            </span>
            {#if oauthScopeCeiling === "read"}
              <span class="mt-1 block text-xs font-semibold text-theme-text">
                Unavailable because this connection only authorised read-only
                OAuth access.
              </span>
            {/if}
          </span>
        </label>
      </fieldset>

      {#if error}
        <p role="alert" class="text-sm font-semibold text-theme-text">
          {error}
        </p>
      {/if}

      <div class="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          disabled={busy}
          onclick={onCancel}
          class="min-h-11 rounded-lg border border-theme-text/75 bg-theme-surface px-4 py-2 text-sm font-semibold text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy || !selectedVaultId}
          class="min-h-11 rounded-lg bg-theme-primary px-4 py-2 text-sm font-bold text-theme-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
        >
          {busy ? "Authorising…" : "Authorise vault"}
        </button>
      </div>
    </form>
  {/if}
</ModalShell>
