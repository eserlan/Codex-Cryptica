<script lang="ts">
  import type {
    OneShotMatchAction,
    OneShotMatchedEntityItem,
  } from "generator-engine/one-shot-save";

  let {
    item,
    busy = false,
    inputClass,
    currentAction,
    renameValue,
    renameError = null,
    onMatchAction,
    onRename,
  }: {
    item: OneShotMatchedEntityItem;
    busy?: boolean;
    inputClass: string;
    currentAction: OneShotMatchAction;
    renameValue: string;
    renameError?: string | null;
    onMatchAction: (action: OneShotMatchAction) => void;
    onRename: (value: string) => void;
  } = $props();

  const errorId = $derived(`one-shot-rename-error-${item.itemId}`);
</script>

<div
  class="flex flex-col gap-1.5 rounded border border-chrome-border/60 bg-chrome-surface/60 p-2.5"
>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <span class="text-xs text-chrome-text">
      Matched existing {item.entityType}:
      <strong>{item.entityTitle}</strong>
      <span class="text-chrome-muted">({item.relationLabel})</span>
    </span>
    <select
      aria-label={`Action for ${item.entityTitle}`}
      value={currentAction}
      disabled={busy}
      onchange={(e) =>
        onMatchAction(e.currentTarget.value as OneShotMatchAction)}
      class="rounded border border-chrome-muted bg-chrome-bg px-2 py-1 text-xs text-chrome-text"
    >
      <option value="link">Link existing</option>
      <option value="create">Create new (rename)</option>
      <option value="skip">Skip</option>
    </select>
  </div>
  {#if currentAction === "create" && item.createDraft}
    <label class="flex flex-col gap-1 text-helper text-chrome-muted">
      <span>New name for {item.createDraft.title}</span>
      <input
        type="text"
        class={inputClass}
        value={renameValue}
        disabled={busy}
        placeholder="Enter a new distinct name"
        aria-invalid={renameError ? "true" : undefined}
        aria-describedby={renameError ? errorId : undefined}
        oninput={(e) => onRename(e.currentTarget.value)}
      />
    </label>
    {#if renameError}
      <p id={errorId} role="alert" class="text-helper text-chrome-danger">
        {renameError}
      </p>
    {/if}
  {/if}
</div>
