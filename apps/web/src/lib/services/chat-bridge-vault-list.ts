import {
  hasEntityDescription,
  VaultGraphAnalysisLimitError,
  type RequestEnvelope,
} from "schema";
import { type ListNotesOptions, type StoredChange } from "chat-bridge-engine";
import { withChanges } from "chat-bridge-engine/src/changes";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import { type EntityDb, type GraphEntityRecord } from "#lib/utils/entity-db.js";
import { type FileEntry } from "#lib/utils/opfs.js";
import { toCachedGraphEntity } from "./cache-mapping";
import {
  type InactiveVaultAccessDeps,
  type InactiveVaultResult,
} from "./chat-bridge-vault-types";
import {
  toVaultEntry,
  toLocalEntityFromView,
} from "./chat-bridge-vault-entity";
import {
  PRUNED_ENTITY_SCAN_ROOT_DIRS,
  isMarkdownPath,
  iterateOpfsFiles,
  readPendingChanges,
  resolveDb,
  verifyReadAccess,
} from "./chat-bridge-vault-storage";
import {
  SKEW_MS,
  MAX_DIAGNOSTICS_OPFS_BYTES,
  consumeDiagnosticOpfsBytes,
  consumeDiagnosticEdgeBudget,
} from "./chat-bridge-vault-budgets";
import {
  readEntityFromOpfsFile,
  type LocateEntityOptions,
  locateAndReadOpfsEntity,
} from "./chat-bridge-vault-read";

type LocalEntityWithDescription = LocalEntity & { hasDescription?: boolean };

function stripEntityBody(entity: LocalEntity): LocalEntityWithDescription {
  const hasDescription = hasEntityDescription({
    summary: (entity as { summary?: string }).summary,
    content: entity.content,
    lore: entity.lore,
  });
  const stripped: LocalEntityWithDescription = {
    ...entity,
    hasDescription,
  };
  delete (stripped as { content?: string }).content;
  delete (stripped as { lore?: string }).lore;
  return stripped;
}

function needsBodyHydration(
  existing: LocalEntityWithDescription | undefined,
): boolean {
  if (!existing) return false;
  return !(
    existing.contentLoaded === true &&
    (existing.content !== undefined || existing.lore !== undefined)
  );
}

async function hydrateTextEditedEntities(
  vaultDir: FileSystemDirectoryHandle,
  vaultId: string,
  db: EntityDb,
  result: Map<string, LocalEntityWithDescription>,
  changes: readonly StoredChange[],
  options: LocateEntityOptions,
): Promise<boolean> {
  const targetIds = collectPendingTextEditStates(changes).keys();
  let hydratedAny = false;
  for (const id of targetIds) {
    if (!needsBodyHydration(result.get(id))) continue;
    const hydrated = await locateAndReadOpfsEntity(
      vaultDir,
      vaultId,
      id,
      db,
      options,
    );
    if (hydrated) {
      result.set(id, hydrated);
      hydratedAny = true;
    }
  }
  return hydratedAny;
}

async function collectBoundedOpfsEntityEntries(
  vaultDir: FileSystemDirectoryHandle,
  maxExamined: number | undefined,
): Promise<FileEntry[]> {
  const entries: FileEntry[] = [];
  let examined = 0;

  for await (const entry of iterateOpfsFiles(vaultDir, [], {
    pruneDirs: PRUNED_ENTITY_SCAN_ROOT_DIRS,
    ...(maxExamined !== undefined
      ? { maxVisitedEntries: Math.max(0, maxExamined * 4) }
      : {}),
  })) {
    if (!isMarkdownPath(entry.path)) continue;
    examined++;
    if (maxExamined !== undefined && examined > maxExamined) {
      throw new VaultGraphAnalysisLimitError("entities", examined, maxExamined);
    }
    entries.push(entry);
  }

  return entries;
}

async function loadBoundedGraphRecords(
  db: EntityDb,
  vaultId: string,
  maxExamined: number | undefined,
): Promise<GraphEntityRecord[]> {
  const graphQuery = db.graphEntities.where("vaultId").equals(vaultId);
  if (maxExamined === undefined) {
    return await graphQuery.toArray();
  }
  const graphRecords = await graphQuery
    .limit(Math.max(0, maxExamined + 1))
    .toArray();
  if (graphRecords.length > maxExamined) {
    // Stale cache rows exceed maxExamined while actual OPFS files are within cap;
    // ignore the partial cache and read the <= maxExamined OPFS files directly.
    return [];
  }
  return graphRecords;
}

