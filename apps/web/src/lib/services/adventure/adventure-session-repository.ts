import {
  type IdGenerator,
  type Clock,
  systemIdGenerator,
  systemClock,
} from "#lib/utils/runtime-deps.js";
import {
  parseAdventureSessionForRecovery,
  type AdventureSessionReadResult,
  type AdventureSession,
  type AdventureSourcePackageRef,
  type AdventureStatus,
} from "@codex/adventure-engine";
import {
  withAdventurePackagePinLock,
  type AdventurePackagePinLock,
} from "./adventure-package-pin-lock.js";
import { emitOpfsMutation } from "#lib/utils/opfs.js";
import {
  defaultAdventureUndoStore,
  type AdventureUndoStore,
} from "./adventure-undo-storage.js";

export type AdventureLoadCondition =
  | "normal"
  | "duplicate-active-conflict"
  | "migration-recovery"
  | "unreadable";

export interface AdventureArchiveEntry {
  id: string;
  title: string;
  status: AdventureStatus | "unreadable";
  updatedAt?: string;
  loadCondition: AdventureLoadCondition;
  revision?: number;
  /** Absent for unreadable entries. Included for client-side archive search (FR-003). */
  premise?: string;
  /** Pinned Adventure JSON package reference when launched from an imported module. */
  sourcePackage?: AdventureSourcePackageRef;
  /** Player-visible last known location for resume summary display. */
  lastLocation?: string;
  /** Player-visible brief recap (last narration snippet, situation, or premise). */
  recapSnippet?: string;
  /** Top player-visible open threads or objectives for resume summary display. */
  openThreads?: string[];
  /** Total count of player-visible open threads and objectives. */
  openThreadCount?: number;
}

export interface AdventureListOptions {
  limit?: number;
  offset?: number;
  useCache?: boolean;
}

export interface AdventureListResult {
  effectiveActiveId: string | null;
  entries: AdventureArchiveEntry[];
  hasMore?: boolean;
  nextOffset?: number;
}

export type AdventureLoadResult =
  | { condition: "normal"; session: AdventureSession }
  | { condition: "duplicate-active-conflict"; session: AdventureSession }
  | {
      condition: "migration-recovery";
      session: AdventureSession;
      exportDocument: unknown;
    }
  | { condition: "unreadable"; entry: AdventureArchiveEntry; error: Error };

export type AdventureSaveResult =
  | { ok: true; session: AdventureSession }
  | { ok: false; error: Error };
type WritableSessionResult =
  | { ok: true; session: AdventureSession }
  | { ok: false; error: Error };

export type AdventureDeleteResult = { ok: true } | { ok: false; error: Error };

export type AdventureDuplicateResult =
  | { condition: "duplicated"; id: string }
  | { condition: "unreadable"; error: Error };

export interface AdventureVaultRootResolver {
  (vaultId: string): Promise<FileSystemDirectoryHandle>;
}

function isSafeSessionId(value: string): boolean {
  return /^[a-zA-Z0-9_-]+$/.test(value) && value.length <= 160;
}

const MAX_RECAP_SNIPPET_CHARS = 140;
const MAX_VISIBLE_OPEN_THREADS = 2;
const VAULT_MUTATION_KEY_PREFIX = "codex_adventure_vault_rev_v1:";
const TAB_REVISION_ID =
  typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID()
    : Math.random().toString(36).slice(2);
let vaultRevisionCounter = 0;

/**
 * Reads the shared cross-tab vault revision token. Returns `null` when
 * `localStorage` is unavailable or throws so callers bypass summary-cache reuse
 * instead of serving stale entries that another tab may have mutated.
 */
function readCrossTabVaultRevision(vaultId: string): string | null {
  try {
    if (typeof globalThis.localStorage !== "undefined") {
      return (
        globalThis.localStorage.getItem(
          `${VAULT_MUTATION_KEY_PREFIX}${vaultId}`,
        ) ?? ""
      );
    }
  } catch {
    return null;
  }
  return null;
}

