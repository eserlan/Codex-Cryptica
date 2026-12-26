import { z } from "zod";

/** Strict bounds for spoiler-free shared adventure topology metadata (#6421). */
export const GENERATOR_SHARE_ADVENTURE_LIMITS = {
  maxTopologyBytes: 12 * 1024,
  maxShapeLabelLength: 60,
  maxUnitLength: 32,
  maxUnitLastsLength: 60,
  maxMovedByLength: 120,
  maxIdLength: 48,
  maxTitleLength: 80,
  maxGateLength: 80,
  maxOpensAtLength: 80,
  maxNodes: 12,
  maxEdges: 24,
  maxConnectsTo: 8,
  maxDiscoveries: 12,
  maxFoundAt: 6,
  maxNumericValue: 10_000,
} as const;

const trimmedLabel = (max: number) => z.string().trim().min(1).max(max);

const safeId = z
  .string()
  .trim()
  .min(1)
  .max(GENERATOR_SHARE_ADVENTURE_LIMITS.maxIdLength)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/);

const positiveFinite = z
  .number()
  .finite()
  .positive()
  .max(GENERATOR_SHARE_ADVENTURE_LIMITS.maxNumericValue);

const nonNegativeFinite = z
  .number()
  .finite()
  .min(0)
  .max(GENERATOR_SHARE_ADVENTURE_LIMITS.maxNumericValue);

export const GeneratorShareAdventureClockSchema = z
  .object({
    mode: z.enum(["time", "events"]),
    unit: trimmedLabel(
      GENERATOR_SHARE_ADVENTURE_LIMITS.maxUnitLength,
    ).optional(),
    length: positiveFinite.optional(),
    unitLasts: trimmedLabel(
      GENERATOR_SHARE_ADVENTURE_LIMITS.maxUnitLastsLength,
    ).optional(),
    steps: z.number().int().min(1).max(100).optional(),
    movedBy: trimmedLabel(
      GENERATOR_SHARE_ADVENTURE_LIMITS.maxMovedByLength,
    ).optional(),
    local: z.boolean().optional(),
    fastestRouteCost: positiveFinite.optional(),
    spareBudget: nonNegativeFinite.optional(),
    delayCost: positiveFinite.optional(),
    hasTravelTimes: z.boolean(),
  })
  .strict();

export const GeneratorShareAdventureNodeSchema = z
  .object({
    id: safeId,
    title: trimmedLabel(GENERATOR_SHARE_ADVENTURE_LIMITS.maxTitleLength),
    act: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    tier: z.enum(["entry", "core", "crucible"]),
    detailState: z.enum(["detailed", "horizon"]),
    isEntry: z.boolean(),
    isCrucible: z.boolean(),
    gatedBy: trimmedLabel(
      GENERATOR_SHARE_ADVENTURE_LIMITS.maxGateLength,
    ).optional(),
    connectsTo: z
      .array(trimmedLabel(GENERATOR_SHARE_ADVENTURE_LIMITS.maxTitleLength))
      .max(GENERATOR_SHARE_ADVENTURE_LIMITS.maxConnectsTo),
  })
  .strict();

export const GeneratorShareAdventureEdgeSchema = z
  .object({
    id: safeId,
    from: safeId,
    to: safeId,
    twoWay: z.boolean(),
    status: z.enum(["open", "locked", "closed-shortcut", "alternate-open"]),
    cost: positiveFinite.optional(),
    unit: trimmedLabel(
      GENERATOR_SHARE_ADVENTURE_LIMITS.maxUnitLength,
    ).optional(),
    opensAt: trimmedLabel(
      GENERATOR_SHARE_ADVENTURE_LIMITS.maxOpensAtLength,
    ).optional(),
    gatedBy: trimmedLabel(
      GENERATOR_SHARE_ADVENTURE_LIMITS.maxGateLength,
    ).optional(),
    pastLockCost: positiveFinite.optional(),
  })
  .strict();

export const GeneratorShareAdventureDiscoverySchema = z
  .object({
    id: safeId,
    title: trimmedLabel(GENERATOR_SHARE_ADVENTURE_LIMITS.maxTitleLength),
    foundAt: z
      .array(trimmedLabel(GENERATOR_SHARE_ADVENTURE_LIMITS.maxTitleLength))
      .max(GENERATOR_SHARE_ADVENTURE_LIMITS.maxFoundAt),
    opens: trimmedLabel(
      GENERATOR_SHARE_ADVENTURE_LIMITS.maxTitleLength,
    ).optional(),
  })
  .strict();

export const GeneratorShareAdventureTopologySchema = z
  .object({
    shapeLabel: trimmedLabel(
      GENERATOR_SHARE_ADVENTURE_LIMITS.maxShapeLabelLength,
    ).optional(),
    hasTravelTimes: z.boolean(),
    unit: trimmedLabel(
      GENERATOR_SHARE_ADVENTURE_LIMITS.maxUnitLength,
    ).optional(),
    clock: GeneratorShareAdventureClockSchema.optional(),
    nodes: z
      .array(GeneratorShareAdventureNodeSchema)
      .min(1)
      .max(GENERATOR_SHARE_ADVENTURE_LIMITS.maxNodes),
    edges: z
      .array(GeneratorShareAdventureEdgeSchema)
      .max(GENERATOR_SHARE_ADVENTURE_LIMITS.maxEdges),
    discoveries: z
      .array(GeneratorShareAdventureDiscoverySchema)
      .max(GENERATOR_SHARE_ADVENTURE_LIMITS.maxDiscoveries),
  })
  .strict()
  .refine((value) => {
    const ids = new Set(value.nodes.map((n) => n.id));
    return value.edges.every(
      (e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to,
    );
  }, "Topology edges must reference distinct location node IDs")
  .refine(
    (value) =>
      new TextEncoder().encode(JSON.stringify(value)).byteLength <=
      GENERATOR_SHARE_ADVENTURE_LIMITS.maxTopologyBytes,
    "Adventure topology metadata exceeds maximum size",
  );

export type GeneratorShareAdventureClock = z.infer<
  typeof GeneratorShareAdventureClockSchema
>;
export type GeneratorShareAdventureNode = z.infer<
  typeof GeneratorShareAdventureNodeSchema
>;
export type GeneratorShareAdventureEdge = z.infer<
  typeof GeneratorShareAdventureEdgeSchema
>;
export type GeneratorShareAdventureDiscovery = z.infer<
  typeof GeneratorShareAdventureDiscoverySchema
>;
export type GeneratorShareAdventureTopology = z.infer<
  typeof GeneratorShareAdventureTopologySchema
>;
