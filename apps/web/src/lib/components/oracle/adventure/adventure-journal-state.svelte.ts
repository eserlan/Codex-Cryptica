import type { ScenarioItem } from "@codex/adventure-engine";
import type { StorageLike } from "#lib/stores/ui/persistence.js";

export type JournalTab = "discoveries" | "situation" | "recap";

export const JOURNAL_TABS: readonly { id: JournalTab; label: string }[] = [
  { id: "discoveries", label: "Discoveries" },
  { id: "situation", label: "Situation" },
  { id: "recap", label: "Recap" },
];

type SeenTab = Exclude<JournalTab, "recap">;

interface StoredJournal {
  tab: JournalTab;
  seen: Record<SeenTab, string[]>;
}

const KEY_PREFIX = "codex-adventure-journal:";
const MAX_SEEN_IDS = 300;

function emptyJournal(): StoredJournal {
  return { tab: "discoveries", seen: { discoveries: [], situation: [] } };
}

function isTab(value: unknown): value is JournalTab {
  return JOURNAL_TABS.some((tab) => tab.id === value);
}

function readIds(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((id): id is string => typeof id === "string")
    : [];
}

function parseStored(raw: string | null): StoredJournal {
  if (!raw) return emptyJournal();
  try {
    const parsed = JSON.parse(raw) as Partial<StoredJournal>;
    return {
      tab: isTab(parsed.tab) ? parsed.tab : "discoveries",
      seen: {
        discoveries: readIds(parsed.seen?.discoveries),
        situation: readIds(parsed.seen?.situation),
      },
    };
  } catch {
    return emptyJournal();
  }
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Per-adventure Journal memory: the last tab opened and which Discoveries and
 * Situation updates the player has already read. Device-local only.
 */
export class AdventureJournalState {
  #version = $state(0);
  #fallback = new Map<string, StoredJournal>();
  #unpersisted = new Set<string>();

  constructor(
    private readonly storage: StorageLike | null = defaultStorage(),
  ) {}

  #load(sessionId: string): StoredJournal {
    let raw: string | null;
    try {
      if (!this.storage) throw new Error("no storage");
      raw = this.storage.getItem(KEY_PREFIX + sessionId);
    } catch {
      return structuredClone(this.#fallback.get(sessionId) ?? emptyJournal());
    }
    if (!raw && this.#unpersisted.has(sessionId)) {
      return structuredClone(this.#fallback.get(sessionId) ?? emptyJournal());
    }
    return parseStored(raw);
  }

  #save(sessionId: string, journal: StoredJournal): void {
    this.#version += 1;
    this.#fallback.set(sessionId, journal);
    try {
      if (!this.storage) throw new Error("no storage");
      this.storage.setItem(KEY_PREFIX + sessionId, JSON.stringify(journal));
      this.#unpersisted.delete(sessionId);
    } catch {
      this.#unpersisted.add(sessionId);
      // Storage is best-effort; the in-memory copy still works this session.
    }
  }

  lastTab(sessionId: string): JournalTab {
    void this.#version;
    return this.#load(sessionId).tab;
  }

  setTab(sessionId: string, tab: JournalTab): void {
    const journal = this.#load(sessionId);
    if (journal.tab === tab) return;
    journal.tab = tab;
    this.#save(sessionId, journal);
  }

  /** Number of current ids the player has not yet read on this tab. */
  unseenCount(sessionId: string, tab: SeenTab, currentIds: string[]): number {
    void this.#version;
    const seen = new Set(this.#load(sessionId).seen[tab]);
    return currentIds.filter((id) => !seen.has(id)).length;
  }

  /** Marks only this tab's current items as read; other tabs are untouched. */
  markSeen(sessionId: string, tab: SeenTab, currentIds: string[]): void {
    const journal = this.#load(sessionId);
    const seen = new Set(journal.seen[tab]);
    const before = seen.size;
    for (const id of currentIds) seen.add(id);
    if (seen.size === before) return;
    journal.seen[tab] = [...seen].slice(-MAX_SEEN_IDS);
    this.#save(sessionId, journal);
  }
}

export const adventureJournalState = new AdventureJournalState();

/**
 * Changes whenever a heard scenario gets a new player-visible update or a new
 * status, so an update to an already-seen situation shows as unread again.
 * GM-only events never contribute to the token.
 */
export function scenarioUpdateToken(scenario: ScenarioItem): string {
  const visible = scenario.events.filter((event) => {
    if (event.visibility === "player") return true;
    const bindings = scenario.secretBindings?.eventIds ?? {};
    const secretId = Object.hasOwn(bindings, event.id)
      ? bindings[event.id]
      : undefined;
    return Boolean(
      secretId && (scenario.revealedSecretIds ?? []).includes(secretId),
    );
  });
  const last = visible[visible.length - 1];
  return `${scenario.id}:${scenario.status}:${last?.id ?? ""}`;
}
