<script lang="ts">
  /** The reviewer's typed name, kept on this device and sent with each change. */
  import {
    isReviewerName,
    saveReviewerName,
  } from "#lib/services/admin/artwork-vocabulary-labels.js";
  import type { StorageLike } from "#lib/utils/runtime-deps.js";

  let {
    name = $bindable(""),
    storage,
  }: { name: string; storage: StorageLike | null } = $props();

  // svelte-ignore state_referenced_locally
  let draft = $state(name);
  let touched = $state(false);
  const valid = $derived(isReviewerName(draft));

  function commit() {
    touched = true;
    if (saveReviewerName(storage, draft)) name = draft.trim();
    else name = "";
  }
</script>

<div class="mb-3 flex flex-col gap-1 text-xs text-theme-text">
  <label class="flex items-center gap-2"
    >Your name
    <input
      bind:value={draft}
      onchange={commit}
      onblur={commit}
      aria-invalid={touched && !valid}
      class="rounded border border-theme-text bg-theme-bg px-2 py-1"
    />
  </label>
  <p>
    Saved in the change history. It is not a sign-in. Remembered on this device.
  </p>
  {#if touched && !valid}
    <p role="alert">
      Use 1 to 64 letters, numbers, spaces, dots, hyphens or apostrophes,
      starting with a letter or number.
    </p>
  {/if}
</div>
