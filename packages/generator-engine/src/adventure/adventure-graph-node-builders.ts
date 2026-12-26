/**
 * Adventure Canvas Markdown Section & Node Builders.
 *
 * Splits only top-level Markdown card blocks (`- **Title**: ...` or unindented
 * `- ...` bullets) so indented GM/Horizon sub-bullets (`  - **Hook:**`,
 * `  - **Stakes:**`, `  - **Gate:**`) never materialize as standalone Canvas nodes.
 */

import type { PublicGeneratorOutput } from "../public-generator-types";
import type {
  AdventureScenarioEdge,
  AdventureScenarioGraph,
  AdventureScenarioNode,
} from "./adventure-scenario-graph";
import type { AdventureEdge, AdventureNode } from "./adventure-graph-types";
import {
  applyScenarioMetadata,
  cleanGraphText,
  matchMarkdownSection,
  resolveScenarioNode,
  resolveStableCanvasId,
  splitTopLevelBulletLines,
  stripHorizonTitlePrefix,
} from "./adventure-graph-metadata";
import {
  splitGmBriefingSection,
  stripMarkdownTables,
} from "./adventure-topology-tables";

function extractTitleAndDesc(
  rawText: string,
  fallbackCategory: string,
  index: number,
): { title: string; description: string } {
  const clean = cleanGraphText(rawText) || "";
  const match =
    clean.match(/^-(?:\s*)\*\*(.*?)\*\*(?::|-|—)?\s*([\s\S]*)$/) ||
    clean.match(/^\*\*(.*?)\*\*(?::|-|—)?\s*([\s\S]*)$/);
  if (match && match[1].trim()) {
    const title =
      stripHorizonTitlePrefix(cleanGraphText(match[1].trim()) || "") ||
      `${fallbackCategory} #${index + 1}`;
    return { title, description: cleanGraphText(match[2].trim()) || title };
  }

  const firstSentenceMatch = clean.match(/^([^.:—–\n]+)[.:—–]?\s*([\s\S]*)$/);
  if (
    firstSentenceMatch &&
    firstSentenceMatch[1].trim().length > 3 &&
    firstSentenceMatch[1].trim().length < 50
  ) {
    const title =
      stripHorizonTitlePrefix(
        cleanGraphText(firstSentenceMatch[1].trim()) || "",
      ) || `${fallbackCategory} #${index + 1}`;
    return {
      title,
      description: cleanGraphText(firstSentenceMatch[2].trim()) || title,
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

function matchSubField(
  block: string,
  labelPattern: RegExp,
): string | undefined {
  return cleanGraphText(block.match(labelPattern)?.[1]?.trim());
}

function parseBlockTitle(block: string, fallback: string): string {
  const m = block.match(/- \*\*(.*?)\*\*(?::| -| —|\n|$)/);
  const raw = m?.[1]?.trim() ? stripHorizonTitlePrefix(m[1].trim()) : undefined;
  return cleanGraphText(raw || fallback)!;
}

function parseBlockDesc(block: string): string | undefined {
  const first = block.split("\n")[0]?.trim() ?? "";
  return cleanGraphText(first.replace(/- \*\*.*?\*\*(?::| -| —)?\s*/, ""));
}

function splitBoldBlocks(sectionText: string): string[] {
  return sectionText
    .split(/\n(?=- \*\*)/)
    .filter((b) => b.trim().startsWith("- **"));
}

function buildSectionBlockNodes(
  combinedText: string,
  sectionPattern: RegExp,
  idPrefix: string,
  scenarioKind: AdventureScenarioNode["kind"],
  fallbackPrefix: string,
  scenarioGraph: AdventureScenarioGraph,
  graphNodeById: ReadonlyMap<string, AdventureScenarioNode>,
  canvasIdByScenarioId: Map<string, string>,
  buildEntry: (
    block: string,
    idx: number,
    title: string,
    scenarioNode: AdventureScenarioNode | undefined,
  ) => AdventureNode,
): AdventureNode[] {
  const raw = matchMarkdownSection(combinedText, sectionPattern);
  return splitBoldBlocks(raw).map((block, idx) => {
    const title = parseBlockTitle(block, `${fallbackPrefix} ${idx + 1}`);
    const scenarioNode = resolveScenarioNode(
      scenarioGraph,
      graphNodeById,
      canvasIdByScenarioId,
      `${idPrefix}-${idx}`,
      scenarioKind,
      title,
    );
    const node = buildEntry(block, idx, title, scenarioNode);
    if (scenarioNode) canvasIdByScenarioId.set(scenarioNode.id, node.id);
    return node;
  });
}

export function buildLocationNodes(
  combinedText: string,
  climaxRaw: string,
  scenarioGraph: AdventureScenarioGraph,
  graphNodeById: ReadonlyMap<string, AdventureScenarioNode>,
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
        scenarioNode?.detailState !== "horizon" &&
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
          ...(matchesClimax
            ? { climaxSetPiece: cleanGraphText(climaxRaw) }
            : {}),
          canLaunchDungeon: true,
          entityCategory: "location",
        },
        scenarioNode,
      );
      return {
        id: resolveStableCanvasId(scenarioNode, `node-loc-${idx}`),
        type: "location",
        position: { x: idx * 340, y: 240 },
        data,
      };
    },
  );
}

