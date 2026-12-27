import {
  parseTurnProposal,
  MAX_VISUAL_CUES,
  MAX_FACT_VISUAL_CUE_CHARS,
  MAX_PLACE_VISUAL_CUE_CHARS,
  VISUAL_CHARACTER_SUBJECTS,
  type AdventureTurnProposal,
} from "@codex/adventure-engine";
import type { AdventureGenerationOptions } from "./adventure-generation.types";

const idSchema = { type: "string", minLength: 1 } as const;
const textSchema = { type: "string", minLength: 1, maxLength: 600 } as const;
const diceExpressionSchema = {
  ...textSchema,
  pattern:
    "^\\s*(?:\\d*d\\d+(?:!|kh\\d*|kl\\d*)*|\\d+)(?:\\s*[+-]\\s*(?:\\d*d\\d+(?:!|kh\\d*|kl\\d*)*|\\d+))*\\s*$",
} as const;

const stateFactSchema = {
  type: "object",
  required: ["id", "text", "source"],
  properties: {
    id: idSchema,
    text: textSchema,
    source: {
      type: "string",
      enum: ["canonical", "provisional", "revealed-secret"],
    },
    sourceRecordId: idSchema,
  },
} as const;

const newStateFactSchema = {
  type: "object",
  required: ["text", "source"],
  properties: {
    text: textSchema,
    source: stateFactSchema.properties.source,
    sourceRecordId: idSchema,
  },
} as const;

const factCuesSchema = {
  type: "array",
  maxItems: MAX_VISUAL_CUES,
  items: { type: "string", minLength: 1, maxLength: MAX_FACT_VISUAL_CUE_CHARS },
} as const;

const visualSubjectSchema = {
  type: "string",
  enum: VISUAL_CHARACTER_SUBJECTS,
} as const;

const activeCharacterSchema = {
  ...stateFactSchema,
  properties: {
    ...stateFactSchema.properties,
    cues: factCuesSchema,
    visualSubject: visualSubjectSchema,
  },
} as const;

const newVisualFactSchema = {
  ...newStateFactSchema,
  properties: {
    ...newStateFactSchema.properties,
    cues: factCuesSchema,
  },
} as const;

const newSituationSchema = {
  ...newVisualFactSchema,
  properties: {
    ...newVisualFactSchema.properties,
    sceneEvent: {
      anyOf: [
        { type: "string", minLength: 1, maxLength: MAX_FACT_VISUAL_CUE_CHARS },
        { type: "null" },
      ],
    },
  },
} as const;

const newActiveCharacterSchema = {
  ...newVisualFactSchema,
  properties: {
    ...newVisualFactSchema.properties,
    visualSubject: visualSubjectSchema,
  },
} as const;

const relationshipSchema = {
  ...stateFactSchema,
  required: [...stateFactSchema.required, "subjectId", "disposition"],
  properties: {
    ...stateFactSchema.properties,
    subjectId: idSchema,
    disposition: textSchema,
  },
} as const;

const newRelationshipSchema = {
  ...newStateFactSchema,
  required: [...newStateFactSchema.required, "subjectId", "disposition"],
  properties: {
    ...newStateFactSchema.properties,
    subjectId: idSchema,
    disposition: textSchema,
  },
} as const;

const hiddenSecretSchema = {
  type: "object",
  required: ["id", "text", "status"],
  properties: {
    id: idSchema,
    text: textSchema,
    status: { type: "string", enum: ["hidden", "revealed"] },
    revealCondition: textSchema,
    revealedOnTurnId: idSchema,
  },
} as const;

const newHiddenSecretSchema = {
  type: "object",
  required: ["text", "status"],
  properties: {
    text: textSchema,
    status: hiddenSecretSchema.properties.status,
    revealCondition: textSchema,
  },
} as const;

const hiddenThreadSchema = {
  type: "object",
  required: ["id", "text", "status"],
  properties: {
    id: idSchema,
    text: textSchema,
    status: { type: "string", enum: ["hidden", "revealed"] },
    revealCondition: textSchema,
  },
} as const;