function nextCrossTabVaultRevision(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now()}:${TAB_REVISION_ID}:${++vaultRevisionCounter}`;
}

function bumpCrossTabVaultRevision(vaultId: string): void {
  const next = nextCrossTabVaultRevision();
  try {
    if (typeof globalThis.localStorage !== "undefined") {
      globalThis.localStorage.setItem(
        `${VAULT_MUTATION_KEY_PREFIX}${vaultId}`,
        next,
      );
    }
  } catch {
    // Best-effort cross-tab signal; local cache is already cleared.
  }
}

function trimRecapText(text: string): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= MAX_RECAP_SNIPPET_CHARS) return normalized;
  return `${normalized.slice(0, MAX_RECAP_SNIPPET_CHARS - 1).trimEnd()}…`;
}

function extractLastRecapSnippet(
  session: AdventureSession,
): string | undefined {
  const turns = session.turns ?? [];
  const lastTurn = turns.findLast((turn) => Boolean(turn.narration?.trim()));
  const rawRecap =
    lastTurn?.narration?.trim() ||
    session.visibleState?.situation?.text?.trim() ||
    session.premise?.trim() ||
    "";
  return rawRecap ? trimRecapText(rawRecap) : undefined;
}

function extractOpenThreadTitles(session: AdventureSession): string[] {
  const candidates = [
    ...(session.visibleState?.objectives ?? []).map((o) => o.text),
    ...(session.emergentThreads ?? [])
      .filter((t) => t.status === "open")
      .map((t) => t.title),
  ];
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const raw of candidates) {
    const text = raw?.trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(text);
  }
  return unique;
}

/**
 * Extracts strictly player-visible resume summary metadata from a session.
 * Never reads hiddenState, causalCommitments, or turn.hiddenPatch.
 */
function extractPlayerVisibleResumeSummary(
  session: AdventureSession,
): Pick<
  AdventureArchiveEntry,
  "lastLocation" | "recapSnippet" | "openThreads" | "openThreadCount"
> {
  const lastLocation =
    session.visibleState?.location?.text?.trim() || undefined;
  const recapSnippet = extractLastRecapSnippet(session);
  const allThreads = extractOpenThreadTitles(session);

  return {
    ...(lastLocation ? { lastLocation } : {}),
    ...(recapSnippet ? { recapSnippet } : {}),
    ...(allThreads.length > 0
      ? {
          openThreads: allThreads.slice(0, MAX_VISIBLE_OPEN_THREADS),
          openThreadCount: allThreads.length,
        }
      : {}),
  };
}

export class AdventureSessionRepository {
  private readonly writes = new Map<string, Promise<void>>();
  private readonly vaultSummaryCache = new Map<
    string,
    { revision: string; entries: AdventureArchiveEntry[] }
  >();
  private rootResolver: AdventureVaultRootResolver;
  private readonly idGenerator: IdGenerator;
  private readonly clock: Clock;
  private readonly withPackagePinLock: AdventurePackagePinLock;
  private readonly undoStore: AdventureUndoStore;
  private hasApprovedPackage?: (
    vaultId: string,
    hash: string,
  ) => Promise<boolean>;
  private changeListener?: (vaultId: string) => Promise<void>;

  constructor(
    resolveVaultRoot: AdventureVaultRootResolver,
    deps: {
      idGenerator?: IdGenerator;
      clock?: Clock;
      withPackagePinLock?: AdventurePackagePinLock;
      hasApprovedPackage?: (vaultId: string, hash: string) => Promise<boolean>;
      undoStore?: AdventureUndoStore;
    } = {},
  ) {
    this.rootResolver = resolveVaultRoot;
    this.idGenerator = deps.idGenerator ?? systemIdGenerator;
    this.clock = deps.clock ?? systemClock;
    this.withPackagePinLock =
      deps.withPackagePinLock ?? withAdventurePackagePinLock;
    this.undoStore = deps.undoStore ?? defaultAdventureUndoStore;
    this.hasApprovedPackage = deps.hasApprovedPackage;
  }

  setRootResolver(resolveVaultRoot: AdventureVaultRootResolver): void {
    this.rootResolver = resolveVaultRoot;
    this.invalidateListCache();
  }

  invalidateListCache(vaultId?: string): void {
    if (vaultId !== undefined) {
      this.vaultSummaryCache.delete(vaultId);
      return;
    }
    this.vaultSummaryCache.clear();
  }

  setApprovedPackageLookup(
    hasApprovedPackage: (vaultId: string, hash: string) => Promise<boolean>,
  ): void {
    this.hasApprovedPackage = hasApprovedPackage;
  }

  setChangeListener(listener: (vaultId: string) => Promise<void>): void {
    this.changeListener = listener;
  }

  private async notifyChange(vaultId: string): Promise<void> {
    try {
      await this.changeListener?.(vaultId);
    } catch (error) {
      console.warn("[Adventure] Could not record backup change", error);
    }
  }

  private async adventuresDirectory(vaultId: string, create = false) {
    const root = await this.rootResolver(vaultId);
    const codex = await root.getDirectoryHandle(".codex", { create });
    return codex.getDirectoryHandle("adventures", { create });
  }

  private async readFile(
    vaultId: string,
    id: string,
  ): Promise<AdventureSessionReadResult> {
    if (!isSafeSessionId(id)) throw new Error("invalid-session-id");
    const directory = await this.adventuresDirectory(vaultId);
    const file = await directory.getFileHandle(`${id}.json`);
    const text = await (await file.getFile()).text();
    const session = parseAdventureSessionForRecovery(JSON.parse(text));
    if (session.session.id !== id || session.session.vaultId !== vaultId)
      throw new Error("vault-or-id-mismatch");
    return session;
  }

  private async openAdventuresDirectoryForRead(
    vaultId: string,
  ): Promise<FileSystemDirectoryHandle | null> {
    const root = await this.rootResolver(vaultId);
    try {
      const codex = await root.getDirectoryHandle(".codex");
      return await codex.getDirectoryHandle("adventures");
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "name" in error &&
        error.name === "NotFoundError"
      ) {
        return null;
      }
      throw error;
    }
  }

  private async readBackupEntry(
    vaultId: string,
    name: string,
    handle: FileSystemFileHandle,
  ): Promise<Record<string, unknown>> {
    const id = name.slice(0, -5);
    if (!isSafeSessionId(id)) throw new Error("Invalid adventure filename");
    const raw: unknown = JSON.parse(await (await handle.getFile()).text());
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("Unreadable adventure");
    }
    const parsed = parseAdventureSessionForRecovery(raw);
    if (parsed.session.id !== id || parsed.session.vaultId !== vaultId) {
      throw new Error("vault-or-id-mismatch");
    }
    return raw as Record<string, unknown>;
  }

  private assertBackupNotAborted(signal?: AbortSignal): void {
    if (signal?.aborted) throw new Error("Backup cancelled");
  }

  /** Read complete owner documents; unreadable files must not silently disappear from backup. */
  // fallow-ignore-next-line complexity -- Adventure artwork orchestration; branches are validation and fallback guards covered by feature tests.
  async readAllForBackup(
    vaultId: string,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>[]> {
    this.assertBackupNotAborted(signal);
    const directory = await this.openAdventuresDirectoryForRead(vaultId);
    if (!directory) return [];
    const documents: Record<string, unknown>[] = [];
    for await (const [name, handle] of (directory as any).entries()) {
      this.assertBackupNotAborted(signal);
      if (name.endsWith(".json") && handle.kind === "file") {
        documents.push(await this.readBackupEntry(vaultId, name, handle));
      }
    }
    this.assertBackupNotAborted(signal);
    return documents;
  }

  async load(vaultId: string, sessionId: string): Promise<AdventureLoadResult> {
    try {
      const read = await this.readFile(vaultId, sessionId);
      const session = read.session;
      if (read.mode === "legacy-read-only-recovery") {
        return {
          condition: "migration-recovery",
          session,
          exportDocument: read.exportDocument,
        };
      }
      return { condition: "normal", session };
    } catch (cause) {
      return {
        condition: "unreadable",
        entry: {
          id: sessionId,
          title: "Unreadable adventure",
          status: "unreadable",
          loadCondition: "unreadable",
        },
        error: cause instanceof Error ? cause : new Error(String(cause)),
      };
    }
  }

  private async readAllEntries(
    vaultId: string,
    directory: FileSystemDirectoryHandle,
  ): Promise<AdventureArchiveEntry[]> {
    const entries: AdventureArchiveEntry[] = [];
    for await (const [name, handle] of (directory as any).entries()) {
      const entry = await this.readArchiveEntry(vaultId, name, handle);
      if (entry) entries.push(entry);
    }
    entries.sort((a, b) =>
      (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""),
    );
    return entries;
  }

  private async resolveSortedSummaries(
    vaultId: string,
    allowCache: boolean,
  ): Promise<AdventureArchiveEntry[] | null> {
    const currentRevision = readCrossTabVaultRevision(vaultId);
    if (allowCache && currentRevision !== null) {
      const cached = this.vaultSummaryCache.get(vaultId);
      if (cached && cached.revision === currentRevision) {
        return cached.entries;
      }
    }
    let directory: FileSystemDirectoryHandle;
    try {
      directory = await this.adventuresDirectory(vaultId);
    } catch {
      this.vaultSummaryCache.delete(vaultId);
      return null;
    }
    const entries = await this.readAllEntries(vaultId, directory);
    if (
      currentRevision !== null &&
      readCrossTabVaultRevision(vaultId) === currentRevision
    ) {
      this.vaultSummaryCache.set(vaultId, {
        revision: currentRevision,
        entries,
      });
    } else {
      this.vaultSummaryCache.delete(vaultId);
    }
    return entries;
  }

  private findEffectiveActiveId(
    sortedEntries: readonly AdventureArchiveEntry[],
  ): string | null {
    // Several adventures can be active at once; entries are sorted descending by updatedAt.
    for (const entry of sortedEntries) {
      if (entry.status === "active" && entry.updatedAt) {
        return entry.id;
      }
    }
    return null;
  }

  async list(
    vaultId: string,
    options?: AdventureListOptions,
  ): Promise<AdventureListResult> {
    const hasLimit =
      typeof options?.limit === "number" &&
      Number.isFinite(options.limit) &&
      options.limit > 0;
    const offset = hasLimit ? Math.max(0, Math.floor(options?.offset ?? 0)) : 0;
    const allowCache = (hasLimit && offset > 0) || options?.useCache === true;
    const sorted = await this.resolveSortedSummaries(vaultId, allowCache);
    if (!sorted) {
      return {
        effectiveActiveId: null,
        entries: [],
        ...(hasLimit ? { hasMore: false, nextOffset: 0 } : {}),
      };
    }
    const effectiveActiveId = this.findEffectiveActiveId(sorted);
    if (!hasLimit) {
      return { effectiveActiveId, entries: [...sorted] };
    }
    const limit = Math.floor(options!.limit!);
    const slice = sorted.slice(offset, offset + limit);
    return {
      effectiveActiveId,
      entries: slice,
      hasMore: offset + slice.length < sorted.length,
      nextOffset: offset + slice.length,
    };
  }

  /** Strict pin scan used before deleting an approved package version. */
  async listPinnedPackageHashes(vaultId: string): Promise<ReadonlySet<string>> {
    const directory = await this.openAdventuresDirectoryForRead(vaultId);
    if (!directory) return new Set();
    const hashes = new Set<string>();
    for await (const [name, handle] of (directory as any).entries()) {
      if (!name.endsWith(".json") || handle.kind !== "file") continue;
      const read = await this.readFile(vaultId, name.slice(0, -5));
      if (read.session.sourcePackage?.hash) {
        hashes.add(read.session.sourcePackage.hash);
      }
    }
    return hashes;
  }

  /** Saves a newly created pinned session while excluding concurrent removal. */
  async savePinned(session: AdventureSession): Promise<AdventureSaveResult> {
    const hash = session.sourcePackage?.hash;
    if (!hash) return this.save(null, session);
    return this.withPackagePinLock(session.vaultId, hash, async () => {
      if (!this.hasApprovedPackage) {
        return {
          ok: false,
          error: new Error("adventure-package-availability-check-unavailable"),
        };
      }
      if (!(await this.hasApprovedPackage(session.vaultId, hash))) {
        return {
          ok: false,
          error: new Error("adventure-source-package-not-found"),
        };
      }
      return this.save(null, session);
    });
  }

  private async readArchiveEntry(
    vaultId: string,
    name: string,
    handle: { kind: string },
  ): Promise<AdventureArchiveEntry | null> {
    if (!name.endsWith(".json") || handle.kind !== "file") return null;
    const id = name.slice(0, -5);
    try {
      const read = await this.readFile(vaultId, id);
      const session = read.session;
      return {
        id: session.id,
        title: session.title,
        status: session.status,
        updatedAt: session.updatedAt,
        revision: session.revision,
        loadCondition:
          read.mode === "writable" ? "normal" : "migration-recovery",
        premise: session.premise,
        ...extractPlayerVisibleResumeSummary(session),
        ...(session.sourcePackage
          ? { sourcePackage: session.sourcePackage }
          : {}),
      };
    } catch {
      return {
        id,
        title: "Unreadable adventure",
        status: "unreadable",
        loadCondition: "unreadable",
      };
    }
  }

  private async writeSessionJson(
    session: AdventureSession,
  ): Promise<{ ok: true } | { ok: false; error: Error }> {
    const directory = await this.adventuresDirectory(session.vaultId, true);
    const handle = await directory.getFileHandle(`${session.id}.json`, {
      create: true,
    });
    const writable = await handle.createWritable();
    try {
      await writable.write(JSON.stringify(session));
      await writable.close();
      bumpCrossTabVaultRevision(session.vaultId);
      this.invalidateListCache(session.vaultId);
      emitOpfsMutation({
        type: "put",
        vaultId: session.vaultId,
        filePath: `.codex/adventures/${session.id}.json`,
      });
      return { ok: true };
    } catch (cause) {
      await writable.abort().catch(() => undefined);
      return {
        ok: false,
        error: cause instanceof Error ? cause : new Error(String(cause)),
      };
    }
  }

  async save(
    expectedRevision: number | null,
    session: AdventureSession,
  ): Promise<AdventureSaveResult> {
    if (!isSafeSessionId(session.id))
      return { ok: false, error: new Error("invalid-session-id") };
    const previous = this.writes.get(session.id) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const queued = previous.then(() => gate);
    this.writes.set(session.id, queued);
    await previous;
    try {
      const current = await this.load(session.vaultId, session.id);
      if (current.condition === "unreadable") {
        const listing = await this.list(session.vaultId);
        if (listing.entries.some((entry) => entry.id === session.id)) {
          return {
            ok: false,
            error: new Error("unreadable-session-preserved"),
          };
        }
      }
      if (current.condition === "migration-recovery") {
        return { ok: false, error: new Error("migration-recovery-read-only") };
      }
      if (
        expectedRevision !== null &&
        current.condition !== "unreadable" &&
        current.session.revision !== expectedRevision
      ) {
        return { ok: false, error: new Error("revision-conflict") };
      }
      const writeResult = await this.writeSessionJson(session);
      if (!writeResult.ok) return writeResult;
      await this.notifyChange(session.vaultId);
      return { ok: true, session };
    } finally {
      release();
      if (this.writes.get(session.id) === queued)
        this.writes.delete(session.id);
    }
  }

  private async loadWritableAtRevision(
    vaultId: string,
    sessionId: string,
    expectedRevision: number,
  ): Promise<WritableSessionResult> {
    const loaded = await this.loadWritableSession(vaultId, sessionId);
    if (!loaded.ok) return loaded;
    if (loaded.session.revision !== expectedRevision) {
      return { ok: false, error: new Error("revision-conflict") };
    }
    return loaded;
  }

  private async loadWritableSession(
    vaultId: string,
    sessionId: string,
  ): Promise<WritableSessionResult> {
    const loaded = await this.load(vaultId, sessionId);
    if (loaded.condition === "unreadable") {
      return { ok: false, error: loaded.error };
    }
    if (loaded.condition === "migration-recovery") {
      return { ok: false, error: new Error("migration-recovery-read-only") };
    }
    return { ok: true, session: loaded.session };
  }

  async archive(
    vaultId: string,
    sessionId: string,
    expectedRevision: number,
  ): Promise<AdventureSaveResult> {
    const loaded = await this.loadWritableAtRevision(
      vaultId,
      sessionId,
      expectedRevision,
    );
    if (!loaded.ok) return { ok: false, error: loaded.error };
    const archived: AdventureSession = {
      ...loaded.session,
      status: "archived",
      revision: loaded.session.revision + 1,
      updatedAt: new Date(this.clock.now()).toISOString(),
    };
    return this.save(expectedRevision, archived);
  }

  /**
   * Renames an adventure without altering its transcript, state, or source
   * references. Goes through the same optimistic-revision `save` path as
   * every other mutation, so a stale `expectedRevision` is rejected rather
   * than silently overwritten.
   */
  async rename(
    vaultId: string,
    sessionId: string,
    expectedRevision: number,
    title: string,
  ): Promise<AdventureSaveResult> {
    const trimmed = title.trim();
    if (trimmed.length === 0) {
      return { ok: false, error: new Error("title-required") };
    }
    const loaded = await this.loadWritableAtRevision(
      vaultId,
      sessionId,
      expectedRevision,
    );
    if (!loaded.ok) return { ok: false, error: loaded.error };
    const renamed: AdventureSession = {
      ...loaded.session,
      title: trimmed,
      revision: loaded.session.revision + 1,
      updatedAt: new Date(this.clock.now()).toISOString(),
    };
    return this.save(expectedRevision, renamed);
  }

  /**
   * Deep-copies an adventure (transcript, visible state, hidden state,
   * source references, Phase 2 fields) into a new, independent archived
   * adventure. Never mutates the source document — the copy is written
   * under a freshly generated id.
   */
  async duplicate(
    vaultId: string,
    sessionId: string,
  ): Promise<AdventureDuplicateResult> {
    const loaded = await this.load(vaultId, sessionId);
    if (loaded.condition === "unreadable") {
      return { condition: "unreadable", error: loaded.error };
    }
    if (loaded.condition === "migration-recovery") {
      return {
        condition: "unreadable",
        error: new Error("migration-recovery-read-only"),
      };
    }
    const now = new Date(this.clock.now()).toISOString();
    const id = this.idGenerator.uuid();
    const duplicated: AdventureSession = {
      ...loaded.session,
      id,
      status: "archived",
      createdAt: now,
      updatedAt: now,
      revision: 0,
    };
    const result = await this.savePinned(duplicated);
    if (!result.ok) {
      return { condition: "unreadable", error: result.error };
    }
    return { condition: "duplicated", id };
  }

  async deleteArchived(
    vaultId: string,
    sessionId: string,
    expectedRevision: number,
  ): Promise<AdventureDeleteResult> {
    if (!isSafeSessionId(sessionId)) {
      return { ok: false, error: new Error("invalid-session-id") };
    }
    const loaded = await this.loadWritableSession(vaultId, sessionId);
    if (!loaded.ok) return { ok: false, error: loaded.error };
    if (loaded.session.status !== "archived") {
      return {
        ok: false,
        error: new Error("active-session-cannot-be-deleted"),
      };
    }
    if (loaded.session.revision !== expectedRevision) {
      return { ok: false, error: new Error("revision-conflict") };
    }
    return this.removeSessionFile(vaultId, sessionId);
  }

  async deleteUnreadable(
    vaultId: string,
    sessionId: string,
  ): Promise<AdventureDeleteResult> {
    if (!isSafeSessionId(sessionId)) {
      return { ok: false, error: new Error("invalid-session-id") };
    }
    const loaded = await this.load(vaultId, sessionId);
    if (loaded.condition !== "unreadable") {
      return { ok: false, error: new Error("session-is-readable") };
    }
    return this.removeSessionFile(vaultId, sessionId);
  }

  private async removeSessionFile(
    vaultId: string,
    sessionId: string,
  ): Promise<AdventureDeleteResult> {
    try {
      const directory = await this.adventuresDirectory(vaultId);
      await directory.removeEntry(`${sessionId}.json`);
      await this.undoStore.delete(vaultId, sessionId).catch(() => {});
      bumpCrossTabVaultRevision(vaultId);
      this.invalidateListCache(vaultId);
      emitOpfsMutation({
        type: "delete",
        vaultId,
        filePath: `.codex/adventures/${sessionId}.json`,
      });
      await this.notifyChange(vaultId);
      return { ok: true };
    } catch (cause) {
      return {
        ok: false,
        error: cause instanceof Error ? cause : new Error(String(cause)),
      };
    }
  }
}

export const adventureSessionRepository = new AdventureSessionRepository(
  async () => {
    throw new Error("A vault root resolver must be configured by the web app.");
  },
);
