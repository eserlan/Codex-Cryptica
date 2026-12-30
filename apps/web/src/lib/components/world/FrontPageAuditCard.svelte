<script lang="ts">
  import { basePath } from "#lib/utils/base-path.js";
</script>

<div
  data-testid="front-page-audit-card"
  class="rounded-3xl border border-theme-border/70 bg-theme-surface/85 shadow-lg max-md:panel-flat md:p-6 md:backdrop-blur-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 transition-colors hover:border-theme-primary/40"
>
  <div class="flex items-start sm:items-center gap-4">
    <div
      class="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-theme-bg text-theme-text border border-theme-border shadow-sm"
    >
      <span aria-hidden="true" class="icon-[lucide--stethoscope] h-5 w-5"
      ></span>
    </div>
    <div class="space-y-1">
      <div class="flex items-center gap-2">
        <span
          class="text-xs font-bold uppercase tracking-[0.2em] text-theme-text"
        >
          World Health
        </span>
      </div>
      <h3 class="text-base font-bold text-theme-text font-header">
        Vault Audit Workbench
      </h3>
      <p class="text-xs text-theme-text/85 max-w-xl leading-relaxed">
        Review and clean up incomplete entities, missing portraits, sparse
        summaries, and unconnected lore across your campaign.
      </p>
    </div>
  </div>
  <a
    href="{basePath()}/table?mode=audit"
    class="touch-target inline-flex shrink-0 items-center justify-center gap-2 rounded-full border border-theme-text/75 bg-theme-bg px-5 py-2.5 text-xs font-bold uppercase tracking-[0.15em] text-theme-text transition-all hover:bg-theme-primary hover:text-theme-on-primary"
  >
    <span>Open Audit</span>
    <span aria-hidden="true" class="icon-[lucide--arrow-right] h-4 w-4"></span>
  </a>
</div>
