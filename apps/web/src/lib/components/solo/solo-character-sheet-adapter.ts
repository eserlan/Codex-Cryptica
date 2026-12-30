import type {
  AdventureJsonV1,
  AdventureSession,
} from "@codex/adventure-engine";
import type { Entity, StatSheetField } from "schema";
import { isEntityHidden } from "#lib/services/adventure/adventure-context-records.js";
import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
import {
  deriveSoloPlayerJournal,
  type SoloCharacterInventoryItem,
  type SoloCharacterNumericField,
  type SoloPlayerCharacterSheet,
  type SoloStructuredCharacterInput,
} from "./solo-player-journal.js";
import { deriveSoloPlayerView } from "./solo-player-view.js";

export interface ProjectEntityStatSheetOptions {
  playerSafeOnly?: boolean;
  expectedVaultId?: string | null;
  entityVaultId?: string | null;
}

type StatSheetEntityLike = Pick<Entity, "statSheet"> &
  Partial<Pick<Entity, "labels">> & {
    visibility?: string;
  };

function finiteNumberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function trimmedString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function firstTrimmed(values: readonly unknown[]): string | undefined {
  for (const candidate of values) {
    const text = trimmedString(candidate);
    if (text) return text;
  }
  return undefined;
}

function readRowStock(
  row: Record<string, unknown>,
): { quantity?: unknown; note?: unknown } | undefined {
  return row.stock && typeof row.stock === "object"
    ? (row.stock as { quantity?: unknown; note?: unknown })
    : undefined;
}

function extractItemTableRow(
  fieldId: string,
  index: number,
  row: Record<string, unknown>,
): SoloCharacterInventoryItem | null {
  const name = firstTrimmed([row.name, row.item, row.title]);
  if (!name) return null;
  const stock = readRowStock(row);
  const rawQty = row.quantity ?? row.qty ?? stock?.quantity;
  const quantity =
    rawQty !== undefined ? finiteNumberOrNull(rawQty) : undefined;
  const note = firstTrimmed([
    row.note,
    row.notes,
    row.description,
    row.effects,
    stock?.note,
  ]);
  return {
    id: trimmedString(row.rowId) ?? `${fieldId}-row-${index}`,
    name,
    ...(quantity !== undefined ? { quantity } : {}),
    ...(note ? { note } : {}),
    source: "sheet",
  };
}

function extractItemTableRows(
  field: StatSheetField,
): SoloCharacterInventoryItem[] {
  const items: SoloCharacterInventoryItem[] = [];
  for (const [index, row] of (field.rows ?? []).entries()) {
    const item = extractItemTableRow(field.id, index, row);
    if (item) items.push(item);
  }
  return items;
}

function isEntityEligibleForSheet(
  entity: StatSheetEntityLike | null | undefined,
  options: ProjectEntityStatSheetOptions,
): entity is StatSheetEntityLike & { statSheet: { fields: StatSheetField[] } } {
  if (!entity?.statSheet?.fields?.length) return false;
  if (
    options.expectedVaultId &&
    options.entityVaultId &&
    options.expectedVaultId !== options.entityVaultId
  ) {
    return false;
  }
  const playerSafeOnly = options.playerSafeOnly ?? true;
  if (
    playerSafeOnly &&
    (entity.visibility === "gm-only" || isEntityHidden(entity))
  ) {
    return false;
  }
  return true;
}

function collectStatSheetField(
  field: StatSheetField,
  abilities: SoloCharacterNumericField[],
  resources: SoloCharacterNumericField[],
  inventory: SoloCharacterInventoryItem[],
): void {
  const label = trimmedString(field.label);
  if (!label) return;
  if (field.type === "number") {
    abilities.push({
      id: field.id,
      label,
      value: finiteNumberOrNull(field.value),
    });
  } else if (field.type === "counter") {
    const max = finiteNumberOrNull(field.max);
    resources.push({
      id: field.id,
      label,
      value: finiteNumberOrNull(field.value),
      ...(max !== null ? { detail: `of ${max}` } : {}),
    });
  } else if (field.type === "item-table") {
    inventory.push(...extractItemTableRows(field));
  }
}

/**
 * Projects a Vault character entity's `statSheet.fields` into player-safe
 * structured sheet data for `SoloAdventureCharacterPanel`.
 */
