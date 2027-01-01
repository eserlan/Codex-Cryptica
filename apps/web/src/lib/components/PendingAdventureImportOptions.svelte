<script lang="ts">
  import OneShotParentPicker from "#lib/components/generators/OneShotParentPicker.svelte";
  import type { OneShotParentCandidate } from "#lib/services/generators/one-shot-materialise-types.js";
  import type { VaultPickerOption } from "#lib/services/seo/import-types.js";

  let {
    vaults,
    activeVaultId,
    activeVaultName,
    vaultSwitchError = null,
    hasRootCollision = false,
    showRootRename = false,
    adventureTitle,
    noteRename,
    visibleParentCandidates,
    parentId,
    gmOnly,
    spoilerShielded,
    busy = false,
    inputClass,
    onSwitchVault,
    onNoteRename,
    onParentSelect,
    onGmOnlyChange,
    onSpoilerShieldChange,
  }: {
    vaults: readonly VaultPickerOption[];
    activeVaultId: string | null;
    activeVaultName: string;
    vaultSwitchError?: string | null;
    hasRootCollision?: boolean;
    showRootRename?: boolean;
    adventureTitle: string;
    noteRename: string;
    visibleParentCandidates: readonly OneShotParentCandidate[];
    parentId: string;
    gmOnly: boolean;
    spoilerShielded: boolean;
    busy?: boolean;
    inputClass: string;
    onSwitchVault: (vaultId: string) => void;
    onNoteRename: (value: string) => void;
    onParentSelect: (nextId: string) => void;
    onGmOnlyChange: (checked: boolean) => void;
    onSpoilerShieldChange: (checked: boolean) => void;
  } = $props();
</script>

<div
  class="flex flex-col gap-3 rounded-lg border border-chrome-border bg-chrome-bg/25 p-3.5"
>
  <div class="flex flex-col gap-1">
    {#if vaults.length > 1}
      <label
        for="pending-adventure-vault-select"
        class="text-helper font-semibold text-chrome-muted"
      >
        Target vault
      </label>
      <select
        id="pending-adventure-vault-select"
        aria-label="Target vault"
        class={inputClass}
        value={activeVaultId ?? ""}
        disabled={busy}
        onchange={(e) => onSwitchVault(e.currentTarget.value)}
        data-testid="pending-adventure-vault-select"
      >
        {#each vaults as option (option.id)}
          <option value={option.id}>{option.name}</option>
        {/each}
      </select>
    {:else}
      <p
        class="text-xs text-chrome-text"
        data-testid="pending-adventure-target-vault"
      >
        <span class="text-chrome-muted">Target vault:</span>
        <strong class="ml-1">{activeVaultName}</strong>
      </p>
    {/if}
  </div>

  {#if vaultSwitchError}
    <div
      role="alert"
      class="rounded border border-chrome-danger/50 bg-chrome-danger/10 px-3 py-2 text-helper text-chrome-danger"
    >
      {vaultSwitchError}
    </div>
  {/if}

  {#if hasRootCollision}
    <p
      class="text-helper text-chrome-accent"
      data-testid="note-collision-warning"
    >
      An entry with this name already exists in your vault. Keep both, or type a
      new name below.
    </p>
  {/if}

  {#if showRootRename}
    <div class="flex flex-col gap-1">
      <label
        for="pending-adventure-rename-input"
        class="text-helper text-chrome-muted"
      >
        Rename {adventureTitle}
      </label>
      <input
        id="pending-adventure-rename-input"
        type="text"
        class={inputClass}
        value={noteRename}
        disabled={busy}
        placeholder="Optional replacement title"
        oninput={(e) => onNoteRename(e.currentTarget.value)}
      />
    </div>
  {/if}

  <OneShotParentPicker
    candidates={visibleParentCandidates}
    {parentId}
    {busy}
    {inputClass}
    onSelect={onParentSelect}
  />

  <div class="flex flex-col gap-1.5 pt-1">
    <label
      class="flex cursor-pointer items-center gap-2 text-xs text-chrome-text"
    >
      <input
        type="checkbox"
        checked={gmOnly}
        disabled={busy}
        onchange={(e) => onGmOnlyChange(e.currentTarget.checked)}
        class="accent-chrome-accent"
        data-testid="pending-adventure-gm-only-toggle"
      />
      <span>Keep adventure details GM-only (hidden from players)</span>
    </label>
    <p class="text-helper text-chrome-muted">
      GM Briefing &amp; Cheat Sheet and Endings always stay hidden from players.
    </p>

    <label
      class="flex cursor-pointer items-center gap-2 text-xs text-chrome-text"
    >
      <input
        type="checkbox"
        checked={spoilerShielded}
        disabled={busy}
        onchange={(e) => onSpoilerShieldChange(e.currentTarget.checked)}
        class="accent-chrome-accent"
        data-testid="pending-adventure-spoiler-shield-toggle"
      />
      <span>
        Spoiler shield (hide hidden entries, reuse names, and warning details)
      </span>
    </label>
  </div>
</div>
