/**
 * Canvas-to-AdventureScenarioDocument Synthesis & Sync Adapter (Phase 2).
 */

import { z } from "zod";
import type { AdventureEdge, AdventureNode } from "./adventure-graph-types";
import type {
  AdventureScenarioEdge,
  AdventureScenarioGraph,
  AdventureScenarioNode,
} from "./adventure-scenario-graph";
import type { AdventureScenarioDocument } from "./adventure-scenario-types";

const DetailStateSchema = z.enum(["detailed", "horizon"]);

const HorizonSketchSchema = z
  .object({
    hook: z.string(),
    stakes: z.string(),
    gate: z.string().optional(),
    factionOwner: z.string().optional(),
  })
  .passthrough();

const ScenarioGraphNodeSchema = z
  .object({
    id: z.string(),
    kind: z.enum(["situation", "location", "npc", "clue", "threat", "outcome"]),
    title: z.string(),
    act: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    tier: z.enum(["entry", "core", "crucible"]),
    detailState: DetailStateSchema,
    horizon: HorizonSketchSchema.optional(),
  })
  .passthrough();

const ScenarioGraphEdgeSchema = z
  .object({
    from: z.string(),
    to: z.string(),
    type: z.enum([
      "leads_to",
      "holds_clue",
      "threatens",
      "fears",
      "opposes",
      "resolves_to",
      "requires",
    ]),
    label: z.string().optional(),
  })
  .passthrough();

const AdventureScenarioDocumentSchema = z
  .object({
    version: z.literal(1),
    prepMode: z.enum(["full", "horizon"]),
    themeId: z.string(),
    genre: z.string(),
    archetype: z.string(),
    scale: z.string(),
    tone: z.string(),
    title: z.string(),
    summary: z.string(),
    throughline: z.string(),
    lockedTruth: z
      .object({
        coldOpen: z.string(),
        initialSituation: z.string(),
        primaryObjective: z.string(),
        hiddenTruth: z.string(),
        midpointTurn: z.string(),
        assets: z.array(
          z
            .object({
              name: z.string(),
              status: z.string(),
              place: z.string(),
              heldBy: z.string(),
            })
            .passthrough(),
        ),
      })
      .passthrough(),
    locations: z.array(z.record(z.string(), z.unknown())),
    npcs: z.array(z.record(z.string(), z.unknown())),
    threats: z.array(z.record(z.string(), z.unknown())),
    discoveries: z.array(z.record(z.string(), z.unknown())),
    escalationBeats: z.array(z.record(z.string(), z.unknown())),
    climaxSetPieces: z.array(z.record(z.string(), z.unknown())),
    complications: z.array(z.string()),
    rewards: z.array(z.string()),
    outcomes: z.array(z.string()),
    hooks: z.array(z.string()),
    graph: z.object({
      nodes: z.array(ScenarioGraphNodeSchema),
      edges: z.array(ScenarioGraphEdgeSchema),
    }),
    playUpdates: z.array(
      z
        .object({
          id: z.string(),
          targetLabel: z.string(),
          summary: z.string(),
          timestamp: z.string(),
        })
        .passthrough(),
    ),
  })
  .passthrough();

function toBasicCard(n: AdventureNode) {
  return {
    id: n.id,
    title: n.data.title,
    act: n.data.act ?? 2,
    detailState: n.data.detailState ?? ("detailed" as const),
    text: n.data.description || n.data.title,
    involves: [] as string[],
    ...(n.data.horizon ? { horizon: n.data.horizon } : {}),
  };
}

/** Validate and return an untrusted Canvas scenario metadata payload, or null if malformed. */
export function parseAdventureScenarioDocument(
  raw: unknown,
): AdventureScenarioDocument | null {
  const parsed = AdventureScenarioDocumentSchema.safeParse(raw);
  return parsed.success
    ? (parsed.data as unknown as AdventureScenarioDocument)
    : null;
}

/**
 * Synthesize or sync an AdventureScenarioDocument from Canvas nodes/edges/metadata.
 */
