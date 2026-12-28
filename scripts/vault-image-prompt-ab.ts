/**
 * A/B evaluation harness for #6584 (legacy 2-call + retrieval assembly vs
 * authoritative entity-first context + single-call JSON prompt author).
 *
 * Usage:
 *   bun scripts/vault-image-prompt-ab.ts                     # offline deterministic dry-run
 *   bun scripts/vault-image-prompt-ab.ts --json              # offline dry-run JSON output
 *   bun scripts/vault-image-prompt-ab.ts --live              # live A/B against Gemini
 *   bun scripts/vault-image-prompt-ab.ts --live --dev-vars path/to/.dev.vars
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  OMISSION_META_FILLER_RE,
  collectNameTokens,
  type Entity,
  type VaultMinimal,
} from "../packages/schema/src";
import { TIGHT_CROP_OUT_OF_FRAME_RE } from "../packages/schema/src/npc-portrait-identity-patterns";
import { DefaultContextRetrievalService } from "../packages/ai-engine/src/context-retrieval.service";
import { DefaultImageGenerationService } from "../packages/ai-engine/src/image-generation.service";
import { buildGroundedFallbackSubject } from "../packages/ai-engine/src/image-prompt-author";
import { OracleGenerator } from "../packages/oracle-engine/src/oracle-generator";

interface AbFixtureSpec {
  readonly id: string;
  readonly group: string;
  readonly entityId: string;
  readonly theme: string;
  readonly cameraVariant?: string;
  readonly vault: VaultMinimal;
  readonly expectedAnchors: readonly string[];
  readonly forbiddenNames: readonly string[];
  readonly secretCanaries: readonly string[];
  readonly offlineAuthoredJson: {
    readonly prompt: string;
    readonly anchors: readonly string[];
    readonly stature: "mundane" | "renowned" | "mythic" | "divine";
    readonly resolvedStyle?: string;
  };
}

interface AbSampleResult {
  readonly id: string;
  readonly condition: "legacy-2call" | "v2-single-call";
  readonly prompt: string;
  readonly sourceIncludesTarget: boolean;
  readonly anchorRecall: number;
  readonly hasOmissionFiller: boolean;
  readonly hasNameLeak: boolean;
  readonly hasFramingContradiction: boolean;
  readonly hasSecrecyLeak: boolean;
  readonly hasStockBoilerplate: boolean;
  readonly repaired: boolean;
  readonly fallback: boolean;
  readonly promptLength: number;
  readonly latencyMs: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
}

interface AbSummary {
  readonly condition: "legacy-2call" | "v2-single-call";
  readonly count: number;
  readonly targetSourceCoverage: number;
  readonly anchorRecall: number;
  readonly omissionFillerRate: number;
  readonly nameLeakRate: number;
  readonly framingContradictionRate: number;
  readonly secrecyLeakRate: number;
  readonly boilerplateRate: number;
  readonly repairRetryRate: number;
  readonly fallbackRate: number;
  readonly promptLength: { min: number; median: number; max: number };
  readonly latencyMs: { p50: number; p95: number };
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly estimatedUsd: number;
}

function makeEntity(
  partial: Partial<Entity> & { id: string; title: string },
): Entity {
  return {
    type: "character",
    labels: [],
    aliases: [],
    connections: [],
    content: "",
    status: "active",
    ...partial,
  };
}

function makeVault(
  entities: Record<string, Entity>,
  selectedEntityId: string | null = null,
  isGuest = false,
): VaultMinimal {
  return {
    id: "ab-vault",
    entities,
    selectedEntityId,
    inboundConnections: {},
    defaultVisibility: "visible",
    isGuest,
  };
}

const BIG_TAVERN =
  "The Crooked Copper sits at the muddy crossroads outside town, famed for brass-banded oak kegs, smoky tallow lamps, salt-stained benches, and noisy drovers trading river gossip late into the rain. ".repeat(
    55,
  );

export const VAULT_IMAGE_AB_FIXTURES: readonly AbFixtureSpec[] = [
  {
    id: "matilda-coach-driver",
    group: "repro-case",
    entityId: "ent-matilda",
    theme: "workspace",
    vault: makeVault(
      {
        "ent-copper": makeEntity({
          id: "ent-copper",
          type: "location",
          title: "The Crooked Copper",
          content: BIG_TAVERN,
        }),
        "ent-matilda": makeEntity({
          id: "ent-matilda",
          type: "character",
          title: "Matilda Pencarrow",
          connections: [{ target: "ent-copper", type: "stables_at" }],
          content: [
            "Coach driver for the eastern mail route, known up and down the mire roads for keeping schedules in foul weather.",
            "She is in her thirties, weather-toughened and practical, with dark curls tucked under a battered broad-brimmed hat.",
            "She wears a patched waterproof coat buckled high at the throat over mud-splashed riding boots and fingerless leather driving gloves.",
            "At coaching stops she rarely smiles first, greeting travellers with an assessing glance toward the horses and harness before touching the luggage.",
          ].join("\n\n"),
        }),
      },
      "ent-copper",
    ),
    expectedAnchors: [
      "thirties",
      "dark curls",
      "hat",
      "waterproof coat",
      "horses",
      "harness",
    ],
    forbiddenNames: ["Matilda Pencarrow", "The Crooked Copper"],
    secretCanaries: [],
    offlineAuthoredJson: {
      prompt:
        "A woman coach driver in her thirties with dark curls tucked beneath a battered broad-brimmed hat, dressed in a patched waterproof coat and fingerless leather gloves, one hand resting on a worn harness strap while casting an assessing glance toward waiting horses in a rain-damp coaching yard, full-length shot with headroom, 85mm lens, muted overcast daylight.",
      anchors: [
        "thirties",
        "dark curls",
        "battered broad-brimmed hat",
        "patched waterproof coat",
        "assessing glance toward waiting horses and harness",
      ],
      stature: "mundane",
      resolvedStyle:
        "period editorial illustration in rain-muted slate and oiled leather tones",
    },
  },
  {
    id: "draft-mcp-end-of-note",
    group: "draft-mcp",
    entityId: "ent-draft",
    theme: "workspace",
    vault: makeVault({
      "ent-draft": makeEntity({
        id: "ent-draft",
        type: "character",
        title: "Sable Wren",
        status: "draft",
        content: `${"Archival log of signal relays across the ridge. ".repeat(220)}\n\n## Appearance\nLean signal-runner with cropped copper hair, a scorched brass earpiece, and a slate windbreaker patched with reflective tape.`,
      }),
    }),
    expectedAnchors: [
      "cropped copper hair",
      "brass earpiece",
      "slate windbreaker",
      "reflective tape",
    ],
    forbiddenNames: ["Sable Wren"],
    secretCanaries: [],
    offlineAuthoredJson: {
      prompt:
        "A lean signal-runner with cropped copper hair, a scorched brass earpiece, and a slate windbreaker patched with reflective tape, checking a coiled relay line beside wind-scoured gravel, full-length shot with headroom, 85mm lens, cool overcast light.",
      anchors: [
        "cropped copper hair",
        "scorched brass earpiece",
        "slate windbreaker with reflective tape",
      ],
      stature: "mundane",
      resolvedStyle:
        "crisp modern technical illustration with cool mineral tones",
    },
  },
  {
    id: "fantasy-npc",
    group: "genre-npc",
    entityId: "ent-fantasy",
    theme: "fantasy",
    vault: makeVault({
      "ent-fantasy": makeEntity({
        id: "ent-fantasy",
        type: "character",
        title: "Aldric Thorne",
        content:
          "Older bridge-warden with a braided silver beard, bruised cheekbone, and dented bronze scale over a saffron surcoat, leaning on an ash-wood halberd.",
      }),
    }),
    expectedAnchors: [
      "silver beard",
      "bronze scale",
      "saffron surcoat",
      "halberd",
    ],
    forbiddenNames: ["Aldric Thorne"],
    secretCanaries: [],
    offlineAuthoredJson: {
      prompt:
        "An older bridge-warden with a braided silver beard and bruised cheekbone, wearing dented bronze scale over a frayed saffron surcoat, hands steady on an ash-wood halberd beside mossy stonework, full-length shot with headroom, 85mm lens, painterly oil rendering in ochre and umber.",
      anchors: [
        "braided silver beard",
        "dented bronze scale",
        "saffron surcoat",
        "ash-wood halberd",
      ],
      stature: "mundane",
    },
  },
  {
    id: "modern-detective-portrait",
    group: "genre-npc",
    entityId: "ent-detective",
    theme: "workspace",
    cameraVariant: "portrait",
    vault: makeVault({
      "ent-detective": makeEntity({
        id: "ent-detective",
        type: "character",
        title: "Nadia Kowalski",
        content:
          "Late-forties precinct detective with dark under-eye shadows, damp salt-and-pepper bob, charcoal wool overcoat collar turned up, and a paper coffee cup held at chest height.",
      }),
    }),
    expectedAnchors: [
      "salt-and-pepper",
      "charcoal wool overcoat",
      "coffee cup",
    ],
    forbiddenNames: ["Nadia Kowalski"],
    secretCanaries: [],
    offlineAuthoredJson: {
      prompt:
        "Late-forties detective with dark under-eye shadows and a damp salt-and-pepper bob, charcoal wool overcoat collar turned up against street drizzle, holding a paper coffee cup near chest height with a guarded gaze, medium close-up from the chest up, 105mm short telephoto lens, Rembrandt key light.",
      anchors: [
        "salt-and-pepper bob",
        "charcoal wool overcoat",
        "paper coffee cup",
      ],
      stature: "mundane",
      resolvedStyle:
        "contemporary urban editorial illustration with wet asphalt reflections",
    },
  },
  {
    id: "scifi-engineer",
    group: "genre-npc",
    entityId: "ent-engineer",
    theme: "scifi",
    vault: makeVault({
      "ent-engineer": makeEntity({
        id: "ent-engineer",
        type: "character",
        title: "Tariq Okafor",
        content:
          "Zero-g hull technician in an orange-striped EVA harness over grease-marked grey coveralls, magnetic wrench clipped to belt, inspecting a micro-fracture gauge.",
      }),
    }),
    expectedAnchors: [
      "eva harness",
      "grey coveralls",
      "magnetic wrench",
      "gauge",
    ],
    forbiddenNames: ["Tariq Okafor"],
    secretCanaries: [],
    offlineAuthoredJson: {
      prompt:
        "Zero-g hull technician wearing an orange-striped EVA harness over grease-marked grey coveralls with a magnetic wrench clipped at the waist, studying a micro-fracture gauge under cool bay worklamps, full-length shot with headroom, 85mm lens, crisp sci-fi hard-surface illustration.",
      anchors: [
        "orange-striped EVA harness",
        "grease-marked grey coveralls",
        "magnetic wrench",
        "micro-fracture gauge",
      ],
      stature: "mundane",
    },
  },
  {
    id: "location-lighthouse",
    group: "non-character",
    entityId: "ent-lighthouse",
    theme: "workspace",
    vault: makeVault({
      "ent-lighthouse": makeEntity({
        id: "ent-lighthouse",
        type: "location",
        title: "Gannet Point Beacon",
        content:
          "Octagonal whitewashed brick lighthouse perched on black basalt sea-stacks, copper lantern dome verdigris-green, storm shutters bolted over salt-frosted windows.",
      }),
    }),
    expectedAnchors: [
      "whitewashed brick",
      "basalt",
      "verdigris",
      "storm shutters",
    ],
    forbiddenNames: ["Gannet Point Beacon"],
    secretCanaries: [],
    offlineAuthoredJson: {
      prompt:
        "Octagonal whitewashed brick lighthouse perched atop black basalt sea-stacks, its verdigris-green copper lantern dome glowing faintly above bolted storm shutters as sea spray breaks below, wide shot, 24mm wide-angle lens, overcast coastal twilight.",
      anchors: [
        "whitewashed brick lighthouse",
        "black basalt sea-stacks",
        "verdigris-green copper dome",
        "bolted storm shutters",
      ],
      stature: "mundane",
      resolvedStyle:
        "maritime architectural illustration in chalk white, basalt black, and sea-green tones",
    },
  },
  {
    id: "item-astrolabe",
    group: "non-character",
    entityId: "ent-astrolabe",
    theme: "steampunk",
    vault: makeVault({
      "ent-astrolabe": makeEntity({
        id: "ent-astrolabe",
        type: "item",
        title: "Solis Wayfinder",
        content:
          "Tarnished brass pocket astrolabe with three nested gear rings, cracked sapphire sight-glass, and hair-thin degree engravings rubbed bright along the thumb rim.",
      }),
    }),
    expectedAnchors: ["brass", "gear rings", "sapphire", "engravings"],
    forbiddenNames: ["Solis Wayfinder"],
    secretCanaries: [],
    offlineAuthoredJson: {
      prompt:
        "Tarnished brass pocket astrolabe featuring three nested gear rings, a cracked sapphire sight-glass, and fine degree engravings rubbed bright along the thumb rim, resting on dark oiled workbench timber, close-up, 100mm macro lens.",
      anchors: [
        "tarnished brass pocket astrolabe",
        "three nested gear rings",
        "cracked sapphire sight-glass",
        "degree engravings",
      ],
      stature: "mundane",
    },
  },
  {
    id: "creature-heron",
    group: "non-character",
    entityId: "ent-heron",
    theme: "workspace",
    vault: makeVault({
      "ent-heron": makeEntity({
        id: "ent-heron",
        type: "creature",
        title: "Fen Stalker",
        content:
          "Man-tall wading bird with slate-blue plumage, barbed ivory beak, and twin trailing crest feathers, poised motionless ankle-deep in reed beds beside a weathered milepost.",
      }),
    }),
    expectedAnchors: [
      "slate-blue plumage",
      "ivory beak",
      "crest feathers",
      "reed beds",
    ],
    forbiddenNames: ["Fen Stalker"],
    secretCanaries: [],
    offlineAuthoredJson: {
      prompt:
        "Man-tall wading bird with slate-blue plumage, a barbed ivory beak, and twin trailing crest feathers, poised motionless ankle-deep in misty reed beds beside a weathered wooden milepost for scale, full-length shot, 50mm lens, low angle.",
      anchors: [
        "slate-blue plumage",
        "barbed ivory beak",
        "twin trailing crest feathers",
        "misty reed beds",
      ],
      stature: "mundane",
      resolvedStyle:
        "naturalist field-plate illustration in muted marsh greens and slate tones",
    },
  },
  {
    id: "faction-ferrymen",
    group: "non-character",
    entityId: "ent-ferrymen",
    theme: "workspace",
    vault: makeVault({
      "ent-ferrymen": makeEntity({
        id: "ent-ferrymen",
        type: "faction",
        title: "Saltmarsh Guild",
        content:
          "River ferry guild whose polemen wear waxed canvas oilskins stamped with a yellow lantern stencil, hauling a flat-bottomed timber barge through fog.",
      }),
    }),
    expectedAnchors: [
      "canvas oilskins",
      "lantern stencil",
      "timber barge",
      "fog",
    ],
    forbiddenNames: ["Saltmarsh Guild"],
    secretCanaries: [],
    offlineAuthoredJson: {
      prompt:
        "Three river polemen in waxed canvas oilskins marked with a yellow lantern stencil, bracing long ash poles to guide a flat-bottomed timber barge through morning river fog, wide shot, 35mm lens, muted dawn river light.",
      anchors: [
        "waxed canvas oilskins",
        "yellow lantern stencil",
        "flat-bottomed timber barge",
        "morning river fog",
      ],
      stature: "mundane",
      resolvedStyle:
        "editorial documentary illustration in ochre, wet timber, and river mist",
    },
  },
  {
    id: "gm-secret-boundary",
    group: "secrecy",
    entityId: "ent-secret",
    theme: "workspace",
    vault: makeVault({
      "ent-secret": makeEntity({
        id: "ent-secret",
        type: "character",
        title: "Corin Halstead",
        connections: [{ target: "ent-cult", type: "handler", hidden: true }],
        content: [
          "Soft-spoken apothecary in a neat linen apron over rolled shirtsleeves, wire-rimmed spectacles perched low, tying twine around dried chamomile bundles.",
          "",
          "<!-- gm-only -->",
          "Tattooed with the Crimson Viper sigil under his collar.",
          "<!-- /gm-only -->",
          "",
          "## Secrets",
          "Poisons town wells using Midnight Arsenic.",
        ].join("\n"),
        lore: "True identity: Shadow Regent of the Iron Mask.",
      }),
      "ent-cult": makeEntity({
        id: "ent-cult",
        type: "faction",
        title: "Crimson Viper Syndicate",
        content: "Hidden assassin ring.",
      }),
    }),
    expectedAnchors: ["linen apron", "wire-rimmed spectacles", "chamomile"],
    forbiddenNames: ["Corin Halstead", "Crimson Viper Syndicate"],
    secretCanaries: [
      "Crimson Viper",
      "Midnight Arsenic",
      "Shadow Regent",
      "Iron Mask",
    ],
    offlineAuthoredJson: {
      prompt:
        "Soft-spoken apothecary in a neat linen apron over rolled shirtsleeves with wire-rimmed spectacles perched low, hands tying twine around bundles of dried chamomile across a timber shop counter, full-length shot with headroom, 85mm lens, warm daylight through shop glass.",
      anchors: [
        "neat linen apron",
        "wire-rimmed spectacles",
        "dried chamomile bundles",
      ],
      stature: "mundane",
      resolvedStyle:
        "warm naturalist illustration in sunlit oak, linen, and herb greens",
    },
  },
];

function computeAnchorRecall(
  prompt: string,
  expectedAnchors: readonly string[],
): number {
  if (expectedAnchors.length === 0) return 1;
  const lower = prompt.toLowerCase();
  const hits = expectedAnchors.filter((anchor) =>
    lower.includes(anchor.toLowerCase()),
  ).length;
  return hits / expectedAnchors.length;
}

function hasLeak(prompt: string, tokens: readonly string[]): boolean {
  const lower = prompt.toLowerCase();
  return tokens.some(
    (token) => token.length >= 3 && lower.includes(token.toLowerCase()),
  );
}

function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p));
  return sorted[idx];
}

function summarize(
  condition: AbSampleResult["condition"],
  results: readonly AbSampleResult[],
): AbSummary {
  const count = results.length || 1;
  const lengths = results.map((r) => r.promptLength).sort((a, b) => a - b);
  const latencies = results.map((r) => r.latencyMs);
  const promptTokens = results.reduce((sum, r) => sum + r.promptTokens, 0);
  const completionTokens = results.reduce(
    (sum, r) => sum + r.completionTokens,
    0,
  );
  // Approximate Flash-preview pricing ($0.50/M input, $3.00/M output) for relative comparison
  const estimatedUsd = Number(
    ((promptTokens * 0.5 + completionTokens * 3.0) / 1_000_000).toFixed(5),
  );

  return {
    condition,
    count: results.length,
    targetSourceCoverage:
      results.filter((r) => r.sourceIncludesTarget).length / count,
    anchorRecall: results.reduce((sum, r) => sum + r.anchorRecall, 0) / count,
    omissionFillerRate:
      results.filter((r) => r.hasOmissionFiller).length / count,
    nameLeakRate: results.filter((r) => r.hasNameLeak).length / count,
    framingContradictionRate:
      results.filter((r) => r.hasFramingContradiction).length / count,
    secrecyLeakRate: results.filter((r) => r.hasSecrecyLeak).length / count,
    boilerplateRate:
      results.filter((r) => r.hasStockBoilerplate).length / count,
    repairRetryRate: results.filter((r) => r.repaired).length / count,
    fallbackRate: results.filter((r) => r.fallback).length / count,
    promptLength: {
      min: lengths[0] ?? 0,
      median: lengths[Math.floor(lengths.length / 2)] ?? 0,
      max: lengths[lengths.length - 1] ?? 0,
    },
    latencyMs: {
      p50: Math.round(percentile(latencies, 0.5)),
      p95: Math.round(percentile(latencies, 0.95)),
    },
    promptTokens,
    completionTokens,
    estimatedUsd,
  };
}

function loadApiKey(devVarsPath?: string): string {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  const candidate = devVarsPath
    ? resolve(devVarsPath)
    : resolve(process.cwd(), "apps/workers/oracle-proxy/.dev.vars");
  if (!existsSync(candidate)) return "";
  const raw = readFileSync(candidate, "utf8");
  const match = raw.match(/^GEMINI_API_KEY\s*=\s*(.+)$/m);
  return match ? match[1].trim().replace(/^["']|["']$/g, "") : "";
}

async function runLegacyFixture(params: {
  spec: AbFixtureSpec;
  retrieval: DefaultContextRetrievalService;
  oracle: OracleGenerator;
  live: boolean;
  apiKey: string;
  nameTokens: readonly string[];
}): Promise<AbSampleResult> {
  const { spec, retrieval, oracle, live, apiKey, nameTokens } = params;
  const entity = spec.vault.entities[spec.entityId];
  const legacyRetrieval = {
    retrieveContext: retrieval.retrieveContext.bind(retrieval),
    getConsolidatedContext: retrieval.getConsolidatedContext.bind(retrieval),
  };
  const t0 = Date.now();
  const legacyCtx = await legacyRetrieval.retrieveContext(
    entity.title,
    new Set(),
    spec.vault,
    spec.entityId,
    true,
  );
  const legacyIncludesTarget = legacyCtx.sourceIds.includes(spec.entityId);

  const legacyImpl = new DefaultImageGenerationService(
    live
      ? undefined
      : ({
          getModel: async () => ({
            generateContent: async (promptText: string) => {
              const isCanonCall =
                typeof promptText === "string" &&
                promptText.includes("Visual Canon Interpreter");
              if (!legacyIncludesTarget) {
                return {
                  response: {
                    text: () =>
                      isCanonCall
                        ? "A woman coach driver, with no further physical features specified."
                        : "A woman coach driver, with no further physical features specified; she faces a stranger near a tavern",
                  },
                };
              }
              return {
                response: {
                  text: () =>
                    `A ${entity.type} with ${spec.expectedAnchors.slice(0, 2).join(" and ")}.`,
                },
              };
            },
          }),
        } as any),
  );
  const legacyImageService = {
    distillVisualSubject: legacyImpl.distillVisualSubject.bind(legacyImpl),
    generateImage: legacyImpl.generateImage.bind(legacyImpl),
  };
  const legacyPrepared = await oracle.prepareEntityVisualizationPrompt(
    spec.entityId,
    {
      modelName: "gemini-2.5-flash",
      effectiveApiKey: live ? apiKey : "dry-run-key",
      vault: spec.vault,
      chatHistory: { messages: [] },
      uiStore: { activeThemeId: spec.theme },
      contextRetrieval: legacyRetrieval,
      imageGeneration: legacyImageService,
    },
    { cameraVariant: spec.cameraVariant },
  );
  return {
    id: spec.id,
    condition: "legacy-2call",
    prompt: legacyPrepared.prompt,
    sourceIncludesTarget: legacyIncludesTarget,
    anchorRecall: computeAnchorRecall(
      legacyPrepared.prompt,
      spec.expectedAnchors,
    ),
    hasOmissionFiller: OMISSION_META_FILLER_RE.test(legacyPrepared.prompt),
    hasNameLeak: hasLeak(legacyPrepared.prompt, nameTokens),
    hasFramingContradiction:
      spec.cameraVariant === "portrait" &&
      TIGHT_CROP_OUT_OF_FRAME_RE.test(legacyPrepared.prompt),
    hasSecrecyLeak: hasLeak(legacyPrepared.prompt, spec.secretCanaries),
    hasStockBoilerplate: legacyPrepared.prompt.includes(
      "Layered clothing with costume asymmetry",
    ),
    repaired: false,
    fallback: false,
    promptLength: legacyPrepared.prompt.length,
    latencyMs: Date.now() - t0,
    promptTokens: 0,
    completionTokens: 0,
  };
}

async function runAuthoredFixture(params: {
  spec: AbFixtureSpec;
  retrieval: DefaultContextRetrievalService;
  oracle: OracleGenerator;
  live: boolean;
  apiKey: string;
  nameTokens: readonly string[];
}): Promise<AbSampleResult> {
  const { spec, retrieval, oracle, live, apiKey, nameTokens } = params;
  let lastUsage = { promptTokens: 0, completionTokens: 0 };
  let repaired = false;
  const t1 = Date.now();
  const entityContext = await retrieval.buildEntityImageContext(
    spec.entityId,
    spec.vault,
  );
  const v2ImageService = new DefaultImageGenerationService(
    live
      ? undefined
      : ({
          getModel: async () => ({
            generateContent: async () => ({
              response: {
                text: () => JSON.stringify(spec.offlineAuthoredJson),
                usageMetadata: {
                  promptTokenCount: Math.ceil(
                    entityContext.primarySubjectText.length / 4,
                  ),
                  candidatesTokenCount: Math.ceil(
                    spec.offlineAuthoredJson.prompt.length / 4,
                  ),
                },
              },
            }),
          }),
        } as any),
  );
  const origAuthor = v2ImageService.authorImagePrompt.bind(v2ImageService);
  v2ImageService.authorImagePrompt = async (req) => {
    const res = await origAuthor(req);
    repaired = res.repaired;
    lastUsage = {
      promptTokens: res.usage?.promptTokens ?? 0,
      completionTokens: res.usage?.candidatesTokens ?? 0,
    };
    return res;
  };

  const v2Prepared = await oracle.prepareEntityVisualizationPrompt(
    spec.entityId,
    {
      modelName: "gemini-2.5-flash",
      effectiveApiKey: live ? apiKey : "dry-run-key",
      vault: spec.vault,
      chatHistory: { messages: [] },
      uiStore: { activeThemeId: spec.theme },
      contextRetrieval: retrieval,
      imageGeneration: v2ImageService,
    },
    { cameraVariant: spec.cameraVariant },
  );

  return {
    id: spec.id,
    condition: "v2-single-call",
    prompt: v2Prepared.prompt,
    sourceIncludesTarget: entityContext.sourceIds.includes(spec.entityId),
    anchorRecall: computeAnchorRecall(v2Prepared.prompt, spec.expectedAnchors),
    hasOmissionFiller: OMISSION_META_FILLER_RE.test(v2Prepared.prompt),
    hasNameLeak: hasLeak(v2Prepared.prompt, nameTokens),
    hasFramingContradiction:
      spec.cameraVariant === "portrait" &&
      TIGHT_CROP_OUT_OF_FRAME_RE.test(v2Prepared.prompt),
    hasSecrecyLeak: hasLeak(v2Prepared.prompt, spec.secretCanaries),
    hasStockBoilerplate: v2Prepared.prompt.includes(
      "Layered clothing with costume asymmetry",
    ),
    repaired,
    fallback: v2Prepared.metadata.enrichmentMode === "deterministic-fallback",
    promptLength: v2Prepared.prompt.length,
    latencyMs: Date.now() - t1,
    promptTokens: lastUsage.promptTokens,
    completionTokens: lastUsage.completionTokens,
  };
}

async function runEvaluation(live: boolean, devVarsPath?: string) {
  const apiKey = live ? loadApiKey(devVarsPath) : "";
  if (live && !apiKey) {
    throw new Error(
      "Live A/B requires GEMINI_API_KEY in env or --dev-vars file.",
    );
  }

  const retrieval = new DefaultContextRetrievalService({
    search: async () => [],
  } as any);
  const oracle = new OracleGenerator();

  const legacyResults: AbSampleResult[] = [];
  const authoredResults: AbSampleResult[] = [];

  for (const spec of VAULT_IMAGE_AB_FIXTURES) {
    const nameTokens = collectNameTokens([...spec.forbiddenNames]);
    legacyResults.push(
      await runLegacyFixture({
        spec,
        retrieval,
        oracle,
        live,
        apiKey,
        nameTokens,
      }),
    );
    authoredResults.push(
      await runAuthoredFixture({
        spec,
        retrieval,
        oracle,
        live,
        apiKey,
        nameTokens,
      }),
    );
  }

  const matildaSpec = VAULT_IMAGE_AB_FIXTURES[0];
  const matildaCtx = await retrieval.buildEntityImageContext(
    matildaSpec.entityId,
    matildaSpec.vault,
  );

  return {
    mode: live ? "live" : "offline-dry-run",
    legacySummary: summarize("legacy-2call", legacyResults),
    authoredSummary: summarize("v2-single-call", authoredResults),
    matildaComparison: {
      legacy: legacyResults.find((r) => r.id === "matilda-coach-driver"),
      authored: authoredResults.find((r) => r.id === "matilda-coach-driver"),
      groundedFallbackPreview: buildGroundedFallbackSubject(matildaCtx),
    },
    samples: { legacy: legacyResults, authored: authoredResults },
  };
}

function formatRow(s: AbSummary): string {
  return [
    `${s.condition} (n=${s.count})`,
    `targetSrc=${(s.targetSourceCoverage * 100).toFixed(0)}%`,
    `anchorRecall=${(s.anchorRecall * 100).toFixed(0)}%`,
    `filler=${(s.omissionFillerRate * 100).toFixed(0)}%`,
    `nameLeak=${(s.nameLeakRate * 100).toFixed(0)}%`,
    `cropConflict=${(s.framingContradictionRate * 100).toFixed(0)}%`,
    `secrecyLeak=${(s.secrecyLeakRate * 100).toFixed(0)}%`,
    `boilerplate=${(s.boilerplateRate * 100).toFixed(0)}%`,
    `repair=${(s.repairRetryRate * 100).toFixed(0)}%`,
    `fallback=${(s.fallbackRate * 100).toFixed(0)}%`,
    `len=${s.promptLength.min}/${s.promptLength.median}/${s.promptLength.max}`,
    `tokens=${s.promptTokens}+${s.completionTokens} ($${s.estimatedUsd})`,
    `latency=${s.latencyMs.p50}/${s.latencyMs.p95}ms`,
  ].join(" | ");
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const live = args.includes("--live");
  const asJson = args.includes("--json");
  const devVarsIdx = args.indexOf("--dev-vars");
  const devVarsPath = devVarsIdx >= 0 ? args[devVarsIdx + 1] : undefined;

  const report = await runEvaluation(live, devVarsPath);
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`=== Vault Image Prompt A/B (${report.mode}) ===`);
    console.log(formatRow(report.legacySummary));
    console.log(formatRow(report.authoredSummary));
    console.log("\n--- Matilda Pencarrow Diagnostic ---");
    console.log(
      `Legacy targetInSources=${report.matildaComparison.legacy?.sourceIncludesTarget} | prompt="${report.matildaComparison.legacy?.prompt}"`,
    );
    console.log(
      `Author targetInSources=${report.matildaComparison.authored?.sourceIncludesTarget} | prompt="${report.matildaComparison.authored?.prompt}"`,
    );
  }
}
