import { answerCommand, rankNotes } from "./answer";
import {
  revisionOf,
  storeChange,
  withChanges,
  type AddResult,
  type StoredChange,
  type StoredVault,
} from "./changes";
import { isEditable } from "./edits";
import { connectionsOf, toSharedNote, type VaultEntry } from "./entries";
import { aggregateLabels } from "./labels";
import type { BridgeCommand, NoteSource, ShareGrant } from "./types";

// A browser stops a service worker that runs for five minutes. Whatever comes
// after this gets a new wake-up.
const MAX_RUN_MS = 4 * 60 * 1000;

/** What a service worker needs to answer without the page. */
export interface BackgroundShare {
  key: string;
  relayUrl: string;
  grant: ShareGrant;
}

export interface BackgroundDependencies {
  /** The share as it is right now, or null once the user has ended it. */
  loadShare(): Promise<BackgroundShare | null>;
  /** Forgets this share, unless another one has replaced it. */
  forgetShare(key: string): Promise<void>;
  /** Reads the vault as it is stored on this device now. */
  openVault(share: BackgroundShare): Promise<OpenedVault>;
  /** Stores a change for the page. See `ChangeStore.add`. */
  addChange(
    share: BackgroundShare,
    change: StoredChange,
    seen: StoredChange[],
  ): Promise<AddResult>;
  /** A change is stored, and so many are waiting for the page in all. */
  onStored(change: StoredChange, waiting: number): Promise<void>;
  /** A change is waiting at a relay that leaves it to the page. */
  onWaitingWrite(): Promise<void>;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  now?: () => number;
}

/** The stored vault, and which of its entries players cannot see. */
export interface OpenedVault extends StoredVault {
  isSecret: (entry: VaultEntry) => boolean;
}

/** A vault as stored on this device: entries, and their text by entry ID. */
export function storedVault<Entry extends VaultEntry>(
  vaultId: string,
  entries: Entry[],
  texts: Map<string, { content: string; lore: string }>,
  isSecret: (entry: Entry) => boolean,
): NoteSource {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const read = (id: string) => {
    const entry = byId.get(id);
    const text = texts.get(id);
    // Without its text, an entry would look empty, so say nothing instead.
    return entry && text ? toSharedNote(entry, text, isSecret(entry)) : null;
  };
  return {
    activeVaultId: () => vaultId,
    readNote: async (id) => read(id),
    findNotes: async (query, limit) =>
      rankNotes(
        entries.map(({ id }) => read(id)).filter((note) => note !== null),
        query,
        limit,
      ),
    connectionsOf: (id) =>
      connectionsOf(id, (other) => byId.get(other), entries, isSecret),
    listLabels: async () =>
      aggregateLabels(
        (function* () {
          for (const entry of entries) {
            if (texts.has(entry.id)) {
              yield { labels: entry.labels, hidden: isSecret(entry) };
            }
          }
        })(),
      ),
  };
}

interface Work {
  reads: Request[];
  writes: number;
  /** Missing at a relay that leaves changes to the page. */
  changes?: Request[];
}
type Request = { id: string } & BridgeCommand;

/** Adds the revision that an edit of this entry has to name. */
async function addRevision(text: string, source: NoteSource): Promise<string> {
  const answer = JSON.parse(text);
  const note = isEditable(answer, text) && (await source.readNote(answer.id));
  return note
    ? JSON.stringify({ ...answer, revision: await revisionOf(note) })
    : text;
}

/** One wake-up. Each round reads the share again, as the user can end it. */
class BackgroundRun {
  private readonly send: NonNullable<BackgroundDependencies["fetch"]>;
  private readonly now: () => number;

  constructor(private readonly deps: BackgroundDependencies) {
    this.send = deps.fetch ?? ((url, init) => fetch(url, init));
    this.now = deps.now ?? (() => Date.now());
  }

  async run(): Promise<void> {
    const stopAt = this.now() + MAX_RUN_MS;
    while (this.now() < stopAt) {
      const share = await this.deps.loadShare();
      const work = share && (await this.take(share));
      if (!work) return;
      // In order and first, so that a read after a change shows it.
      for (const change of work.changes ?? []) await this.store(share, change);
      await this.handle(share, work);
    }
  }

  /** What is waiting. Null when there is nothing, or the share has ended. */
  private async take(share: BackgroundShare): Promise<Work | null> {
    const expired = this.now() >= share.grant.expiresAt;
    const response = expired
      ? null
      : await this.post(share, "/take", { changes: "true" });
    if (!response || response.status === 410 || response.status === 403) {
      await this.deps.forgetShare(share.key);
      return null;
    }
    if (!response.ok) return null;
    const work = (await response.json()) as Work;
    // The relay already waited for a while, so an empty answer is the end.
    const count = work.reads.length + work.writes + (work.changes ?? []).length;
    return count > 0 ? work : null;
  }

  private async handle(share: BackgroundShare, { reads, writes }: Work) {
    if (writes > 0) await this.deps.onWaitingWrite();
    if (reads.length === 0) return;
    const vault = await this.deps.openVault(share);
    const { byId, texts } = withChanges(vault);
    const source = storedVault(
      share.grant.vaultId,
      [...byId.values()],
      texts,
      vault.isSecret,
    );
    await Promise.all(reads.map((read) => this.answer(share, source, read)));
  }

  private async answer(
    share: BackgroundShare,
    source: NoteSource,
    { id, ...command }: Request,
  ) {
    const text = await answerCommand(command, share.grant, source, this.now)
      .then((found) =>
        found && command.name === "get_entity"
          ? addRevision(found, source)
          : found,
      )
      .catch(() => null);
    // The user can end the share while the vault loads.
    if ((await this.deps.loadShare())?.key !== share.key) return;
    await this.reply(share, id, text);
  }

  private async store(share: BackgroundShare, { id, ...command }: Request) {
    const { openVault, addChange, onStored } = this.deps;
    // An error means that it was not stored, which is what a refusal says.
    const answer = await storeChange(command, {
      open: () => openVault(share),
      add: (change, seen) => addChange(share, change, seen),
    }).catch(() => null);
    await this.reply(share, id, answer?.text ?? null);
    if (answer?.added)
      await onStored(answer.added.change, answer.added.waiting);
  }

  private reply(share: BackgroundShare, id: string, text: string | null) {
    const answer = text === null ? { refused: "true" } : { text };
    return this.post(share, "/answer", { id, ...answer });
  }

  private post(share: BackgroundShare, path: string, fields = {}) {
    return this.send(share.relayUrl + path, {
      method: "POST",
      body: new URLSearchParams({ key: share.key, ...fields }),
      credentials: "omit",
    });
  }
}

/** Answers what is waiting at the relay, then stays for follow-ups. */
export const answerInBackground = (deps: BackgroundDependencies) =>
  new BackgroundRun(deps).run();
