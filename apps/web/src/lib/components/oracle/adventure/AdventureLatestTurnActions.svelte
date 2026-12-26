<script lang="ts">
  import { tick } from "svelte";
  import { MAX_TEXT_CHARS } from "@codex/adventure-engine";

  let {
    visible,
    busy = false,
    readOnly = false,
    playerAction,
    testIdPrefix = "adventure-rewind",
    onUndo,
    onEditAndRerun,
    onRegenerate,
  }: {
    visible: boolean;
    busy?: boolean;
    readOnly?: boolean;
    playerAction: string;
    testIdPrefix?: string;
    onUndo: () => void | Promise<unknown>;
    onEditAndRerun: (editedAction: string) => void | Promise<unknown>;
    onRegenerate: () => void | Promise<unknown>;
  } = $props();

  let editing = $state(false);
  let editDraft = $state("");
  let editButton = $state<HTMLButtonElement>();
  let editTextarea = $state<HTMLTextAreaElement>();

  const disabled = $derived(busy || readOnly);
  const canSubmitEdit = $derived(!disabled && editDraft.trim().length > 0);

  $effect(() => {
    if (!visible) {
      editing = false;
    }
  });

  function openEdit(): void {
    if (disabled) return;
    editDraft = playerAction;
    editing = true;
    void tick().then(() => editTextarea?.focus());
  }

  function cancelEdit(): void {
    editing = false;
    void tick().then(() => editButton?.focus());
  }

  function submitEdit(): void {
    const trimmed = editDraft.trim();
    if (disabled || trimmed.length === 0) return;
    editing = false;
    void onEditAndRerun(trimmed);
  }
</script>

{#if visible}
  <div
    class="pt-1"
    data-testid={`${testIdPrefix}-actions`}
    role="group"
    aria-label="Latest turn actions"
  >
    {#if editing}
      <form
        class="space-y-2 rounded-lg border border-theme-border bg-theme-surface p-3"
        onsubmit={(event) => {
          event.preventDefault();
          submitEdit();
        }}
      >
        <label class="sr-only" for={`${testIdPrefix}-edit-input`}>
          Edit your last action
        </label>
        <textarea
          bind:this={editTextarea}
          id={`${testIdPrefix}-edit-input`}
          data-testid={`${testIdPrefix}-edit-input`}
          aria-label="Edit your last action"
          rows="2"
          maxlength={MAX_TEXT_CHARS}
          value={editDraft}
          {disabled}
          oninput={(event) => {
            editDraft = event.currentTarget.value;
          }}
          onkeydown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              cancelEdit();
            } else if (
              event.key === "Enter" &&
              (event.ctrlKey || event.metaKey)
            ) {
              event.preventDefault();
              submitEdit();
            }
          }}
          class="min-h-11 w-full resize-y rounded-md border border-theme-text/75 bg-theme-bg px-3 py-2 text-sm leading-relaxed text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
        ></textarea>
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            data-testid={`${testIdPrefix}-rerun`}
            disabled={!canSubmitEdit}
            class="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-theme-primary px-3.5 py-2 text-sm font-medium text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
          >
            <span class="icon-[lucide--refresh-cw] h-4 w-4" aria-hidden="true"
            ></span>
            <span>Re-run</span>
          </button>
          <button
            type="button"
            data-testid={`${testIdPrefix}-cancel`}
            {disabled}
            onclick={cancelEdit}
            class="inline-flex min-h-11 items-center rounded-md border border-theme-text/75 bg-theme-bg px-3.5 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
          >
            Cancel
          </button>
        </div>
      </form>
    {:else}
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid={`${testIdPrefix}-undo`}
          aria-label="Undo last turn"
          {disabled}
          onclick={() => void onUndo()}
          class="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-theme-text/75 bg-theme-bg px-3 py-2 text-xs font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
        >
          <span class="icon-[lucide--undo-2] h-3.5 w-3.5" aria-hidden="true"
          ></span>
          <span>Undo</span>
        </button>
        <button
          bind:this={editButton}
          type="button"
          data-testid={`${testIdPrefix}-edit`}
          aria-label="Edit and re-run last turn"
          {disabled}
          onclick={openEdit}
          class="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-theme-text/75 bg-theme-bg px-3 py-2 text-xs font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
        >
          <span class="icon-[lucide--pencil] h-3.5 w-3.5" aria-hidden="true"
          ></span>
          <span>Edit</span>
        </button>
        <button
          type="button"
          data-testid={`${testIdPrefix}-regenerate`}
          aria-label="Regenerate last turn"
          {disabled}
          onclick={() => void onRegenerate()}
          class="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-theme-text/75 bg-theme-bg px-3 py-2 text-xs font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
        >
          <span class="icon-[lucide--refresh-cw] h-3.5 w-3.5" aria-hidden="true"
          ></span>
          <span>Regenerate</span>
        </button>
      </div>
    {/if}
  </div>
{/if}