export function buildNpcNodes(
  combinedText: string,
  scenarioGraph: AdventureScenarioGraph,
  graphNodeById: ReadonlyMap<string, AdventureScenarioNode>,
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
      let parsedSecret = secretLev;
      let parsedLeverage = secretLev;
      if (secretLev) {
        const levSplit = secretLev.split(/\s*\|\s*Leverage:\s*/i);
        if (levSplit.length > 1) {
          parsedSecret = cleanGraphText(levSplit[0]);
          parsedLeverage = cleanGraphText(levSplit.slice(1).join(" | "));
        } else if (/^Leverage:\s*/i.test(secretLev)) {
          parsedSecret = undefined;
          parsedLeverage = cleanGraphText(
            secretLev.replace(/^Leverage:\s*/i, ""),
          );
        }
      }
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
            matchSubField(block, /-\s*\*\*Secret(?::\*\*|\*\*:)\s*(.*)/) ??
            parsedSecret,
          leverage:
            matchSubField(block, /-\s*\*\*Leverage(?::\*\*|\*\*:)\s*(.*)/) ??
            parsedLeverage,
          dilemma: matchSubField(block, /-\s*\*\*Dilemma:\*\*\s*(.*)/),
          entityCategory: "character",
        },
        scenarioNode,
      );
      return {
        id: resolveStableCanvasId(scenarioNode, `node-npc-${idx}`),
        type: "npc",
        position: { x: idx * 340, y: 480 },
        data,
      };
    },
  );
}

