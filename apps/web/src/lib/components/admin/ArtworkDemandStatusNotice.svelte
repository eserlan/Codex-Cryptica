<script lang="ts">
  import type {
    CurationMatcherExclusion,
    DemandMatcherBreakdown,
  } from "@codex/adventure-artwork-engine/curation";

  let {
    mode,
    truncated = false,
    unmetTruncated,
    matcherVersion,
    matcherExclusion,
    matcherBreakdown,
  }: {
    mode: "proposals" | "priority";
    truncated?: boolean;
    unmetTruncated?: boolean;
    matcherVersion: number;
    matcherExclusion?: CurationMatcherExclusion;
    matcherBreakdown?: DemandMatcherBreakdown | null;
  } = $props();

  const formatVersions = (versions: readonly number[]) =>
    versions.map((v) => `v${v}`).join(", ");

  const truncationMessage = $derived.by(() => {
    if (!truncated) return "";
    if (mode === "proposals") {
      if (unmetTruncated === true) {
        return "Unmet demand rows exceed 5,000; only the 5,000 most observed unmet demand rows are included (exact matches and delivery events are omitted).";
      }
      if (unmetTruncated === false) {
        return "All unmet demand rows are included; exact-match rows were truncated at the 5,000-row cap (delivery events are excluded before the cap).";
      }
      return "Only the 5,000 most observed demand rows are included.";
    }
    if (unmetTruncated === true) {
      return "Unmet demand rows exceed 5,000; only the 5,000 most observed unmet demand rows are ranked (exact matches and delivery events are omitted); the totals below cover every row.";
    }
    if (unmetTruncated === false) {
      return "All unmet demand rows are ranked; exact-match rows were truncated at the 5,000-row cap (delivery events are excluded before the cap); the totals below cover every row.";
    }
    return "Only the 5,000 most observed demand rows are ranked; the totals below cover every row.";
  });

  const proposalsMatcherMessage = $derived.by(() => {
    if (mode !== "proposals" || !matcherExclusion) return "";
    const {
      staleMatcherRows,
      staleMatcherObservations,
      staleMatcherVersions,
      legacyRows,
      legacyObservations,
    } = matcherExclusion;
    if (staleMatcherRows === 0 && legacyRows === 0) return "";
    const parts: string[] = [];
    if (staleMatcherRows > 0) {
      const versions = staleMatcherVersions.length
        ? ` (${formatVersions(staleMatcherVersions)})`
        : "";
      parts.push(
        `${staleMatcherRows} rows (${staleMatcherObservations} observations) from older matcher versions${versions}`,
      );
    }
    if (legacyRows > 0) {
      parts.push(
        `${legacyRows} legacy unclassified rows (${legacyObservations} observations)`,
      );
    }
    return `Excluded from proposals: ${parts.join(" and ")}. Proposals use matcher v${matcherVersion} only; check Unmet demand to re-evaluate older matcher versions against the current catalogue.`;
  });

  const priorityMatcherMessage = $derived.by(() => {
    if (mode !== "priority" || !matcherBreakdown) return "";
    const {
      currentVersion,
      currentRows,
      currentObservations,
      olderRows,
      olderObservations,
      olderVersions,
    } = matcherBreakdown;
    if (olderRows > 0) {
      const versions = olderVersions.length
        ? ` (${formatVersions(olderVersions)})`
        : "";
      return `Re-evaluating ${currentRows + olderRows} attributed rows across matcher versions against the current catalogue: ${currentRows} rows (${currentObservations} observations) on v${currentVersion}, and ${olderRows} rows (${olderObservations} observations) on older versions${versions}. Proposals excludes older matcher versions.`;
    }
    return `Re-evaluating ${currentRows} attributed rows on matcher v${currentVersion} against the current catalogue (older matcher versions are also re-evaluated here when present, whereas Proposals only includes v${currentVersion}).`;
  });
</script>

{#if truncationMessage}
  <p class="text-xs text-theme-text" data-testid="demand-truncation-notice">
    {truncationMessage}
  </p>
{/if}
{#if proposalsMatcherMessage}
  <p class="text-xs text-theme-text" data-testid="proposals-matcher-notice">
    {proposalsMatcherMessage}
  </p>
{/if}
{#if priorityMatcherMessage}
  <p class="text-xs text-theme-text" data-testid="priority-matcher-notice">
    {priorityMatcherMessage}
  </p>
{/if}
