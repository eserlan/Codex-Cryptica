<script lang="ts">
  import {
    getMagicDimension,
    type MagicDiagnosticHint,
  } from "generator-engine/magic-evaluator";

  let { hints }: { hints: MagicDiagnosticHint[] } = $props();

  const viewHints = $derived(
    hints.map((hint) => ({
      ...hint,
      borderClass:
        hint.severity === "attention"
          ? "border-theme-warning"
          : "border-theme-border",
      iconClass:
        hint.severity === "attention"
          ? "icon-[lucide--alert-circle]"
          : "icon-[lucide--info]",
      dimensions: hint.dimensionIds.map((id) => ({
        id,
        title: getMagicDimension(id).title,
      })),
    })),
  );
</script>

<div class="space-y-2.5">
  <h3 class="font-header text-base font-bold text-theme-text">
    Intent alignment checks
  </h3>
  {#if viewHints.length === 0}
    <p
      class="rounded-xl border border-theme-border bg-theme-bg p-3 text-sm text-theme-text"
    >
      No intent conflicts spotted across your current entries.
    </p>
  {:else}
    <ul class="space-y-2.5">
      {#each viewHints as hint (hint.id)}
        <li
          class="rounded-xl border p-3 text-sm text-theme-text space-y-1.5 bg-theme-bg {hint.borderClass}"
        >
          <p class="font-semibold flex items-start gap-2">
            <span
              class="{hint.iconClass} h-4 w-4 shrink-0 mt-0.5 text-theme-text"
              aria-hidden="true"
            ></span>
            <span>{hint.title}</span>
          </p>
          <p class="text-xs leading-relaxed text-theme-text">{hint.detail}</p>
          {#if hint.dimensions.length > 0}
            <div class="flex flex-wrap gap-1.5 pt-0.5">
              {#each hint.dimensions as dim (dim.id)}
                <a
                  href="#dimension-{dim.id}"
                  class="rounded border border-theme-border-interactive px-2 py-0.5 text-xs font-medium text-theme-text hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
                >
                  {dim.title}
                </a>
              {/each}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>
