/**
 * In-vault adapter for materialising staged `codex-pending-adventure` envelopes
 * (#6809).
 *
 * Dynamically loads `@codex/adventure-engine/materialiser` so `/` and public
 * marketing entry graphs remain clean, and reuses `AdventureGraphMaterialiser`
 * and `#6808` gateway/outcome contracts without modifying near-limit files.
 */

import type {
  AdventureMaterialisationInput,
  AdventureMaterialisationPlan,
  ExistingEntitySummary,
} from "@codex/adventure-engine/materialiser";
import { adventureGraphMaterialiser } from "#lib/services/adventure/adventure-graph-materialiser.js";
import {
  toExistingEntitySummaries,
  type DefaultVaultGatewaySource,
} from "#lib/services/adventure/adventure-graph-materialiser-gateway.js";
import type {
  AdventureMaterialiserVaultGateway,
  ApplyMaterialisationResult,
} from "#lib/services/adventure/adventure-graph-materialiser-types.js";
import { toMaterialiserVaultGateway } from "#lib/services/generators/one-shot-materialise-save.js";
import type {
  MaterialiserModuleLoader,
  OneShotMaterialiseDeps,
  OneShotMaterialiseError,
  OneShotMaterialiseOutcome,
  OneShotMaterialisePlanResult,
} from "#lib/services/generators/one-shot-materialise-types.js";
import {
  findUnsafePendingAdventureKey,
  getPendingAdventureTitle,
  MAX_PENDING_ADVENTURE_BYTES,
  type PendingAdventureEnvelope,
  type PendingAdventureKind,
} from "./pending-adventure-handoff.js";

const UTF8_ENCODER = new TextEncoder();

const defaultLoadMaterialiser: MaterialiserModuleLoader = () =>
  import("@codex/adventure-engine/materialiser");

export interface PendingAdventureMaterialiseChoices {
  noteTitle?: string;
  gmOnly?: boolean;
  parentId?: string | null;
  confirmedReuse?: Record<string, string>;
  requestVaultId?: string | null;
  getActiveVaultId?: () => string | null;
  signal?: AbortSignal;
  beforeWrite?: () => void;
}

export interface BuildPendingAdventurePlanOptions {
  existingEntities: readonly ExistingEntitySummary[];
  choices?: PendingAdventureMaterialiseChoices;
  loadMaterialiser?: MaterialiserModuleLoader;
}

export interface MaterialisePendingAdventureOptions {
  vault: AdventureMaterialiserVaultGateway | DefaultVaultGatewaySource;
  choices?: PendingAdventureMaterialiseChoices;
  deps?: OneShotMaterialiseDeps;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function assertNotAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  throw (
    signal.reason ??
    new DOMException("Adventure materialisation aborted.", "AbortError")
  );
}

function failPlan(
  error: OneShotMaterialiseError,
): OneShotMaterialisePlanResult {
  return { ok: false, errors: [error], warnings: [] };
}

function validateEnvelopePreconditions(
  envelope: PendingAdventureEnvelope,
  existingEntities: readonly ExistingEntitySummary[],
  rawParentId: string | null | undefined,
):
  | { ok: true; parentId: string | undefined }
  | { ok: false; result: OneShotMaterialisePlanResult } {
  const unsafeReason = findUnsafePendingAdventureKey(envelope.data);
  if (unsafeReason) {
    return {
      ok: false,
      result: failPlan({ code: "UNSAFE_KEY", message: unsafeReason }),
    };
  }

  const byteLength = UTF8_ENCODER.encode(JSON.stringify(envelope)).byteLength;
  if (byteLength > MAX_PENDING_ADVENTURE_BYTES) {
    return {
      ok: false,
      result: failPlan({
        code: "PAYLOAD_TOO_LARGE",
        message: `Adventure handoff payload is ${byteLength} bytes, exceeding the ${MAX_PENDING_ADVENTURE_BYTES}-byte limit.`,
      }),
    };
  }

  const trimmedParent = rawParentId?.trim() ?? "";
  if (trimmedParent && !existingEntities.some((e) => e.id === trimmedParent)) {
    return {
      ok: false,
      result: failPlan({
        code: "INVALID_PARENT",
        message: `Selected parent entry "${trimmedParent}" no longer exists in this vault.`,
        entityId: trimmedParent,
      }),
    };
  }

  return { ok: true, parentId: trimmedParent || undefined };
}

