import {
  parseAdventureSession,
  type AdventureSession,
} from "@codex/adventure-engine";
import {
  ADVENTURE_UNDO_DIR,
  deleteOpfsEntry,
  getOpfsRoot,
  isNotFoundError,
  readFileAsText,
  writeOpfsFile,
} from "#lib/utils/opfs.js";

const SAFE_SESSION_ID_RE = /^[a-zA-Z0-9_-]+$/;
const MAX_ID_CHARS = 160;

export interface AdventureUndoEsserDelta {
  entryId: string;
  appliedDelta: -1 | 0 | 1;
}

export interface AdventureUndoSnapshot {
  version: 1;
  vaultId: string;
  targetSessionId: string;
  /** `session.turns.at(-1)!.id` once committed; `""` while staged for a pending roll. */
  committedTurnId: string;
  /** Set only while awaiting/resolving a pending roll request before its turn commits. */
  pendingRollInputId?: string;
  playerAction: string;
  preTurnSession: AdventureSession;
  esserAppliedDeltas?: AdventureUndoEsserDelta[];
  createdAt: string;
}

export interface AdventureUndoStore {
  save(snapshot: AdventureUndoSnapshot): Promise<void>;
  load(
    vaultId: string,
    sessionId: string,
  ): Promise<AdventureUndoSnapshot | null>;
  delete(vaultId: string, sessionId: string): Promise<void>;
  deleteVault(vaultId: string): Promise<void>;
}

function assertSafeVaultId(vaultId: string): void {
  if (
    typeof vaultId !== "string" ||
    vaultId.length === 0 ||
    vaultId.length > MAX_ID_CHARS ||
    vaultId === "." ||
    vaultId === ".." ||
    vaultId.includes("/") ||
    vaultId.includes("\\") ||
    vaultId.includes("\0")
  ) {
    throw new Error("invalid-undo-vault-id");
  }
}

function assertSafeSessionId(sessionId: string): void {
  if (
    typeof sessionId !== "string" ||
    sessionId.length === 0 ||
    sessionId.length > MAX_ID_CHARS ||
    !SAFE_SESSION_ID_RE.test(sessionId)
  ) {
    throw new Error("invalid-undo-session-id");
  }
}

export function plainClone<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => plainClone(item)) as unknown as T;
  }
  if (value !== null && typeof value === "object") {
    const copy: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (entry !== undefined) copy[key] = plainClone(entry);
    }
    return copy as T;
  }
  return value;
}

function parseEsserDeltas(raw: unknown): AdventureUndoEsserDelta[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return undefined;
  const deltas: AdventureUndoEsserDelta[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return undefined;
    }
    const candidate = item as Record<string, unknown>;
    if (
      typeof candidate.entryId !== "string" ||
      candidate.entryId.length === 0 ||
      (candidate.appliedDelta !== -1 &&
        candidate.appliedDelta !== 0 &&
        candidate.appliedDelta !== 1)
    ) {
      return undefined;
    }
    deltas.push({
      entryId: candidate.entryId,
      appliedDelta: candidate.appliedDelta,
    });
  }
  return deltas;
}

function hasValidSnapshotHeader(
  record: Record<string, unknown>,
  expectedVaultId: string,
  expectedSessionId: string,
): boolean {
  const validStrings =
    typeof record.committedTurnId === "string" &&
    typeof record.playerAction === "string" &&
    typeof record.createdAt === "string";
  const validRollId =
    record.pendingRollInputId === undefined ||
    typeof record.pendingRollInputId === "string";
  return (
    record.version === 1 &&
    record.vaultId === expectedVaultId &&
    record.targetSessionId === expectedSessionId &&
    validStrings &&
    validRollId
  );
}

function parseUndoSnapshot(
  raw: unknown,
  expectedVaultId: string,
  expectedSessionId: string,
): AdventureUndoSnapshot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (!hasValidSnapshotHeader(record, expectedVaultId, expectedSessionId)) {
    return null;
  }
  const esserAppliedDeltas =
    record.esserAppliedDeltas !== undefined
      ? parseEsserDeltas(record.esserAppliedDeltas)
      : undefined;
  if (
    record.esserAppliedDeltas !== undefined &&
    esserAppliedDeltas === undefined
  ) {
    return null;
  }
  try {
    const preTurnSession = parseAdventureSession(record.preTurnSession);
    if (
      preTurnSession.vaultId !== expectedVaultId ||
      preTurnSession.id !== expectedSessionId
    ) {
      return null;
    }
    return {
      version: 1,
      vaultId: expectedVaultId,
      targetSessionId: expectedSessionId,
      committedTurnId: record.committedTurnId as string,
      ...(record.pendingRollInputId !== undefined
        ? { pendingRollInputId: record.pendingRollInputId as string }
        : {}),
      playerAction: record.playerAction as string,
      preTurnSession,
      ...(esserAppliedDeltas !== undefined ? { esserAppliedDeltas } : {}),
      createdAt: record.createdAt as string,
    };
  } catch {
    return null;
  }
}

function isOpfsUnavailableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = "name" in error ? error.name : undefined;
  return name === "NotSupportedError" || name === "SecurityError";
}

function hasBrowserOpfs(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.storage?.getDirectory === "function"
  );
}

function memoryKey(vaultId: string, sessionId: string): string {
  return `${vaultId}\0${sessionId}`;
}

export function createMemoryAdventureUndoStore(): AdventureUndoStore {
  const entries = new Map<string, AdventureUndoSnapshot>();
  return {
    async save(snapshot) {
      assertSafeVaultId(snapshot.vaultId);
      assertSafeSessionId(snapshot.targetSessionId);
      entries.set(
        memoryKey(snapshot.vaultId, snapshot.targetSessionId),
        plainClone(snapshot),
      );
    },
    async load(vaultId, sessionId) {
      assertSafeVaultId(vaultId);
      assertSafeSessionId(sessionId);
      const existing = entries.get(memoryKey(vaultId, sessionId));
      return existing
        ? parseUndoSnapshot(plainClone(existing), vaultId, sessionId)
        : null;
    },
    async delete(vaultId, sessionId) {
      assertSafeVaultId(vaultId);
      assertSafeSessionId(sessionId);
      entries.delete(memoryKey(vaultId, sessionId));
    },
    async deleteVault(vaultId) {
      assertSafeVaultId(vaultId);
      const prefix = `${vaultId}\0`;
      for (const key of [...entries.keys()]) {
        if (key.startsWith(prefix)) entries.delete(key);
      }
    },
  };
}

const sharedMemoryUndoStore = createMemoryAdventureUndoStore();

export function createOpfsAdventureUndoStore(options?: {
  getRoot?: () => Promise<FileSystemDirectoryHandle>;
  fallback?: AdventureUndoStore;
}): AdventureUndoStore {
  const fallback = options?.fallback ?? sharedMemoryUndoStore;
  const customGetRoot = options?.getRoot;

  async function resolveRoot(): Promise<FileSystemDirectoryHandle | null> {
    if (!customGetRoot && !hasBrowserOpfs()) return null;
    try {
      return await (customGetRoot ?? getOpfsRoot)();
    } catch (error) {
      if (isOpfsUnavailableError(error)) return null;
      throw error;
    }
  }

  return {
    async save(snapshot) {
      assertSafeVaultId(snapshot.vaultId);
      assertSafeSessionId(snapshot.targetSessionId);
      const root = await resolveRoot();
      if (!root) {
        await fallback.save(snapshot);
        return;
      }
      const clean = plainClone(snapshot);
      await writeOpfsFile(
        [ADVENTURE_UNDO_DIR, clean.vaultId, `${clean.targetSessionId}.json`],
        JSON.stringify(clean),
        root,
      );
    },
    async load(vaultId, sessionId) {
      assertSafeVaultId(vaultId);
      assertSafeSessionId(sessionId);
      const root = await resolveRoot();
      if (!root) return fallback.load(vaultId, sessionId);
      try {
        const text = await readFileAsText(root, [
          ADVENTURE_UNDO_DIR,
          vaultId,
          `${sessionId}.json`,
        ]);
        return parseUndoSnapshot(JSON.parse(text), vaultId, sessionId);
      } catch (error) {
        if (isNotFoundError(error)) return null;
        if (error instanceof SyntaxError) return null;
        throw error;
      }
    },
    async delete(vaultId, sessionId) {
      assertSafeVaultId(vaultId);
      assertSafeSessionId(sessionId);
      const root = await resolveRoot();
      if (!root) {
        await fallback.delete(vaultId, sessionId);
        return;
      }
      await deleteOpfsEntry(root, [
        ADVENTURE_UNDO_DIR,
        vaultId,
        `${sessionId}.json`,
      ]);
    },
    async deleteVault(vaultId) {
      assertSafeVaultId(vaultId);
      const root = await resolveRoot();
      if (!root) {
        await fallback.deleteVault(vaultId);
        return;
      }
      await deleteOpfsEntry(root, [ADVENTURE_UNDO_DIR, vaultId]);
    },
  };
}

export const defaultAdventureUndoStore: AdventureUndoStore =
  createOpfsAdventureUndoStore();
