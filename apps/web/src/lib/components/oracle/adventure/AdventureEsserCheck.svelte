<script lang="ts">
  import type { PendingRoll } from "@codex/adventure-engine";

  let { pendingRoll }: { pendingRoll: PendingRoll } = $props();
  let check = $derived(pendingRoll.esserCheck);
  let result = $derived(pendingRoll.suppliedOutcome);
</script>

{#if check}
  <div
    class="rounded-md border border-theme-border/60 bg-theme-surface/50 px-3 py-2 text-sm text-theme-text"
    data-testid="adventure-esser-check"
  >
    <div class="flex items-center gap-1.5 text-xs font-semibold">
      <span aria-hidden="true" class="icon-[lucide--dices] h-3.5 w-3.5"></span>
      <span>
        {check.mode === "opposed" ? "Opposed check" : "Check"}: {check.label}
      </span>
    </div>
    <p class="mt-1 text-theme-text">
      {check.attribute}{check.skill ? ` + ${check.skill}` : ""}
      {#if check.mode === "opposed"}
        vs {check.opponent?.name ?? "the opponent"}
      {/if}
    </p>
  </div>
{/if}
{#if result?.esser}
  <p
    class="text-sm font-semibold text-theme-text"
    data-testid="adventure-esser-result"
  >
    {result.label}
  </p>
{/if}