function overrideCanvasSituationNodes(
  nodes: unknown,
  trimmed: string,
): unknown {
  if (!Array.isArray(nodes)) return nodes;
  let changed = false;
  const next = nodes.map((node) => {
    if (!isPlainRecord(node)) return node;
    const nodeType =
      isPlainRecord(node.data) && typeof node.data.type === "string"
        ? node.data.type.trim()
        : typeof node.type === "string"
          ? node.type.trim()
          : "";
    if (nodeType !== "situation") return node;
    changed = true;
    const data = isPlainRecord(node.data) ? node.data : {};
    return { ...node, data: { ...data, title: trimmed } };
  });
  return changed ? next : nodes;
}

function overrideCanvasTitle(
  canvas: Record<string, unknown>,
  trimmed: string,
): Record<string, unknown> {
  const nextNodes = overrideCanvasSituationNodes(canvas.nodes, trimmed);
  const nextMetadata =
    isPlainRecord(canvas.metadata) &&
    isPlainRecord(canvas.metadata.adventureScenario)
      ? {
          ...canvas.metadata,
          adventureScenario: {
            ...canvas.metadata.adventureScenario,
            title: trimmed,
          },
        }
      : canvas.metadata;
  const nextLinkedNote = isPlainRecord(canvas.linkedNote)
    ? { ...canvas.linkedNote, title: trimmed }
    : canvas.linkedNote;
  return {
    ...canvas,
    title: trimmed,
    ...(typeof canvas.name === "string" ? { name: trimmed } : {}),
    ...(nextNodes !== canvas.nodes ? { nodes: nextNodes } : {}),
    ...(nextMetadata !== canvas.metadata ? { metadata: nextMetadata } : {}),
    ...(nextLinkedNote !== canvas.linkedNote
      ? { linkedNote: nextLinkedNote }
      : {}),
  };
}

function overrideLegacyMarkdownTitle(
  markdownInput: Record<string, unknown>,
  trimmed: string,
): Record<string, unknown> {
  return {
    ...markdownInput,
    title: trimmed,
    ...(isPlainRecord(markdownInput.adventureScenario)
      ? {
          adventureScenario: {
            ...markdownInput.adventureScenario,
            title: trimmed,
          },
        }
      : {}),
  };
}

function applyScenarioTitleOverride(
  data: Record<string, unknown>,
  trimmed: string,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...data };
  if (
    typeof data.title === "string" ||
    (!isPlainRecord(data.scenario) &&
      !isPlainRecord(data.output) &&
      !isPlainRecord(data.canvas))
  ) {
    next.title = trimmed;
  }
  if (isPlainRecord(data.adventureScenario)) {
    next.adventureScenario = { ...data.adventureScenario, title: trimmed };
  }
  if (isPlainRecord(data.scenario)) {
    next.scenario = { ...data.scenario, title: trimmed };
  }
  if (isPlainRecord(data.output)) {
    next.output = overrideLegacyMarkdownTitle(data.output, trimmed);
  }
  if (isPlainRecord(data.canvas)) {
    next.canvas = overrideCanvasTitle(data.canvas, trimmed);
  }
  return next;
}

function applyNoteTitleOverride(
  adventureKind: PendingAdventureKind,
  data: Record<string, unknown>,
  rawTitle: string | undefined,
): Record<string, unknown> {
  const trimmed = rawTitle?.trim();
  if (!trimmed) return data;
  if (adventureKind === "adventure-scenario") {
    return applyScenarioTitleOverride(data, trimmed);
  }
  return data.title === trimmed ? data : { ...data, title: trimmed };
}

function resolveMaterialiserGateway(
  vault: AdventureMaterialiserVaultGateway | DefaultVaultGatewaySource,
): AdventureMaterialiserVaultGateway {
  const candidate = vault as Partial<AdventureMaterialiserVaultGateway>;
  return typeof candidate.addConnectionsForSource === "function"
    ? (candidate as AdventureMaterialiserVaultGateway)
    : toMaterialiserVaultGateway(vault);
}

function readActiveVaultId(
  vault: AdventureMaterialiserVaultGateway,
  choices: PendingAdventureMaterialiseChoices | undefined,
): string | null {
  return choices?.getActiveVaultId?.() ?? vault.activeVaultId ?? null;
}

function ensureVaultScopeAndSignal(
  expectedVaultId: string | null,
  vault: AdventureMaterialiserVaultGateway,
  choices: PendingAdventureMaterialiseChoices | undefined,
): void {
  if (readActiveVaultId(vault, choices) !== expectedVaultId) {
    throw new Error(
      "World changed while importing this adventure. Please review and retry.",
    );
  }
  assertNotAborted(choices?.signal);
  choices?.beforeWrite?.();
}