export function buildLineNodes(
  sectionText: string,
  kind: "clue" | "threat" | "outcome",
  idPrefix: string,
  fallbackCategory: string,
  posFor: (idx: number) => { x: number; y: number },
  scenarioGraph: AdventureScenarioGraph,
  graphNodeById: ReadonlyMap<string, AdventureScenarioNode>,
  canvasIdByScenarioId: Map<string, string>,
): AdventureNode[] {
  return splitTopLevelBulletLines(sectionText).map((line, idx) => {
    const { title, description } = extractTitleAndDesc(
      line,
      fallbackCategory,
      idx,
    );
    const scenarioNode = resolveScenarioNode(
      scenarioGraph,
      graphNodeById,
      canvasIdByScenarioId,
      `${idPrefix}-${idx}`,
      kind,
      title,
    );
    const node: AdventureNode = {
      id: resolveStableCanvasId(scenarioNode, `node-${idPrefix}-${idx}`),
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

function extractSituationBriefing(combinedText: string): {
  hiddenTruth?: string;
  villainMotive?: string;
  midpointTurn?: string;
} {
  const gmBriefingRaw =
    matchMarkdownSection(
      combinedText,
      /## GM Briefing\n([\s\S]*?)(?=\n##|\n###|$)/,
    ) ||
    matchMarkdownSection(
      combinedText,
      /### GM Briefing\n([\s\S]*?)(?=\n##|\n###|$)/,
    );
  if (gmBriefingRaw) {
    const briefing = splitGmBriefingSection(gmBriefingRaw);
    return {
      hiddenTruth: cleanGraphText(briefing.hiddenTruth),
      villainMotive: cleanGraphText(briefing.villainMotive),
      midpointTurn: cleanGraphText(briefing.midpointTurn),
    };
  }
  const hiddenTruthRaw = matchMarkdownSection(
    combinedText,
    /### Hidden Truth & Midpoint Turn\n([\s\S]*?)(?=\n##|\n###|$)/,
  );
  const midpointMatch = hiddenTruthRaw.match(
    /\*\*Midpoint Turn:\*\*\s*([\s\S]*)$/i,
  );
  const hiddenTruthOnly = midpointMatch
    ? hiddenTruthRaw.slice(0, midpointMatch.index).trim()
    : hiddenTruthRaw;
  return {
    hiddenTruth: cleanGraphText(hiddenTruthOnly),
    midpointTurn: cleanGraphText(midpointMatch?.[1]),
  };
}

export function buildSituationNode(
  combinedText: string,
  output: PublicGeneratorOutput,
  climaxRaw: string,
  locationCount: number,
  scenarioGraph: AdventureScenarioGraph,
  graphNodeById: ReadonlyMap<string, AdventureScenarioNode>,
  canvasIdByScenarioId: Map<string, string>,
): AdventureNode {
  const initialSituationRaw =
    matchMarkdownSection(
      combinedText,
      /## Initial Situation\n([\s\S]*?)(?=\n##|\n###|$)/,
    ) ||
    output.summary ||
    "Adventure Starting Situation";
  const primaryObjectiveClean = cleanGraphText(
    stripMarkdownTables(
      matchMarkdownSection(
        combinedText,
        /## Primary Objective & Pressure\n([\s\S]*?)(?=\n##|\n###|$)/,
      ),
    ),
  );
  const escalationRaw = matchMarkdownSection(
    combinedText,
    /### Escalation & Act Beats\n([\s\S]*?)(?=\n##|\n###|$)/,
  );
  const sitScenario =
    graphNodeById.get("situation") ??
    scenarioGraph.nodes.find((n) => n.kind === "situation");
  const coldOpen = cleanGraphText(
    initialSituationRaw.match(
      /^\*\*Cold Open:\*\*\s*([\s\S]*?)(?:\n\n\*\*GM Note:\*\*[\s\S]*)?$/i,
    )?.[1],
  );
  const { hiddenTruth, villainMotive, midpointTurn } =
    extractSituationBriefing(combinedText);
  const escalationBeats = escalationRaw
    ? splitTopLevelBulletLines(escalationRaw)
        .map((l) => cleanGraphText(l))
        .filter((l): l is string => Boolean(l))
    : undefined;

  const situationX = Math.max(0, (Math.max(1, locationCount) * 340 - 260) / 2);
  const node: AdventureNode = {
    id: "node-situation",
    type: "situation",
    position: { x: situationX, y: 0 },
    data: applyScenarioMetadata(
      {
        title: cleanGraphText(output.title) || "Initial Situation",
        type: "situation",
        summary: cleanGraphText(initialSituationRaw),
        description: primaryObjectiveClean
          ? `Objective: ${primaryObjectiveClean}`
          : undefined,
        ...(coldOpen ? { coldOpen } : {}),
        ...(hiddenTruth ? { hiddenTruth } : {}),
        ...(villainMotive ? { villainMotive } : {}),
        ...(midpointTurn ? { midpointTurn } : {}),
        ...(escalationBeats?.length ? { escalationBeats } : {}),
        ...(climaxRaw ? { climaxSetPiece: cleanGraphText(climaxRaw) } : {}),
      },
      sitScenario,
    ),
  };
  if (sitScenario) canvasIdByScenarioId.set(sitScenario.id, node.id);
  return node;
}

export function buildCanvasEdges(
  scenarioEdges: readonly AdventureScenarioEdge[],
  nodes: readonly AdventureNode[],
  canvasIdByScenarioId: ReadonlyMap<string, string>,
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
