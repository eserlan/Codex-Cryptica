import type { ArtworkDemandPriorityReport } from "../packages/adventure-artwork-engine/src/demand-priority-rows";
import type { DemandOpportunity } from "../packages/adventure-artwork-engine/src/demand-priority";

const pct = (value: number | null) =>
  value === null ? "n/a" : `${(value * 100).toFixed(1)}%`;
const subject = (o: DemandOpportunity) =>
  `${o.type} · ${o.requestedGenre} · ${o.cues.join(", ") || "none"}`;

function table(rows: readonly DemandOpportunity[]): string[] {
  if (!rows.length) return ["_None._"];
  return [
    "| # | Subject | Matched genre | Generated | Encountered | Missing / fallback / partial | Score |",
    "| - | ------- | ------------- | --------- | ----------- | ---------------------------- | ----- |",
    ...rows.map(
      (o, i) =>
        `| ${i + 1} | ${subject(o)} | ${o.matchedGenres.join(", ") || "none"} | ${o.observations.generated} | ${o.observations.encountered} | ${o.byQuality.missing} / ${o.byQuality.fallback} / ${o.byQuality.partial} | ${o.score} |`,
    ),
  ];
}

/** Human review of the unmet-demand queue. Counts are observations, not people. */
export function artworkPriorityMarkdown(r: ArtworkDemandPriorityReport) {
  const d = r.diagnostics.observations;
  return [
    "# Unmet artwork demand",
    "",
    `Catalogue ${r.catalogueVersion.slice(0, 12)} · weights generated ${r.weights.generated}×, encountered ${r.weights.encountered}× · deficiency missing ${r.deficiency.missing}, fallback ${r.deficiency.fallback}, partial ${r.deficiency.partial}, exact 0.`,
    "",
    `Observations: ${r.totals.observations.generated} generated, ${r.totals.observations.encountered} encountered, ${r.totals.unmetObservations} unmet. Score ${r.totals.score.total} (generator share ${pct(r.influence.generatedShare)}, largest opportunity ${pct(r.influence.largestOpportunityShare)}).`,
    "",
    `Outside the score: ${d["historical-unknown"]} historical/unknown, ${d.delivery} delivery, ${d["private-or-override"]} private or override, ${d["vocabulary-or-detection"]} vocabulary or detection, ${d["unsupported-genre"]} unsupported genre, ${d["non-evaluable"]} non-evaluable, ${d.invalid} invalid; ${r.diagnostics.rejectedRows} rows rejected. No public art yet: ${r.genresWithoutArt.join(", ") || "none"}. Themes without a reviewed genre never report, which is not zero demand.`,
    "",
    "## Weighted top opportunities",
    "",
    ...table(r.top),
    "",
    "## Raw unmet observations",
    "",
    ...table(r.rawTop),
    "",
    "## Sensitivity",
    "",
    ...r.sensitivity.map(
      (s) =>
        `- ${s.label}: entered ${s.entered.join(", ") || "none"}; left ${s.left.join(", ") || "none"}.`,
    ),
    "",
    `Weights are hypotheses: ${r.rationale.generated} ${r.rationale.encountered} ${r.rationale.deferred}`,
  ].join("\n");
}