function formatPlanOutcome(
  plan: AdventureMaterialisationPlan,
  applied: ApplyMaterialisationResult,
): OneShotMaterialiseOutcome {
  const rootId = plan.rootNodeKey;
  const createdRoot = plan.nodes.find((n) => n.nodeKey === rootId);
  const reusedRoot = plan.reusedEntities.find((r) => r.nodeKey === rootId);
  return {
    rootEntityId: applied.rootEntityId,
    rootTitle: createdRoot?.title ?? reusedRoot?.title ?? plan.sourceTitle,
    adventureLabel: applied.adventureLabel,
    packageId: plan.packageId,
    packageHash: plan.packageHash,
    createdCount: applied.createdEntityIds.length,
    reusedCount: applied.reusedEntityIds.length,
    edgesCreated: applied.edgesCreated,
    edgesSkipped: applied.edgesSkipped,
    hiddenCount: plan.summary.hiddenCount,
    warnings: plan.warnings,
    reusedEntityIds: applied.reusedEntityIds,
    createdEntityIds: applied.createdEntityIds,
    addedLabels: applied.addedLabels,
  };
}

/**
 * Build a deterministic, spoiler-safe materialisation plan for a staged
 * `PendingAdventureEnvelope` without writing to the vault or invoking any LLM.
 */
export async function buildPendingAdventurePlan(
  envelope: PendingAdventureEnvelope,
  options: BuildPendingAdventurePlanOptions,
): Promise<OneShotMaterialisePlanResult> {
  const { existingEntities, choices } = options;
  assertNotAborted(choices?.signal);

  const check = validateEnvelopePreconditions(
    envelope,
    existingEntities,
    choices?.parentId,
  );
  if (!check.ok) return check.result;

  const effectiveData = applyNoteTitleOverride(
    envelope.adventureKind,
    envelope.data,
    choices?.noteTitle,
  );
  const materialiser = await (
    options.loadMaterialiser ?? defaultLoadMaterialiser
  )();
  assertNotAborted(choices?.signal);

  const planInput: AdventureMaterialisationInput = {
    kind: envelope.adventureKind,
    data: effectiveData as never,
    packageId: envelope.packageId,
  };
  const planned = await materialiser.createAdventureMaterialisationPlan(
    planInput,
    {
      ...(check.parentId ? { parentId: check.parentId } : {}),
      gmOnlyDefault: choices?.gmOnly ?? true,
      existingEntities,
      ...(choices?.confirmedReuse !== undefined
        ? { confirmedReuse: choices.confirmedReuse }
        : {}),
    },
  );
  assertNotAborted(choices?.signal);
  return planned;
}

/**
 * Plan and atomically materialise a staged `PendingAdventureEnvelope` into the
 * target vault through `AdventureGraphMaterialiser`.
 */
export async function materialisePendingAdventure(
  envelope: PendingAdventureEnvelope,
  options: MaterialisePendingAdventureOptions,
): Promise<OneShotMaterialiseOutcome> {
  const { choices, deps } = options;
  const gateway = resolveMaterialiserGateway(options.vault);
  const expectedVaultId =
    choices?.requestVaultId !== undefined
      ? (choices.requestVaultId ?? null)
      : readActiveVaultId(gateway, choices);

  ensureVaultScopeAndSignal(expectedVaultId, gateway, choices);
  const planned = await buildPendingAdventurePlan(envelope, {
    existingEntities: toExistingEntitySummaries(gateway.entities),
    choices,
    loadMaterialiser: deps?.loadMaterialiser,
  });
  ensureVaultScopeAndSignal(expectedVaultId, gateway, choices);

  if (!planned.ok) {
    const detail = planned.errors
      .map((e) => e.message)
      .filter(Boolean)
      .join("; ");
    throw new Error(
      detail || `Cannot materialise "${getPendingAdventureTitle(envelope)}".`,
    );
  }

  const applier = deps?.materialiser ?? adventureGraphMaterialiser;
  const applied = await applier.applyPlan(planned.plan, {
    vault: gateway,
    requestVaultId: expectedVaultId,
    getActiveVaultId: () => readActiveVaultId(gateway, choices),
    signal: choices?.signal,
    ...(choices?.beforeWrite ? { beforeWrite: choices.beforeWrite } : {}),
  });
  return formatPlanOutcome(planned.plan, applied);
}
