<script lang="ts">
  import type { VaultGrantRecord, VaultGrantScope } from "schema";

  export type VaultAvailability = "ready" | "unavailable" | "deleted";

  let {
    grant,
    vaultName,
    availability,
    oauthScopeCeiling,
    busy = false,
    onChangeScope,
    onRevoke,
  }: {
    grant: VaultGrantRecord;
    vaultName: string;
    availability: VaultAvailability;
    oauthScopeCeiling: VaultGrantScope;
    busy?: boolean;
    onChangeScope: (grantId: string, scope: VaultGrantScope) => void;
    onRevoke: (grantId: string) => void;
  } = $props();

  const dateOf = (at: number) =>
    new Date(at).toLocaleDateString([], {
      day: "numeric",
      month: "long",
      year: "numeric",
    });

  const availabilityLabel: Record<VaultAvailability, string> = {
    ready: "Ready",
    unavailable: "Unavailable",
    deleted: "Deleted",
  };

  function handleScopeChange(event: Event) {
    const select = event.currentTarget as HTMLSelectElement;
    const next = select.value === "read_write" ? "read_write" : "read";
    if (next !== grant.scope) {
      onChangeScope(grant.grantId, next);
    }
  }
</script>

<li
  data-testid="chat-bridge-grant-row-{grant.vaultId}"
  class="flex flex-wrap items-center justify-between gap-3 rounded border border-theme-border bg-theme-bg p-3 text-sm text-theme-text"
>
  <div class="min-w-0 flex-1 space-y-1">
    <div class="flex flex-wrap items-center gap-2">
      <strong class="break-words">{vaultName}</strong>
      <span
        class="rounded border border-theme-border px-2 py-0.5 text-xs font-semibold text-theme-text"
      >
        {availabilityLabel[availability]}
      </span>
    </div>
    <p class="text-xs text-theme-text">
      Expires {dateOf(grant.expiresAt)}
    </p>
  </div>

  <div class="flex flex-wrap items-center gap-2">
    <label class="sr-only" for="grant-scope-{grant.grantId}">
      Access level for {vaultName}
    </label>
    <select
      id="grant-scope-{grant.grantId}"
      aria-label="Access level for {vaultName}"
      value={grant.scope}
      disabled={busy || availability === "deleted"}
      onchange={handleScopeChange}
      class="min-h-11 rounded border border-theme-text/75 bg-theme-surface px-2.5 text-sm text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
    >
      <option value="read">Read only</option>
      <option value="read_write" disabled={oauthScopeCeiling === "read"}>
        Read &amp; write
      </option>
    </select>

    <button
      type="button"
      disabled={busy}
      onclick={() => onRevoke(grant.grantId)}
      class="min-h-11 rounded border border-theme-text/75 bg-theme-surface px-3 text-sm font-semibold text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
    >
      Revoke
    </button>
  </div>
</li>
