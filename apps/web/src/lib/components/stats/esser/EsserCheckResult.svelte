<script lang="ts">
  import type { EsserStrikeChange } from "@codex/stat-sheet-engine";
  import type { EsserCheckOutcome } from "#lib/services/esser/esser-check-service.js";

  let {
    result,
    trait = "",
    onApplyStrike,
    testIdPrefix = "esser-check",
  }: {
    result: EsserCheckOutcome;
    /** NPC trait, shown so the GM can rule on any exception. */
    trait?: string;
    /** Absent for read-only viewers: no Apply button. */
    onApplyStrike?: () => EsserStrikeChange | null;
    testIdPrefix?: string;
  } = $props();

  // One Apply per result, so a double-click can't take two Strikes.
  let applied = $state(false);
  let applyNotice = $state("");

  function signed(n: number): string {
    return n >= 0 ? `+${n}` : `${n}`;
  }

  function rollText(value: number, typed: boolean): string {
    return typed ? `${value} (typed)` : `${value}`;
  }

  function apply() {
    if (applied || !onApplyStrike) return;
    const change = onApplyStrike();
    if (!change) {
      // Nothing changed, so leave the button live for a retry.
      applyNotice = "Couldn't apply: this sheet has no Strikes counter.";
      return;
    }
    applied = true;
    applyNotice = change.reason ?? (change.out ? "Out." : "1 Strike taken.");
  }
</script>

<div
  class="flex flex-col gap-1 rounded border border-theme-border px-2 py-1.5"
  role="status"
  data-testid="{testIdPrefix}-result"
>
  <div class="flex flex-wrap items-baseline gap-x-2">
    <span
      class="text-sm font-bold text-theme-text"
      data-testid="{testIdPrefix}-outcome">{result.label}</span
    >
    {#if result.mode === "standard"}
      <span class="text-xs text-theme-text" data-testid="{testIdPrefix}-totals">
        d20 {rollText(result.actorRoll.value, result.actorRoll.typed)}
        {signed(result.bonus)} = {result.total}
      </span>
    {:else}
      <span class="text-xs text-theme-text" data-testid="{testIdPrefix}-totals">
        {result.actorTotal} vs {result.opponentTotal}, margin {signed(
          result.margin,
        )}
      </span>
    {/if}
  </div>
  <p class="text-xs text-theme-text">{result.summary}</p>
  {#if result.mode === "opposed" && result.mayInflictStrike}
    <p class="text-xs text-theme-text" data-testid="{testIdPrefix}-may-inflict">
      May inflict 1 Strike on the opponent, or achieve a strong effect.
    </p>
  {/if}
  {#if result.mode === "opposed" && result.strikeRisk}
    <div class="flex flex-wrap items-center gap-2">
      <span class="text-xs text-theme-text">Risk 1 Strike. The GM decides.</span
      >
      {#if onApplyStrike}
        <button
          type="button"
          class="flex h-8 items-center gap-1 rounded border border-theme-text/70 px-2 text-xs text-theme-text hover:border-theme-primary hover:text-theme-text disabled:cursor-not-allowed disabled:border-dashed"
          onclick={apply}
          disabled={applied}
          data-testid="{testIdPrefix}-apply-strike"
        >
          <span class="icon-[lucide--plus] h-3.5 w-3.5" aria-hidden="true"
          ></span>
          {applied ? "Strike applied" : "Apply 1 Strike"}
        </button>
      {/if}
    </div>
    {#if applyNotice}
      <p
        class="text-micro text-theme-text"
        data-testid="{testIdPrefix}-applied"
      >
        {applyNotice}
      </p>
    {/if}
  {/if}
  {#if trait}
    <p class="text-micro text-theme-text" data-testid="{testIdPrefix}-trait">
      Trait: {trait}
    </p>
  {/if}
</div>
