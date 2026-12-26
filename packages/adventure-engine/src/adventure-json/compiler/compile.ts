import {
  canonicalizeAdventureJson,
  computeAdventureJsonHash,
} from "../canonical";
import { preflightReportFromValidationErrors } from "../preflight";
import {
  ADVENTURE_JSON_V1_FORMAT_VERSION,
  type AdventureJsonSecret,
  type AdventureJsonUnresolved,
  type AdventureJsonV1,
} from "../schema";
import { validateAdventureJson } from "../validator";
import { isPlainRecord } from "./extract-canvas-helpers";
import { extractScenarioFromCanvas } from "./extract-from-canvas";
import { extractScenarioFromMarkdown } from "./extract-from-markdown";
import { omitUndefined } from "./extract-markdown-tables";
import { isScenarioDoc } from "./extract-scenario-schema";
import {
  NameIndex,
  normalizePackageId,
  ScopedIdAllocator,
} from "./id-allocator";
import { compileNarrativeCollections } from "./map-narrative";
import { compileWorldCollections } from "./map-world";
import { sanitizePackageSecrecy } from "./sanitize-secrecy";
import type {
  AdventureCompileInput,
  AdventureCompileOptions,
  CompilableAdventureScenarioDocument,
  CompilableAdventureTopology,
  CompilableCanvasInput,
  CompilableClockSpec,
  CompilableCompiledRouteEntry,
  CompilableCompiledRouteSummary,
  CompilableLegacyMarkdownInput,
  CompiledAdventureJsonResult,
  CompiledAdventureJsonSyncResult,
} from "./types";

export const MAX_COMPILER_LOCATIONS = 250;
export const MAX_COMPILER_NPCS = 250;
export const MAX_COMPILER_THREATS = 250;
export const MAX_COMPILER_DISCOVERIES = 250;
export const MAX_COMPILER_ESCALATION_BEATS = 250;
export const MAX_COMPILER_CLIMAX_SET_PIECES = 100;
export const MAX_COMPILER_LIST_ITEMS = 250;
export const MAX_COMPILER_GRAPH_NODES = 1000;
export const MAX_COMPILER_GRAPH_EDGES = 4000;
export const MAX_COMPILER_INPUT_CHARS = 2_000_000;
/** Total array items and object properties walked in raw input, at any depth. */
export const MAX_COMPILER_INPUT_ENTRIES = 100_000;

const COLLECTION_LIMITS: ReadonlyArray<[string, number, string]> = [
  ["locations", MAX_COMPILER_LOCATIONS, "locations"],
  ["npcs", MAX_COMPILER_NPCS, "NPCs"],
  ["threats", MAX_COMPILER_THREATS, "threats"],
  ["discoveries", MAX_COMPILER_DISCOVERIES, "discoveries"],
  ["escalationBeats", MAX_COMPILER_ESCALATION_BEATS, "escalation beats"],
  ["climaxSetPieces", MAX_COMPILER_CLIMAX_SET_PIECES, "climax set pieces"],
  ["complications", MAX_COMPILER_LIST_ITEMS, "complications"],
  ["rewards", MAX_COMPILER_LIST_ITEMS, "rewards"],
  ["outcomes", MAX_COMPILER_LIST_ITEMS, "outcomes"],
  ["hooks", MAX_COMPILER_LIST_ITEMS, "hooks"],
];

function exceeds(val: unknown, max: number): boolean {
  return Array.isArray(val) && val.length > max;
}

function checkRawScenarioCollectionCounts(raw: unknown): string | null {
  if (!isPlainRecord(raw)) return null;
  for (const [key, max, label] of COLLECTION_LIMITS) {
    if (exceeds(raw[key], max)) {
      return `Scenario exceeds maximum compilable ${label} (${max}).`;
    }
  }
  if (
    isPlainRecord(raw.lockedTruth) &&
    exceeds(raw.lockedTruth.assets, MAX_COMPILER_LIST_ITEMS)
  ) {
    return `Scenario exceeds maximum compilable assets (${MAX_COMPILER_LIST_ITEMS}).`;
  }
  if (isPlainRecord(raw.graph)) {
    if (exceeds(raw.graph.nodes, MAX_COMPILER_GRAPH_NODES)) {
      return `Scenario exceeds maximum compilable graph nodes (${MAX_COMPILER_GRAPH_NODES}).`;
    }
    if (exceeds(raw.graph.edges, MAX_COMPILER_GRAPH_EDGES)) {
      return `Scenario exceeds maximum compilable graph edges (${MAX_COMPILER_GRAPH_EDGES}).`;
    }
  }
  return null;
}

