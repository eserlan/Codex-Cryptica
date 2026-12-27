<script lang="ts">
  import type { PendingRoll } from "@codex/adventure-engine";
  import { ESSER_CHECK_THRESHOLDS } from "@codex/stat-sheet-engine";
  import type { EsserCheckBonusPreview } from "#lib/services/adventure/adventure-esser-port.js";

  let {
    pendingRoll,
    bonusPreview = null,
  }: {
    pendingRoll: PendingRoll;
    bonusPreview?: EsserCheckBonusPreview | null;
  } = $props();
  let check = $derived(pendingRoll.esserCheck);
  let result = $derived(pendingRoll.suppliedOutcome);

  function signed(value: number): string {
    return value >= 0 ? `+${value}` : `${value}`;
  }

  let actorSummary = $derived.by(() => {
    if (!check) return "";
    if (bonusPreview?.ok) {
      const showSkill =
        Boolean(check.skill) ||
        (bonusPreview.skillLabel && bonusPreview.skillLabel !== "Untrained");
      const base = showSkill
        ? `${bonusPreview.attributeLabel} + ${bonusPreview.skillLabel}`
        : bonusPreview.attributeLabel;
      return `${base} (${signed(bonusPreview.bonus)})`;
    }
    return check.skill
      ? `${check.attribute} + ${check.skill}`
      : check.attribute;
  });

  let opponentSummary = $derived.by(() => {
    if (!check || check.mode !== "opposed") return "";
    const name = check.opponent?.name ?? "the opponent";
    const bonus = check.opponent?.bonus;
    return typeof bonus === "number" ? `${name} (${signed(bonus)})` : name;
  });

  const thresholdLine = `<${ESSER_CHECK_THRESHOLDS.cost} Failure · ${ESSER_CHECK_THRESHOLDS.cost}+ Cost · ${ESSER_CHECK_THRESHOLDS.full}+ Full · ${ESSER_CHECK_THRESHOLDS.epic}+ Epic`;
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
      {actorSummary}
      {#if check.mode === "opposed"}
        vs {opponentSummary}
      {/if}
    </p>
    {#if check.mode === "standard"}
      <p
        class="mt-1 text-xs text-theme-text"
        data-testid="adventure-esser-thresholds"
      >
        {thresholdLine}
      </p>
    {/if}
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
