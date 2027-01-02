<script lang="ts">
  let {
    state,
    client,
    displaySelectedName,
    canWrite,
    expiresAtLabel,
    selectedVaultReason = null,
  }: {
    state:
      | "no_selection"
      | "paused"
      | "permission_required"
      | "ready"
      | "unavailable";
    client: string;
    displaySelectedName: string;
    canWrite: boolean;
    expiresAtLabel: string;
    selectedVaultReason?: string | null;
  } = $props();
</script>

{#if state === "no_selection"}
  <p class="font-semibold">Selected: no vault selected</p>
  <span class="block text-xs text-chrome-muted">
    Ask {client} to choose an authorised vault.
  </span>
{:else if state === "ready"}
  <p class="font-semibold">
    Selected: <strong>{displaySelectedName}</strong> — ready
  </p>
  <strong>{client}</strong> can read
  {canWrite ? "and edit " : ""}<strong>{displaySelectedName}</strong>
  until {expiresAtLabel}. Each use moves that date forward.
  {#if canWrite}
    <span class="block">
      New entries and changes to entries, relationships and GM-only lore are
      saved immediately.
    </span>
  {/if}
{:else}
  <p class="font-semibold">
    Selected: <strong>{displaySelectedName}</strong> — unavailable
  </p>
  {#if selectedVaultReason}
    <span class="block text-xs text-chrome-muted">
      {selectedVaultReason}
    </span>
  {/if}
{/if}
