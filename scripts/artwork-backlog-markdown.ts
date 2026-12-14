import type { ArtworkBacklogReport } from "../packages/adventure-artwork-engine/src/curation-backlog";
import { buildIdentityContextSummary } from "../packages/adventure-artwork-engine/src/curation-identity";
import { FACET_LABELS } from "../packages/adventure-artwork-engine/src/curation-identity-demand";
import type { ArtProposal } from "../packages/adventure-artwork-engine/src/curation-proposals";

function percent(value: number | null): string {
  return value === null ? "n/a" : `${(value * 100).toFixed(1)}%`;
}
function cueList(cues: readonly string[]): string {
  return cues.length ? cues.join(", ") : "none";
}

function formatProposalMetricLine(item: ArtProposal): string {
  if (item.countUnit === "facet-observations" && item.identityDemand) {
    return `- Review: ${item.review}; ${item.coverableObservations} facet-observations (${item.identityDemand.distinctDaysAtLeast}+ days, origin: ${item.identityDemand.origin}).`;
  }
  return `- Review: ${item.review}; ${item.coverableObservations} / ${item.unmetObservations} unmet observations potentially covered; ${item.remainingObservations} remain; ${item.distinctSignatures} distinct signatures.`;
}

function formatIdentityContextBullet(
  context: NonNullable<ArtProposal["identityContext"]>,
): string {
  const requested = buildIdentityContextSummary(context);
  const suffix = requested ? `, cues: ${requested}` : "";
  return `- Identity context: mode=${context.variantMode}, origin=${context.signalOrigin}${suffix}, non-deterministic portrayal.`;
}

function optionalIdentityLines(item: ArtProposal): string[] {
  return [
    item.existingIdentityAssetIds
      ? `- Existing reviewed identity assets: ${cueList(item.existingIdentityAssetIds)}.`
      : null,
    item.identityContext
      ? formatIdentityContextBullet(item.identityContext)
      : null,
    item.variantSearchLimited
      ? "- Variant search limited to the 32 highest-count observed variants."
      : null,
  ].filter((line): line is string => line !== null);
}

function proposalBrief(item: ArtProposal): string[] {
  const rows = [
    `### ${item.archetype} · ${item.genre} · ${item.action}`,
    `- Key: \`${item.key}\``,
    formatProposalMetricLine(item),
    `- Required primary: ${cueList(item.requiredPrimary)}; required demographic: ${cueList(item.requiredDemographic)}; common optional context: ${cueList(item.optionalCues)}.`,
    `- Last seen: ${item.lastSeenAt ?? "unknown"}.`,
    `- Existing reviewed assets for this archetype/genre: ${cueList(item.existingArchetypeAssetIds)}.`,
    ...optionalIdentityLines(item),
  ];
  if (item.brief) {
    rows.push(
      `- Rationale: ${item.brief.rationale}`,
      `- Proposed prompt: ${item.brief.prompt}`,
    );
  } else {
    rows.push(
      "- Deferred: estimated coverage below the minimum observations threshold.",
    );
  }
  return rows;
}

function identityGapsMarkdownTable(
  gaps: NonNullable<ArtworkBacklogReport["identityGaps"]>,
): string[] {
  if (!gaps.length) return [];
  return [
    "",
    "| Genre | Role | Facet | Approved cue | Facet-obs | Days | Disposition |",
    "|---|---|---|---|---:|---:|---|",
    ...gaps.map(
      (g) =>
        `| ${g.requestedGenre} | ${g.roleCue} | ${FACET_LABELS[g.facet]} | ${g.value} | ${g.observations} | ${g.distinctDaysAtLeast}+ | ${g.disposition} |`,
    ),
  ];
}

function formatExcludedIdentityLine(
  s: NonNullable<ArtworkBacklogReport["identitySummary"]>,
): string[] {
  if (s.unknownVocabularyRows <= 0 && s.rejectedRows <= 0) return [];
  return [
    `- Excluded unrecognised or invalid identity rows: ${s.unknownVocabularyRows} unrecognised vocabulary rows (${s.unknownVocabularyObservations} facet-observations), ${s.rejectedRows} rejected rows.`,
  ];
}

