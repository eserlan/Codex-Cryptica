<script lang="ts">
  let {
    label = "GM-only",
    testId,
  }: {
    label?: string;
    testId?: string;
  } = $props();
</script>

<span
  class="inline-flex items-center gap-1 rounded-full border border-theme-border bg-theme-surface px-2 py-0.5 text-xs font-medium text-theme-text"
  data-testid={testId}
>
  <span class="icon-[lucide--eye-off] h-3 w-3 shrink-0" aria-hidden="true"
  ></span>
  {label}
</span>
