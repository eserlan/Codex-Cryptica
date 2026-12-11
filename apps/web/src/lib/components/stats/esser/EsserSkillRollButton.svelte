<script lang="ts">
  /** Sets up a check with one skill-table row (#5839, #5848). */
  let {
    row,
    onRoll,
    testId,
  }: {
    row: Record<string, unknown>;
    onRoll: () => void;
    testId: string;
  } = $props();

  const name = $derived(
    `Set up a check with ${String(row.alias || row.skill || "this skill")}`,
  );
</script>

<button
  type="button"
  class="inline-flex h-8 w-8 items-center justify-center rounded border border-transparent text-theme-text hover:border-theme-primary"
  onclick={onRoll}
  aria-label={name}
  title={name}
  data-testid={testId}
>
  <span class="icon-[lucide--dices] h-3.5 w-3.5" aria-hidden="true"></span>
</button>
