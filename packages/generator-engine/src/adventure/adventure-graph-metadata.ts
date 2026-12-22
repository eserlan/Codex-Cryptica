/**
 * Adventure Canvas Graph Metadata & Markdown Section Parsing Helpers.
 *
 * Splits only top-level Markdown card blocks so indented GM/Horizon
 * sub-bullets (`  - **Hook:**`, `  - **Stakes:**`, `  - **Gate:**`) never
 * materialize as standalone Canvas nodes.
 */

import { findNamed } from "../adventure-name";
import type {
  AdventureNodeData,
  AdventureNodeType,
} from "./adventure-graph-types";
import type {
  AdventureScenarioGraph,
  AdventureScenarioNode,
} from "./adventure-scenario-graph";
import {
  normalizeAdventurePlayState,
  normalizeOutcomeNote,
} from "./adventure-play-state";

export function cleanGraphText(str: string | undefined): string | undefined {
  if (!str) return undefined;
  const cleaned = str
    .replace(/—/g, " - ")
    .replace(/\s+-\s+/g, " - ")
    .trim();
  return cleaned || undefined;
}

export function matchMarkdownSection(
  text: string,
  headingPattern: RegExp,
): string {
  return text.match(headingPattern)?.[1]?.trim() ?? "";
}

export function stripHorizonTitlePrefix(str: string): string {
  return str.replace(/^\[Horizon\s*(?:-|—)\s*Act\s*\d+\]\s*/i, "").trim();
}

/** Match only column-0 top-level Markdown bullets so indented sub-bullets never spawn nodes. */
export function splitTopLevelBulletLines(sectionText: string): string[] {
  return sectionText
    .split("\n")
    .filter((l) => /^[-*]\s+/.test(l))
    .map((l) => l.replace(/^[-*]\s+/, "").trim())
    .filter(Boolean);
}

function buildHorizonMetadataData(
  data: AdventureNodeData,
  graphNode: AdventureScenarioNode,
): AdventureNodeData {
  return {
    title: data.title,
    type: data.type,
    ...(data.role ? { role: data.role } : {}),
    ...(data.canLaunchDungeon ? { canLaunchDungeon: true } : {}),
    ...(data.entityCategory ? { entityCategory: data.entityCategory } : {}),
    act: graphNode.act,
    tier: graphNode.tier,
    detailState: "horizon",
    ...(graphNode.horizon ? { horizon: graphNode.horizon } : {}),
    ...(graphNode.gatedBy ? { gatedBy: graphNode.gatedBy } : {}),
    ...(graphNode.agenda ? { agenda: graphNode.agenda } : {}),
    ...(graphNode.playState !== undefined
      ? { playState: normalizeAdventurePlayState(graphNode.playState) }
      : {}),
    ...(normalizeOutcomeNote(graphNode.outcomeNote)
      ? { outcomeNote: normalizeOutcomeNote(graphNode.outcomeNote) }
      : {}),
  };
}

export function applyScenarioMetadata(
  data: AdventureNodeData,
  graphNode: AdventureScenarioNode | undefined,
): AdventureNodeData {
  if (!graphNode) return data;
  if (graphNode.detailState === "horizon") {
    return buildHorizonMetadataData(data, graphNode);
  }
  const outcomeNote = normalizeOutcomeNote(graphNode.outcomeNote);
  return {
    ...data,
    act: graphNode.act,
    tier: graphNode.tier,
    detailState: graphNode.detailState,
    ...(graphNode.horizon ? { horizon: graphNode.horizon } : {}),
    ...(graphNode.gatedBy ? { gatedBy: graphNode.gatedBy } : {}),
    ...(graphNode.agenda && !data.agenda ? { agenda: graphNode.agenda } : {}),
    ...(graphNode.playState !== undefined
      ? { playState: normalizeAdventurePlayState(graphNode.playState) }
      : {}),
    ...(outcomeNote ? { outcomeNote } : {}),
  };
}

export function resolveScenarioNode(
  scenarioGraph: AdventureScenarioGraph,
  graphNodeById: ReadonlyMap<string, AdventureScenarioNode>,
  canvasIdByScenarioId: ReadonlyMap<string, string>,
  id: string,
  kind: AdventureNodeType,
  title: string,
): AdventureScenarioNode | undefined {
  const byId = graphNodeById.get(id);
  if (byId && !canvasIdByScenarioId.has(byId.id)) return byId;
  return findNamed(
    scenarioGraph.nodes.filter(
      (n) => !canvasIdByScenarioId.has(n.id) && n.kind === kind,
    ),
    title,
    (n) => n.title,
  );
}

export function resolveStableCanvasId(
  scenarioNode: AdventureScenarioNode | undefined,
  fallbackId: string,
): string {
  if (!scenarioNode) return fallbackId;
  return scenarioNode.id.startsWith("node-")
    ? scenarioNode.id
    : `node-${scenarioNode.id}`;
}
