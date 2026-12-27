import type {
  BridgeCommand,
  NoteSource,
  SharedNote,
  ShareGrant,
} from "./types";

const MAX_SEARCH_RESULTS = 10;
// Extra candidates, because some match only on private fields and are dropped.
const MAX_CANDIDATES = 30;
const EXCERPT_CHARS = 240;
/** The relay drops any larger message, so an answer must stay below this. */
export const MAX_REPLY_CHARS = 64_000;
const MAX_ALIASES = 16;
const MAX_CONTENT_CHARS = 32_000;

/** Whether the grant still covers the vault that is open now. */
export function isGrantCurrent(
  grant: ShareGrant,
  source: NoteSource,
  now: number,
): boolean {
  return now < grant.expiresAt && source.activeVaultId() === grant.vaultId;
}

async function readShared(
  id: string,
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
): Promise<SharedNote | null> {
  if (!isGrantCurrent(grant, source, now())) return null;
  const note = await source.readNote(id);
  // The vault can change while a note loads, and two vaults can hold the same
  // ID, so check again before anything leaves the device.
  if (!isGrantCurrent(grant, source, now())) return null;
  return note?.id === id ? note : null;
}

const wordsOf = (text: string): string[] => [
  ...new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []),
];

function excerptAround(content: string, words: string[]): string {
  const lower = content.toLowerCase();
  const hits = words.map((word) => lower.indexOf(word)).filter((at) => at >= 0);
  const start = Math.max(0, (hits.length ? Math.min(...hits) : 0) - 40);
  const text = content.slice(start, start + EXCERPT_CHARS).trim();
  return (
    (start > 0 ? "…" : "") +
    text +
    (start + EXCERPT_CHARS < content.length ? "…" : "")
  );
}

/** Scores visible text only, so 0 means the match came from private fields. */
function score(note: SharedNote, words: string[], phrase: string): number {
  const names = [note.title, ...note.aliases].join("\n").toLowerCase();
  const content = note.content.toLowerCase();
  if (words.length === 0) return names.includes(phrase) ? 1 : 0;
  return words.reduce(
    (sum, word) =>
      sum + (names.includes(word) ? 3 : 0) + (content.includes(word) ? 1 : 0),
    0,
  );
}

async function search(
  query: string,
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
): Promise<string> {
  const words = wordsOf(query);
  const phrase = query.trim().toLowerCase();
  if (!phrase) return "[]";
  const ids = await source.findNotes(query, MAX_CANDIDATES);
  const notes = await Promise.all(
    [...new Set(ids)]
      .slice(0, MAX_CANDIDATES)
      .map((id) => readShared(id, grant, source, now)),
  );
  const results = notes
    .filter((note): note is SharedNote => note !== null)
    .map((note) => ({ note, score: score(note, words, phrase) }))
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_SEARCH_RESULTS)
    .map(({ note }) => ({
      id: note.id,
      title: note.title.slice(0, EXCERPT_CHARS),
      type: note.type,
      excerpt: excerptAround(note.content, words),
    }));
  return JSON.stringify(results);
}

function describe({ id, title, type, aliases, content }: SharedNote): string {
  // Escaping can lengthen text, so shorten until the whole answer fits.
  let kept = content.slice(0, MAX_CONTENT_CHARS);
  for (;;) {
    const answer = JSON.stringify({
      id,
      title: title.slice(0, EXCERPT_CHARS),
      type,
      aliases: aliases
        .slice(0, MAX_ALIASES)
        .map((alias) => alias.slice(0, EXCERPT_CHARS)),
      content: kept,
      ...(kept.length < content.length ? { truncated: true } : {}),
    });
    // The answer is escaped once more inside the message that carries it.
    if (JSON.stringify(answer).length <= MAX_REPLY_CHARS - 200) return answer;
    kept = kept.slice(0, Math.floor(kept.length / 2));
  }
}

/** Answers one request from the shared vault, or null to refuse it. */
export async function answerCommand(
  command: BridgeCommand,
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
): Promise<string | null> {
  if (!isGrantCurrent(grant, source, now())) return null;
  if (command.name === "search_entities") {
    const results = await search(command.value, grant, source, now);
    return isGrantCurrent(grant, source, now()) ? results : null;
  }
  if (command.name !== "get_entity") return null;
  const note = await readShared(command.value, grant, source, now);
  return note ? describe(note) : null;
}