function validCanvasNode(node: unknown): boolean {
  return (
    isPlainRecord(node) &&
    typeof node.id === "string" &&
    node.id.trim().length > 0 &&
    (node.data === undefined || isPlainRecord(node.data))
  );
}

function validCanvasEdge(edge: unknown): boolean {
  return (
    isPlainRecord(edge) &&
    typeof edge.source === "string" &&
    typeof edge.target === "string" &&
    (edge.data === undefined || isPlainRecord(edge.data))
  );
}

function checkCanvasShapeAndBounds(canvas: unknown): string | null {
  if (!isPlainRecord(canvas)) return "Canvas input must be an object.";
  if (!Array.isArray(canvas.nodes))
    return "Canvas input requires a nodes array.";
  if (!Array.isArray(canvas.edges))
    return "Canvas input requires an edges array.";
  if (canvas.nodes.length > MAX_COMPILER_GRAPH_NODES) {
    return `Canvas exceeds maximum compilable node count (${MAX_COMPILER_GRAPH_NODES}).`;
  }
  if (canvas.edges.length > MAX_COMPILER_GRAPH_EDGES) {
    return `Canvas exceeds maximum compilable edge count (${MAX_COMPILER_GRAPH_EDGES}).`;
  }
  if (!canvas.nodes.every(validCanvasNode)) {
    return "Canvas input contains malformed node entries.";
  }
  if (!canvas.edges.every(validCanvasEdge)) {
    return "Canvas input contains malformed edge entries.";
  }
  return isPlainRecord(canvas.metadata)
    ? checkRawScenarioCollectionCounts(canvas.metadata.adventureScenario)
    : null;
}

function containerChildren(value: unknown, seen: Set<object>): unknown[] {
  if (!value || typeof value !== "object" || seen.has(value)) return [];
  seen.add(value);
  if (Array.isArray(value)) return value;
  return isPlainRecord(value) ? Object.values(value) : [];
}

/**
 * One bounded walk over raw input: caps total text and total container
 * entries, checking the entry count before children join the work stack so an
 * oversized array or object is rejected without being copied.
 */
function checkAggregateTextBudget(input: unknown): string | null {
  const stack: unknown[] = [input];
  const seen = new Set<object>();
  let totalChars = 0;
  let totalEntries = 0;
  while (stack.length > 0) {
    const value = stack.pop();
    if (typeof value === "string") {
      totalChars += value.length;
      if (totalChars > MAX_COMPILER_INPUT_CHARS) {
        return `Adventure input text exceeds compiler budget (${MAX_COMPILER_INPUT_CHARS} chars).`;
      }
      continue;
    }
    const children = containerChildren(value, seen);
    totalEntries += children.length;
    if (totalEntries > MAX_COMPILER_INPUT_ENTRIES) {
      return `Adventure input exceeds compiler budget (${MAX_COMPILER_INPUT_ENTRIES} entries).`;
    }
    for (const child of children) stack.push(child);
  }
  return null;
}

function checkRawInputBounds(input: AdventureCompileInput): string | null {
  const textBudgetError = checkAggregateTextBudget(input);
  if (textBudgetError) return textBudgetError;
  if (!isPlainRecord(input)) return null;
  if (input.canvas !== undefined)
    return checkCanvasShapeAndBounds(input.canvas);
  if (input.scenario !== undefined) {
    return checkRawScenarioCollectionCounts(input.scenario);
  }
  const mdSource = isPlainRecord(input.output) ? input.output : input;
  const nestedScenario =
    "adventureScenario" in mdSource ? mdSource.adventureScenario : undefined;
  return (
    checkRawScenarioCollectionCounts(nestedScenario) ??
    checkRawScenarioCollectionCounts(input)
  );
}

