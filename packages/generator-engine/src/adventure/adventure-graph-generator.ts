/**
 * Adventure Canvas Topology Generator (Phase 1 Semantic Graph-Driven).
 *
 * Converts a generated adventure output into an auto-layout
 * `AdventureCanvasDocument` using `output.adventureGraph` when present and
 * `buildScenarioGraphFromMarkdown` semantic inference when absent — eliminating
 * blind modulo wiring.
 */

import { type Clock, systemClock } from "@codex/runtime";
import { AdventureFlowLayout } from "./adventure-flow-layout";
import type { PublicGeneratorOutput } from "../public-generator-types";
import { sameName } from "../adventure-name";
import {
  buildScenarioGraphFromMarkdown,
  type AdventureScenarioEdge,
  type AdventureScenarioGraph,
  type AdventureScenarioNode,
} from "./adventure-scenario-graph";
import type {
  AdventureCanvasDocument,
  AdventureEdge,
  AdventureNode,
  AdventureNodeData,
  AdventureNodeType,
} from "./adventure-graph-types";

function cleanText(str: string | undefined): string | undefined {
  if (!str) return undefined;
  const cleaned = str
    .replace(/—/g, " - ")
    .replace(/\s+-\s+/g, " - ")
    .trim();
  return cleaned || undefined;
}

function stripHorizonTitlePrefix(str: string): string {
  return str.replace(/^\[Horizon\s*(?:-|—)\s*Act\s*\d+\]\s*/i, "").trim();
}

function extractTitleAndDesc(
  rawText: string,
  fallbackCategory: string,
  index: number,
): { title: string; description: string } {
  const clean = cleanText(rawText) || "";
  const match =
    clean.match(/^-(?:\s*)\*\*(.*?)\*\*(?::|-|—)?\s*([\s\S]*)$/) ||
    clean.match(/^\*\*(.*?)\*\*(?::|-|—)?\s*([\s\S]*)$/);
  if (match && match[1].trim()) {
    const title =
      stripHorizonTitlePrefix(cleanText(match[1].trim()) || "") ||
      `${fallbackCategory} #${index + 1}`;
    return { title, description: cleanText(match[2].trim()) || title };
  }

  const firstSentenceMatch = clean.match(/^([^.:—–\n]+)[.:—–]?\s*([\s\S]*)$/);
  if (
    firstSentenceMatch &&
    firstSentenceMatch[1].trim().length > 3 &&
    firstSentenceMatch[1].trim().length < 50
  ) {
    const title =
      stripHorizonTitlePrefix(cleanText(firstSentenceMatch[1].trim()) || "") ||
      `${fallbackCategory} #${index + 1}`;
    return {
      title,
      description: cleanText(firstSentenceMatch[2].trim()) || title,
    };
  }

  const titleStr = stripHorizonTitlePrefix(clean)
    .split(/\s+/)
    .slice(0, 4)
    .join(" ")
    .replace(/[^a-zA-Z0-9\s]$/, "");
  return {
    title: titleStr || `${fallbackCategory} #${index + 1}`,
    description: clean,
  };
}

function matchSection(text: string, headingPattern: RegExp): string {
  return text.match(headingPattern)?.[1]?.trim() ?? "";
}

function matchSubField(
  block: string,
  labelPattern: RegExp,
): string | undefined {
  return cleanText(block.match(labelPattern)?.[1]?.trim());
}

function applyScenarioMetadata(
  data: AdventureNodeData,
  graphNode: AdventureScenarioNode | undefined,
): AdventureNodeData {
  if (!graphNode) return data;
  return {
    ...data,
    act: graphNode.act,
    tier: graphNode.tier,
    detailState: graphNode.detailState,
    ...(graphNode.horizon ? { horizon: graphNode.horizon } : {}),
    ...(graphNode.expandedFromPlayContext
      ? { expandedFromPlayContext: graphNode.expandedFromPlayContext }
      : {}),
    ...(graphNode.gatedBy ? { gatedBy: graphNode.gatedBy } : {}),
    ...(graphNode.agenda && !data.agenda ? { agenda: graphNode.agenda } : {}),
  };
}

function resolveScenarioNode(
  scenarioGraph: AdventureScenarioGraph,
  graphNodeById: Map<string, AdventureScenarioNode>,
  id: string,
  kind: AdventureNodeType,
  title: string,
): AdventureScenarioNode | undefined {
  return (
    graphNodeById.get(id) ??
    scenarioGraph.nodes.find((n) => n.kind === kind && sameName(n.title, title))
  );
}

function parseBlockTitle(block: string, fallback: string): string {
  const m = block.match(/- \*\*(.*?)\*\*(?::| -| —|\n|$)/);
  const raw = m?.[1]?.trim() ? stripHorizonTitlePrefix(m[1].trim()) : undefined;
  return cleanText(raw || fallback)!;
}

