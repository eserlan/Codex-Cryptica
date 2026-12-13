import { z } from "zod";

export const MAGIC_DESIGN_INTENTS = ["hard", "soft", "hybrid"] as const;
export type MagicDesignIntent = (typeof MAGIC_DESIGN_INTENTS)[number];

export interface MagicIntentMetadata {
  id: MagicDesignIntent;
  label: string;
  tagline: string;
  summary: string;
  whatMattersMost: string;
  commonPitfall: string;
}

export const MAGIC_INTENT_METADATA: Record<
  MagicDesignIntent,
  MagicIntentMetadata
> = {
  hard: {
    id: "hard",
    label: "Hard magic",
    tagline: "Predictable rules, clear limits, and fair problem-solving",
    summary:
      "Characters, readers, and players understand what magic can do, what it costs, and where it stops, so problems are solved through ingenuity inside the rules.",
    whatMattersMost:
      "Explicit limits, tangible costs, exploit resistance, and clear expectations before magic solves a crisis.",
    commonPitfall:
      "Leaving loopholes or limitless scaling undefined until a late scene needs an easy rescue.",
  },
  soft: {
    id: "soft",
    label: "Soft magic",
    tagline: "Atmospheric wonder, mystery, and thematic weight",
    summary:
      "Exact mechanics remain deliberately veiled so magic evokes awe, dread, or moral consequence rather than acting as a predictable toolkit.",
    whatMattersMost:
      "Distinct identity, emotional stakes, narrative purpose, and visible consequences on people and institutions.",
    commonPitfall:
      "Using mysterious magic to bail protagonists out of trouble cleanly, or over-specifying mechanics until the mystery evaporates.",
  },
  hybrid: {
    id: "hybrid",
    label: "Hybrid magic",
    tagline: "Reliable everyday craft beside dangerous unknowns",
    summary:
      "Practitioners rely on well-understood boundaries for routine work, while deeper rituals, anomalies, or sources stay unpredictable and perilous.",
    whatMattersMost:
      "A clear seam between the reliable ruleset and the mysterious frontier so neither players nor readers feel cheated.",
    commonPitfall:
      "Blurring the boundary until every limitation looks arbitrary whenever the plot shifts.",
  },
};

export const MAGIC_DIMENSION_IDS = [
  "identity",
  "consistency",
  "limits",
  "cost",
  "exploits",
  "access",
  "progression",
  "world-consequences",
  "narrative-purpose",
  "clarity",
] as const;

export type MagicDimensionId = (typeof MAGIC_DIMENSION_IDS)[number];

export const MAGIC_DIMENSION_STATUSES = [
  "fit",
  "needs-revision",
  "untested",
  "na",
] as const;

export type MagicDimensionStatus = (typeof MAGIC_DIMENSION_STATUSES)[number];

export const MAGIC_STATUS_LABELS: Record<MagicDimensionStatus, string> = {
  fit: "Fit",
  "needs-revision": "Needs revision",
  untested: "Untested",
  na: "N/A",
};

export interface MagicDimensionDefinition {
  id: MagicDimensionId;
  title: string;
  shortPrompt: string;
  evidenceHint: string;
  openQuestionsHint: string;
  revisionActionHint: string;
  softNaNatural: boolean;
  intentGuidance: Record<MagicDesignIntent, string>;
}