type ScenarioResolution =
  | { status: "ok"; scenario: CompilableAdventureScenarioDocument }
  | { status: "empty" }
  | { status: "invalid"; message: string };

function isDirectScenarioPayload(input: Record<string, unknown>): boolean {
  const isLegacyMd =
    "content" in input ||
    "lore" in input ||
    "adventureGraph" in input ||
    "adventureScenario" in input;
  const hasScenarioShape =
    "lockedTruth" in input || "locations" in input || "graph" in input;
  return !isLegacyMd && hasScenarioShape;
}

function wrapExtractedScenario(
  scenario: CompilableAdventureScenarioDocument | null,
): ScenarioResolution {
  return scenario && scenario.title.trim()
    ? { status: "ok", scenario }
    : { status: "empty" };
}

function validateScenarioCandidate(
  candidate: unknown,
  message: string,
): ScenarioResolution {
  return isScenarioDoc(candidate)
    ? { status: "ok", scenario: candidate }
    : { status: "invalid", message };
}

function resolveMarkdownInput(
  input: Record<string, unknown>,
): ScenarioResolution {
  const mdSource = (
    isPlainRecord(input.output) ? input.output : input
  ) as CompilableLegacyMarkdownInput;
  if (mdSource.adventureScenario !== undefined) {
    return validateScenarioCandidate(
      mdSource.adventureScenario,
      "Embedded adventure scenario failed structural validation.",
    );
  }
  const adventureTopology = isPlainRecord(input.output)
    ? ((input.adventureTopology as CompilableAdventureTopology | undefined) ??
      mdSource.adventureTopology)
    : mdSource.adventureTopology;
  return wrapExtractedScenario(
    extractScenarioFromMarkdown(
      adventureTopology ? { ...mdSource, adventureTopology } : mdSource,
    ),
  );
}

function resolveScenarioInput(
  input: AdventureCompileInput,
): ScenarioResolution {
  if (!isPlainRecord(input)) return { status: "empty" };
  if (input.scenario !== undefined) {
    return validateScenarioCandidate(
      input.scenario,
      "Scenario input failed structural validation.",
    );
  }
  if (input.canvas !== undefined) {
    return wrapExtractedScenario(
      extractScenarioFromCanvas(input.canvas as CompilableCanvasInput),
    );
  }
  if (isDirectScenarioPayload(input)) {
    return validateScenarioCandidate(
      input,
      "Scenario document is missing required fields or contains invalid entries.",
    );
  }
  return resolveMarkdownInput(input);
}

function emptyFailure(
  reason: "empty-adventure-input" | "validation-failed",
  message: string,
): CompiledAdventureJsonSyncResult {
  const errors = [{ code: "SCHEMA_VALIDATION_ERROR" as const, message }];
  return {
    ok: false,
    reason,
    preflight: preflightReportFromValidationErrors(errors),
    errors,
  };
}

function buildSourceBlock(
  options: AdventureCompileOptions,
  title: string,
): AdventureJsonV1["source"] {
  const author = options.author?.trim();
  const url = options.sourceUrl?.trim();
  return {
    title: options.sourceTitle?.trim() || title,
    ...(author ? { authors: [author] } : {}),
    ...(url ? { url } : {}),
    ...(options.sourceDocumentHash
      ? { documentHash: options.sourceDocumentHash }
      : {}),
  };
}

function buildPremiseBlock(
  scenario: CompilableAdventureScenarioDocument,
  summary: string,
  title: string,
): AdventureJsonV1["premise"] {
  const lt = scenario.lockedTruth;
  const background =
    summary || lt.initialSituation.trim() || lt.coldOpen.trim() || title;
  const hook =
    lt.primaryObjective.trim() ||
    scenario.hooks[0]?.trim() ||
    summary ||
    "Uncover the crisis unfolding at the starting location.";
  const seenTheme = new Set<string>();
  const theme = [
    scenario.genre,
    scenario.archetype,
    scenario.scale,
    scenario.throughline,
  ]
    .map((s) => s?.trim())
    .filter((s): s is string => Boolean(s))
    .filter((s) => {
      const k = s.toLowerCase();
      if (seenTheme.has(k)) return false;
      seenTheme.add(k);
      return true;
    });
  const tone = scenario.tone.trim();
  return {
    background,
    hook,
    ...(theme.length > 0 ? { theme } : {}),
    ...(tone ? { tone } : {}),
  };
}