async function lookupCachedGraphRecord(
  db: EntityDb,
  vaultId: string,
  filePath: string,
): Promise<GraphEntityRecord | undefined> {
  return await db.graphEntities
    .where("[vaultId+filePath]")
    .equals([vaultId, filePath])
    .first();
}

interface PendingTextEditState {
  content?: "non-empty" | "cleared";
  lore?: "non-empty" | "cleared";
}

function collectPendingTextEditStates(
  changes: readonly StoredChange[],
): Map<string, PendingTextEditState> {
  const states = new Map<string, PendingTextEditState>();
  for (const change of changes) {
    if (change.problem || change.kind !== "edit") continue;
    if (change.edit.field !== "content" && change.edit.field !== "gmOnlyLore") {
      continue;
    }
    const state = states.get(change.edit.id) ?? {};
    const status = change.edit.body.trim().length > 0 ? "non-empty" : "cleared";
    if (change.edit.field === "content") state.content = status;
    else state.lore = status;
    states.set(change.edit.id, state);
  }
  return states;
}

function deleteBodyFields(
  entity: LocalEntityWithDescription,
): LocalEntityWithDescription {
  delete (entity as { content?: string }).content;
  delete (entity as { lore?: string }).lore;
  return entity;
}

function applyPendingTextEditState(
  merged: LocalEntityWithDescription,
  pendingTextState: PendingTextEditState,
): LocalEntityWithDescription {
  deleteBodyFields(merged);
  if (
    pendingTextState.content === "non-empty" ||
    pendingTextState.lore === "non-empty"
  ) {
    merged.hasDescription = true;
    return merged;
  }
  delete merged.hasDescription;
  merged.contentLoaded = false;
  return merged;
}

function toBodylessMergedEntity(
  merged: LocalEntityWithDescription,
  existing: LocalEntityWithDescription | undefined,
  hasViewText: boolean,
  pendingTextState: PendingTextEditState | undefined,
): LocalEntityWithDescription {
  if (hasViewText) return stripEntityBody(merged);
  if (pendingTextState) {
    return applyPendingTextEditState(merged, pendingTextState);
  }
  if (
    existing !== undefined &&
    existing.content === undefined &&
    existing.lore === undefined &&
    existing.hasDescription !== undefined
  ) {
    merged.hasDescription = existing.hasDescription;
    return deleteBodyFields(merged);
  }
  return merged.contentLoaded === true
    ? stripEntityBody(merged)
    : deleteBodyFields(merged);
}

interface DiagnosticBudgets {
  bytes: { used: number };
  edges: { used: number };
}

async function readSingleOpfsEntityEntry(
  entry: FileEntry,
  vaultId: string,
  db: EntityDb,
  byFilePath: ReadonlyMap<string, GraphEntityRecord> | null,
  budgets: DiagnosticBudgets | null,
): Promise<LocalEntityWithDescription | null> {
  const filePath = entry.path.join("/");
  const file = await entry.handle.getFile();
  if (budgets) consumeDiagnosticOpfsBytes(file, budgets.bytes);

  const cached = byFilePath
    ? byFilePath.get(filePath)
    : await lookupCachedGraphRecord(db, vaultId, filePath);
  const lastModified = Math.floor(file.lastModified);

  if (cached && Math.abs(cached.lastModified - lastModified) <= SKEW_MS) {
    if (budgets) consumeDiagnosticEdgeBudget(cached.connections, budgets.edges);
    return toCachedGraphEntity(cached).entity;
  }

  const parsed = await readEntityFromOpfsFile(
    entry.handle,
    entry.path,
    vaultId,
    db,
    cached,
    file,
  );
  if (!parsed) return null;
  if (!budgets) return parsed;
  consumeDiagnosticEdgeBudget(parsed.connections, budgets.edges);
  return stripEntityBody(parsed);
}

async function readOpfsEntityEntries(
  entries: readonly FileEntry[],
  vaultId: string,
  db: EntityDb,
  byFilePath: ReadonlyMap<string, GraphEntityRecord> | null,
  includeBodies = true,
): Promise<Map<string, LocalEntityWithDescription>> {
  const result = new Map<string, LocalEntityWithDescription>();
  const budgets: DiagnosticBudgets | null = includeBodies
    ? null
    : { bytes: { used: 0 }, edges: { used: 0 } };

  for (const entry of entries) {
    const entity = await readSingleOpfsEntityEntry(
      entry,
      vaultId,
      db,
      byFilePath,
      budgets,
    );
    if (entity) result.set(entity.id, entity);
  }

  return result;
}