export const MAGIC_DIMENSIONS: readonly MagicDimensionDefinition[] = [
  {
    id: "identity",
    title: "Identity",
    shortPrompt:
      "What gives this magic a distinct silhouette, sensory texture, and logic rather than feeling like a generic spell list?",
    evidenceHint:
      "Quote the core mechanism, sensory cues, or taboos that make it recognisable in one scene.",
    openQuestionsHint:
      "Could another fantasy setting swap this in unchanged, or does it belong uniquely to this world?",
    revisionActionHint:
      "Anchor one signature visual, material, or ritual detail in how casting starts and resolves.",
    softNaNatural: false,
    intentGuidance: {
      hard: "Distinctive rules and sensory cues help readers track what is happening at a glance.",
      soft: "Sensory atmosphere, folklore, and uncanny signs carry the whole weight when rules stay hidden.",
      hybrid:
        "Contrast the crisp craft of everyday practice against the strange signature of deeper magic.",
    },
  },
  {
    id: "consistency",
    title: "Consistency",
    shortPrompt:
      "Do outcomes, exceptions, and on-page or at-table rulings obey the premises you already established?",
    evidenceHint:
      "Note places where past scenes or rules agree, or where an exception still follows a deeper rule.",
    openQuestionsHint:
      "Does any planned scene rely on magic breaking one of its own stated constraints?",
    revisionActionHint:
      "Reconcile conflicting precedents or explicitly frame the apparent exception in the rules.",
    softNaNatural: false,
    intentGuidance: {
      hard: "Every exception must trace back to an established rule or limitation.",
      soft: "You do not need rigid formulae, yet the emotional logic and tone should not contradict earlier warnings.",
      hybrid:
        "Keep the known tier strictly consistent while signalling clearly when deeper magic breaks ordinary expectations.",
    },
  },
  {
    id: "limits",
    title: "Limits",
    shortPrompt:
      "What can magic never achieve, where does it fail or stall, and what interrupts a practitioner mid-act?",
    evidenceHint:
      "List hard prohibitions, range/time ceilings, materials that block it, or conditions that interrupt it.",
    openQuestionsHint:
      "What happens when someone tries to force magic past its edge or cast under pressure?",
    revisionActionHint:
      "Name at least two absolute impossibilities and one practical way opponents can interrupt or counter it.",
    softNaNatural: false,
    intentGuidance: {
      hard: "Clear hard edges are essential so problem-solving feels earned and bounded.",
      soft: "You need not publish a rules manual, though knowing privately what magic will never fix keeps stakes intact.",
      hybrid:
        "Define crisp ceilings for reliable magic and mark where crossing them enters hazardous territory.",
    },
  },
  {
    id: "cost",
    title: "Cost",
    shortPrompt:
      "What tangible price, risk, or trade-off does working magic demand, and does that cost actually steer choices?",
    evidenceHint:
      "Record material consumption, bodily toll, social exposure, time, or collateral harm.",
    openQuestionsHint:
      "Is the cost trivialised by wealth, resting overnight, or shifting harm onto strangers?",
    revisionActionHint:
      "Tie the cost to something characters genuinely hate losing in the middle of a crisis.",
    softNaNatural: true,
    intentGuidance: {
      hard: "Make costs concrete enough that practitioners weigh whether casting is worth the price.",
      soft: "If exact fuel mechanics would flatten the mood, N/A can fit — provided magic carries thematic weight or dread rather than free rescue.",
      hybrid:
        "Pair routine, manageable prices on minor craft with steep, irreversible bargains on deep power.",
    },
  },
  {
    id: "exploits",
    title: "Exploits",
    shortPrompt:
      "If clever characters or players treat this magic ruthlessly, where can they stretch, stack, or trivialise problems?",
    evidenceHint:
      "Document stress tests against travel, communication, wealth, murder mysteries, and combat.",
    openQuestionsHint:
      "Could someone automate, relay, or farm this effect on an industrial scale?",
    revisionActionHint:
      "Add saturation limits, interference rules, or economic bottlenecks where cheap exploits appear.",
    softNaNatural: true,
    intentGuidance: {
      hard: "Stress-testing loopholes is vital here; an obvious exploit undermines hard-magic tension.",
      soft: "Often N/A when practitioners cannot reliably invoke or commodify magic at will — still check that protagonists cannot treat it as a safe button.",
      hybrid:
        "Audit the predictable half thoroughly for exploits; ensure the mysterious half cannot be farmed reliably.",
    },
  },
  {
    id: "access",
    title: "Access",
    shortPrompt:
      "Who can wield or hire this magic, what gates entry, and why does society have the number of users it has?",
    evidenceHint:
      "Describe aptitude, training time, guild charters, lineage, or scarce catalysts.",
    openQuestionsHint:
      "If anyone can learn it safely, why are not most trades and armies built around it?",
    revisionActionHint:
      "Clarify the bottleneck — talent, tuition, legality, mortality, or reagent supply — that controls prevalence.",
    softNaNatural: false,
    intentGuidance: {
      hard: "Clear prerequisites explain who holds leverage at the table or in the plot.",
      soft: "Even without formal rules, the story needs to know why ordinary folk fear, revere, or lack access to it.",
      hybrid:
        "Separate common, regulated licences or craft tools from forbidden or rare deeper access.",
    },
  },
  {
    id: "progression",
    title: "Progression",
    shortPrompt:
      "How do practitioners grow, specialise, plateau, or burn out over time?",
    evidenceHint:
      "Note what separates a novice from a veteran — breadth, tolerance, political trust, or mounting scars.",
    openQuestionsHint:
      "Does advancement erase earlier weaknesses or introduce sharper, harder-to-manage risks?",
    revisionActionHint:
      "Define whether growth widens options, raises danger, or stays intentionally flat (or N/A).",
    softNaNatural: true,
    intentGuidance: {
      hard: "If characters level up or master new techniques, clarify what unlocks growth and what stays locked.",
      soft: "Often deliberate N/A when magic is an external force or mystery rather than a skill tree.",
      hybrid:
        "Track craft mastery in the reliable tier while letting deep power carry escalating corruption or debt.",
    },
  },
  {
    id: "world-consequences",
    title: "World consequences",
    shortPrompt:
      "How have laws, architecture, trade, warfare, and everyday suspicion adapted to this magic being real?",
    evidenceHint:
      "Point to concrete institutions, countermeasures, black markets, or customs shaped by magic.",
    openQuestionsHint:
      "If you removed magic from the city or campaign map, would daily institutions still behave identically?",
    revisionActionHint:
      "Add two visible countermeasures or civic adaptations that ordinary non-magical people rely on.",
    softNaNatural: false,
    intentGuidance: {
      hard: "Predictable capabilities always reshape commerce, policing, fortifications, and warfare.",
      soft: "Even rare, mysterious magic leaves superstitions, shrines, laws, or quiet dread in its wake.",
      hybrid:
        "Show mundane civic infrastructure built around routine magic alongside taboos guarding the deep frontier.",
    },
  },
  {
    id: "narrative-purpose",
    title: "Narrative purpose",
    shortPrompt:
      "Does the magic actually produce the dramatic tension, dilemmas, and table choices you wanted in your design goal?",
    evidenceHint:
      "Connect specific rules or costs directly to the conflicts, dilemmas, or mood you stated above.",
    openQuestionsHint:
      "Does magic resolve tension too neatly instead of forcing an interesting trade-off?",
    revisionActionHint:
      "Trim rules that add bookkeeping without conflict, and sharpen the rule that creates the hardest choice.",
    softNaNatural: false,
    intentGuidance: {
      hard: "Hard rules earn their complexity when they set up clever reversals and costly choices.",
      soft: "Soft magic succeeds when every appearance deepens wonder, peril, or thematic stakes rather than acting as convenience.",
      hybrid:
        "Check that the reliable half empowers player/character agency while the mysterious half drives risk and awe.",
    },
  },
  {
    id: "clarity",
    title: "Clarity",
    shortPrompt:
      "Can players, readers, and the GM understand what is possible, risky, or forbidden without stopping a scene for a lecture?",
    evidenceHint:
      "Show how a stranger grasps the core rule in play or prose through action rather than a glossary dump.",
    openQuestionsHint:
      "Which rule or edge case consistently confuses test readers or players at the table?",
    revisionActionHint:
      "Distil the player-facing rules to three plain sentences or one observable example scene.",
    softNaNatural: false,
    intentGuidance: {
      hard: "Clarity of boundaries and risks before a crisis is mandatory so payoffs feel earned.",
      soft: "Mechanisms can stay obscure, but the stakes, mood, and warning signs must still read clearly.",
      hybrid:
        "Make the reliable ruleset crystal clear on one sheet so players recognise immediately when they step off the map.",
    },
  },
] as const;

