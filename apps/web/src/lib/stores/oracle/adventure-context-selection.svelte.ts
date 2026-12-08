import type { AdventureSession } from "@codex/adventure-engine/oracle-play-context";
import type {
  AdventureListResult,
  AdventureLoadResult,
} from "#lib/services/adventure/adventure-session-repository.js";
import { browserStorage, type StorageLike } from "#lib/utils/runtime-deps.js";

export type AdventureContextMode = "auto" | "custom" | "off";

export interface AdventureContextSelection {
  mode: AdventureContextMode;
  selectedIds: string[];
}

export interface AdventureContextEntrySummary {
  id: string;
  title: string;
  status: string;
  updatedAt?: string;
  isDefaultAuto: boolean;
}

export interface AdventureSessionReader {
  list(vaultId: string): Promise<AdventureListResult>;
  load(vaultId: string, sessionId: string): Promise<AdventureLoadResult>;
}

const lazyAdventureSessionReader: AdventureSessionReader = {
  async list(vaultId) {
    const { adventureSessionRepository } =
      await import("#lib/services/adventure/adventure-session-repository.js");
    return adventureSessionRepository.list(vaultId);
  },
  async load(vaultId, sessionId) {
    const { adventureSessionRepository } =
      await import("#lib/services/adventure/adventure-session-repository.js");
    return adventureSessionRepository.load(vaultId, sessionId);
  },
};

const STORAGE_PREFIX = "codex-oracle-adventure-context:";
const DEFAULT_SELECTION: AdventureContextSelection = {
  mode: "auto",
  selectedIds: [],
};

/**
 * Maximum number of Adventure sessions loaded per Oracle request before
 * repository reads, keeping per-turn I/O and prompt assembly bounded.
 */
export const MAX_ORACLE_ADVENTURE_SESSIONS = 3;

export interface ResolveAdventureContextOptions {
  /** Live authorization/Vault-identity check re-evaluated before each async load and before returning. */
  isStillValid?: () => boolean;
}

export interface ResolvedAdventureContext {
  text: string;
  contextKey: string;
  mode: AdventureContextMode;
  sessionIds: string[];
}

function storageKey(vaultId: string): string {
  return `${STORAGE_PREFIX}${vaultId}`;
}

function parseSelection(raw: string | null): AdventureContextSelection {
  if (!raw) return { ...DEFAULT_SELECTION, selectedIds: [] };
  try {
    const parsed = JSON.parse(raw) as Partial<AdventureContextSelection>;
    const mode: AdventureContextMode =
      parsed.mode === "custom" || parsed.mode === "off" ? parsed.mode : "auto";
    const selectedIds = Array.isArray(parsed.selectedIds)
      ? parsed.selectedIds.filter(
          (id): id is string => typeof id === "string" && id.length > 0,
        )
      : [];
    return { mode, selectedIds };
  } catch {
    return { ...DEFAULT_SELECTION, selectedIds: [] };
  }
}

function isReadableEntry(entry: {
  status: string;
  loadCondition: string;
}): boolean {
  return entry.status !== "unreadable" && entry.loadCondition !== "unreadable";
}

function mapReadableSummaries(
  list: AdventureListResult,
): AdventureContextEntrySummary[] {
  const readable = list.entries.filter(isReadableEntry);
  const defaultId =
    readable.find((e) => e.id === list.effectiveActiveId)?.id ??
    readable[0]?.id;
  return readable.map((e) => ({
    id: e.id,
    title: e.title,
    status: e.status,
    updatedAt: e.updatedAt,
    isDefaultAuto: e.id === defaultId,
  }));
}

function extractLoadedSession(
  result: AdventureLoadResult,
): AdventureSession | null {
  if (
    result.condition === "normal" ||
    result.condition === "duplicate-active-conflict" ||
    result.condition === "migration-recovery"
  ) {
    return result.session;
  }
  return null;
}

/**
 * Manages per-Vault Adventure Play context selection for the Lore Oracle and
 * reads committed AdventureSession state read-only without mutating OPFS.
 */
export class OracleAdventureContextSelection {
  selection = $state<AdventureContextSelection>({
    mode: "auto",
    selectedIds: [],
  });
  availableAdventures = $state<AdventureContextEntrySummary[]>([]);
  loading = $state(false);

  private activeVaultId: string | null = null;
  private activeBlocked = false;

  constructor(
    private repository: AdventureSessionReader = lazyAdventureSessionReader,
    private storage: StorageLike = browserStorage,
  ) {}

  syncVault(vaultId: string | null | undefined, blocked: boolean): void {
    const normalizedId = vaultId ?? null;
    this.activeVaultId = normalizedId;
    this.activeBlocked = blocked;

    if (blocked || !normalizedId) {
      this.selection = { ...DEFAULT_SELECTION, selectedIds: [] };
      this.availableAdventures = [];
      this.loading = false;
      return;
    }

    this.selection = parseSelection(
      this.storage.getItem(storageKey(normalizedId)),
    );
    void this.refreshAvailable(normalizedId);
  }

  async refreshAvailable(
    vaultId: string | null | undefined = this.activeVaultId,
  ): Promise<AdventureContextEntrySummary[]> {
    if (this.activeBlocked || !vaultId) {
      this.availableAdventures = [];
      return [];
    }

    this.loading = true;
    try {
      const summaries = mapReadableSummaries(
        await this.repository.list(vaultId),
      );
      if (this.activeVaultId === vaultId && !this.activeBlocked) {
        this.availableAdventures = summaries;
      }
      return summaries;
    } catch {
      if (this.activeVaultId === vaultId) {
        this.availableAdventures = [];
      }
      return [];
    } finally {
      this.loading = false;
    }
  }