function identitySummaryLines(report: ArtworkBacklogReport): string[] {
  const s = report.identitySummary;
  if (!s) return [];
  if (s.rejected) {
    return [
      "",
      "## Identity demand summary",
      "",
      "- Identity demand export failed validation and was ignored safely.",
    ];
  }
  const c = s.coverage;
  return [
    "",
    "## Identity demand summary (public-generator only)",
    "",
    `- Coverage (${s.coverageCountUnit}): ${c.explicit} explicit, ${c.unspecified} unspecified, ${c.ambiguous} ambiguous, ${c.contradictory} contradictory, ${c.historicalUnknown} historical-unknown.`,
    `- Thresholds: >= ${s.thresholds.minObservations} observations across >= ${s.thresholds.minDays} UTC days (${s.retentionDays}-day retention). Counts use non-additive facet-observations (never summed into v4 totals).`,
    `- Suppressed rare cells: ${s.suppressed.cells} cells (${s.suppressed.observations} facet-observations, hidden for privacy).`,
    ...formatExcludedIdentityLine(s),
    ...identityGapsMarkdownTable(report.identityGaps ?? []),
  ];
}

function summaryLines(report: ArtworkBacklogReport): string[] {
  const summary = report.summary;
  return [
    "# Artwork curation backlog",
    "",
    `Catalogue: \`${report.catalogueVersion}\` · matcher ${report.matcherVersion}`,
    "",
    `Accepted signatures: ${summary.acceptedSignatures}; rejected records/conflicting signatures: ${summary.rejectedRows}.`,
    `Current-matcher, catalogue-evaluable sample: ${summary.eligibleObservations} observations; unmet required facets: ${summary.unmetObservations} (${percent(summary.unmetShare)}).`,
    "This is a supplied-export sample, not all player demand or unique users. Historical, delivery, private, vocabulary, detection and inconsistent-selection evidence are tracked separately; a zero denominator means no evidence. No image delivery or visual quality is inferred.",
    "",
    "## Sample dispositions",
    "",
    ...Object.entries(summary.dispositions).map(
      ([key, value]) => `- ${key}: ${value} observations`,
    ),
    "",
    "## By type and genre",
    "",
    "| Type | Genre | Signatures | Evaluable observations | Unmet | Share |",
    "|---|---|---:|---:|---:|---:|",
    ...report.byTypeGenre.map(
      (row) =>
        `| ${row.type} | ${row.genre} | ${row.signatures} | ${row.eligibleObservations} | ${row.unmetObservations} | ${percent(row.unmetShare)} |`,
    ),
    ...identitySummaryLines(report),
  ];
}

export function artworkBacklogMarkdown(report: ArtworkBacklogReport): string {
  return [
    ...summaryLines(report),
    "",
    `## Proposed assets (${report.proposals.length}/${report.totalProposals}, minimum ${report.minObservations} observations)`,
    "",
    "One brief per archetype and genre; coverage is a metadata estimate, not approval. Review decisions are local and no images are generated.",
    ...(report.proposals.length
      ? report.proposals.flatMap((item) => ["", ...proposalBrief(item)])
      : ["", "No eligible proposals in this sample."]),
    "",
    "## Review and resolved evidence",
    "",
    "| Action | Type | Genre | Archetype | Observations | Signatures | Last seen |",
    "|---|---|---|---|---:|---:|---|",
    ...report.reviews.map(
      (item) =>
        `| ${item.action} | ${item.type} | ${item.genre} | ${item.archetype} | ${item.observations} | ${item.distinctSignatures} | ${item.lastSeenAt ?? "unknown"} |`,
    ),
    "",
    "Use JSON output to inspect each supporting signature, historical outcome and current public candidate. Unreviewed labels are not present and cannot be reconstructed.",
    "",
  ].join("\n");
}
