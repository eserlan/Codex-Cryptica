<script lang="ts">
  let {
    label,
    value,
    onCopy,
  }: {
    label: string;
    value: string;
    onCopy: (value: string, label: string) => void;
  } = $props();
</script>

<div>
  <span class="block text-xs font-semibold text-chrome-text">{label}</span>
  <div class="mt-1 flex items-center gap-2">
    <code
      class="min-w-0 flex-1 break-words rounded border border-chrome-border bg-chrome-bg px-3 py-2 text-xs text-chrome-text"
      >{value}</code
    >
    <button
      type="button"
      class="min-h-11 shrink-0 rounded border border-chrome-muted px-3 text-xs font-semibold text-chrome-text hover:border-chrome-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
      aria-label="Copy {label}"
      onclick={() => onCopy(value, label)}
    >
      Copy
    </button>
  </div>
</div>
