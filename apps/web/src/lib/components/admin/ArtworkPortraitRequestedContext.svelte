<script lang="ts">
  /**
   * Displays structured requested identity context vs unspecified creative-choice
   * dimensions with high-contrast semantic tokens.
   */
  import type { ProposalIdentityContext } from "@codex/adventure-artwork-engine/curation";
  import { formatIdentityContextLines } from "#lib/services/admin/artwork-identity-curation.js";

  let {
    identityContext,
    fallbackLine,
    testid = "portrait-requested-context",
    className = "mt-2 rounded border border-theme-border bg-theme-bg p-1.5",
  }: {
    identityContext?: ProposalIdentityContext;
    fallbackLine?: string;
    testid?: string;
    className?: string;
  } = $props();

  const lines = $derived(
    identityContext
      ? formatIdentityContextLines(identityContext)
      : fallbackLine
        ? [fallbackLine]
        : [],
  );
</script>

{#if lines.length > 0}
  <div class={className} data-testid={testid}>
    <p class="font-medium text-theme-text">Requested context</p>
    {#each lines as line (line)}
      <p class="mt-0.5 text-theme-text">{line}</p>
    {/each}
  </div>
{/if}