const newHiddenThreadSchema = {
  type: "object",
  required: ["text", "status"],
  properties: {
    text: textSchema,
    status: hiddenThreadSchema.properties.status,
    revealCondition: textSchema,
  },
} as const;

const provisionalFactSchema = {
  type: "object",
  required: ["id", "kind", "name", "summary", "visibility"],
  properties: {
    id: idSchema,
    kind: {
      type: "string",
      enum: ["person", "place", "faction", "item", "event", "clue", "other"],
    },
    name: textSchema,
    summary: textSchema,
    visibility: { type: "string", enum: ["player-visible", "gm-only"] },
  },
} as const;

const newProvisionalFactSchema = {
  type: "object",
  required: ["kind", "name", "summary", "visibility"],
  properties: {
    kind: provisionalFactSchema.properties.kind,
    name: textSchema,
    summary: textSchema,
    visibility: provisionalFactSchema.properties.visibility,
    scenarioId: idSchema,
  },
} as const;

const custodyUpdateSchema = {
  type: "object",
  additionalProperties: false,
  required: ["item", "action", "visibility"],
  properties: {
    item: { type: "string", minLength: 1, maxLength: 120 },
    action: { type: "string", enum: ["set", "clear"] },
    custodian: { type: "string", minLength: 1, maxLength: 120 },
    visibility: { type: "string", enum: ["player-visible", "gm-only"] },
  },
} as const;

const newCausalCommitmentSchema = {
  type: "object",
  required: ["kind", "commitmentClass", "subject", "summary"],
  properties: {
    kind: {
      type: "string",
      enum: ["motive", "mechanism", "identity", "action", "link"],
    },
    commitmentClass: {
      type: "string",
      enum: ["supporting-explanation", "belief-testimony", "speculative-plan"],
    },
    subject: textSchema,
    summary: textSchema,
    actorRef: {
      type: "object",
      required: ["tier", "value"],
      properties: {
        tier: {
          type: "string",
          enum: ["source-record", "provisional-fact", "name"],
        },
        value: textSchema,
      },
    },
    scenarioId: idSchema,
    contested: { type: "boolean" },
  },
} as const;

const scenarioElaborationSchema = {
  type: "object",
  required: ["scenarioId", "stage"],
  properties: {
    scenarioId: idSchema,
    stage: {
      type: "string",
      enum: ["hearsay", "actionable-clue", "revelation-crisis"],
    },
    discovery: textSchema,
  },
} as const;

const threadOutcomeProposalSchema = {
  type: "object",
  required: ["result", "reason"],
  properties: {
    threadId: idSchema,
    scenarioId: idSchema,
    goal: { ...textSchema, maxLength: 240 },
    result: {
      type: "string",
      enum: ["achieved", "failed", "abandoned", "cold"],
    },
    reason: textSchema,
    supportingFactIds: {
      type: "array",
      maxItems: 16,
      items: idSchema,
    },
    supportingCommitmentIds: {
      type: "array",
      maxItems: 16,
      items: idSchema,
    },
    unresolvedConsequences: {
      type: "array",
      maxItems: 6,
      items: textSchema,
    },
  },
} as const;

function patchSchema(
  addItemSchema: Record<string, unknown>,
  updateItemSchema: Record<string, unknown>,
) {
  return {
    type: "object",
    required: ["add", "update", "removeIds"],
    properties: {
      add: { type: "array", items: addItemSchema },
      update: { type: "array", items: updateItemSchema },
      removeIds: { type: "array", items: idSchema },
    },
  } as const;
}

const bandSchema = {
  type: "object",
  required: ["id", "label"],
  properties: {
    id: idSchema,
    label: textSchema,
    minimum: { type: "number" },
    maximum: { type: "number" },
  },
} as const;

