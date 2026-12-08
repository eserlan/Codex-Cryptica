<script lang="ts">
  import type { UtilityRow } from "./utility-items";

  let {
    row,
    testIdPrefix = "utility",
    onChoose,
  }: {
    row: UtilityRow;
    testIdPrefix?: string;
    onChoose: (row: UtilityRow) => void;
  } = $props();

  const rowClass =
    "flex w-full min-h-11 items-center gap-3 rounded-md border border-chrome-muted px-3 py-2 text-left text-sm font-bold";
  const activeRowClass = `${rowClass} text-chrome-text transition-colors hover:border-chrome-muted hover:bg-chrome-accent/10 focus-visible:outline-2 focus-visible:outline-chrome-text`;
</script>

{#snippet icon()}
  <span class="{row.icon} h-5 w-5 shrink-0" aria-hidden="true"></span>
{/snippet}

{#if row.kind === "link"}
  <a
    href={row.href}
    target={row.newTab ? "_blank" : undefined}
    rel={row.newTab ? "noopener noreferrer" : undefined}
    class={activeRowClass}
    onclick={() => onChoose(row)}
    data-testid="{testIdPrefix}-{row.id}"
  >
    {@render icon()}
    {row.label}
  </a>
{:else if row.kind === "action"}
  <button
    type="button"
    class={activeRowClass}
    onclick={() => onChoose(row)}
    data-testid="{testIdPrefix}-{row.id}"
  >
    {@render icon()}
    {row.label}
  </button>
{:else}
  <div
    class="{rowClass} border-dashed text-chrome-muted"
    data-testid="{testIdPrefix}-{row.id}"
  >
    {@render icon()}
    <span class="flex flex-col">
      <span>{row.label}</span>
      <span class="text-xs font-normal">{row.reason}</span>
    </span>
  </div>
{/if}
