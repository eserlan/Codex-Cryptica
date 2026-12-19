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
import {
  buildScenarioGraphFromMarkdown,
  type AdventureScenarioNode,
} from "./adventure-scenario-graph";
import type { AdventureCanvasDocument } from "./adventure-graph-types";
import { clampEscalationStep } from "./adventure-play-state";
import {
  cleanGraphText,
  matchMarkdownSection,
} from "./adventure-graph-metadata";
import {
  buildCanvasEdges,
  buildLineNodes,
  buildLocationNodes,
  buildNpcNodes,
  buildSituationNode,
} from "./adventure-graph-node-builders";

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
  const graphNodeById = new Map<string, AdventureScenarioNode>(
    scenarioGraph.nodes.map((n) => [n.id, n]),
  );
  const canvasIdByScenarioId = new Map<string, string>();

  const combinedText = [output.content, output.lore]
    .filter(Boolean)
    .join("\n\n")
    .replace(/—/g, " - ");

  const climaxRaw = matchMarkdownSection(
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
    matchMarkdownSection(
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
    matchMarkdownSection(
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
    matchMarkdownSection(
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
    title: cleanGraphText(output.title) || "Adventure Canvas",
    summary: cleanGraphText(output.summary) || "",
    genre: output.lore || "Classic Fantasy",
    nodes,
    edges,
    metadata: {
      kind: "adventure",
      sourceLore: combinedText,
      scenarioGraph,
      ...(scenarioGraph.shape ? { shape: scenarioGraph.shape } : {}),
      ...(output.adventureScenario
        ? {
            adventureScenario: output.adventureScenario,
            ...(typeof output.adventureScenario.escalationStep === "number"
              ? {
                  escalationStep: clampEscalationStep(
                    output.adventureScenario.escalationStep,
                    output.adventureScenario.escalationBeats.length,
                  ),
                }
              : {}),
          }
        : {}),
    },
    createdAt: now,
    updatedAt: now,
  };

  return new AdventureFlowLayout().applyLayout(rawDoc);
}