function buildSystemBlock(
  options: AdventureCompileOptions,
): AdventureJsonV1["system"] {
  const system: AdventureJsonV1["system"] = {
    name: options.systemName?.trim() || "System-Agnostic TTRPG",
  };
  if (options.targetParty) system.targetParty = options.targetParty;
  return system;
}

function allowlistClockSpec(
  spec: CompilableClockSpec | undefined,
): Record<string, unknown> | undefined {
  if (!spec) return undefined;
  return omitUndefined({
    mode: spec.mode,
    unit: spec.unit,
    length: spec.length,
    unitLasts: spec.unitLasts,
    steps: spec.steps,
    stepMarks: spec.stepMarks?.map((mark) => ({
      step: mark.step,
      at: mark.at,
    })),
    movedBy: spec.movedBy,
    local: spec.local,
    startsAt: spec.startsAt,
    climaxAt: spec.climaxAt,
    fastestRouteCost: spec.fastestRouteCost,
    spareBudget: spec.spareBudget,
    delayCost: spec.delayCost,
    midpointCost: spec.midpointCost,
    hasTravelTimes: spec.hasTravelTimes,
  });
}

function allowlistRouteEntry(
  entry: CompilableCompiledRouteEntry,
): Record<string, unknown> {
  return omitUndefined({
    from: entry.from,
    to: entry.to,
    fromLocationId: entry.fromLocationId,
    toLocationId: entry.toLocationId,
    twoWay: entry.twoWay,
    cost: entry.cost,
    unit: entry.unit,
    status: entry.status,
    opensAt: entry.opensAt,
    gatedBy: entry.gatedBy,
    pastLockCost: entry.pastLockCost,
  });
}

function allowlistRouteSummary(
  summary: CompilableCompiledRouteSummary | undefined,
): Record<string, unknown> | undefined {
  if (!summary) return undefined;
  return omitUndefined({
    hasTravelTimes: summary.hasTravelTimes,
    unit: summary.unit,
    entryPlace: summary.entryPlace,
    climaxPlace: summary.climaxPlace,
    fastestRouteCost: summary.fastestRouteCost,
    quickestApproachFrom: summary.quickestApproachFrom,
    assumesLocksOpen: summary.assumesLocksOpen,
    entries: summary.entries.map(allowlistRouteEntry),
  });
}

function buildScenarioExtension(
  scenario: CompilableAdventureScenarioDocument,
  horizonRecordIds: string[],
  routeSummary: CompilableCompiledRouteSummary | undefined,
): Record<string, unknown> {
  const clockSpec = allowlistClockSpec(scenario.lockedTruth.clockSpec);
  const compiledRouteSummary = allowlistRouteSummary(routeSummary);
  return omitUndefined({
    version: 1,
    prepMode: scenario.prepMode,
    scale: scenario.scale,
    genre: scenario.genre,
    archetype: scenario.archetype,
    themeId: scenario.themeId,
    horizonRecordIds,
    clockSpec,
    routeSummary: compiledRouteSummary,
  });
}

function buildPackageMetadata(
  scenario: CompilableAdventureScenarioDocument,
  options: AdventureCompileOptions,
  title: string,
  horizonRecordIds: string[],
  routeSummary: CompilableCompiledRouteSummary | undefined,
): Pick<
  AdventureJsonV1,
  | "formatVersion"
  | "id"
  | "title"
  | "version"
  | "description"
  | "premise"
  | "source"
  | "system"
  | "extensions"
> {
  const summary = scenario.summary.trim();
  const base: ReturnType<typeof buildPackageMetadata> = {
    formatVersion: ADVENTURE_JSON_V1_FORMAT_VERSION,
    id: normalizePackageId(options.packageId, title),
    title,
    version: options.version?.trim() || "1.0.0",
    premise: buildPremiseBlock(scenario, summary, title),
    source: buildSourceBlock(options, title),
    system: buildSystemBlock(options),
    extensions: {
      "com.codexcryptica.scenario": buildScenarioExtension(
        scenario,
        horizonRecordIds,
        routeSummary,
      ) as AdventureJsonV1["extensions"] extends
        | Record<string, infer V>
        | undefined
        ? V
        : never,
    },
  };
  if (summary) base.description = summary;
  return base;
}