const placeCuesSchema = {
  type: "array",
  maxItems: MAX_VISUAL_CUES,
  items: {
    type: "string",
    minLength: 1,
    maxLength: MAX_PLACE_VISUAL_CUE_CHARS,
  },
} as const;

export const adventureTurnResponseSchema = {
  oneOf: [
    {
      type: "object",
      required: [
        "kind",
        "narration",
        "visiblePatch",
        "hiddenPatch",
        "revealSecretIds",
        "provisionalFacts",
        "sourceRecordIds",
      ],
      propertyOrdering: [
        "kind",
        "hiddenPatch",
        "revealSecretIds",
        "revealScenarioIds",
        "packageEvents",
        "actorEvents",
        "elaborateScenarios",
        "threadOutcomes",
        "reachedEndingId",
        "clockAdvance",
        "narration",
        "timeAdvance",
        "moveTo",
        "placeCues",
        "personRefs",
        "visiblePatch",
        "provisionalFacts",
        "custodyUpdates",
        "causalCommitments",
        "esserStrikes",
        "sourceRecordIds",
        "suggestedActions",
      ],
      properties: {
        kind: { type: "string", enum: ["complete"] },
        narration: { ...textSchema, maxLength: 2_000 },
        timeAdvance: {
          type: "object",
          required: ["minutes", "cause", "developments"],
          properties: {
            minutes: { type: "integer", minimum: 1, maximum: 43200 },
            cause: textSchema,
            developments: {
              type: "array",
              maxItems: 3,
              items: {
                type: "object",
                required: ["threadId", "text"],
                properties: { threadId: idSchema, text: textSchema },
              },
            },
          },
        },
        clockAdvance: {
          type: "object",
          additionalProperties: false,
          required: ["steps", "cause"],
          properties: {
            steps: { type: "integer", minimum: 1, maximum: 4 },
            cause: { ...textSchema, maxLength: 240 },
          },
        },
        moveTo: {
          type: "object",
          properties: {
            placeId: idSchema,
            name: { ...textSchema, maxLength: 120 },
            relation: textSchema,
            cues: placeCuesSchema,
          },
        },
        placeCues: placeCuesSchema,
        personRefs: {
          type: "array",
          maxItems: 8,
          items: idSchema,
        },
        packageEvents: {
          type: "array",
          maxItems: 8,
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              recordId: idSchema,
              kind: {
                type: "string",
                enum: ["scene", "encounter", "clue", "secret"],
              },
              to: {
                type: "string",
                enum: [
                  "unvisited",
                  "available",
                  "active",
                  "resolved",
                  "altered",
                  "skipped",
                ],
              },
              certainty: { type: "string", enum: ["claimed", "confirmed"] },
              note: { ...textSchema, maxLength: 240 },
              supersedes: idSchema,
            },
            required: ["recordId", "kind", "to", "certainty", "note"],
          },
        },
        actorEvents: {
          type: "array",
          maxItems: 8,
          items: {
            type: "object",
            properties: {
              actorId: idSchema,
              status: {
                type: "string",
                enum: ["present", "absent", "dead"],
              },
              disposition: {
                type: "string",
                enum: ["hostile", "wary", "neutral", "friendly", "allied"],
              },
              fact: { ...textSchema, maxLength: 160 },
              certainty: { type: "string", enum: ["claimed", "confirmed"] },
              note: { ...textSchema, maxLength: 240 },
              supersedes: idSchema,
            },
            required: ["actorId", "certainty", "note"],
          },
        },
        sceneTransition: {
          type: "object",
          properties: {
            sceneId: idSchema,
            title: { ...textSchema, maxLength: 120 },
          },
        },
        visiblePatch: {
          type: "object",
          properties: {
            packageSceneId: idSchema,
            location: { anyOf: [newVisualFactSchema, { type: "null" }] },
            situation: { anyOf: [newSituationSchema, { type: "null" }] },
            objectives: patchSchema(newStateFactSchema, stateFactSchema),
            activeCharacters: patchSchema(
              newActiveCharacterSchema,
              activeCharacterSchema,
            ),
            knownFacts: patchSchema(newStateFactSchema, stateFactSchema),
            relationships: patchSchema(
              newRelationshipSchema,
              relationshipSchema,
            ),
          },
          required: [
            "objectives",
            "activeCharacters",
            "knownFacts",
            "relationships",
          ],
        },
        hiddenPatch: {
          type: "object",
          properties: {
            secrets: patchSchema(newHiddenSecretSchema, hiddenSecretSchema),
            gmThreads: patchSchema(newHiddenThreadSchema, hiddenThreadSchema),
          },
          required: ["secrets", "gmThreads"],
        },
        revealSecretIds: { type: "array", items: { type: "string" } },
        revealScenarioIds: { type: "array", items: idSchema },
        elaborateScenarios: { type: "array", items: scenarioElaborationSchema },
        threadOutcomes: {
          type: "array",
          maxItems: 4,
          items: threadOutcomeProposalSchema,
        },
        reachedEndingId: idSchema,
        provisionalFacts: { type: "array", items: newProvisionalFactSchema },
        custodyUpdates: {
          type: "array",
          maxItems: 8,
          items: custodyUpdateSchema,
        },
        causalCommitments: {
          type: "array",
          maxItems: 4,
          items: newCausalCommitmentSchema,
        },
        sourceRecordIds: { type: "array", items: idSchema },
        esserStrikes: {
          type: "array",
          maxItems: 4,
          items: {
            type: "object",
            properties: {
              target: { type: "string", enum: ["player", "npc"] },
              npcName: textSchema,
              action: { type: "string", enum: ["strike", "recover"] },
              reason: textSchema,
            },
            required: ["target", "action", "reason"],
          },
        },
        suggestedActions: {
          type: "array",
          minItems: 3,
          maxItems: 3,
          items: textSchema,
        },
      },
    },
    {
      type: "object",
      required: ["kind", "uncertainty", "stakes", "sourceRecordIds"],
      propertyOrdering: [
        "kind",
        "setupNarration",
        "uncertainty",
        "stakes",
        "dice",
        "esserCheck",
        "sourceRecordIds",
        "suggestedActions",
      ],
      properties: {
        kind: { type: "string", enum: ["roll-required"] },
        setupNarration: { ...textSchema, maxLength: 2_000 },
        uncertainty: textSchema,
        stakes: textSchema,
        dice: {
          type: "object",
          properties: {
            expression: diceExpressionSchema,
            outcomeBands: { type: "array", items: bandSchema },
          },
          required: ["expression", "outcomeBands"],
        },
        esserCheck: {
          type: "object",
          properties: {
            mode: { type: "string", enum: ["standard", "opposed"] },
            attribute: textSchema,
            skill: textSchema,
            label: textSchema,
            opponent: {
              type: "object",
              properties: {
                name: textSchema,
                bonus: { type: "integer", minimum: 0, maximum: 8 },
              },
              required: ["bonus"],
            },
          },
          required: ["mode", "attribute", "label"],
        },
        sourceRecordIds: { type: "array", items: idSchema },
        suggestedActions: {
          type: "array",
          minItems: 3,
          maxItems: 3,
          items: textSchema,
        },
      },
    },
  ],
} as const;

