/**
 * Authoritative Canvas -> AdventureScenarioDocument Situation & Outcomes Projection (Phase 2).
 */

import { sameName } from "../adventure-name";
import type { AdventureNode, AdventureNodeData } from "./adventure-graph-types";
import type { AdventureScenarioNode } from "./adventure-scenario-graph";
import type { AdventureScenarioDocument } from "./adventure-scenario-types";
import { GM_NOTE_LABEL } from "./adventure-local-renderer";

export const HORIZON_PLACEHOLDER_DESC =
  /^Act\s+\d+\s+Horizon\s+(?:site|threat|lead|sketch)\s+awaiting\s+(?:play\s+)?expansion\.?$/i;

export function readOwnCanvasField<K extends keyof AdventureNodeData>(
  data: AdventureNodeData | undefined,
  key: K,
  existing: AdventureNodeData[K],
): AdventureNodeData[K] {
  if (!data || !Object.hasOwn(data, key)) return existing;
  return data[key];
}

export function readEditableDescription(
  data: AdventureNodeData | undefined,
  existing: string,
): string {
  if (!data || !Object.hasOwn(data, "description")) return existing;
  const value = data.description;
  if (value === undefined) return "";
  if (HORIZON_PLACEHOLDER_DESC.test(value.trim())) return existing;
  return value;
}

export function normalizeGraphComparable(value: string | undefined): string {
  return (value ?? "")
    .replace(/—/g, " - ")
    .replace(/\s+-\s+/g, " - ")
    .trim();
}

function buildRenderedColdBlocks(cold: string, sit: string): string[] {
  const blocks: string[] = [];
  if (cold && sit && !cold.toLowerCase().includes(sit.toLowerCase())) {
    blocks.push(
      normalizeGraphComparable(
        `**Cold Open:** ${cold}\n\n${GM_NOTE_LABEL} ${sit}`,
      ),
    );
  }
  if (cold) blocks.push(normalizeGraphComparable(`**Cold Open:** ${cold}`));
  else blocks.push(normalizeGraphComparable(sit));
  return blocks;
}

function syncSituationSummary(
  doc: AdventureScenarioDocument,
  sitData: AdventureNodeData,
): void {
  if (!Object.hasOwn(sitData, "summary") || sitData.summary === undefined) {
    return;
  }
  const coldBlocks = buildRenderedColdBlocks(
    doc.lockedTruth.coldOpen.trim(),
    doc.lockedTruth.initialSituation.trim(),
  );
  if (coldBlocks.includes(normalizeGraphComparable(sitData.summary))) return;
  doc.summary = sitData.summary;
  if (!Object.hasOwn(sitData, "coldOpen")) {
    doc.lockedTruth.initialSituation = sitData.summary;
  }
}

function syncSituationObjective(
  doc: AdventureScenarioDocument,
  sitData: AdventureNodeData,
): void {
  if (!Object.hasOwn(sitData, "description")) return;
  const rawDesc = sitData.description ?? "";
  if (rawDesc === "") {
    doc.lockedTruth.primaryObjective = "";
    return;
  }
  const strippedObj = rawDesc.replace(/^Objective:\s*/i, "").trim();
  if (
    normalizeGraphComparable(strippedObj) !==
    normalizeGraphComparable(doc.lockedTruth.primaryObjective)
  ) {
    doc.lockedTruth.primaryObjective = strippedObj;
  }
}

export function syncSituationFromCanvas(
  doc: AdventureScenarioDocument,
  sitGraphNode: AdventureScenarioNode | undefined,
  canvasByScenarioId: ReadonlyMap<string, AdventureNode>,
): void {
  if (!sitGraphNode) return;
  const sitData = canvasByScenarioId.get(sitGraphNode.id)?.data;
  if (!sitData) return;

  doc.title = sitData.title?.trim() || sitGraphNode.title || doc.title;
  syncSituationSummary(doc, sitData);
  syncSituationObjective(doc, sitData);
  doc.lockedTruth.coldOpen =
    readOwnCanvasField(sitData, "coldOpen", doc.lockedTruth.coldOpen) ?? "";
  doc.lockedTruth.hiddenTruth =
    readOwnCanvasField(sitData, "hiddenTruth", doc.lockedTruth.hiddenTruth) ??
    "";
  const nextVillainMotive = readOwnCanvasField(
    sitData,
    "villainMotive",
    doc.lockedTruth.villainMotive,
  );
  if (nextVillainMotive?.trim()) {
    doc.lockedTruth.villainMotive = nextVillainMotive.trim();
  } else {
    delete doc.lockedTruth.villainMotive;
  }
  doc.lockedTruth.midpointTurn =
    readOwnCanvasField(sitData, "midpointTurn", doc.lockedTruth.midpointTurn) ??
    "";
}

export function projectOutcomes(
  outcomeNodes: readonly AdventureScenarioNode[],
  canvasByScenarioId: ReadonlyMap<string, AdventureNode>,
): string[] {
  return outcomeNodes
    .map((gn) => {
      const data = canvasByScenarioId.get(gn.id)?.data;
      const title = gn.title.trim();
      const desc = data?.description?.trim() ?? "";
      if (!desc || sameName(title, desc)) return title || desc;
      if (/^Outcome\s+#?\d+$/i.test(title)) return desc;
      return `**${title}**: ${desc}`;
    })
    .filter(Boolean);
}
