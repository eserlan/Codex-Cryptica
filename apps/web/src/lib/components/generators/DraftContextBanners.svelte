<script lang="ts">
  import type { ContextProvenanceEntry } from "generator-engine/campaign-generator-types";

  let {
    showPrimaryLanguage,
    primaryLanguageTitle,
    visibleProvenance,
  }: {
    showPrimaryLanguage: boolean;
    primaryLanguageTitle?: string;
    visibleProvenance: readonly ContextProvenanceEntry[];
  } = $props();
</script>

{#if showPrimaryLanguage}
  <div
    class="flex items-center gap-2 rounded border border-chrome-border bg-chrome-bg/30 px-3 py-2 text-xs text-chrome-text"
    data-testid="primary-language-context"
  >
    <span
      aria-hidden="true"
      class="icon-[lucide--languages] h-4 w-4 text-chrome-accent"
    ></span>
    <span class="text-chrome-muted">Naming language:</span>
    <strong>{primaryLanguageTitle}</strong>
  </div>
{/if}

{#if visibleProvenance.length}
  <div
    class="flex items-center gap-2 rounded border border-chrome-border bg-chrome-bg/30 px-3 py-2 text-xs text-chrome-text"
    data-testid="in-vault-provenance"
  >
    <span
      aria-hidden="true"
      class="icon-[lucide--zap] h-4 w-4 shrink-0 text-chrome-accent"
    ></span>
    <span class="text-chrome-muted">Used context:</span>
    <div class="flex flex-wrap items-center gap-x-1 gap-y-0.5 font-medium">
      {#each visibleProvenance as item, i (item.id)}
        <span class="text-chrome-text">{item.title}</span>
        {#if i < visibleProvenance.length - 1}
          <span class="mr-0.5 font-normal text-chrome-muted">,</span>
        {/if}
      {/each}
    </div>
  </div>
{/if}