export interface SchemaContractOptions {
  phase?: "opening" | "action" | "roll-resolution";
  hasPackage?: boolean;
  directorEnabled?: boolean;
  hasScenariosOrThreads?: boolean;
  hasEventClock?: boolean;
  /** ESSER vaults: the model may name a check and declare Strikes (#5841). */
  esser?: boolean;
}

/** Compact TypeScript representation of `adventureTurnResponseSchema` for `systemInstruction`. */
export function formatAdventureTurnResponseSchemaContract(
  options: SchemaContractOptions = {},
): string {
  const {
    phase,
    hasPackage = true,
    directorEnabled = true,
    hasScenariosOrThreads = true,
    hasEventClock = false,
    esser = false,
  } = options;
  const includeRoll = phase !== "roll-resolution";
  const lines = [
    `type Id = string; // non-empty`,
    `type Str = string; // 1..600 chars`,
    `type Source = "canonical" | "provisional" | "revealed-secret";`,
    `type NewFact = { text: Str; source: Source; sourceRecordId?: Id };`,
    `type Fact = { id: Id; text: Str; source: Source; sourceRecordId?: Id };`,
    `type Patch<A, U> = { add: A[]; update: U[]; removeIds: Id[] };`,
    `type FactCues = string[]; // <=${MAX_VISUAL_CUES} items, each 1..${MAX_FACT_VISUAL_CUE_CHARS} chars`,
    `type PlaceCues = string[]; // <=${MAX_VISUAL_CUES} items, each 1..${MAX_PLACE_VISUAL_CUE_CHARS} chars`,
    `type CompleteTurn = {`,
    `  kind: "complete";`,
    `  narration: string; // 1..2000 chars`,
    `  visiblePatch: {`,
    ...(hasPackage ? [`    packageSceneId?: Id;`] : []),
    `    location?: (NewFact & { cues?: FactCues }) | null;`,
    `    situation?: (NewFact & { cues?: FactCues; sceneEvent?: string | null /* 1..${MAX_FACT_VISUAL_CUE_CHARS} chars */ }) | null;`,
    `    objectives: Patch<NewFact, Fact>;`,
    `    activeCharacters: Patch<NewFact & { cues?: FactCues; visualSubject?: "npc" | "monster" }, Fact & { cues?: FactCues; visualSubject?: "npc" | "monster" }>;`,
    `    knownFacts: Patch<NewFact, Fact>;`,
    `    relationships: Patch<NewFact & { subjectId: Id; disposition: Str }, Fact & { subjectId: Id; disposition: Str }>;`,
    `  };`,
    `  hiddenPatch: {`,
    `    secrets: Patch<{ text: Str; status: "hidden" | "revealed"; revealCondition?: Str }, { id: Id; text: Str; status: "hidden" | "revealed"; revealCondition?: Str; revealedOnTurnId?: Id }>;`,
    `    gmThreads: Patch<{ text: Str; status: "hidden" | "revealed"; revealCondition?: Str }, { id: Id; text: Str; status: "hidden" | "revealed"; revealCondition?: Str }>;`,
    `  };`,
    `  revealSecretIds: string[];`,
    ...(hasScenariosOrThreads
      ? [
          `  revealScenarioIds?: Id[];`,
          `  elaborateScenarios?: Array<{ scenarioId: Id; stage: "hearsay" | "actionable-clue" | "revelation-crisis"; discovery?: Str }>;`,
          `  threadOutcomes?: Array<{ threadId?: Id; scenarioId?: Id; goal?: string /* <=240 */; result: "achieved" | "failed" | "abandoned" | "cold"; reason: Str; supportingFactIds?: Id[]; supportingCommitmentIds?: Id[]; unresolvedConsequences?: Str[] }>; // <=4`,
        ]
      : []),
    ...(hasPackage
      ? [
          `  packageEvents?: Array<{ recordId: Id; kind: "scene" | "encounter" | "clue" | "secret"; to: "unvisited" | "available" | "active" | "resolved" | "altered" | "skipped"; certainty: "claimed" | "confirmed"; note: string /* <=240 */; supersedes?: Id }>; // <=8`,
          `  actorEvents?: Array<{ actorId: Id; status?: "present" | "absent" | "dead"; disposition?: "hostile" | "wary" | "neutral" | "friendly" | "allied"; fact?: string /* <=160 */; certainty: "claimed" | "confirmed"; note: string /* <=240 */; supersedes?: Id }>; // <=8`,
          `  sceneTransition?: { sceneId?: Id; title?: string /* <=120 */ };`,
          `  reachedEndingId?: Id;`,
        ]
      : []),
    `  timeAdvance?: { minutes: number /* int 1..43200 */; cause: Str; developments: Array<{ threadId: Id; text: Str }> /* <=3 */ };`,
    ...(hasEventClock
      ? [
          `  clockAdvance?: { steps: number /* int 1..4 */; cause: string /* <=240 */ };`,
        ]
      : []),
    `  moveTo?: { placeId?: Id; name?: string /* <=120 */; relation?: Str; cues?: PlaceCues };`,
    `  placeCues?: PlaceCues;`,
    `  personRefs?: Id[]; // <=8`,
    `  provisionalFacts: Array<{ kind: "person" | "place" | "faction" | "item" | "event" | "clue" | "other"; name: Str; summary: Str; visibility: "player-visible" | "gm-only"; scenarioId?: Id }>;`,
    `  custodyUpdates?: Array<{ item: string /* <=120 */; action: "set" | "clear"; custodian?: string /* <=120 */; visibility: "player-visible" | "gm-only" }>; // <=8`,
    ...(directorEnabled
      ? [
          `  causalCommitments?: Array<{ kind: "motive" | "mechanism" | "identity" | "action" | "link"; commitmentClass: "supporting-explanation" | "belief-testimony" | "speculative-plan"; subject: Str; summary: Str; actorRef?: { tier: "source-record" | "provisional-fact" | "name"; value: Str }; scenarioId?: Id; contested?: boolean }>; // <=4`,
        ]
      : []),
    ...(esser
      ? [
          `  esserStrikes?: Array<{ target: "player" | "npc"; npcName?: string; action: "strike" | "recover"; reason: Str }>; // <=4`,
        ]
      : []),
    `  sourceRecordIds: Id[];`,
    `  suggestedActions?: [Str, Str, Str];`,
    `};`,
  ];
  if (includeRoll) {
    lines.push(
      `type RollRequired = { kind: "roll-required"; setupNarration?: string /* <=2000 */; uncertainty: Str; stakes: Str; dice?: { expression: Str; outcomeBands: Array<{ id: Id; label: Str; minimum?: number; maximum?: number }> }; ${esser ? `esserCheck?: { mode: "standard" | "opposed"; attribute: Str; skill?: Str; label: Str; opponent?: { name?: Str; bonus: number /* int 0..8 */ } }; ` : ""}sourceRecordIds: Id[]; suggestedActions?: [Str, Str, Str] };`,
      `type Response = CompleteTurn | RollRequired;`,
    );
  } else {
    lines.push(`type Response = CompleteTurn;`);
  }
  return lines.join("\n");
}

