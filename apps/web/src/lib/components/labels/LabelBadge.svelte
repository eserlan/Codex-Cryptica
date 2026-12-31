<script lang="ts">
  import { getLabelFilterAriaLabel } from "./label-filter-action.js";

  let {
    label,
    removable = false,
    onRemove = () => {},
    active = false,
    activeCount = 1,
    onFilter,
  }: {
    label: string;
    removable?: boolean;
    onRemove?: () => void;
    active?: boolean;
    activeCount?: number;
    onFilter?: (label: string, event: MouseEvent) => void;
  } = $props();

  const filterAriaLabel = $derived(
    getLabelFilterAriaLabel(label, active, activeCount),
  );
</script>

<div
  class="group inline-flex max-w-full min-w-0 items-start gap-1 rounded border px-2 py-0.5 text-micro font-bold uppercase tracking-wider font-header transition-colors {active &&
  onFilter
    ? 'border-theme-primary bg-theme-primary text-theme-on-primary'
    : 'border-theme-accent/30 bg-theme-accent/10 text-theme-text'}"
  data-testid="label-badge"
>
  {#if onFilter}
    <button
      type="button"
      data-testid="label-badge-filter"
      aria-label={filterAriaLabel}
      aria-pressed={active}
      title={filterAriaLabel}
      onclick={(e) => {
        e.stopPropagation();
        onFilter(label, e);
      }}
      onmousedown={(e) => e.stopPropagation()}
      class="min-w-0 cursor-pointer break-words rounded-sm text-left uppercase transition-colors focus-visible:outline-none focus-visible:ring-2 {active
        ? 'focus-visible:ring-theme-on-primary focus-visible:ring-offset-1 focus-visible:ring-offset-theme-primary hover:opacity-90' /* ui-check-ignore: rendered inside bg-theme-primary wrapper, not page bg */
        : 'focus-visible:ring-theme-primary hover:underline'}"
    >
      {label}
    </button>
  {:else}
    <span class="min-w-0 break-words">{label}</span>
  {/if}
  {#if removable}
    <button
      type="button"
      onclick={(e) => {
        e.stopPropagation();
        onRemove();
      }}
      onmousedown={(e) => e.stopPropagation()}
      class="-mr-1 flex shrink-0 items-center justify-center p-0.5 transition-colors hover:opacity-80"
      aria-label="Remove label {label}"
    >
      <span aria-hidden="true" class="icon-[heroicons--x-mark] w-3 h-3"></span>
    </button>
  {/if}
</div>