export function synthesizeScenarioDocumentFromCanvas(
  nodes: readonly AdventureNode[],
  edges: readonly AdventureEdge[],
  metadata?: Record<string, unknown>,
): AdventureScenarioDocument {
  const existing = parseAdventureScenarioDocument(metadata?.adventureScenario);
  if (existing) {
    const cloned: AdventureScenarioDocument = structuredClone(existing);
    const canvasById = new Map(
      nodes.map((n) => [n.id.replace(/^node-/, ""), n]),
    );
    cloned.graph.nodes = cloned.graph.nodes.map((gn) => {
      const cn = canvasById.get(gn.id) ?? nodes.find((n) => n.id === gn.id);
      if (!cn) return gn;
      return {
        ...gn,
        title: cn.data.title || gn.title,
        detailState: cn.data.detailState ?? gn.detailState,
        ...(cn.data.horizon ? { horizon: cn.data.horizon } : {}),
      };
    });
    return cloned;
  }

  const sitNode = nodes.find((n) => n.type === "situation");
  const scenarioNodes: AdventureScenarioNode[] = nodes.map((n) => ({
    id: n.id,
    kind: n.type,
    title: n.data.title || "Untitled",
    act: n.data.act ?? (n.type === "situation" ? 1 : 2),
    tier: n.data.tier ?? (n.type === "situation" ? "entry" : "core"),
    detailState: n.data.detailState ?? "detailed",
    ...(n.data.horizon ? { horizon: n.data.horizon } : {}),
    ...(n.data.gatedBy ? { gatedBy: n.data.gatedBy } : {}),
    ...(n.data.agenda ? { agenda: n.data.agenda } : {}),
  }));
  const scenarioEdges: AdventureScenarioEdge[] = edges.map((e) => ({
    from: e.source,
    to: e.target,
    type: e.type ?? "leads_to",
    ...(e.label ? { label: e.label } : {}),
  }));
  const graph: AdventureScenarioGraph = {
    nodes: scenarioNodes,
    edges: scenarioEdges,
  };
  const hasHorizon = scenarioNodes.some((n) => n.detailState === "horizon");

  return {
    version: 1,
    prepMode: hasHorizon ? "horizon" : "full",
    themeId: "fantasy",
    genre: "Classic Fantasy",
    archetype: "Investigation & Mystery",
    scale: "Short Arc (2-3 Sessions)",
    tone: "Heroic & High Stakes",
    title: sitNode?.data.title || "Adventure Canvas",
    summary: sitNode?.data.summary || "",
    throughline: sitNode?.data.summary || sitNode?.data.description || "",
    lockedTruth: {
      coldOpen: sitNode?.data.coldOpen || sitNode?.data.summary || "",
      initialSituation: sitNode?.data.summary || "",
      primaryObjective: sitNode?.data.description || "",
      hiddenTruth: sitNode?.data.hiddenTruth || "",
      midpointTurn: sitNode?.data.midpointTurn || "",
      assets: [],
    },
    locations: nodes
      .filter((n) => n.type === "location")
      .map((n) => ({
        id: n.id,
        name: n.data.title,
        act: n.data.act ?? 2,
        tier: n.data.tier ?? "core",
        detailState: n.data.detailState ?? "detailed",
        connectsTo: [],
        description: n.data.description || "",
        hazard: n.data.hazard,
        leverage: n.data.leverage,
        dilemma: n.data.dilemma,
        ...(n.data.horizon ? { horizon: n.data.horizon } : {}),
      })),
    npcs: nodes
      .filter((n) => n.type === "npc")
      .map((n) => ({
        id: n.id,
        name: n.data.title,
        act: n.data.act ?? 2,
        detailState: n.data.detailState ?? "detailed",
        role: n.data.role || "Faction actor",
        agenda: n.data.agenda,
        tactic: n.data.tactic,
        secret: n.data.secret,
        leverage: n.data.leverage,
        dilemma: n.data.dilemma,
        ...(n.data.horizon ? { horizon: n.data.horizon } : {}),
      })),
    threats: nodes.filter((n) => n.type === "threat").map(toBasicCard),
    discoveries: nodes
      .filter((n) => n.type === "clue")
      .map((n) => ({ ...toBasicCard(n), foundAt: [], opens: "" })),
    escalationBeats: [],
    climaxSetPieces: [],
    complications: [],
    rewards: [],
    outcomes: nodes
      .filter((n) => n.type === "outcome")
      .map((n) => n.data.description || n.data.title),
    hooks: [],
    graph,
    playUpdates: [],
  };
}
