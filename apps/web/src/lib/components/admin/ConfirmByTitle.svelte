<script lang="ts">
  /**
   * Guard for destructive operator actions: the button stays disabled until
   * the world's title is typed exactly.
   */
  let {
    title,
    actionLabel,
    busy = false,
    onconfirm,
    oncancel,
  }: {
    title: string;
    actionLabel: string;
    busy?: boolean;
    onconfirm: () => void;
    oncancel: () => void;
  } = $props();

  let typed = $state("");
  const matches = $derived(typed.trim() === title.trim());
</script>

<form
  class="mt-3 rounded border border-theme-text p-3"
  onsubmit={(event) => {
    event.preventDefault();
    if (matches && !busy) onconfirm();
  }}
>
  <label class="block text-xs text-theme-text">
    Type <strong class="text-theme-text">{title}</strong> to confirm.
    <input
      bind:value={typed}
      autocomplete="off"
      aria-label="Type the title to confirm"
      class="mt-1 w-full rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text focus:border-theme-primary focus:outline-none"
    />
  </label>
  <div class="mt-2 flex gap-2">
    <button
      type="submit"
      disabled={!matches || busy}
      class="rounded border border-theme-text px-3 py-1 font-bold text-theme-text disabled:cursor-not-allowed disabled:border-dashed"
    >
      {busy ? "Working…" : actionLabel}
    </button>
    <button
      type="button"
      class="rounded px-3 py-1 text-theme-text hover:underline"
      onclick={oncancel}
    >
      Cancel
    </button>
  </div>
</form>