function parseBlockDesc(block: string): string | undefined {
  const first = block.split("\n")[0]?.trim() ?? "";
  return cleanText(first.replace(/- \*\*.*?\*\*(?::| -| —)?\s*/, ""));
}

function splitBoldBlocks(sectionText: string): string[] {
  return sectionText
    .split(/\n(?=- \*\*)/)
    .filter((b) => b.trim().startsWith("- **"));
}

function splitBulletLines(sectionText: string): string[] {
  return sectionText
    .split("\n")
    .filter((l) => l.trim().startsWith("- "))
    .map((l) => l.replace(/^- /, "").trim());
}

function buildSectionBlockNodes(
  combinedText: string,
  sectionPattern: RegExp,
  idPrefix: string,
  scenarioKind: AdventureScenarioNode["kind"],
  fallbackPrefix: string,
  scenarioGraph: AdventureScenarioGraph,
  graphNodeById: Map<string, AdventureScenarioNode>,
  canvasIdByScenarioId: Map<string, string>,
  buildEntry: (
    block: string,
    idx: number,
    title: string,
    scenarioNode: AdventureScenarioNode | undefined,
  ) => AdventureNode,
): AdventureNode[] {
  const raw = matchSection(combinedText, sectionPattern);
  return splitBoldBlocks(raw).map((block, idx) => {
    const title = parseBlockTitle(block, `${fallbackPrefix} ${idx + 1}`);
    const scenarioNode = resolveScenarioNode(
      scenarioGraph,
      graphNodeById,
      `${idPrefix}-${idx}`,
      scenarioKind,
      title,
    );
    const node = buildEntry(block, idx, title, scenarioNode);
    if (scenarioNode) canvasIdByScenarioId.set(scenarioNode.id, node.id);
    return node;
  });
}

function buildLocationNodes(
  combinedText: string,
  climaxRaw: string,
  scenarioGraph: AdventureScenarioGraph,
  graphNodeById: Map<string, AdventureScenarioNode>,
  canvasIdByScenarioId: Map<string, string>,
): AdventureNode[] {
  return buildSectionBlockNodes(
    combinedText,
    /## Key Locations\n([\s\S]*?)(?=\n##|\n###|$)/,
    "loc",
    "location",
    "Location",
    scenarioGraph,
    graphNodeById,
    canvasIdByScenarioId,
    (block, idx, title, scenarioNode) => {
      const matchesClimax =
        Boolean(climaxRaw) &&
        climaxRaw.toLowerCase().includes(title.toLowerCase());
      const data = applyScenarioMetadata(
        {
          title,
          type: "location",
          description: parseBlockDesc(block),
          hazard: matchSubField(
            block,
            /-\s*\*\*Set-Piece \/ Hazard:\*\*\s*(.*)/,
          ),
          role: matchSubField(block, /-\s*\*\*Role:\*\*\s*(.*)/),
          relation:
            matchSubField(block, /-\s*\*\*Connections:\*\*\s*(.*)/) ??
            matchSubField(block, /-\s*\*\*Relation:\*\*\s*(.*)/),
          leverage: matchSubField(block, /-\s*\*\*Leverage:\*\*\s*(.*)/),
          dilemma: matchSubField(block, /-\s*\*\*Dilemma:\*\*\s*(.*)/),
          ...(matchesClimax ? { climaxSetPiece: cleanText(climaxRaw) } : {}),
          canLaunchDungeon: true,
          entityCategory: "location",
        },
        scenarioNode,
      );
      return {
        id: `node-loc-${idx}`,
        type: "location",
        position: { x: idx * 340, y: 240 },
        data,
      };
    },
  );
}

function buildNpcNodes(
  combinedText: string,
  scenarioGraph: AdventureScenarioGraph,
  graphNodeById: Map<string, AdventureScenarioNode>,
  canvasIdByScenarioId: Map<string, string>,
): AdventureNode[] {
  return buildSectionBlockNodes(
    combinedText,
    /## Important NPCs & Factions\n([\s\S]*?)(?=\n##|\n###|$)/,
    "npc",
    "npc",
    "NPC",
    scenarioGraph,
    graphNodeById,
    canvasIdByScenarioId,
    (block, idx, title, scenarioNode) => {
      const driveField = matchSubField(
        block,
        /-\s*\*\*Drive & Faction:\*\*\s*(.*)/,
      );
      const secretLev = matchSubField(
        block,
        /-\s*\*\*Secret & Leverage:\*\*\s*(.*)/,
      );
      const firstDrivePart = driveField?.split("|")[0]?.trim();
      const data = applyScenarioMetadata(
        {
          title,
          type: "npc",
          description: parseBlockDesc(block),
          agenda: firstDrivePart,
          tactic: matchSubField(block, /-\s*\*\*Active Move:\*\*\s*(.*)/),
          relation:
            matchSubField(block, /-\s*\*\*Relation:\*\*\s*(.*)/) ?? driveField,
          wants:
            matchSubField(block, /-\s*\*\*Wants:\*\*\s*(.*)/) ?? firstDrivePart,
          secret:
            matchSubField(block, /-\s*\*\*Secret:\*\*\s*(.*)/) ?? secretLev,
          leverage:
            matchSubField(block, /-\s*\*\*Leverage:\*\*\s*(.*)/) ?? secretLev,
          dilemma: matchSubField(block, /-\s*\*\*Dilemma:\*\*\s*(.*)/),
          entityCategory: "character",
        },
        scenarioNode,
      );
      return {
        id: `node-npc-${idx}`,
        type: "npc",
        position: { x: idx * 340, y: 480 },
        data,
      };
    },
  );
}

