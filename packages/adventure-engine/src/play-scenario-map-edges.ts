import type {
  PlayScenarioMapEdge,
  PlayScenarioMapSession,
  ParsedClockSpec,
  ParsedScenarioExtension,
  RawEdgeCandidate,
  LocationLookups,
} from "./play-scenario-map-types";
import { positiveFinite } from "./play-scenario-map-extension";
import {
  normalizeMatchText,
  resolveNameToId,
} from "./play-scenario-map-locations";
import { isRecordFieldGmOnly, type AdventureJsonV1 } from "./adventure-json";
import { projectPlayerPackageProgress } from "./package-progress-view";
import { singularUnit, travelCostLabel } from "@codex/runtime";

function formatCostBadge(cost: number, unit: string): string {
  return `${cost} ${cost === 1 ? singularUnit(unit) : unit}`;
}

function isClueGateMatch(
  gatedBy: string | undefined,
  normalizedClueTexts: readonly string[],
): string | undefined {
  if (!gatedBy) return undefined;
  const normGate = normalizeMatchText(gatedBy);
  if (normGate.length < 4) return undefined;
  const matched = normalizedClueTexts.some(
    (text) => text === normGate || text.includes(normGate),
  );
  return matched ? gatedBy : undefined;
}

export function collectFoundClueTexts(
  pkg: AdventureJsonV1,
  session: PlayScenarioMapSession | null | undefined,
): string[] {
  const found = projectPlayerPackageProgress(
    pkg,
    session?.packageProgress,
  ).foundClues;
  const clueById = new Map(pkg.clues.map((c) => [c.id, c]));
  const texts: string[] = [];
  for (const entry of found) {
    const raw = clueById.get(entry.id);
    if (raw && !isRecordFieldGmOnly(raw, "leadTargetId")) {
      // `#6439` leadTargetId on found clues confirms lock relevance when matched
      // without ever inventing or leaking an unmatched key/item name.
      void raw.leadTargetId;
    }
    const norm = normalizeMatchText(entry.text);
    if (norm) texts.push(norm);
  }
  return texts;
}

function isClockUntimed(clock: ParsedClockSpec | undefined): boolean {
  if (!clock) return false;
  return (
    clock.mode === "events" ||
    clock.local === true ||
    clock.hasTravelTimes === false
  );
}

function hasAllowedTravelTimes(
  ext: ParsedScenarioExtension,
  candidates: readonly RawEdgeCandidate[],
): boolean {
  if (isClockUntimed(ext.clockSpec)) return false;
  if (ext.routeSummary) return ext.routeSummary.hasTravelTimes === true;
  return candidates.some((e) => e.cost !== undefined && e.unit !== undefined);
}

export function resolveTravelPolicy(
  ext: ParsedScenarioExtension,
  candidates: readonly RawEdgeCandidate[],
): { allowCost: boolean; unit?: string } {
  if (!hasAllowedTravelTimes(ext, candidates)) return { allowCost: false };
  const unit =
    ext.clockSpec?.unit ??
    ext.routeSummary?.unit ??
    candidates.find((e) => e.unit)?.unit;
  return { allowCost: true, unit };
}

function buildEdgeCostMeta(
  edge: RawEdgeCandidate,
  allowCost: boolean,
  defaultUnit: string | undefined,
): Pick<PlayScenarioMapEdge, "cost" | "unit" | "costBadge" | "costLabel"> {
  if (!allowCost) return {};
  const cost = positiveFinite(edge.cost);
  const unit = cost !== undefined ? (edge.unit ?? defaultUnit) : undefined;
  if (cost === undefined || !unit) return {};
  return {
    cost,
    unit,
    costBadge: formatCostBadge(cost, unit),
    costLabel: travelCostLabel(cost, unit),
  };
}

function resolveEdgeGate(
  edge: RawEdgeCandidate,
  revealAllGmSpoilers: boolean,
  normalizedClueTexts: readonly string[],
): string | undefined {
  if (edge.status !== "locked") return undefined;
  return revealAllGmSpoilers
    ? edge.gatedBy
    : isClueGateMatch(edge.gatedBy, normalizedClueTexts);
}

function resolveEdgeOpensAt(
  edge: RawEdgeCandidate,
  revealAllGmSpoilers: boolean,
  visitedLocationIds: ReadonlySet<string>,
  lookups: LocationLookups,
): string | undefined {
  if (edge.status !== "closed-shortcut" || !edge.opensAt) return undefined;
  if (revealAllGmSpoilers) return edge.opensAt;
  const opensAtId = resolveNameToId(edge.opensAt, lookups.visibleNameMap);
  return opensAtId && visitedLocationIds.has(opensAtId)
    ? edge.opensAt
    : undefined;
}

function resolvePastLockCostLabel(
  edge: RawEdgeCandidate,
  revealAllGmSpoilers: boolean,
  allowCost: boolean,
  unit: string | undefined,
): string | undefined {
  if (!revealAllGmSpoilers || !allowCost || !unit) return undefined;
  return edge.pastLockCost !== undefined
    ? travelCostLabel(edge.pastLockCost, unit)
    : undefined;
}

export function buildFinalEdge(params: {
  index: number;
  edge: RawEdgeCandidate;
  allowCost: boolean;
  defaultUnit?: string;
  revealAllGmSpoilers: boolean;
  normalizedClueTexts: readonly string[];
  visitedLocationIds: ReadonlySet<string>;
  lookups: LocationLookups;
}): PlayScenarioMapEdge {
  const {
    index,
    edge,
    allowCost,
    defaultUnit,
    revealAllGmSpoilers,
    normalizedClueTexts,
    visitedLocationIds,
    lookups,
  } = params;
  const costFields = buildEdgeCostMeta(edge, allowCost, defaultUnit);
  const gatedBy = resolveEdgeGate(
    edge,
    revealAllGmSpoilers,
    normalizedClueTexts,
  );
  const opensAt = resolveEdgeOpensAt(
    edge,
    revealAllGmSpoilers,
    visitedLocationIds,
    lookups,
  );
  const pastLockCostLabel = resolvePastLockCostLabel(
    edge,
    revealAllGmSpoilers,
    allowCost,
    costFields.unit ?? edge.unit ?? defaultUnit,
  );

  return {
    id: `edge-${index}`,
    from: edge.from,
    to: edge.to,
    twoWay: edge.twoWay,
    status: edge.status,
    ...costFields,
    ...(opensAt ? { opensAt } : {}),
    ...(gatedBy ? { gatedBy } : {}),
    ...(pastLockCostLabel ? { pastLockCostLabel } : {}),
  };
}
