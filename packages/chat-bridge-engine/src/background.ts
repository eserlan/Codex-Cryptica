import { answerCommand, rankNotes } from "./answer";
import { connectionsOf, toSharedNote, type VaultEntry } from "./entries";
import type { BridgeCommand, NoteSource, ShareGrant } from "./types";

// A browser stops a service worker that runs for five minutes. Whatever comes
// after this gets a new wake-up.
const MAX_RUN_MS = 4 * 60 * 1000;
const READ_ONLY =
  "Codex Cryptica is in the background, so this copy cannot be edited. To edit it, ask the user to open Codex Cryptica, then read it again.";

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
  openVault(share: BackgroundShare): Promise<NoteSource>;
  /** A change is waiting that only the page can save. */
  onWaitingWrite(): Promise<void>;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  now?: () => number;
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
  };
}

interface Work {
  reads: ({ id: string } & BridgeCommand)[];
  writes: number;
}

/** An answer read here has no revision, so tell the client how to get one. */
const explain = (command: BridgeCommand, text: string) =>
  command.name === "get_entity"
    ? JSON.stringify({ ...JSON.parse(text), note: READ_ONLY })
    : text;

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
      await this.handle(share, work);
    }
  }

  /** What is waiting. Null when there is nothing, or the share has ended. */
  private async take(share: BackgroundShare): Promise<Work | null> {
    const expired = this.now() >= share.grant.expiresAt;
    const response = expired ? null : await this.post(share, "/take");
    if (!response || response.status === 410 || response.status === 403) {
      await this.deps.forgetShare(share.key);
      return null;
    }
    if (!response.ok) return null;
    const work = (await response.json()) as Work;
    // The relay already waited for a while, so an empty answer is the end.
    return work.reads.length > 0 || work.writes > 0 ? work : null;
  }

  private async handle(share: BackgroundShare, { reads, writes }: Work) {
    if (writes > 0) await this.deps.onWaitingWrite();
    if (reads.length === 0) return;
    const source = await this.deps.openVault(share);
    await Promise.all(reads.map((read) => this.answer(share, source, read)));
  }

  private async answer(
    share: BackgroundShare,
    source: NoteSource,
    { id, ...command }: Work["reads"][number],
  ) {
    const text = await answerCommand(
      command,
      share.grant,
      source,
      this.now,
    ).catch(() => null);
    // The user can end the share while the vault loads.
    if ((await this.deps.loadShare())?.key !== share.key) return;
    const answer =
      text === null ? { refused: "true" } : { text: explain(command, text) };
    await this.post(share, "/answer", { id, ...answer });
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