/** Deterministic synchronous compiler from Scenario/Markdown/Canvas to AdventureJsonV1. */
export function compileAdventureJsonV1Sync(
  input: AdventureCompileInput,
  options: AdventureCompileOptions = {},
): CompiledAdventureJsonSyncResult {
  try {
    const rawBoundError = checkRawInputBounds(input);
    if (rawBoundError) return emptyFailure("validation-failed", rawBoundError);

    const resolution = resolveScenarioInput(input);
    if (resolution.status === "invalid") {
      return emptyFailure("validation-failed", resolution.message);
    }
    if (resolution.status === "empty") {
      return emptyFailure(
        "empty-adventure-input",
        "Adventure input has no title or structured scenario content to compile.",
      );
    }
    const scenario = resolution.scenario;
    const scenarioBoundError = checkRawScenarioCollectionCounts(scenario);
    if (scenarioBoundError) {
      return emptyFailure("validation-failed", scenarioBoundError);
    }

    const alloc = new ScopedIdAllocator();
    const nameIndex = new NameIndex();
    const unresolved: AdventureJsonUnresolved[] = [];
    const worldSecrets: AdventureJsonSecret[] = [];
    const world = compileWorldCollections(
      scenario,
      alloc,
      nameIndex,
      unresolved,
      worldSecrets,
    );
    const narrative = compileNarrativeCollections(
      scenario,
      world,
      alloc,
      nameIndex,
      unresolved,
      worldSecrets,
    );
    const title = scenario.title.trim().slice(0, 200) || "Untitled Adventure";
    const horizonRecordIds = unresolved
      .filter((u) => u.code === "HORIZON_NODE_UNEXPANDED")
      .map((u) => u.relatedEntityId ?? u.id);

    const pkg: AdventureJsonV1 = {
      ...buildPackageMetadata(
        scenario,
        options,
        title,
        horizonRecordIds,
        world.routeSummary,
      ),
      locations: world.locations,
      actors: world.actors,
      factions: world.factions,
      scenes: narrative.scenes,
      encounters: narrative.encounters,
      clues: narrative.clues,
      rumours: narrative.rumours,
      items: world.items,
      secrets: narrative.secrets,
      endings: narrative.endings,
      unresolved,
    };
    sanitizePackageSecrecy(pkg, scenario);
    // A title-derived package ID is a slug of the raw title, so rebuild it from
    // the sanitized title when redaction changed it.
    if (pkg.title !== title && !options.packageId?.trim()) {
      pkg.id = normalizePackageId(undefined, pkg.title);
    }

    const validated = validateAdventureJson(pkg);
    if (!validated.ok) {
      return {
        ok: false,
        reason: "validation-failed",
        preflight: preflightReportFromValidationErrors(validated.errors),
        errors: validated.errors,
      };
    }
    return {
      ok: true,
      package: validated.value,
      preflight: {
        status: "valid",
        sourceFidelity: "not-checked",
        findings: [],
      },
      warnings: unresolved.map((u) => u.message),
    };
  } catch (err) {
    return emptyFailure(
      "validation-failed",
      err instanceof Error ? err.message : "Adventure compilation failed.",
    );
  }
}

/** Compile, validate, and compute deterministic canonical SHA-256 hash. */
export async function compileAdventureToJsonV1(
  input: AdventureCompileInput,
  options: AdventureCompileOptions = {},
): Promise<CompiledAdventureJsonResult> {
  const sync = compileAdventureJsonV1Sync(input, options);
  if (!sync.ok) return sync;
  const canonicalJson = canonicalizeAdventureJson(sync.package);
  const hash = await computeAdventureJsonHash(sync.package);
  return {
    ok: true,
    package: sync.package,
    hash,
    canonicalJson,
    preflight: sync.preflight,
    warnings: sync.warnings,
  };
}
