/**
 * Runtime Zod Validation Schema for AdventureScenarioDocument (Phase 2).
 */

import { z } from "zod";
import {
  ADVENTURE_EDGE_TYPES,
  ADVENTURE_NODE_TYPES,
} from "./adventure-graph-types";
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
    kind: z.enum(ADVENTURE_NODE_TYPES),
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
    type: z.enum(ADVENTURE_EDGE_TYPES),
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
        routes: z.string().optional(),
        clock: z.string().optional(),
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
      shape: z.object({ id: z.string(), label: z.string() }).optional(),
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

/** Validate and return an untrusted Canvas scenario metadata payload, or null if malformed. */
export function parseAdventureScenarioDocument(
  raw: unknown,
): AdventureScenarioDocument | null {
  const parsed = AdventureScenarioDocumentSchema.safeParse(raw);
  return parsed.success
    ? (parsed.data as unknown as AdventureScenarioDocument)
    : null;
}
