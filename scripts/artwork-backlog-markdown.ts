import type { ArtworkBacklogReport } from "../packages/adventure-artwork-engine/src/curation-backlog";
import type { ArtProposal } from "../packages/adventure-artwork-engine/src/curation-proposals";

function percent(value: number | null): string {
  return value === null ? "n/a" : `${(value * 100).toFixed(1)}%`;
}
function cueList(cues: readonly string[]): string {
  return cues.length ? cues.join(", ") : "none";
}

function proposalBrief(item: ArtProposal): string[] {
  const rows = [
    `### ${item.archetype} · ${item.genre} · ${item.action}`,
    `- Key: \`${item.key}\``,
    `- Review: ${item.review}; ${item.coverableObservations} / ${item.unmetObservations} unmet observations potentially covered; ${item.remainingObservations} remain; ${item.distinctSignatures} distinct signatures.`,
    `- Required primary: ${cueList(item.requiredPrimary)}; required demographic: ${cueList(item.requiredDemographic)}; common optional context: ${cueList(item.optionalCues)}.`,
    `- Last seen: ${item.lastSeenAt ?? "unknown"}.`,
    `- Existing reviewed assets for this archetype/genre: ${cueList(item.existingArchetypeAssetIds)}.`,
  ];
  if (item.variantSearchLimited)
    rows.push(
      "- Variant search limited to the 32 highest-count observed variants.",
    );
  if (item.brief)
    rows.push(
      `- Rationale: ${item.brief.rationale}`,
      `- Proposed prompt: ${item.brief.prompt}`,
    );
  else
    rows.push(
      "- Deferred: estimated coverage below the minimum observations threshold.",
    );
  return rows;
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