const DIMENSION_BY_ID = new Map<MagicDimensionId, MagicDimensionDefinition>(
  MAGIC_DIMENSIONS.map((dimension) => [dimension.id, dimension]),
);

export function getMagicDimension(
  id: MagicDimensionId,
): MagicDimensionDefinition {
  const dimension = DIMENSION_BY_ID.get(id);
  if (!dimension) {
    throw new Error(`Unknown magic system dimension: ${String(id)}`);
  }
  return dimension;
}

export const MAGIC_LIMITS = {
  name: 120,
  genreTone: 120,
  premiseAndRules: 5000,
  storyOrTableGoal: 3000,
  dimensionField: 2000,
} as const;

export const MagicDesignIntentSchema = z.enum(MAGIC_DESIGN_INTENTS);
export const MagicDimensionIdSchema = z.enum(MAGIC_DIMENSION_IDS);
export const MagicDimensionStatusSchema = z.enum(MAGIC_DIMENSION_STATUSES);

export const MagicSystemProfileSchema = z.object({
  name: z.string().max(MAGIC_LIMITS.name).default(""),
  intent: MagicDesignIntentSchema.default("hybrid"),
  genreTone: z.string().max(MAGIC_LIMITS.genreTone).default(""),
  premiseAndRules: z.string().max(MAGIC_LIMITS.premiseAndRules).default(""),
  storyOrTableGoal: z.string().max(MAGIC_LIMITS.storyOrTableGoal).default(""),
});
export type MagicSystemProfile = z.infer<typeof MagicSystemProfileSchema>;