  setMode(mode: AdventureContextMode, selectedIds?: string[]): void {
    const nextSelected =
      mode === "custom"
        ? [...new Set(selectedIds ?? this.selection.selectedIds)]
        : mode === "off"
          ? []
          : [];
    this.selection = { mode, selectedIds: nextSelected };
    this.persistSelection();
  }

  toggleAdventure(id: string): void {
    if (this.selection.mode !== "custom") {
      this.setMode("custom", [id]);
      return;
    }
    const exists = this.selection.selectedIds.includes(id);
    const next = exists
      ? this.selection.selectedIds.filter((item) => item !== id)
      : [...this.selection.selectedIds, id];

    if (next.length === 0) {
      this.setMode("off");
    } else {
      this.setMode("custom", next);
    }
  }

  private persistSelection(): void {
    if (this.activeBlocked || !this.activeVaultId) return;
    try {
      this.storage.setItem(
        storageKey(this.activeVaultId),
        JSON.stringify(this.selection),
      );
    } catch {
      // Ignore storage quota errors cleanly.
    }
  }

  private async tryLoadSession(
    vaultId: string,
    id: string,
  ): Promise<AdventureSession | null> {
    try {
      return extractLoadedSession(await this.repository.load(vaultId, id));
    } catch {
      return null;
    }
  }

  private async loadAutoSessions(
    vaultId: string,
    list: AdventureListResult,
    readable: AdventureListResult["entries"],
    isStillValid: () => boolean,
  ): Promise<AdventureSession[]> {
    const preferredId =
      readable.find((e) => e.id === list.effectiveActiveId)?.id ??
      readable[0].id;
    const orderedCandidates = [
      preferredId,
      ...readable.map((e) => e.id).filter((id) => id !== preferredId),
    ].slice(0, MAX_ORACLE_ADVENTURE_SESSIONS);
    for (const id of orderedCandidates) {
      if (!isStillValid()) return [];
      const loaded = await this.tryLoadSession(vaultId, id);
      if (!isStillValid()) return [];
      if (loaded) return [loaded];
    }
    return [];
  }

  private async loadCustomSessions(
    vaultId: string,
    selectedIds: string[],
    readable: AdventureListResult["entries"],
    isStillValid: () => boolean,
  ): Promise<AdventureSession[]> {
    const readableSet = new Set(readable.map((e) => e.id));
    const boundedIds: string[] = [];
    const seen = new Set<string>();
    for (const id of selectedIds) {
      if (boundedIds.length >= MAX_ORACLE_ADVENTURE_SESSIONS) break;
      if (!seen.has(id) && readableSet.has(id)) {
        seen.add(id);
        boundedIds.push(id);
      }
    }
    if (boundedIds.length === 0 || !isStillValid()) return [];

    const loaded = await Promise.all(
      boundedIds.map(async (id) => {
        if (!isStillValid()) return null;
        const session = await this.tryLoadSession(vaultId, id);
        return isStillValid() ? session : null;
      }),
    );
    if (!isStillValid()) return [];
    return loaded.filter((s): s is AdventureSession => s !== null);
  }

  async resolveContextWithKey(
    vaultId: string | null | undefined,
    blocked: boolean,
    options?: ResolveAdventureContextOptions,
  ): Promise<ResolvedAdventureContext | undefined> {
    const isStillValid = () =>
      !blocked &&
      Boolean(vaultId) &&
      (!options?.isStillValid || options.isStillValid());

    if (!isStillValid() || !vaultId) return undefined;

    const activeSelection =
      vaultId === this.activeVaultId
        ? this.selection
        : parseSelection(this.storage.getItem(storageKey(vaultId)));

    if (activeSelection.mode === "off") return undefined;

    let list: AdventureListResult;
    try {
      list = await this.repository.list(vaultId);
    } catch {
      return undefined;
    }
    if (!isStillValid()) return undefined;

    const readable = list.entries.filter(isReadableEntry);
    if (readable.length === 0) return undefined;

    const sessions =
      activeSelection.mode === "auto"
        ? await this.loadAutoSessions(vaultId, list, readable, isStillValid)
        : await this.loadCustomSessions(
            vaultId,
            activeSelection.selectedIds,
            readable,
            isStillValid,
          );
    if (!isStillValid() || sessions.length === 0) return undefined;

    const { projectAdventurePlayContexts } =
      await import("@codex/adventure-engine/oracle-play-context");
    if (!isStillValid()) return undefined;

    const text = projectAdventurePlayContexts(sessions);
    if (!text || !isStillValid()) return undefined;

    const sessionIds = sessions.map((s) => s.id).sort();
    const contextKey = `adv:${sessionIds.join(",")}`;
    return { text, contextKey, mode: activeSelection.mode, sessionIds };
  }

  async resolveContext(
    vaultId: string | null | undefined,
    blocked: boolean,
    options?: ResolveAdventureContextOptions,
  ): Promise<string | undefined> {
    const resolved = await this.resolveContextWithKey(
      vaultId,
      blocked,
      options,
    );
    return resolved?.text;
  }
}
