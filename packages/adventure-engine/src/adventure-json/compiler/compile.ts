import {
  canonicalizeAdventureJson,
  computeAdventureJsonHash,
} from "../canonical";
import {
  preflightReportFromValidationErrors,
  type AdventurePreflightReport,
} from "../preflight";
import {
  ADVENTURE_JSON_V1_FORMAT_VERSION,
  type AdventureJsonSecret,
  type AdventureJsonUnresolved,
  type AdventureJsonV1,
} from "../schema";
import { validateAdventureJson } from "../validator";
import { isScenarioDoc } from "./extract-canvas-overlay";
import { extractScenarioFromCanvas } from "./extract-from-canvas";
import { extractScenarioFromMarkdown } from "./extract-from-markdown";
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
  CompilableCanvasInput,
  CompilableLegacyMarkdownInput,
  CompiledAdventureJsonResult,
  CompiledAdventureJsonSyncResult,
} from "./types";

export const MAX_COMPILER_LOCATIONS = 250;
export const MAX_COMPILER_NPCS = 250;
export const MAX_COMPILER_THREATS = 250;
export const MAX_COMPILER_GRAPH_NODES = 1000;
export const MAX_COMPILER_GRAPH_EDGES = 4000;

function checkRawInputBounds(input: AdventureCompileInput): string | null {
  if (!input || typeof input !== "object") return null;
  const wrapped = input as { canvas?: CompilableCanvasInput };
  if (!wrapped.canvas) return null;
  if (wrapped.canvas.nodes.length > MAX_COMPILER_GRAPH_NODES) {
    return `Canvas exceeds maximum compilable node count (${MAX_COMPILER_GRAPH_NODES}).`;
  }
  if (wrapped.canvas.edges.length > MAX_COMPILER_GRAPH_EDGES) {
    return `Canvas exceeds maximum compilable edge count (${MAX_COMPILER_GRAPH_EDGES}).`;
  }
  return null;
}

function checkScenarioBounds(
  scenario: CompilableAdventureScenarioDocument,
): string | null {
  if (scenario.locations.length > MAX_COMPILER_LOCATIONS) {
    return `Scenario exceeds maximum compilable locations (${MAX_COMPILER_LOCATIONS}).`;
  }
  if (scenario.npcs.length > MAX_COMPILER_NPCS) {
    return `Scenario exceeds maximum compilable NPCs (${MAX_COMPILER_NPCS}).`;
  }
  if (scenario.threats.length > MAX_COMPILER_THREATS) {
    return `Scenario exceeds maximum compilable threats (${MAX_COMPILER_THREATS}).`;
  }
  if (scenario.graph.nodes.length > MAX_COMPILER_GRAPH_NODES) {
    return `Scenario exceeds maximum compilable graph nodes (${MAX_COMPILER_GRAPH_NODES}).`;
  }
  if (scenario.graph.edges.length > MAX_COMPILER_GRAPH_EDGES) {
    return `Scenario exceeds maximum compilable graph edges (${MAX_COMPILER_GRAPH_EDGES}).`;
  }
  return null;
}

function resolveScenarioInput(
  input: AdventureCompileInput,
): CompilableAdventureScenarioDocument | null {
  if (!input || typeof input !== "object") return null;
  if (isScenarioDoc(input)) return input;
  const wrapped = input as {
    scenario?: CompilableAdventureScenarioDocument;
    output?: CompilableLegacyMarkdownInput;
    canvas?: CompilableCanvasInput;
  };
  if (wrapped.canvas) return extractScenarioFromCanvas(wrapped.canvas);
  if (wrapped.scenario && isScenarioDoc(wrapped.scenario)) {
    return wrapped.scenario;
  }
  const mdSource = wrapped.output ?? (input as CompilableLegacyMarkdownInput);
  if (mdSource.adventureScenario && isScenarioDoc(mdSource.adventureScenario)) {
    return mdSource.adventureScenario;
  }
  return extractScenarioFromMarkdown(mdSource);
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

function buildPackageMetadata(
  scenario: CompilableAdventureScenarioDocument,
  options: AdventureCompileOptions,
  title: string,
  horizonRecordIds: string[],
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
  // Keep premise.background distinct from openingScene.readAloud to avoid retrieval bloat.
  const background =
    scenario.summary.trim() ||
    scenario.lockedTruth.initialSituation.trim() ||
    scenario.lockedTruth.coldOpen.trim() ||
    title;
  const hook =
    scenario.lockedTruth.primaryObjective.trim() ||
    scenario.hooks[0]?.trim() ||
    scenario.summary.trim() ||
    "Uncover the crisis unfolding at the starting location.";
  const theme = [scenario.genre, scenario.archetype, scenario.scale]
    .map((s) => s?.trim())
    .filter((s): s is string => Boolean(s));
  const summary = scenario.summary.trim();
  const tone = scenario.tone.trim();
  const author = options.author?.trim();
  const sourceUrl = options.sourceUrl?.trim();

  return {
    formatVersion: ADVENTURE_JSON_V1_FORMAT_VERSION,
    id: normalizePackageId(options.packageId, title),
    title,
    version: options.version?.trim() || "1.0.0",
    ...(summary ? { description: summary } : {}),
    premise: {
      background,
      hook,
      ...(theme.length > 0 ? { theme } : {}),
      ...(tone ? { tone } : {}),
    },
    source: {
      title: options.sourceTitle?.trim() || title,
      ...(author ? { authors: [author] } : {}),
      ...(sourceUrl ? { url: sourceUrl } : {}),
      ...(options.sourceDocumentHash
        ? { documentHash: options.sourceDocumentHash }
        : {}),
    },
    system: {
      name: options.systemName?.trim() || "System-Agnostic TTRPG",
      ...(options.targetParty ? { targetParty: options.targetParty } : {}),
    },
    extensions: {
      "com.codexcryptica.scenario": {
        version: 1,
        prepMode: scenario.prepMode,
        scale: scenario.scale,
        genre: scenario.genre,
        archetype: scenario.archetype,
        themeId: scenario.themeId,
        horizonRecordIds,
      },
    },
  };
}

/** Deterministic synchronous compiler from Scenario/Markdown/Canvas to AdventureJsonV1. */
export function compileAdventureJsonV1Sync(
  input: AdventureCompileInput,
  options: AdventureCompileOptions = {},
): CompiledAdventureJsonSyncResult {
  const rawBoundError = checkRawInputBounds(input);
  if (rawBoundError) return emptyFailure("validation-failed", rawBoundError);

  const scenario = resolveScenarioInput(input);
  if (!scenario || !scenario.title.trim()) {
    return emptyFailure(
      "empty-adventure-input",
      "Adventure input has no title or structured scenario content to compile.",
    );
  }
  const scenarioBoundError = checkScenarioBounds(scenario);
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
    ...buildPackageMetadata(scenario, options, title, horizonRecordIds),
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

  const validated = validateAdventureJson(pkg);
  if (!validated.ok) {
    return {
      ok: false,
      reason: "validation-failed",
      preflight: preflightReportFromValidationErrors(validated.errors),
      errors: validated.errors,
    };
  }

  const preflight: AdventurePreflightReport = {
    status: "valid",
    sourceFidelity: "not-checked",
    findings: [],
  };
  return {
    ok: true,
    package: validated.value,
    preflight,
    warnings: unresolved.map((u) => u.message),
  };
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