export interface InvalidAdventureResponseError extends Error {
  validationHint?: string;
}

function summarizeValidationError(cause: unknown): string {
  if (cause instanceof SyntaxError) return "Response was not valid JSON.";
  if (
    cause &&
    typeof cause === "object" &&
    "issues" in cause &&
    Array.isArray((cause as { issues?: unknown[] }).issues)
  ) {
    const issues = (
      cause as {
        issues: Array<{ path?: Array<string | number>; message?: string }>;
      }
    ).issues
      .slice(0, 4)
      .map((issue) => {
        const path =
          issue.path && issue.path.length > 0 ? issue.path.join(".") : "root";
        return `${path}: ${issue.message ?? "invalid"}`;
      });
    if (issues.length > 0) return issues.join("; ").slice(0, 300);
  }
  return "Schema validation failed.";
}

function stripSingleJsonFence(text: string): string {
  const trimmed = text.trim();
  const match = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(trimmed);
  return match ? match[1]!.trim() : trimmed;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function emptyCollectionPatch() {
  return { add: [], update: [], removeIds: [] };
}

/**
 * Fills omitted collection patch buckets (`undefined` only) so low-effort models
 * that skip empty arrays still normalize while malformed non-object values
 * continue failing Zod validation.
 */
function normalizeCollectionPatch(value: unknown): unknown {
  if (value === undefined) return emptyCollectionPatch();
  if (!isPlainObject(value)) return value;
  return {
    ...value,
    add: value.add === undefined ? [] : value.add,
    update: value.update === undefined ? [] : value.update,
    removeIds: value.removeIds === undefined ? [] : value.removeIds,
  };
}

const VISIBLE_PATCH_KEYS = [
  "objectives",
  "activeCharacters",
  "knownFacts",
  "relationships",
] as const;

const HIDDEN_PATCH_KEYS = ["secrets", "gmThreads"] as const;

const COMPLETE_EMPTY_ARRAY_KEYS = [
  "revealSecretIds",
  "provisionalFacts",
  "sourceRecordIds",
] as const;

function normalizePatchRecord(
  patch: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  const normalized: Record<string, unknown> = { ...patch };
  for (const key of keys) {
    normalized[key] = normalizeCollectionPatch(patch[key]);
  }
  return normalized;
}

function defaultOmittedArrays(
  target: Record<string, unknown>,
  keys: readonly string[],
) {
  for (const key of keys) {
    if (target[key] === undefined) {
      target[key] = [];
    }
  }
}

function normalizeCompleteProposal(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const normalized: Record<string, unknown> = { ...raw };
  const hasCompleteCoreFields =
    typeof raw.narration === "string" &&
    raw.narration.trim().length > 0 &&
    isPlainObject(raw.visiblePatch);

  if (isPlainObject(raw.visiblePatch)) {
    normalized.visiblePatch = normalizePatchRecord(
      raw.visiblePatch,
      VISIBLE_PATCH_KEYS,
    );
  }

  if (isPlainObject(raw.hiddenPatch)) {
    normalized.hiddenPatch = normalizePatchRecord(
      raw.hiddenPatch,
      HIDDEN_PATCH_KEYS,
    );
  } else if (raw.hiddenPatch === undefined && hasCompleteCoreFields) {
    normalized.hiddenPatch = {
      secrets: emptyCollectionPatch(),
      gmThreads: emptyCollectionPatch(),
    };
  }

  if (hasCompleteCoreFields) {
    defaultOmittedArrays(normalized, COMPLETE_EMPTY_ARRAY_KEYS);
  }

  return normalized;
}

/**
 * Supplies empty defaults for omitted patch buckets and empty metadata arrays
 * when a model omits empty fields, without synthesizing missing core fields
 * like `narration`, `visiblePatch`, `uncertainty`, or `stakes`.
 */
function normalizeParsedAdventureProposal(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  if (raw.kind === "complete") return normalizeCompleteProposal(raw);
  if (
    raw.kind === "roll-required" &&
    typeof raw.uncertainty === "string" &&
    typeof raw.stakes === "string" &&
    raw.sourceRecordIds === undefined
  ) {
    return { ...raw, sourceRecordIds: [] };
  }
  return raw;
}

export function parseAdventureResponse(text: string): AdventureTurnProposal {
  try {
    return parseTurnProposal(
      normalizeParsedAdventureProposal(JSON.parse(stripSingleJsonFence(text))),
    );
  } catch (cause) {
    const error = new Error(
      "invalid-adventure-response",
    ) as InvalidAdventureResponseError;
    error.validationHint = summarizeValidationError(cause);
    throw error;
  }
}

export function buildAdventureContentInput(
  serialized: string,
  reasoningEffort?: AdventureGenerationOptions["reasoningEffort"],
) {
  return {
    contents: [{ role: "user", parts: [{ text: serialized }] }],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: adventureTurnResponseSchema,
    },
    ...(reasoningEffort !== undefined ? { reasoningEffort } : {}),
  };
}

export function isInvalidAdventureResponse(
  error: unknown,
): error is InvalidAdventureResponseError {
  return (
    error instanceof Error && error.message === "invalid-adventure-response"
  );
}
