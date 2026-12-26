<script lang="ts">
  const FULL_LABEL = "Act I prepped · AI improvising beyond Act I";

  let { compact = false }: { compact?: boolean } = $props();
</script>

<span
  role="status"
  data-testid="adventure-horizon-badge"
  title={FULL_LABEL}
  aria-label={FULL_LABEL}
  class="inline-flex max-w-full items-center gap-1 rounded-full border border-theme-border bg-theme-surface px-2 py-0.5 text-xs font-medium text-theme-text"
>
  <span
    aria-hidden="true"
    class="icon-[lucide--compass] h-3.5 w-3.5 shrink-0 text-theme-primary"
  ></span>
  <span class="truncate">
    {compact ? "Act I prepped" : FULL_LABEL}
  </span>
</span>