export const MagicDimensionAssessmentSchema = z.object({
  status: MagicDimensionStatusSchema.default("untested"),
  evidence: z.string().max(MAGIC_LIMITS.dimensionField).default(""),
  openQuestions: z.string().max(MAGIC_LIMITS.dimensionField).default(""),
  revisionAction: z.string().max(MAGIC_LIMITS.dimensionField).default(""),
  acceptedQuirk: z.string().max(MAGIC_LIMITS.dimensionField).default(""),
});
export type MagicDimensionAssessment = z.infer<
  typeof MagicDimensionAssessmentSchema
>;

export type MagicDimensionsRecord = Record<
  MagicDimensionId,
  MagicDimensionAssessment
>;

export function createEmptyDimensionAssessment(): MagicDimensionAssessment {
  return {
    status: "untested",
    evidence: "",
    openQuestions: "",
    revisionAction: "",
    acceptedQuirk: "",
  };
}

export function createEmptyDimensionsRecord(): MagicDimensionsRecord {
  const record = {} as MagicDimensionsRecord;
  for (const id of MAGIC_DIMENSION_IDS) {
    record[id] = createEmptyDimensionAssessment();
  }
  return record;
}

const VALID_DIMENSION_ID_SET = new Set<string>(MAGIC_DIMENSION_IDS);

function collectValidDimensionIds(
  rawIds: readonly string[] | undefined,
): MagicDimensionId[] {
  if (!Array.isArray(rawIds)) return [];
  const seen = new Set<MagicDimensionId>();
  const result: MagicDimensionId[] = [];
  for (const candidate of rawIds) {
    if (!VALID_DIMENSION_ID_SET.has(candidate)) continue;
    const id = candidate as MagicDimensionId;
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

/** Ensures `priorityOrder` always holds each canonical dimension exactly once. */
export function normalizePriorityOrder(
  rawOrder: readonly string[] | undefined,
): MagicDimensionId[] {
  const result = collectValidDimensionIds(rawOrder);
  const seen = new Set(result);
  for (const id of MAGIC_DIMENSION_IDS) {
    if (!seen.has(id)) {
      result.push(id);
    }
  }
  return result;
}

/** Dedupes pinned priority IDs against canonical dimension IDs. */
export function normalizePinnedPriorities(
  rawPinned: readonly string[] | undefined,
): MagicDimensionId[] {
  return collectValidDimensionIds(rawPinned);
}

const RawDimensionsSchema = z
  .record(z.string(), z.unknown())
  .optional()
  .default({});

export const MagicEvaluationSchema = z.object({
  version: z.literal(1),
  profile: MagicSystemProfileSchema,
  dimensions: RawDimensionsSchema,
  priorityOrder: z.array(z.string()).optional(),
  pinnedPriorities: z.array(z.string()).optional(),
});

export interface MagicEvaluation {
  version: 1;
  profile: MagicSystemProfile;
  dimensions: MagicDimensionsRecord;
  priorityOrder: MagicDimensionId[];
  pinnedPriorities: MagicDimensionId[];
}

export function createEmptyMagicEvaluation(): MagicEvaluation {
  return {
    version: 1,
    profile: {
      name: "",
      intent: "hybrid",
      genreTone: "",
      premiseAndRules: "",
      storyOrTableGoal: "",
    },
    dimensions: createEmptyDimensionsRecord(),
    priorityOrder: [...MAGIC_DIMENSION_IDS],
    pinnedPriorities: [],
  };
}

/**
 * Validates and normalises a persisted or imported evaluation object.
 * Returns `null` when the payload is structurally invalid rather than
 * accepting partial garbage or polluting prototypes.
 */
export function parseMagicEvaluationDraft(
  raw: unknown,
): MagicEvaluation | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const parsed = MagicEvaluationSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }

  const rawDimensions = parsed.data.dimensions;
  const dimensions = createEmptyDimensionsRecord();
  for (const id of MAGIC_DIMENSION_IDS) {
    if (!Object.hasOwn(rawDimensions, id)) continue;
    const dimParsed = MagicDimensionAssessmentSchema.safeParse(
      rawDimensions[id],
    );
    if (!dimParsed.success) {
      return null;
    }
    dimensions[id] = dimParsed.data;
  }

  return {
    version: 1,
    profile: parsed.data.profile,
    dimensions,
    priorityOrder: normalizePriorityOrder(parsed.data.priorityOrder),
    pinnedPriorities: normalizePinnedPriorities(parsed.data.pinnedPriorities),
  };
}