export function projectEntityStatSheetToStructuredCharacter(
  entity: StatSheetEntityLike | null | undefined,
  options: ProjectEntityStatSheetOptions = {},
): SoloStructuredCharacterInput | null {
  if (!isEntityEligibleForSheet(entity, options)) return null;

  const abilities: SoloCharacterNumericField[] = [];
  const resources: SoloCharacterNumericField[] = [];
  const inventory: SoloCharacterInventoryItem[] = [];

  for (const field of entity.statSheet.fields) {
    collectStatSheetField(field, abilities, resources, inventory);
  }

  if (
    abilities.length === 0 &&
    resources.length === 0 &&
    inventory.length === 0
  ) {
    return null;
  }

  return { abilities, resources, inventory };
}

/**
 * Resolves structured sheet data for a canonical player character only when the
 * active non-guest Vault matches `session.vaultId` (preventing cross-Vault bleed).
 */
export function resolveVaultStructuredCharacter(
  session:
    | Pick<AdventureSession, "vaultId" | "playerCharacter">
    | null
    | undefined,
  vaultState: {
    isGuest: boolean;
    isInitialized: boolean;
    activeVaultId: string | null | undefined;
    entities: Record<string, StatSheetEntityLike | undefined>;
  },
): SoloStructuredCharacterInput | null {
  if (
    !session ||
    session.playerCharacter?.kind !== "canonical" ||
    vaultState.isGuest ||
    !vaultState.isInitialized ||
    vaultState.activeVaultId !== session.vaultId
  ) {
    return null;
  }
  return projectEntityStatSheetToStructuredCharacter(
    vaultState.entities[session.playerCharacter.recordId],
  );
}

/** Loads the active session's pinned source package if available, cancelling stale updates. */
export function syncSessionSourcePackage(
  manager: Pick<AdventureManager, "session"> & {
    loadSourcePackage?: () => Promise<AdventureJsonV1 | null>;
  },
  apply: (pkg: AdventureJsonV1 | null) => void,
): (() => void) | undefined {
  const session = manager.session;
  if (
    !session?.sourcePackage ||
    typeof manager.loadSourcePackage !== "function"
  ) {
    apply(null);
    return undefined;
  }
  let active = true;
  void manager.loadSourcePackage().then((pkg) => {
    if (active) apply(pkg);
  });
  return () => {
    active = false;
  };
}

function isFullAdventureSession(
  session: Partial<AdventureSession> | null | undefined,
): session is AdventureSession {
  return Boolean(
    session &&
    session.playerCharacter &&
    session.hiddenState &&
    session.visibleState &&
    Array.isArray(session.turns),
  );
}

/**
 * Derives a player-safe character sheet for `/adventure` surfaces using the
 * shared `deriveSoloPlayerJournal` pipeline, falling back safely on partial
 * test sessions.
 */
export function deriveAdventureCharacterSheet(
  session: Partial<AdventureSession> | null | undefined,
  sourcePackage: AdventureJsonV1 | null = null,
  structuredCharacter: SoloStructuredCharacterInput | null = null,
): SoloPlayerCharacterSheet {
  if (!isFullAdventureSession(session)) {
    const partial = session as Partial<AdventureSession> | null | undefined;
    const pc = partial?.playerCharacter;
    const abilities = [...(structuredCharacter?.abilities ?? [])];
    const inventory = [...(structuredCharacter?.inventory ?? [])];
    const conditions = [...(structuredCharacter?.conditions ?? [])];
    const resources = [...(structuredCharacter?.resources ?? [])];
    return {
      name: pc?.name?.trim() || "Adventurer",
      ...(pc?.kind === "provisional" && pc.description?.trim()
        ? { description: pc.description.trim() }
        : {}),
      abilities,
      inventory,
      conditions,
      resources,
      dicePresets: [],
      hasStructuredSheet:
        abilities.length > 0 || conditions.length > 0 || resources.length > 0,
    };
  }
  const view = deriveSoloPlayerView({
    session,
    sourcePackage: session.sourcePackage ? sourcePackage : null,
  });
  return deriveSoloPlayerJournal({
    session,
    view,
    structuredCharacter,
  }).character;
}
