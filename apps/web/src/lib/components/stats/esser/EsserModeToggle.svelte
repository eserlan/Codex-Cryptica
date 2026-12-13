<script lang="ts">
  let {
    mode = $bindable("standard"),
    testIdPrefix,
  }: { mode?: "standard" | "opposed"; testIdPrefix: string } = $props();

  const OPTIONS = [
    { value: "standard", text: "Standard", icon: "icon-[lucide--dices]" },
    { value: "opposed", text: "Opposed", icon: "icon-[lucide--swords]" },
  ] as const;
</script>

<div class="flex gap-1" role="group" aria-label="Check type">
  {#each OPTIONS as option (option.value)}
    <button
      type="button"
      class="flex h-8 items-center gap-1 rounded border px-2 text-xs text-theme-text {mode ===
      option.value
        ? 'border-theme-primary'
        : 'border-theme-text/70 hover:border-theme-primary'}"
      aria-pressed={mode === option.value}
      onclick={() => (mode = option.value)}
      data-testid="{testIdPrefix}-mode-{option.value}"
    >
      <span class="{option.icon} h-3.5 w-3.5" aria-hidden="true"></span>
      {option.text}
    </button>
  {/each}
</div>