/**
 * Moves a dimension one step up or down in `priorityOrder`.
 * When `visibleIds` is supplied, swaps with the adjacent item in the visible
 * queue so reordering skips over hidden dimensions cleanly.
 */
export function movePriorityItem(
  order: readonly MagicDimensionId[],
  id: MagicDimensionId,
  direction: "up" | "down",
  visibleIds?: readonly MagicDimensionId[],
): MagicDimensionId[] {
  const normalized = normalizePriorityOrder(order);
  const pool =
    visibleIds && visibleIds.length > 0
      ? normalized.filter((item) => visibleIds.includes(item))
      : normalized;
  const visibleIndex = pool.indexOf(id);
  if (visibleIndex === -1) return normalized;

  const swapVisibleIndex =
    direction === "up" ? visibleIndex - 1 : visibleIndex + 1;
  if (swapVisibleIndex < 0 || swapVisibleIndex >= pool.length) {
    return normalized;
  }

  const partnerId = pool[swapVisibleIndex];
  const indexA = normalized.indexOf(id);
  const indexB = normalized.indexOf(partnerId);
  if (indexA === -1 || indexB === -1) return normalized;

  const next = [...normalized];
  next[indexA] = partnerId;
  next[indexB] = id;
  return next;
}

export function hasMagicEvaluationContent(
  evaluation: MagicEvaluation,
): boolean {
  const { profile, dimensions } = evaluation;
  if (
    profile.name.trim() ||
    profile.genreTone.trim() ||
    profile.premiseAndRules.trim() ||
    profile.storyOrTableGoal.trim()
  ) {
    return true;
  }
  return MAGIC_DIMENSION_IDS.some((id) => {
    const dim = dimensions[id];
    return (
      dim.status !== "untested" ||
      dim.evidence.trim().length > 0 ||
      dim.openQuestions.trim().length > 0 ||
      dim.revisionAction.trim().length > 0 ||
      dim.acceptedQuirk.trim().length > 0
    );
  });
}

/** Strips Markdown/HTML media embeds so saved or exported text stays safe. */
export function stripUntrustedMedia(text: string): string {
  let clean = text
    .replace(/!\[([^\]]*)\]\((?:[^()\s]+|\([^()\s]*\)|[^)])*\)/g, "$1")
    .replace(/!\[([^\]]*)\]\[[^\]]*\]/g, "$1")
    .replace(/@import\b[^;\n]*(?:;|$)/gi, "");

  for (let pass = 0; pass < 4; pass += 1) {
    const next = clean.replace(
      /<\/?(?:img|video|audio|source|iframe|picture|svg|object|embed|script|style|link)\b[^>]*>/gi,
      "",
    );
    if (next === clean) break;
    clean = next;
  }
  return clean;
}