function buildLineNodes(
  sectionText: string,
  kind: "clue" | "threat" | "outcome",
  idPrefix: string,
  fallbackCategory: string,
  posFor: (idx: number) => { x: number; y: number },
  scenarioGraph: AdventureScenarioGraph,
  graphNodeById: Map<string, AdventureScenarioNode>,
  canvasIdByScenarioId: Map<string, string>,
): AdventureNode[] {
  return splitBulletLines(sectionText).map((line, idx) => {
    const { title, description } = extractTitleAndDesc(
      line,
      fallbackCategory,
      idx,
    );
    const scenarioNode = resolveScenarioNode(
      scenarioGraph,
      graphNodeById,
      `${idPrefix}-${idx}`,
      kind,
      title,
    );
    const node: AdventureNode = {
      id: `node-${idPrefix}-${idx}`,
      type: kind,
      position: posFor(idx),
      data: applyScenarioMetadata(
        { title, type: kind, description },
        scenarioNode,
      ),
    };
    if (scenarioNode) canvasIdByScenarioId.set(scenarioNode.id, node.id);
    return node;
  });
}

function buildCanvasEdges(
  scenarioEdges: readonly AdventureScenarioEdge[],
  nodes: readonly AdventureNode[],
  canvasIdByScenarioId: Map<string, string>,
): AdventureEdge[] {
  const edges: AdventureEdge[] = [];
  const canvasIds = new Set(nodes.map((n) => n.id));
  scenarioEdges.forEach((se, idx) => {
    const source = canvasIdByScenarioId.get(se.from);
    const target = canvasIdByScenarioId.get(se.to);
    if (
      !source ||
      !target ||
      !canvasIds.has(source) ||
      !canvasIds.has(target)
    ) {
      return;
    }
    const exists = edges.some(
      (e) => e.source === source && e.target === target && e.type === se.type,
    );
    if (exists) return;
    edges.push({
      id: `edge-${se.type}-${idx}`,
      source,
      target,
      label: se.label ?? se.type.replace(/_/g, " "),
      type: se.type,
    });
  });
  return edges;
}

function buildSituationNode(
  combinedText: string,
  output: PublicGeneratorOutput,
  climaxRaw: string,
  locationCount: number,
  scenarioGraph: AdventureScenarioGraph,
  graphNodeById: Map<string, AdventureScenarioNode>,
  canvasIdByScenarioId: Map<string, string>,
): AdventureNode {
  const initialSituationRaw =
    matchSection(
      combinedText,
      /## Initial Situation\n([\s\S]*?)(?=\n##|\n###|$)/,
    ) ||
    output.summary ||
    "Adventure Starting Situation";
  const primaryObjectiveRaw = matchSection(
    combinedText,
    /## Primary Objective & Pressure\n([\s\S]*?)(?=\n##|\n###|$)/,
  );
  const hiddenTruthRaw = matchSection(
    combinedText,
    /### Hidden Truth & Midpoint Turn\n([\s\S]*?)(?=\n##|\n###|$)/,
  );
  const escalationRaw = matchSection(
    combinedText,
    /### Escalation & Act Beats\n([\s\S]*?)(?=\n##|\n###|$)/,
  );

  const sitScenario =
    graphNodeById.get("situation") ??
    scenarioGraph.nodes.find((n) => n.kind === "situation");
  const coldOpen = initialSituationRaw.match(
    /^\*\*Cold Open:\*\*\s*([\s\S]*)$/i,
  )?.[1];
  const midpointMatch = hiddenTruthRaw.match(
    /\*\*Midpoint Turn:\*\*\s*([\s\S]*)$/i,
  );
  const hiddenTruthOnly = midpointMatch
    ? hiddenTruthRaw.slice(0, midpointMatch.index).trim()
    : hiddenTruthRaw;
  const escalationBeats = escalationRaw
    ? splitBulletLines(escalationRaw)
        .map((l) => cleanText(l))
        .filter((l): l is string => Boolean(l))
    : undefined;

  const situationX = Math.max(0, (Math.max(1, locationCount) * 340 - 260) / 2);
  const node: AdventureNode = {
    id: "node-situation",
    type: "situation",
    position: { x: situationX, y: 0 },
    data: applyScenarioMetadata(
      {
        title: cleanText(output.title) || "Initial Situation",
        type: "situation",
        summary: cleanText(initialSituationRaw),
        description: cleanText(primaryObjectiveRaw)
          ? `Objective: ${cleanText(primaryObjectiveRaw)}`
          : undefined,
        ...(coldOpen ? { coldOpen: cleanText(coldOpen) } : {}),
        ...(hiddenTruthOnly ? { hiddenTruth: cleanText(hiddenTruthOnly) } : {}),
        ...(midpointMatch?.[1]
          ? { midpointTurn: cleanText(midpointMatch[1]) }
          : {}),
        ...(escalationBeats?.length ? { escalationBeats } : {}),
        ...(climaxRaw ? { climaxSetPiece: cleanText(climaxRaw) } : {}),
      },
      sitScenario,
    ),
  };
  if (sitScenario) canvasIdByScenarioId.set(sitScenario.id, node.id);
  return node;
}

