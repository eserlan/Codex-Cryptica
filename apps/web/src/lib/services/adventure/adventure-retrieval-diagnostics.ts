import type {
  ResolvedSourceExcerpt,
  RetrievalDiagnostics,
} from "@codex/adventure-engine";
import {
  sourceSizeMetadata,
  type AdventureSearchHydrationOutcome,
  type AdventureSourceRecord,
} from "./adventure-context-records";

type Candidate = RetrievalDiagnostics["candidates"][number];

/** One collector per grounding preparation; never stores query or excerpt text. */
export class AdventureRetrievalDiagnostics {
  private candidates: Candidate[] = [];
  private candidateCount = 0;
  private queryChars?: number;
  private scenarioQueryChars?: number;
  private search: RetrievalDiagnostics["search"] = "not-run";

  constructor(private readonly purpose: RetrievalDiagnostics["purpose"]) {}

  record(
    origin: Candidate["origin"],
    ids: string[],
    selected: string[],
    anchored: string[] = [],
  ): void {
    const accepted = new Set(selected);
    const required = new Set(anchored);
    if (origin === "search") this.search = ids.length ? "returned" : "empty";
    this.candidateCount += ids.length;
    const candidates = ids
      .slice(0, Math.max(0, 96 - this.candidates.length))
      .flatMap((recordId, index) => {
        if (!validId(recordId)) return [];
        return [candidateFor(recordId, index, origin, accepted, required)];
      });
    this.candidates.push(...candidates);
  }

  query(queryChars: number, scenarioQueryChars: number): void {
    this.queryChars = queryChars;
    this.scenarioQueryChars = scenarioQueryChars;
  }

  failed(): void {
    this.search = "failed";
  }

  annotate(
    origin: Candidate["origin"],
    recordId: string,
    metadata: Pick<
      Candidate,
      "linkedBy" | "applicability" | "rawContentChars" | "rawLoreChars"
    >,
  ): void {
    const candidate = this.candidates.find(
      (c) => c.origin === origin && c.recordId === recordId,
    );
    if (candidate) Object.assign(candidate, metadata);
  }

  unavailable(origin: Candidate["origin"], recordId: string): void {
    const candidate = this.candidates.find(
      (c) => c.origin === origin && c.recordId === recordId,
    );
    if (candidate) candidate.disposition = "unavailable";
  }

  filtered(origin: Candidate["origin"], recordId: string): void {
    const candidate = this.candidates.find(
      (c) => c.origin === origin && c.recordId === recordId,
    );
    if (candidate) candidate.disposition = "filtered";
  }

  snapshot(
    anchors: ResolvedSourceExcerpt[],
    relevant: ResolvedSourceExcerpt[],
    failure?: RetrievalDiagnostics["failure"],
  ): RetrievalDiagnostics {
    const anchorIds = anchors.map((source) => source.recordId);
    this.record("required", anchorIds, anchorIds);
    const unique = anchorPreferredSourceMap(anchors, relevant);
    const selected = [...unique.keys()].filter(validId).slice(0, 24);
    const selectedSources = selected.map((recordId) => {
      const source = unique.get(recordId)!;
      return {
        recordId,
        contentChars: source.content.length,
        loreChars: source.lore?.length ?? 0,
        ...(source.content.startsWith(
          "[GM-only source: existence and identity are not player knowledge]",
        )
          ? { gmOnly: true as const }
          : {}),
      };
    });
    return {
      purpose: this.purpose,
      ...(failure ? { failure } : {}),
      search: this.search,
      candidates: this.candidates,
      candidateCount: this.candidateCount,
      selected,
      selectedSources,
      queryChars: this.queryChars,
      scenarioQueryChars: this.scenarioQueryChars,
    };
  }
}

function validId(id: string): boolean {
  return id.length > 0 && id.length <= 160;
}

function candidateFor(
  recordId: string,
  index: number,
  origin: Candidate["origin"],
  accepted: Set<string>,
  required: Set<string>,
): Candidate {
  const disposition = required.has(recordId)
    ? "already-anchored"
    : accepted.has(recordId)
      ? "selected"
      : "limit";
  return {
    recordId,
    origin,
    disposition,
    ...(origin === "search" ? { rank: index + 1 } : {}),
  };
}

/** Shared with grounding so diagnostics use exactly the selected canonical excerpt for duplicate IDs. */
export function anchorPreferredSourceMap(
  anchors: ResolvedSourceExcerpt[],
  relevant: ResolvedSourceExcerpt[],
): Map<string, ResolvedSourceExcerpt> {
  const unique = new Map(
    [...anchors, ...relevant].map((source) => [source.recordId, source]),
  );
  for (const anchor of anchors) unique.set(anchor.recordId, anchor);
  return unique;
}

/** Record ranked search candidates separately from successful body hydration. */
export function recordSearch(
  trace: AdventureRetrievalDiagnostics | undefined,
  rankedIds: string[] | undefined,
  hydration: AdventureSearchHydrationOutcome[] | undefined,
  records: AdventureSourceRecord[],
  selected: string[],
  anchored: string[],
): void {
  if (!trace) return;
  const candidates = rankedIds ?? records.map((record) => record.id);
  trace.record("search", candidates, selected, anchored);
  for (const record of records) {
    trace.annotate("search", record.id, sourceSizeMetadata(record));
  }
  recordHydrationOutcomes(trace, candidates, records, hydration);
}

function recordHydrationOutcomes(
  trace: AdventureRetrievalDiagnostics,
  candidates: string[],
  records: AdventureSourceRecord[],
  hydration: AdventureSearchHydrationOutcome[] | undefined,
): void {
  const hydratedIds = new Set(records.map((record) => record.id));
  const outcomes = new Map(hydration?.map(({ id, status }) => [id, status]));
  for (const id of candidates) {
    const status = outcomes.get(id);
    if (status === "filtered") trace.filtered("search", id);
    else if (status === "unavailable" || !hydratedIds.has(id))
      trace.unavailable("search", id);
  }
}
