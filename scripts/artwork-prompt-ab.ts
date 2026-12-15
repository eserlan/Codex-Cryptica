/**
 * A/B evaluation harness for #5975 (v2 identity+assembly baseline vs v3
 * single-call LLM-authored portrait prompts with collection-aware context).
 *
 * Usage:
 *   bun scripts/artwork-prompt-ab.ts                     # offline deterministic dry-run
 *   bun scripts/artwork-prompt-ab.ts --live              # live A/B against OpenAI / Gemini
 *   bun scripts/artwork-prompt-ab.ts --live --dev-vars path/to/.dev.vars
 *   bun scripts/artwork-prompt-ab.ts --live --provider gemini-flash-lite --json
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type {
  AdminNpcVisualIdentity,
  ProposalIdentityContextData,
} from "../packages/schema/src/admin-artwork";
import {
  buildNpcSubjectText,
  extractExplicitAncestry,
  getNpcVisualIdentityJsonSchema,
  validateNpcPortraitEnrichment,
  validateNpcVisualIdentity,
} from "../packages/schema/src/npc-portrait-identity";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";
import type { ArtworkAsset } from "../packages/adventure-artwork-engine/src/catalogue";
import {
  assembleNpcPortraitPrompt,
  buildPortraitCollectionSummary,
  planNpcPortraitComposition,
  summarizeNpcVisualIdentity,
  type PortraitProposalInput,
} from "../packages/adventure-artwork-engine/src/curation";
import type { AdminArtworkEnv } from "../apps/workers/oracle-proxy/src/admin-artwork";
import { enrichNpcVisualIdentity } from "../apps/workers/oracle-proxy/src/admin-artwork-identity";
import { MODEL_REGISTRY } from "../apps/workers/oracle-proxy/src/llm/registry";
import { createProviderResolver } from "../apps/workers/oracle-proxy/src/llm/provider-resolver";

export interface AbSampleSpec {
  readonly id: string;
  readonly group: string;
  readonly proposal: PortraitProposalInput;
  readonly variantIndex?: number;
}

export interface AbRunRecord {
  readonly sampleId: string;
  readonly condition: "v2-baseline" | "v3-no-context" | "v3-with-context";
  readonly prompt: string;
  readonly identity: AdminNpcVisualIdentity | null;
  readonly validEnrichment: boolean;
  readonly issues: readonly string[];
  readonly duplicateClauses: number;
  readonly punctuationArtefacts: number;
  readonly rawTokenDumps: number;
  readonly repaired: boolean;
  readonly fallback: boolean;
  readonly modelKey: string;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly estimatedUsd: number;
  readonly latencyMs: number;
}

export interface AbConditionSummary {
  readonly condition: AbRunRecord["condition"];
  readonly count: number;
  readonly promptLength: {
    readonly min: number;
    readonly median: number;
    readonly mean: number;
    readonly max: number;
  };
  readonly enrichmentValidRate: number;
  readonly duplicateClauseRate: number;
  readonly punctuationArtefactCount: number;
  readonly rawTokenDumpCount: number;
  readonly nonLockedMotifCounts: {
    readonly scarOrMark: number;
    readonly auburn: number;
    readonly olive: number;
    readonly amberEyes: number;
    readonly braid: number;
    readonly thirties: number;
    readonly freckles: number;
    readonly sunburst: number;
  };
  readonly identityCollisions: number;
  readonly repairRetryRate: number;
  readonly fallbackRate: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly estimatedUsd: number;
  readonly latencyMs: { readonly p50: number; readonly p95: number };
}

function makeIdentityContext(
  overrides: Partial<ProposalIdentityContextData["facets"]> = {},
): ProposalIdentityContextData {
  const unspecifiedList = {
    requirement: "unknown" as const,
    values: [] as string[],
    status: "unspecified" as const,
  };
  const unspecifiedSingle = {
    requirement: "unknown" as const,
    value: null,
    status: "unspecified" as const,
  };
  return {
    version: 1,
    variantMode: "requested-identity",
    signalOrigin: "public-generator",
    representativeVariantSuggested: false,
    nonDeterministicContext: true,
    facets: {
      nationality: unspecifiedList,
      culturalHeritage: unspecifiedList,
      complexion: unspecifiedSingle,
      hairColour: unspecifiedList,
      hairTexture: unspecifiedSingle,
      ...overrides,
    },
  };
}

export const MATCHED_CORPUS: readonly AbSampleSpec[] = [
  {
    id: "dragonborn-noble",
    group: "issue-5975-initial",
    proposal: {
      key: "npc:fantasy:dragonborn+noble:male+aged",
      type: "npc",
      genre: "fantasy",
      archetype: "dragonborn+noble",
      requiredPrimary: ["dragonborn", "noble"],
      requiredDemographic: ["male", "aged"],
      optionalCues: [],
    },
  },
  {
    id: "half-elf-warrior",
    group: "issue-5975-initial",
    proposal: {
      key: "npc:fantasy:half-elf+warrior:male+adult",
      type: "npc",
      genre: "fantasy",
      archetype: "half-elf+warrior",
      requiredPrimary: ["half-elf", "warrior"],
      requiredDemographic: ["male", "adult"],
      optionalCues: ["armoured"],
    },
  },
  {
    id: "tiefling-cleric",
    group: "issue-5975-initial",
    proposal: {
      key: "npc:fantasy:tiefling+cleric:female+adult",
      type: "npc",
      genre: "fantasy",
      archetype: "tiefling+cleric",
      requiredPrimary: ["tiefling", "cleric"],
      requiredDemographic: ["female", "adult"],
      optionalCues: [],
    },
  },
  {
    id: "tiefling-rogue-androgynous",
    group: "issue-5975-initial",
    proposal: {
      key: "npc:fantasy:tiefling+rogue:androgynous+adult",
      type: "npc",
      genre: "fantasy",
      archetype: "tiefling+rogue",
      requiredPrimary: ["tiefling", "rogue"],
      requiredDemographic: ["androgynous", "adult"],
      optionalCues: ["cloak"],
    },
  },
  {
    id: "tiefling-rogue-female",
    group: "issue-5975-initial",
    proposal: {
      key: "npc:fantasy:tiefling+rogue:female+adult",
      type: "npc",
      genre: "fantasy",
      archetype: "tiefling+rogue",
      requiredPrimary: ["tiefling", "rogue"],
      requiredDemographic: ["female", "adult"],
      optionalCues: ["hooded"],
    },
  },
  {
    id: "halfling-cleric-a",
    group: "issue-5975-initial",
    variantIndex: 0,
    proposal: {
      key: "npc:fantasy:halfling+cleric:female+adult:a",
      type: "npc",
      genre: "fantasy",
      archetype: "halfling+cleric",
      requiredPrimary: ["halfling", "cleric"],
      requiredDemographic: ["female", "adult"],
      optionalCues: ["lantern"],
    },
  },
  {
    id: "halfling-cleric-b",
    group: "issue-5975-initial",
    variantIndex: 1,
    proposal: {
      key: "npc:fantasy:halfling+cleric:female+adult:b",
      type: "npc",
      genre: "fantasy",
      archetype: "halfling+cleric",
      requiredPrimary: ["halfling", "cleric"],
      requiredDemographic: ["female", "adult"],
      optionalCues: ["apron", "herbs", "bench"],
    },
  },
  {
    id: "half-elf-rogue-pirate-cord",
    group: "half-elf-rogues",
    proposal: {
      key: "npc:pirate:half-elf+rogue:female+adult:cord",
      type: "npc",
      genre: "pirate",
      archetype: "half-elf+rogue",
      requiredPrimary: ["half-elf", "rogue"],
      requiredDemographic: ["female", "adult"],
      optionalCues: ["cord", "knot", "cutlass"],
    },
  },
  {
    id: "half-elf-rogue-pirate-lockpicks",
    group: "half-elf-rogues",
    proposal: {
      key: "npc:pirate:half-elf+rogue:female+adult:lockpicks",
      type: "npc",
      genre: "pirate",
      archetype: "half-elf+rogue",
      requiredPrimary: ["half-elf", "rogue"],
      requiredDemographic: ["female", "adult"],
      optionalCues: ["lockpicks", "coat"],
    },
  },
  {
    id: "half-elf-rogue-fantasy",
    group: "half-elf-rogues",
    proposal: {
      key: "npc:fantasy:half-elf+rogue:female+adult:base",
      type: "npc",
      genre: "fantasy",
      archetype: "half-elf+rogue",
      requiredPrimary: ["half-elf", "rogue"],
      requiredDemographic: ["female", "adult"],
      optionalCues: [],
    },
  },
  {
    id: "apolonia-filipino-accountant",
    group: "identity-context",
    proposal: {
      key: "npc:contemporary:forensic-accountant:filipino",
      type: "npc",
      genre: "contemporary",
      archetype: "forensic-accountant",
      requiredPrimary: ["forensic-accountant"],
      requiredDemographic: ["adult", "female"],
      optionalCues: [],
      identityContext: makeIdentityContext({
        nationality: {
          requirement: "requested",
          values: ["filipino"],
          status: "explicit",
        },
      }),
    },
  },
  {
    id: "explicit-dark-brown-coily",
    group: "identity-context",
    proposal: {
      key: "npc:contemporary:official:explicit",
      type: "npc",
      genre: "contemporary",
      archetype: "official",
      requiredPrimary: ["official"],
      requiredDemographic: ["adult", "female"],
      optionalCues: [],
      identityContext: makeIdentityContext({
        complexion: {
          requirement: "requested",
          value: "dark-brown",
          status: "explicit",
        },
        hairColour: {
          requirement: "requested",
          values: ["black"],
          status: "explicit",
        },
        hairTexture: {
          requirement: "requested",
          value: "coily",
          status: "explicit",
        },
      }),
    },
  },
  {
    id: "mixed-heritage-elf-scholar",
    group: "identity-context",
    proposal: {
      key: "npc:fantasy:elf+scholar:mixed",
      type: "npc",
      genre: "fantasy",
      archetype: "elf+scholar",
      requiredPrimary: ["elf", "scholar"],
      requiredDemographic: ["female", "adult"],
      optionalCues: ["spectacles"],
      identityContext: makeIdentityContext({
        nationality: {
          requirement: "requested",
          values: ["british"],
          status: "explicit",
        },
        culturalHeritage: {
          requirement: "requested",
          values: ["filipino", "nigerian"],
          status: "explicit",
        },
      }),
    },
  },
  {
    id: "dwarf-smith-bearded",
    group: "fantasy-roles",
    proposal: {
      key: "npc:fantasy:dwarf+smith:male+middle-aged",
      type: "npc",
      genre: "fantasy",
      archetype: "dwarf+smith",
      requiredPrimary: ["dwarf", "smith"],
      requiredDemographic: ["male", "middle-aged"],
      optionalCues: ["bearded", "apron"],
    },
  },
  {
    id: "orc-guard-armoured",
    group: "fantasy-roles",
    proposal: {
      key: "npc:fantasy:orc+guard:male+adult",
      type: "npc",
      genre: "fantasy",
      archetype: "orc+guard",
      requiredPrimary: ["orc", "guard"],
      requiredDemographic: ["male", "adult"],
      optionalCues: ["armoured"],
    },
  },
  {
    id: "cyberpunk-hacker",
    group: "tech-roles",
    proposal: {
      key: "npc:cyberpunk:hacker:androgynous+young",
      type: "npc",
      genre: "cyberpunk",
      archetype: "hacker",
      requiredPrimary: ["hacker"],
      requiredDemographic: ["androgynous", "young"],
      optionalCues: ["neon-lit"],
    },
  },
  {
    id: "cyberpunk-fixer",
    group: "tech-roles",
    proposal: {
      key: "npc:cyberpunk:fixer:female+middle-aged",
      type: "npc",
      genre: "cyberpunk",
      archetype: "fixer",
      requiredPrimary: ["fixer"],
      requiredDemographic: ["female", "middle-aged"],
      optionalCues: [],
    },
  },
  {
    id: "cyberpunk-solo-scarred",
    group: "tech-roles",
    proposal: {
      key: "npc:cyberpunk:solo:male+adult",
      type: "npc",
      genre: "cyberpunk",
      archetype: "solo",
      requiredPrimary: ["solo"],
      requiredDemographic: ["male", "adult"],
      optionalCues: ["scarred"],
    },
  },
  {
    id: "scifi-medic",
    group: "tech-roles",
    proposal: {
      key: "npc:science-fiction:medic:female+adult",
      type: "npc",
      genre: "science-fiction",
      archetype: "medic",
      requiredPrimary: ["medic"],
      requiredDemographic: ["female", "adult"],
      optionalCues: [],
    },
  },
  {
    id: "scifi-engineer",
    group: "tech-roles",
    proposal: {
      key: "npc:science-fiction:engineer:male+aged",
      type: "npc",
      genre: "science-fiction",
      archetype: "engineer",
      requiredPrimary: ["engineer"],
      requiredDemographic: ["male", "aged"],
      optionalCues: [],
    },
  },
  {
    id: "horror-cultist",
    group: "horror-roles",
    proposal: {
      key: "npc:horror:cultist:androgynous+adult",
      type: "npc",
      genre: "horror",
      archetype: "cultist",
      requiredPrimary: ["cultist"],
      requiredDemographic: ["androgynous", "adult"],
      optionalCues: ["candlelit"],
    },
  },
  {
    id: "horror-scholar",
    group: "horror-roles",
    proposal: {
      key: "npc:horror:scholar:female+aged",
      type: "npc",
      genre: "horror",
      archetype: "scholar",
      requiredPrimary: ["scholar"],
      requiredDemographic: ["female", "aged"],
      optionalCues: [],
    },
  },
  {
    id: "pirate-official",
    group: "pirate-roles",
    proposal: {
      key: "npc:pirate:official:androgynous+adult",
      type: "npc",
      genre: "pirate",
      archetype: "official",
      requiredPrimary: ["official"],
      requiredDemographic: ["androgynous", "adult"],
      optionalCues: [],
    },
  },
  {
    id: "fantasy-elf-bard",
    group: "fantasy-roles",
    proposal: {
      key: "npc:fantasy:elf+bard:male+young",
      type: "npc",
      genre: "fantasy",
      archetype: "elf+bard",
      requiredPrimary: ["elf", "bard"],
      requiredDemographic: ["male", "young"],
      optionalCues: [],
    },
  },
];

export const HALF_ELF_ROGUE_BATCH_PROPOSAL: PortraitProposalInput = {
  key: "npc:fantasy:half-elf+rogue:female+adult",
  type: "npc",
  genre: "fantasy",
  archetype: "half-elf+rogue",
  requiredPrimary: ["half-elf", "rogue"],
  requiredDemographic: ["female", "adult"],
  optionalCues: [],
};

function buildV2IdentitySchema(): Record<string, unknown> {
  const props = getNpcVisualIdentityJsonSchema().properties as {
    identity: Record<string, unknown>;
  };
  return structuredClone(props.identity);
}

function parseEnvLine(rawLine: string, out: Record<string, string>): void {
  const line = rawLine.trim();
  const eq = line.indexOf("=");
  if (!line || line.startsWith("#") || eq <= 0) return;
  const key = line.slice(0, eq).trim();
  out[key] = line
    .slice(eq + 1)
    .trim()
    .replace(/^["']|["']$/g, "");
}

export function loadDevVars(devVarsPath?: string): Record<string, string> {
  const candidates = [devVarsPath, process.env.DEV_VARS_PATH].concat(
    resolve(process.cwd(), "apps/workers/oracle-proxy/.dev.vars"),
  );
  const path = candidates.find((p) => p && existsSync(p));
  if (!path) return {};
  const out: Record<string, string> = {};
  for (const rawLine of readFileSync(path, "utf8").split(/\r?\n/)) {
    parseEnvLine(rawLine, out);
  }
  return out;
}

const DUPLICATE_PHRASE_CHECKS = [
  /\bfemale\b/gi,
  /\bmale\b/gi,
  /\bandrogynous\b/gi,
  /\btwenty|\bthirties|\bforties|\bfifties/gi,
  /\blean\b/gi,
  /\bwaist-up\b|\bthree-quarter\b|\bclose-up\b/gi,
];

function countExtraMatches(prompt: string, re: RegExp): number {
  const matches = prompt.match(re);
  return matches ? Math.max(0, matches.length - 1) : 0;
}

function countDuplicatePhrases(prompt: string): number {
  let dupes = 0;
  for (const re of DUPLICATE_PHRASE_CHECKS) {
    dupes += countExtraMatches(prompt, re);
  }
  return dupes;
}

function estimateCostUsd(
  modelKey: string,
  promptTokens: number,
  completionTokens: number,
): number {
  const model = MODEL_REGISTRY.find((m) => m.key === modelKey);
  if (!model) return 0;
  const { inputPer1kTokens, outputPer1kTokens } = model.pricing;
  return (
    (promptTokens / 1000) * inputPer1kTokens +
    (completionTokens / 1000) * outputPer1kTokens
  );
}

function buildAbValidationContext(
  sample: AbSampleSpec,
  composition: ReturnType<typeof planNpcPortraitComposition>["composition"],
) {
  return {
    composition,
    explicit: {
      ancestry: extractExplicitAncestry(sample.proposal),
      ...(sample.proposal.identityContext
        ? { identityContext: sample.proposal.identityContext }
        : {}),
    },
  };
}

function runPromptValidation(
  sample: AbSampleSpec,
  prompt: string,
  identity: AdminNpcVisualIdentity | null,
  composition: ReturnType<typeof planNpcPortraitComposition>["composition"],
) {
  if (!identity) {
    return { ok: false as const, issues: ["Missing visual identity"] };
  }
  return validateNpcPortraitEnrichment(
    { prompt, identity },
    sample.proposal,
    buildAbValidationContext(sample, composition),
  );
}

function runPromptValidation(
  sample: AbSampleSpec,
  prompt: string,
  identity: AdminNpcVisualIdentity | null,
  composition: ReturnType<typeof planNpcPortraitComposition>["composition"],
): string[] {
  if (!identity) return ["Missing visual identity"];
  const result = validateNpcPortraitEnrichment(
    { prompt, identity },
    sample.proposal,
    {
      composition,
      explicit: {
        ancestry: extractExplicitAncestry(sample.proposal),
        identityContext: sample.proposal.identityContext,
      },
    },
  );
  return result.ok ? [] : result.issues;
}

function flagInt(value: boolean): number {
  return value ? 1 : 0;
}

function gradePromptIssues(
  sample: AbSampleSpec,
  prompt: string,
  identity: AdminNpcVisualIdentity | null,
): string[] {
  const plan = planNpcPortraitComposition(sample.proposal, {
    variantIndex: sample.variantIndex ?? 0,
  });
  return runPromptValidation(sample, prompt, identity, plan.composition);
}

export function gradePromptRecord(
  sample: AbSampleSpec,
  condition: AbRunRecord["condition"],
  prompt: string,
  identity: AdminNpcVisualIdentity | null,
  meta: {
    repaired: boolean;
    fallback: boolean;
    modelKey: string;
    promptTokens: number;
    completionTokens: number;
    latencyMs: number;
  },
): AbRunRecord {
  const issues = gradePromptIssues(sample, prompt, identity);
  const hasArtefact = /[.,];|,[.,]|;;|::|\.\s*,|,\s*,/.test(prompt);
  const hasDump = issues.some((i) => i.includes("raw cue token dump"));

  return {
    sampleId: sample.id,
    condition,
    prompt,
    identity,
    validEnrichment: issues.length === 0,
    issues,
    duplicateClauses: countDuplicatePhrases(prompt),
    punctuationArtefacts: flagInt(hasArtefact),
    rawTokenDumps: flagInt(hasDump),
    repaired: meta.repaired,
    fallback: meta.fallback,
    modelKey: meta.modelKey,
    promptTokens: meta.promptTokens,
    completionTokens: meta.completionTokens,
    estimatedUsd: estimateCostUsd(
      meta.modelKey,
      meta.promptTokens,
      meta.completionTokens,
    ),
    latencyMs: meta.latencyMs,
  };
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p));
  return sorted[idx] ?? 0;
}

const SHORT_AGE_WORDS: Record<string, string> = {
  "20s": "twenties",
  "30s": "thirties",
  "40s": "forties",
  "50s": "fifties",
  "60s": "sixties",
};

const AGE_DECADE_BANDS: readonly (readonly [number, number, string])[] = [
  [20, 30, "twenties"],
  [30, 40, "thirties"],
  [40, 50, "forties"],
  [50, 60, "fifties"],
  [60, 200, "sixties"],
];

function findWordAgeBand(apparentAge: string): string | null {
  const wordMatch = apparentAge.match(
    /\b(twenties|20s|thirties|30s|forties|40s|fifties|50s|sixties|60s)\b/i,
  );
  if (!wordMatch) return null;
  const raw = wordMatch[1]!.toLowerCase();
  return SHORT_AGE_WORDS[raw] ?? raw;
}

function ageBandFromNumber(apparentAge: string): string | null {
  const numMatch = apparentAge.match(/\b(\d{2})\b/);
  if (!numMatch) return null;
  const age = Number(numMatch[1]);
  const found = AGE_DECADE_BANDS.find(([min, max]) => age >= min && age < max);
  return found ? found[2] : null;
}

function normalizeAgeBandForSignature(apparentAge: string): string {
  return (
    findWordAgeBand(apparentAge) ??
    ageBandFromNumber(apparentAge) ??
    apparentAge.toLowerCase()
  );
}

function matchFirstLower(text: string, re: RegExp, fallback: string): string {
  const match = text.match(re);
  return match ? match[1]!.toLowerCase() : fallback;
}

function identitySignature(
  identity: AdminNpcVisualIdentity | null,
): string | null {
  if (!identity) return null;
  const age = normalizeAgeBandForSignature(identity.apparentAge);
  const hairColour = matchFirstLower(
    identity.hairAndGrooming,
    /\b(auburn|ink-black|black|brown|chestnut|blonde|silver|grey|red|copper|flaxen)\b/i,
    identity.hairAndGrooming.toLowerCase().slice(0, 18),
  );
  const hairStyle = matchFirstLower(
    identity.hairAndGrooming,
    /\b(braid|cropped|bob|curls|waves|straight|pinned|bun|coil)\b/i,
    "other",
  );
  const skin = matchFirstLower(
    identity.complexionAndMarks,
    /\b(ivory|pale|fair|olive|tan|golden|medium|deep|dark|cinnamon|warm)\b/i,
    "other",
  );
  const mark = matchFirstLower(
    identity.complexionAndMarks,
    /\b(scar|freckle|unmarked|mole|burn)\b/i,
    "other",
  );
  return `${age}|${hairColour}|${hairStyle}|${skin}|${mark}`;
}

type MotifCounts = AbConditionSummary["nonLockedMotifCounts"];

const MOTIF_DETECTORS: readonly {
  readonly key: keyof MotifCounts;
  readonly lockToken: string | null;
  readonly pattern: RegExp;
}[] = [
  {
    key: "scarOrMark",
    lockToken: "scarred",
    pattern: /\b(?:scar|burn|injury)\b/i,
  },
  { key: "auburn", lockToken: "auburn", pattern: /\bauburn\b/i },
  { key: "olive", lockToken: "olive", pattern: /\bolive\b/i },
  { key: "amberEyes", lockToken: null, pattern: /\bamber[- ]eyes?\b/i },
  { key: "braid", lockToken: "braided", pattern: /\bbraid(?:s|ed|ing)?\b/i },
  { key: "thirties", lockToken: null, pattern: /\b(?:thirties|30s)\b/i },
  { key: "freckles", lockToken: "freckled", pattern: /\bfreckle[ds]?\b/i },
  { key: "sunburst", lockToken: "sunburst", pattern: /\bsunburst\b/i },
];

function buildLockedCueSet(sample: AbSampleSpec | undefined): Set<string> {
  if (!sample) return new Set();
  const { proposal } = sample;
  return new Set([
    ...proposal.optionalCues,
    ...proposal.requiredPrimary,
    ...proposal.requiredDemographic,
  ]);
}

function recordVisualText(r: AbRunRecord): string {
  const id = r.identity;
  if (!id) return r.prompt;
  return [
    r.prompt,
    id.complexionAndMarks,
    id.hairAndGrooming,
    id.faceMorphology,
  ].join(" ");
}

function isDetectorMatched(
  detector: (typeof MOTIF_DETECTORS)[number],
  locked: ReadonlySet<string>,
  text: string,
): boolean {
  if (detector.lockToken && locked.has(detector.lockToken)) return false;
  return detector.pattern.test(text);
}

function accumulateMotifHits(
  record: AbRunRecord,
  sample: AbSampleSpec | undefined,
  counts: MotifCounts,
): void {
  const locked = buildLockedCueSet(sample);
  const text = recordVisualText(record);
  for (const detector of MOTIF_DETECTORS) {
    if (isDetectorMatched(detector, locked, text)) {
      counts[detector.key] += 1;
    }
  }
}

function collectMotifSummary(
  records: readonly AbRunRecord[],
  samplesById: ReadonlyMap<string, AbSampleSpec>,
): MotifCounts {
  const counts: MotifCounts = {
    scarOrMark: 0,
    auburn: 0,
    olive: 0,
    amberEyes: 0,
    braid: 0,
    thirties: 0,
    freckles: 0,
    sunburst: 0,
  };
  for (const r of records) {
    accumulateMotifHits(r, samplesById.get(r.sampleId), counts);
  }
  return counts;
}

function countIdentityCollisions(records: readonly AbRunRecord[]): number {
  const seen = new Set<string>();
  let collisions = 0;
  for (const r of records) {
    const sig = identitySignature(r.identity);
    if (!sig) continue;
    if (seen.has(sig)) collisions += 1;
    else seen.add(sig);
  }
  return collisions;
}

function sumNumberField(
  records: readonly AbRunRecord[],
  pick: (r: AbRunRecord) => number,
): number {
  return records.reduce((total, r) => total + pick(r), 0);
}

export function summarizeCondition(
  condition: AbRunRecord["condition"],
  records: readonly AbRunRecord[],
  samplesById: ReadonlyMap<string, AbSampleSpec>,
): AbConditionSummary {
  const lengths = records.map((r) => r.prompt.length).sort((a, b) => a - b);
  const latencies = records.map((r) => r.latencyMs).sort((a, b) => a - b);
  const count = records.length || 1;
  const sumLen = sumNumberField(records, (r) => r.prompt.length);
  const validCount = records.filter((r) => r.validEnrichment).length;
  const dupCount = records.filter((r) => r.duplicateClauses > 0).length;

  return {
    condition,
    count: records.length,
    promptLength: {
      min: lengths[0] ?? 0,
      median: percentile(lengths, 0.5),
      mean: Math.round(sumLen / count),
      max: lengths[lengths.length - 1] ?? 0,
    },
    enrichmentValidRate: validCount / count,
    duplicateClauseRate: dupCount / count,
    punctuationArtefactCount: sumNumberField(
      records,
      (r) => r.punctuationArtefacts,
    ),
    rawTokenDumpCount: sumNumberField(records, (r) => r.rawTokenDumps),
    nonLockedMotifCounts: collectMotifSummary(records, samplesById),
    identityCollisions: countIdentityCollisions(records),
    repairRetryRate: records.filter((r) => r.repaired).length / count,
    fallbackRate: records.filter((r) => r.fallback).length / count,
    promptTokens: sumNumberField(records, (r) => r.promptTokens),
    completionTokens: sumNumberField(records, (r) => r.completionTokens),
    estimatedUsd: Number(
      sumNumberField(records, (r) => r.estimatedUsd).toFixed(5),
    ),
    latencyMs: {
      p50: percentile(latencies, 0.5),
      p95: percentile(latencies, 0.95),
    },
  };
}

function gradeProceduralSample(sample: AbSampleSpec): AbRunRecord {
  const { prompt } = assembleNpcPortraitPrompt(
    sample.proposal,
    buildNpcSubjectText(sample.proposal),
    { catalogue: seedArtwork, variantIndex: sample.variantIndex ?? 0 },
  );
  return gradePromptRecord(sample, "v2-baseline", prompt, null, {
    repaired: false,
    fallback: false,
    modelKey: "procedural",
    promptTokens: 0,
    completionTokens: 0,
    latencyMs: 1,
  });
}

function createHalfElfBatchSamples(): AbSampleSpec[] {
  return Array.from({ length: 10 }, (_, idx) => ({
    id: `half-elf-rogue-batch-${idx + 1}`,
    group: "batch-10",
    proposal: HALF_ELF_ROGUE_BATCH_PROPOSAL,
    variantIndex: idx,
  }));
}

export function runOfflineDryRun(): {
  matchedBaseline: AbConditionSummary;
  batchBaseline: AbConditionSummary;
} {
  const map = new Map(MATCHED_CORPUS.map((s) => [s.id, s]));
  const batchSamples = createHalfElfBatchSamples();
  for (const s of batchSamples) map.set(s.id, s);

  return {
    matchedBaseline: summarizeCondition(
      "v2-baseline",
      MATCHED_CORPUS.map(gradeProceduralSample),
      map,
    ),
    batchBaseline: summarizeCondition(
      "v2-baseline",
      batchSamples.map(gradeProceduralSample),
      map,
    ),
  };
}

function makeCataloguePeerAsset(
  id: string,
  proposal: PortraitProposalInput,
  identity: AdminNpcVisualIdentity,
  prompt: string,
): ArtworkAsset {
  const base = seedArtwork.find((a) => a.type === "npc")!;
  return {
    ...structuredClone(base),
    id,
    genres: [proposal.genre as ArtworkAsset["genres"][number]],
    primaryCues: [...proposal.requiredPrimary],
    demographicCues: [...proposal.requiredDemographic],
    provenance: {
      ...base.provenance,
      generatedAt: "2026-12-15",
      prompt,
      visualIdentity: {
        schemaVersion: 1,
        promptVersion: 3,
        source: "llm",
        model: "luna-fast",
        identity,
      },
    },
  };
}

function joinOrFallback(values: readonly string[], fallback: string): string {
  return values.length > 0 ? values.join(", ") : fallback;
}

function formatV2IdentityContextLine(ctx: ProposalIdentityContextData): string {
  const { nationality, culturalHeritage, complexion, hairColour, hairTexture } =
    ctx.facets;
  return [
    "Requested identity context (preserve without stereotyping):",
    `nationality=${joinOrFallback(nationality.values, "none")},`,
    `culturalHeritage=${joinOrFallback(culturalHeritage.values, "none")},`,
    `complexion=${complexion.value ?? "unspecified"},`,
    `hairColour=${joinOrFallback(hairColour.values, "unspecified")},`,
    `hairTexture=${hairTexture.value ?? "unspecified"}`,
  ].join(" ");
}

function buildV2BaselineMessages(
  proposal: PortraitProposalInput,
  composition: ReturnType<typeof planNpcPortraitComposition>["composition"],
) {
  const cues = [
    ...proposal.requiredDemographic,
    ...proposal.requiredPrimary,
    ...proposal.optionalCues,
  ]
    .filter(Boolean)
    .join(", ");
  const lines = [
    `Genre: ${proposal.genre}`,
    `Archetype: ${proposal.archetype}`,
    `Required & optional cues: ${cues || "none"}`,
    `Locked composition axes: age=${composition.age}, physique=${composition.physique}, genderPresentation=${composition.genderPresentation}, expression=${composition.expression}, pose=${composition.pose}, framing=${composition.framing}, cameraAngle=${composition.cameraAngle}, lightingMood=${composition.lightingMood}`,
  ];
  if (proposal.identityContext) {
    lines.push(formatV2IdentityContextLine(proposal.identityContext));
  }
  lines.push(
    "Respond with a single JSON object matching the visual identity schema.",
  );
  return [
    {
      role: "system" as const,
      content: [
        "You design distinctive visual identities for tabletop RPG character portraits so characters never share the same face.",
        "Return ONLY valid JSON matching the schema: apparentAge (<=60 chars), physique (<=80 chars), presentation (<=60 chars, e.g. 'female'/'male'/'androgynous'), faceMorphology (<=160 chars), hairAndGrooming (<=140 chars), complexionAndMarks (<=140 chars), attireAndAccessories (<=180 chars), and optional speciesTraits (<=120 chars or null for humans).",
        "Give concrete, grounded facial structure, hair, skin/marks, and role-appropriate attire details. Match all locked age, gender presentation, physique, ancestry, feature cues, and genre era strictly.",
        "Never use generic filler ('generic', 'typical', 'average', 'unspecified') or art/camera boilerplate ('painterly', '3:4', 'no text', 'watermark'). Keep the whole JSON concise (under 1,200 bytes).",
      ].join(" "),
    },
    { role: "user" as const, content: lines.join("\n") },
  ];
}

type V2ChatMessage = { role: "system" | "user" | "assistant"; content: string };

function buildV2RepairMessages(
  messages: readonly V2ChatMessage[],
  rawContent: unknown,
  issues: readonly string[],
): V2ChatMessage[] {
  return [
    ...messages,
    { role: "assistant", content: JSON.stringify(rawContent).slice(0, 1400) },
    {
      role: "user",
      content: `Your previous JSON failed visual-identity validation: ${issues.join("; ")}. Keep apparentAge <=60 chars, presentation <=60 chars, physique <=80 chars, and whole JSON under 1,200 bytes.`,
    },
  ];
}

async function runV2SingleAttempt(
  resolver: ReturnType<typeof createProviderResolver>,
  messages: readonly V2ChatMessage[],
  schema: Record<string, unknown>,
) {
  return resolver.resolve(
    {
      operation: "artwork-identity",
      messages: messages as Parameters<typeof resolver.resolve>[0]["messages"],
      schema: structuredClone(schema),
      timeoutMs: 25_000,
    },
    "admin",
  );
}

interface V2RunState {
  messages: V2ChatMessage[];
  promptTokens: number;
  completionTokens: number;
  modelKey: string;
  repaired: boolean;
  identity: AdminNpcVisualIdentity | null;
}

function accumulateOutcomeUsage(
  state: V2RunState,
  modelKey: string,
  usage?: { promptTokens: number; completionTokens: number },
): void {
  state.modelKey = modelKey;
  if (!usage) return;
  state.promptTokens += usage.promptTokens;
  state.completionTokens += usage.completionTokens;
}

async function runV2AttemptStep(
  resolver: ReturnType<typeof createProviderResolver>,
  schema: Record<string, unknown>,
  sample: AbSampleSpec,
  plan: ReturnType<typeof planNpcPortraitComposition>,
  attempt: number,
  state: V2RunState,
): Promise<boolean> {
  const outcome = await runV2SingleAttempt(resolver, state.messages, schema);
  if (!outcome.result.ok) return false;
  const { response } = outcome.result;
  accumulateOutcomeUsage(
    state,
    outcome.modelKey ?? response.modelKey,
    response.usage,
  );
  const validated = validateNpcVisualIdentity(
    response.content,
    sample.proposal,
    plan,
  );
  if (validated.ok) {
    state.identity = validated.value;
    state.repaired = attempt > 1;
    return false;
  }
  state.messages = buildV2RepairMessages(
    state.messages,
    response.content,
    validated.issues,
  );
  return true;
}

async function runV2RetryLoop(
  resolver: ReturnType<typeof createProviderResolver>,
  sample: AbSampleSpec,
  plan: ReturnType<typeof planNpcPortraitComposition>,
): Promise<V2RunState> {
  const schema = buildV2IdentitySchema();
  const state: V2RunState = {
    messages: buildV2BaselineMessages(sample.proposal, plan.composition),
    promptTokens: 0,
    completionTokens: 0,
    modelKey: "fallback",
    repaired: false,
    identity: null,
  };
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const retry = await runV2AttemptStep(
      resolver,
      schema,
      sample,
      plan,
      attempt,
      state,
    );
    if (!retry) break;
  }
  return state;
}

async function runV2BaselineLive(
  sample: AbSampleSpec,
  env: AdminArtworkEnv,
): Promise<AbRunRecord> {
  const resolver = createProviderResolver(env);
  const variantIndex = sample.variantIndex ?? 0;
  const plan = planNpcPortraitComposition(sample.proposal, { variantIndex });
  const started = Date.now();
  const state = await runV2RetryLoop(resolver, sample, plan);
  const { prompt } = assembleNpcPortraitPrompt(
    sample.proposal,
    buildNpcSubjectText(sample.proposal),
    { identity: state.identity, composition: plan.composition, variantIndex },
  );
  return gradePromptRecord(sample, "v2-baseline", prompt, state.identity, {
    repaired: state.repaired,
    fallback: state.identity === null,
    modelKey: state.identity ? state.modelKey : "fallback",
    promptTokens: state.promptTokens,
    completionTokens: state.completionTokens,
    latencyMs: Date.now() - started,
  });
}

function buildV3ProposalWire(sample: AbSampleSpec) {
  return {
    key: sample.proposal.key ?? sample.id,
    genre: sample.proposal.genre,
    archetype: sample.proposal.archetype,
    requiredPrimary: [...sample.proposal.requiredPrimary],
    requiredDemographic: [...sample.proposal.requiredDemographic],
    optionalCues: [...sample.proposal.optionalCues],
    identityContext: sample.proposal.identityContext,
  };
}

function buildV3CandidatePayload(
  sample: AbSampleSpec,
  plan: ReturnType<typeof planNpcPortraitComposition>,
  contextOpts: {
    previousIdentitySummary?: string;
    collectionSummary?: string;
  },
) {
  return {
    proposal: buildV3ProposalWire(sample),
    composition: plan.composition,
    clauses: plan.clauses,
    previousIdentitySummary: contextOpts.previousIdentitySummary,
    collectionSummary: contextOpts.collectionSummary,
  };
}

function addAttemptTokens(
  stats: { promptTokens: number; completionTokens: number },
  usage?: { promptTokens?: number; completionTokens?: number },
): void {
  if (!usage) return;
  stats.promptTokens += usage.promptTokens ?? 0;
  stats.completionTokens += usage.completionTokens ?? 0;
}

function createV3AttemptTracker() {
  const stats = {
    attempts: 0,
    promptTokens: 0,
    completionTokens: 0,
    modelKey: "fallback",
  };
  const onAttempt = (t: {
    modelKey: string;
    usage?: { promptTokens?: number; completionTokens?: number };
  }) => {
    stats.attempts += 1;
    stats.modelKey = t.modelKey;
    addAttemptTokens(stats, t.usage);
  };
  return { stats, onAttempt };
}

function buildV3FallbackRecord(
  sample: AbSampleSpec,
  condition: "v3-no-context" | "v3-with-context",
  plan: ReturnType<typeof planNpcPortraitComposition>,
  stats: ReturnType<typeof createV3AttemptTracker>["stats"],
  latencyMs: number,
): AbRunRecord {
  const { prompt } = assembleNpcPortraitPrompt(
    sample.proposal,
    buildNpcSubjectText(sample.proposal),
    { composition: plan.composition, variantIndex: sample.variantIndex ?? 0 },
  );
  return gradePromptRecord(sample, condition, prompt, null, {
    repaired: stats.attempts > 1,
    fallback: true,
    modelKey: stats.modelKey,
    promptTokens: stats.promptTokens,
    completionTokens: stats.completionTokens,
    latencyMs,
  });
}

async function runV3Live(
  sample: AbSampleSpec,
  condition: "v3-no-context" | "v3-with-context",
  env: AdminArtworkEnv,
  contextOpts: {
    previousIdentitySummary?: string;
    collectionSummary?: string;
  } = {},
): Promise<AbRunRecord> {
  const plan = planNpcPortraitComposition(sample.proposal, {
    variantIndex: sample.variantIndex ?? 0,
  });
  const { stats, onAttempt } = createV3AttemptTracker();
  const started = Date.now();
  const result = await enrichNpcVisualIdentity(
    buildV3CandidatePayload(sample, plan, contextOpts),
    env,
    { onAttempt },
  );
  const latencyMs = Date.now() - started;

  if (result.status !== "ready") {
    return buildV3FallbackRecord(sample, condition, plan, stats, latencyMs);
  }
  return gradePromptRecord(sample, condition, result.prompt, result.identity, {
    repaired: stats.attempts > 1,
    fallback: false,
    modelKey: result.meta.model ?? stats.modelKey,
    promptTokens: stats.promptTokens,
    completionTokens: stats.completionTokens,
    latencyMs,
  });
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await fn(items[idx]!, idx);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker()),
  );
  return results;
}

function readLiveProviderKeys(devVarsPath?: string) {
  const devVars = loadDevVars(devVarsPath);
  return {
    openaiKey: process.env.OPENAI_API_KEY ?? devVars.OPENAI_API_KEY,
    geminiKey: process.env.GEMINI_API_KEY ?? devVars.GEMINI_API_KEY,
  };
}

function buildLiveEnv(
  provider: "luna-fast" | "gemini-flash-lite",
  devVarsPath?: string,
): { env: AdminArtworkEnv; openaiKey: string | undefined } {
  const { openaiKey, geminiKey } = readLiveProviderKeys(devVarsPath);
  const env: AdminArtworkEnv = {
    OPENAI_API_KEY: provider === "luna-fast" ? openaiKey : undefined,
    GEMINI_API_KEY: geminiKey,
    CLOUD_BACKUP_ADMIN_TOKEN: "ab-harness",
    BUCKET: {} as AdminArtworkEnv["BUCKET"],
  };
  if (!env.OPENAI_API_KEY && !env.GEMINI_API_KEY) {
    throw new Error(
      "Live A/B requires OPENAI_API_KEY or GEMINI_API_KEY in env or .dev.vars",
    );
  }
  return { env, openaiKey };
}

async function runSequentialV3Context(
  samples: readonly AbSampleSpec[],
  env: AdminArtworkEnv,
  initialCatalogue: readonly ArtworkAsset[],
  carryPreviousSummary: boolean,
  idPrefix: string,
): Promise<AbRunRecord[]> {
  const records: AbRunRecord[] = [];
  const catalogue: ArtworkAsset[] = [...initialCatalogue];
  let prevSummary: string | undefined;

  for (const [idx, sample] of samples.entries()) {
    const collectionSummary = buildPortraitCollectionSummary(
      catalogue,
      sample.proposal,
    );
    const rec = await runV3Live(sample, "v3-with-context", env, {
      previousIdentitySummary: carryPreviousSummary ? prevSummary : undefined,
      collectionSummary,
    });
    records.push(rec);
    if (rec.identity) {
      prevSummary = summarizeNpcVisualIdentity(rec.identity);
      catalogue.push(
        makeCataloguePeerAsset(
          `${idPrefix}-${String(idx + 1).padStart(2, "0")}`,
          sample.proposal,
          rec.identity,
          rec.prompt,
        ),
      );
    }
  }
  return records;
}

async function renderSinglePortrait(
  rec: AbRunRecord,
  renderDir: string,
  openaiKey: string,
): Promise<void> {
  const res = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${openaiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-image-2",
      prompt: rec.prompt,
      size: "1024x1536",
      quality: "medium",
      n: 1,
    }),
  });
  if (!res.ok) return;
  const body = (await res.json()) as { data?: { b64_json?: string }[] };
  const b64 = body.data?.[0]?.b64_json;
  if (b64) {
    writeFileSync(
      join(renderDir, `${rec.sampleId}.png`),
      Buffer.from(b64, "base64"),
    );
  }
}

async function renderSamplePortraits(
  picks: readonly AbRunRecord[],
  renderDir: string,
  openaiKey: string,
): Promise<void> {
  mkdirSync(renderDir, { recursive: true });
  for (const rec of picks) {
    await renderSinglePortrait(rec, renderDir, openaiKey);
  }
}

function projectSampleReport(records: readonly AbRunRecord[]) {
  return records.map((r) => ({
    sampleId: r.sampleId,
    valid: r.validEnrichment,
    repaired: r.repaired,
    issues: r.issues,
    prompt: r.prompt,
    identity: r.identity,
  }));
}

async function runLiveBenchmark(opts: {
  provider: "luna-fast" | "gemini-flash-lite";
  devVarsPath?: string;
  renderDir?: string;
}) {
  const { env, openaiKey } = buildLiveEnv(opts.provider, opts.devVarsPath);
  const batchSamples = createHalfElfBatchSamples();
  const samplesById = new Map<string, AbSampleSpec>(
    [...MATCHED_CORPUS, ...batchSamples].map((s) => [s.id, s]),
  );

  process.stderr.write("[ab] running matched v2-baseline & v3-no-context...\n");
  const [v2Matched, v3NoCtxMatched] = await Promise.all([
    mapWithConcurrency(MATCHED_CORPUS, 4, (s) => runV2BaselineLive(s, env)),
    mapWithConcurrency(MATCHED_CORPUS, 4, (s) =>
      runV3Live(s, "v3-no-context", env),
    ),
  ]);

  process.stderr.write("[ab] running matched v3-with-context...\n");
  const v3CtxMatched = await runSequentialV3Context(
    MATCHED_CORPUS,
    env,
    seedArtwork,
    false,
    "npc-ab",
  );

  process.stderr.write("[ab] running batch10 v2-baseline & v3-no-context...\n");
  const [v2Batch, v3NoCtxBatch] = await Promise.all([
    mapWithConcurrency(batchSamples, 4, (s) => runV2BaselineLive(s, env)),
    mapWithConcurrency(batchSamples, 4, (s) =>
      runV3Live(s, "v3-no-context", env),
    ),
  ]);

  process.stderr.write("[ab] running batch10 v3-with-context...\n");
  const v3CtxBatch = await runSequentialV3Context(
    batchSamples,
    env,
    [],
    true,
    "npc-fantasy-half-elf-rogue",
  );

  if (opts.renderDir && openaiKey) {
    const pickIds = new Set([
      "halfling-cleric-a",
      "half-elf-rogue-pirate-cord",
      "apolonia-filipino-accountant",
    ]);
    const picks = v3CtxMatched.filter((r) => pickIds.has(r.sampleId));
    await renderSamplePortraits(picks, opts.renderDir, openaiKey);
  }

  return {
    matched: {
      v2Baseline: summarizeCondition("v2-baseline", v2Matched, samplesById),
      v3NoContext: summarizeCondition(
        "v3-no-context",
        v3NoCtxMatched,
        samplesById,
      ),
      v3WithContext: summarizeCondition(
        "v3-with-context",
        v3CtxMatched,
        samplesById,
      ),
    },
    batch10: {
      v2Baseline: summarizeCondition("v2-baseline", v2Batch, samplesById),
      v3NoContext: summarizeCondition(
        "v3-no-context",
        v3NoCtxBatch,
        samplesById,
      ),
      v3WithContext: summarizeCondition(
        "v3-with-context",
        v3CtxBatch,
        samplesById,
      ),
    },
    samplePrompts: {
      matchedV3: projectSampleReport(v3CtxMatched),
      batch10V3Ctx: projectSampleReport(v3CtxBatch),
    },
  };
}

function formatSummaryLine(s: AbConditionSummary): string {
  const m = s.nonLockedMotifCounts;
  return [
    `${s.condition} (n=${s.count})`,
    `len=${s.promptLength.min}/${s.promptLength.median}/${s.promptLength.max}`,
    `valid=${(s.enrichmentValidRate * 100).toFixed(0)}%`,
    `dups=${(s.duplicateClauseRate * 100).toFixed(0)}%`,
    `artefacts=${s.punctuationArtefactCount}`,
    `dumps=${s.rawTokenDumpCount}`,
    `collisions=${s.identityCollisions}`,
    `repair=${(s.repairRetryRate * 100).toFixed(0)}%`,
    `fallback=${(s.fallbackRate * 100).toFixed(0)}%`,
    `motifs(scar=${m.scarOrMark},auburn=${m.auburn},amber=${m.amberEyes},braid=${m.braid},30s=${m.thirties},freckles=${m.freckles},sunburst=${m.sunburst})`,
    `tokens=${s.promptTokens}+${s.completionTokens} ($${s.estimatedUsd})`,
    `latency=${s.latencyMs.p50}/${s.latencyMs.p95}ms`,
  ].join(" | ");
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const live = args.includes("--live");
  const asJson = args.includes("--json");
  const argVal = (flag: string): string | undefined => {
    const idx = args.indexOf(flag);
    return idx >= 0 ? args[idx + 1] : undefined;
  };

  if (!live) {
    const dry = runOfflineDryRun();
    if (asJson) {
      console.log(JSON.stringify(dry, null, 2));
    } else {
      console.log("=== Offline Dry-Run Baseline (#5975) ===");
      console.log("Matched (24):", formatSummaryLine(dry.matchedBaseline));
      console.log("Batch (10):  ", formatSummaryLine(dry.batchBaseline));
    }
  } else {
    const provider =
      (argVal("--provider") as "luna-fast" | "gemini-flash-lite" | undefined) ??
      "luna-fast";
    const devVarsPath = argVal("--dev-vars");
    const renderDir = argVal("--render-dir");
    const report = await runLiveBenchmark({ provider, devVarsPath, renderDir });
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log("=== Live A/B: Matched Corpus (24 samples) ===");
      console.log(formatSummaryLine(report.matched.v2Baseline));
      console.log(formatSummaryLine(report.matched.v3NoContext));
      console.log(formatSummaryLine(report.matched.v3WithContext));
      console.log("\n=== Live A/B: 10 Identical Half-Elf Rogue Runs ===");
      console.log(formatSummaryLine(report.batch10.v2Baseline));
      console.log(formatSummaryLine(report.batch10.v3NoContext));
      console.log(formatSummaryLine(report.batch10.v3WithContext));
    }
  }
}
