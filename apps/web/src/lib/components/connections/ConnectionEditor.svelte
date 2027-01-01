<script lang="ts">
  import { untrack } from "svelte";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { setConnectionGmOnly } from "#lib/stores/vault/connection-gm-only.js";
  import type { Connection } from "schema";

  let {
    sourceId,
    connection,
    onSave,
    onCancel,
  }: {
    sourceId: string;
    connection: Connection;
    onSave: () => void;
    onCancel: () => void;
  } = $props();

  let type = $state(untrack(() => connection.type));
  let label = $state(untrack(() => connection.label || ""));
  let gmOnly = $state(untrack(() => connection.gmOnly === true));

  let saveFailed = $state(false);

  // Sync state if connection changes (e.g. component reuse)
  $effect(() => {
    type = connection.type;
    label = connection.label || "";
    gmOnly = connection.gmOnly === true;
  });

  // Note: These options are coupled with `packages/schema/src/connection.ts` and
  // `packages/graph-engine/src/defaults.ts`. If types or colors change there, update here.
  const options = [
    { value: "related_to", label: "Default (Grey)" },
    { value: "neutral", label: "Neutral (Amber)" },
    { value: "friendly", label: "Friendly (Blue)" },
    { value: "enemy", label: "Enemy (Red)" },
  ];

  const handleSave = async () => {
    // Saving can refresh `connection`, which resets the fields above.
    const before = { ...connection };
    const next = { type, label, gmOnly };

    // First, while the old label still tells this link from others like it, so
    // that showing one to players never shows another.
    if (next.gmOnly !== (before.gmOnly === true)) {
      saveFailed = !(await setConnectionGmOnly(
        vault,
        sourceId,
        before,
        next.gmOnly,
      ));
      if (saveFailed) return;
    }
    if (next.type !== before.type || next.label !== (before.label ?? "")) {
      await vault.updateConnection(
        sourceId,
        before.target,
        before.type,
        next.type,
        next.label,
        before.label ?? "",
      );
    }
    onSave();
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.repeat || e.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      handleSave();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    }
  };
</script>

<div
  data-shortcuts="ignore"
  class="p-3 bg-theme-bg border border-theme-primary rounded-md space-y-3"
>
  <div>
    <label
      for="relationship-type"
      class="block text-xs font-bold text-theme-secondary mb-1"
      >RELATIONSHIP TYPE</label
    >
    <select
      id="relationship-type"
      bind:value={type}
      onkeydown={handleKeyDown}
      class="w-full bg-theme-surface text-theme-text border border-theme-border rounded px-2 py-1 text-sm focus:outline-none focus:border-theme-primary"
    >
      {#each options as opt}
        <option value={opt.value}>{opt.label}</option>
      {/each}
    </select>
  </div>

  <div>
    <label
      for="custom-label"
      class="block text-xs font-bold text-theme-secondary mb-1"
      >CUSTOM LABEL (Optional)</label
    >
    <input
      id="custom-label"
      type="text"
      bind:value={label}
      onkeydown={handleKeyDown}
      placeholder="e.g. Brother, Rival, Employer"
      class="w-full bg-theme-surface text-theme-text border border-theme-border rounded px-2 py-1 text-sm focus:outline-none focus:border-theme-primary"
    />
  </div>

  <label class="flex items-center gap-2 text-sm text-theme-text">
    <input
      type="checkbox"
      bind:checked={gmOnly}
      onkeydown={handleKeyDown}
      class="accent-theme-primary"
    />
    GM only (players can't see this link)
  </label>

  {#if saveFailed}
    <p role="alert" class="text-sm text-theme-text">
      Couldn't change who can see this link. Please try again.
    </p>
  {/if}

  <div class="flex justify-end gap-2 pt-1">
    <button
      onclick={onCancel}
      class="text-xs text-theme-muted hover:text-theme-text px-3 py-1"
    >
      CANCEL
    </button>
    <button
      onclick={handleSave}
      class="text-xs bg-theme-primary text-theme-bg font-bold px-3 py-1 rounded hover:bg-theme-secondary"
    >
      SAVE
    </button>
  </div>
</div>