function buildPendingChangeView(
  result: Map<string, LocalEntityWithDescription>,
  changes: StoredChange[],
) {
  const baseEntries = [...result.values()].map(toVaultEntry);
  const baseTexts = new Map(
    [...result.values()]
      .filter(
        (e) =>
          e.contentLoaded === true &&
          (e.content !== undefined || e.lore !== undefined),
      )
      .map((e) => [e.id, { content: e.content ?? "", lore: e.lore ?? "" }]),
  );
  return withChanges({
    entries: baseEntries,
    texts: baseTexts,
    changes,
  });
}

async function applyPendingChangesBounded(
  vaultDir: FileSystemDirectoryHandle,
  vaultId: string,
  db: EntityDb,
  result: Map<string, LocalEntityWithDescription>,
  changes: StoredChange[],
  maxExamined: number | undefined,
  includeBodies = true,
): Promise<Map<string, LocalEntityWithDescription>> {
  let view = buildPendingChangeView(result, changes);
  let mergedExamined = 0;
  for (const _id of view.byId.keys()) {
    mergedExamined++;
    if (maxExamined !== undefined && mergedExamined > maxExamined) {
      throw new VaultGraphAnalysisLimitError(
        "entities",
        mergedExamined,
        maxExamined,
      );
    }
  }

  if (includeBodies) {
    const hydratedAny = await hydrateTextEditedEntities(
      vaultDir,
      vaultId,
      db,
      result,
      changes,
      {
        maxExamined,
        maxBytes: MAX_DIAGNOSTICS_OPFS_BYTES,
        byteBudget: { used: 0 },
      },
    );
    if (hydratedAny) {
      view = buildPendingChangeView(result, changes);
    }
  }

  const pendingTextStates = includeBodies
    ? null
    : collectPendingTextEditStates(changes);
  const mergedMap = new Map<string, LocalEntityWithDescription>();
  for (const [id, entry] of view.byId) {
    const existing = result.get(id);
    const viewText = view.texts.get(id);
    const merged: LocalEntityWithDescription = toLocalEntityFromView(
      entry,
      viewText,
      existing,
    );
    mergedMap.set(
      id,
      includeBodies
        ? merged
        : toBodylessMergedEntity(
            merged,
            existing,
            viewText !== undefined,
            pendingTextStates?.get(id),
          ),
    );
  }
  return mergedMap;
}

/**
 * Lists all entities in vault B from OPFS + `CodexEntityDb.graphEntities`
 * (verifying `lastModified` fingerprints and overlaying pending changes),
 * strictly scoped to `vaultId`.
 */
export async function listInactiveVaultEntities(
  vaultId: string,
  deps: InactiveVaultAccessDeps,
  envelope?: RequestEnvelope,
  options?: ListNotesOptions,
): Promise<InactiveVaultResult<Map<string, LocalEntityWithDescription>>> {
  const access = await verifyReadAccess(vaultId, deps, envelope);
  if (!access.ok) return access;

  const db = resolveDb(deps);
  const vaultDir = access.value;
  const maxExamined = options?.maxExamined;
  const includeBodies = options?.includeBodies !== false;
  const opfsEntries = await collectBoundedOpfsEntityEntries(
    vaultDir,
    maxExamined,
  );
  const [graphRecords, changes] = await Promise.all([
    includeBodies
      ? loadBoundedGraphRecords(db, vaultId, maxExamined)
      : Promise.resolve(null),
    readPendingChanges(db, vaultId),
  ]);

  const byFilePath = graphRecords
    ? new Map(graphRecords.map((r) => [r.filePath, r]))
    : null;
  const result = await readOpfsEntityEntries(
    opfsEntries,
    vaultId,
    db,
    byFilePath,
    includeBodies,
  );

  if (changes.length > 0) {
    return {
      ok: true,
      value: await applyPendingChangesBounded(
        vaultDir,
        vaultId,
        db,
        result,
        changes,
        maxExamined,
        includeBodies,
      ),
    };
  }

  return { ok: true, value: result };
}