/**
 * Generate an auto-layout spatial graph document from a public adventure output.
 */
export function generateAdventureGraphTopology(
  output: PublicGeneratorOutput,
  clock: Clock = systemClock,
): AdventureCanvasDocument {
  const timestamp = clock.now();
  const now = new Date(timestamp).toISOString();
  const scenarioGraph =
    output.adventureGraph ?? buildScenarioGraphFromMarkdown(output);
  const graphNodeById = new Map(scenarioGraph.nodes.map((n) => [n.id, n]));
  const canvasIdByScenarioId = new Map<string, string>();

  const combinedText = [output.content, output.lore]
    .filter(Boolean)
    .join("\n\n")
    .replace(/—/g, " - ");

  const climaxRaw = matchSection(
    combinedText,
    /### Climax Crucible\n([\s\S]*?)(?=\n##|\n###|$)/,
  );

  const locationNodes = buildLocationNodes(
    combinedText,
    climaxRaw,
    scenarioGraph,
    graphNodeById,
    canvasIdByScenarioId,
  );
  const situationNode = buildSituationNode(
    combinedText,
    output,
    climaxRaw,
    locationNodes.length,
    scenarioGraph,
    graphNodeById,
    canvasIdByScenarioId,
  );
  const npcNodes = buildNpcNodes(
    combinedText,
    scenarioGraph,
    graphNodeById,
    canvasIdByScenarioId,
  );
  const clueNodes = buildLineNodes(
    matchSection(
      combinedText,
      /## Clues, Secrets & Discoveries\n([\s\S]*?)(?=\n##|\n###|$)/,
    ),
    "clue",
    "clue",
    "Clue",
    (idx) => ({ x: idx * 340, y: 720 }),
    scenarioGraph,
    graphNodeById,
    canvasIdByScenarioId,
  );
  const threatNodes = buildLineNodes(
    matchSection(
      combinedText,
      /## Threats & Antagonists\n([\s\S]*?)(?=\n##|\n###|$)/,
    ),
    "threat",
    "threat",
    "Threat",
    (idx) => ({ x: (clueNodes.length + idx) * 340, y: 720 }),
    scenarioGraph,
    graphNodeById,
    canvasIdByScenarioId,
  );
  const outcomeNodes = buildLineNodes(
    matchSection(
      combinedText,
      /### Possible Outcomes\n([\s\S]*?)(?=\n###|\n##|$)/,
    ),
    "outcome",
    "outcome",
    "Outcome",
    (idx) => ({ x: idx * 360 + 100, y: 960 }),
    scenarioGraph,
    graphNodeById,
    canvasIdByScenarioId,
  );

  const nodes = [
    ...locationNodes,
    situationNode,
    ...npcNodes,
    ...clueNodes,
    ...threatNodes,
    ...outcomeNodes,
  ];
  const edges = buildCanvasEdges(
    scenarioGraph.edges,
    nodes,
    canvasIdByScenarioId,
  );

  const rawDoc: AdventureCanvasDocument = {
    id: `adv-canvas-${timestamp}`,
    title: cleanText(output.title) || "Adventure Canvas",
    summary: cleanText(output.summary) || "",
    genre: output.lore || "Classic Fantasy",
    nodes,
    edges,
    metadata: {
      kind: "adventure",
      sourceLore: combinedText,
      scenarioGraph,
      ...(output.adventureScenario
        ? { adventureScenario: output.adventureScenario }
        : {}),
    },
    createdAt: now,
    updatedAt: now,
  };

  return new AdventureFlowLayout().applyLayout(rawDoc);
}
