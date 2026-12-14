import type { IntentCategory } from "generator-engine";
import type { EntityType } from "schema";
import type { StorageLike } from "#lib/utils/runtime-deps.js";

/** Maps a Guided Mode intent category to the underlying generator id. `null`
 * for "custom" — the user picks a generator from the full configure form. */
export const INTENT_CATEGORY_GENERATOR_ID: Record<
  IntentCategory,
  string | null
> = {
  character: "npc",
  place: "settlement",
  faction: "faction",
  event: "event",
  item: "magic-item",
  custom: null,
};

/** Maps each Guided Mode intent category to the corresponding vault EntityType. */
export const INTENT_CATEGORY_ENTITY_TYPE: Record<IntentCategory, EntityType> = {
  character: "character",
  place: "location",
  faction: "faction",
  event: "event",
  item: "item",
  custom: "note",
};

const INTENT_CATEGORY_UNTITLED_TITLE: Record<IntentCategory, string> = {
  character: "Untitled Character",
  place: "Untitled Place",
  faction: "Untitled Faction",
  event: "Untitled Event",
  item: "Untitled Item",
  custom: "Untitled Note",
};

export const INTENT_QUICK_CREATE_STORAGE_KEY = "codex_intent_quick_create";

export interface IntentContextInput {
  /** The entity currently focused/selected in the workspace, if any. */
  activeEntity?: { id: string; title: string; type: string } | null;
}

export interface ResolvedIntentContext {
  generatorId: string | null;
  sourceEntityId: string | null;
  /** Whether the generator should skip configuration and generate immediately. */
  autoGenerate: boolean;
}

export interface QuickCreateSpec {
  entityType: EntityType;
  title: string;
}

/**
 * Resolve the generator id and inferred parent-entity context for a Guided
 * Mode intent-first `+ Create` selection (#1909, FR-008). "Custom" always
 * opens the full configure form so the user can pick a generator; the other
 * categories generate immediately with the active entity (if any) as context.
 */
export function resolveIntentContext(
  category: IntentCategory,
  input: IntentContextInput = {},
): ResolvedIntentContext {
  const generatorId = INTENT_CATEGORY_GENERATOR_ID[category];
  return {
    generatorId,
    sourceEntityId: input.activeEntity?.id ?? null,
    autoGenerate: generatorId !== null,
  };
}

/**
 * Resolve the vault entity type and fallback title for blank quick-creation.
 */
export function resolveQuickCreateSpec(
  category: IntentCategory,
  rawTitle = "",
): QuickCreateSpec {
  const trimmed = rawTitle.trim();
  return {
    entityType: INTENT_CATEGORY_ENTITY_TYPE[category],
    title:
      trimmed.length > 0 ? trimmed : INTENT_CATEGORY_UNTITLED_TITLE[category],
  };
}

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof globalThis !== "undefined" && "localStorage" in globalThis
      ? (globalThis.localStorage ?? null)
      : null;
  } catch {
    return null;
  }
}

/**
 * Read the persisted "Quick create (blank)" toggle preference.
 * Defaults to `false` when unset or when storage is unavailable/throws.
 */
export function readQuickCreatePreference(
  storage: Pick<StorageLike, "getItem"> | null = getDefaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(INTENT_QUICK_CREATE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

/**
 * Persist the "Quick create (blank)" toggle preference.
 * Fails silently when storage is unavailable or throws.
 */
export function writeQuickCreatePreference(
  enabled: boolean,
  storage: Pick<StorageLike, "setItem"> | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(
      INTENT_QUICK_CREATE_STORAGE_KEY,
      enabled ? "true" : "false",
    );
  } catch {
    // Persistence is a convenience only.
  }
}
