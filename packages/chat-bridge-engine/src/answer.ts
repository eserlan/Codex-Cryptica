import { normalizeEntityLabels } from "schema";
import { formatListLabelsPage, parseListLabelsArgs } from "./labels";
import {
  MAX_REPLY_CHARS,
  type BridgeCommand,
  type NoteSource,
  type SharedConnection,
  type SharedNote,
  type ShareGrant,
} from "./types";

export { MAX_REPLY_CHARS };

const MAX_SEARCH_RESULTS = 10;
// Extra candidates, because some match only on unsent fields and are dropped.
const MAX_CANDIDATES = 30;
const EXCERPT_CHARS = 240;
const MAX_ALIASES = 16;
const MAX_ENTITY_LABELS = 64;
const MAX_SEARCH_LABELS = 20;
const MAX_CONTENT_CHARS = 32_000;
const MAX_LABEL_CHARS = 160;
// Counted as sent. It leaves most of an answer for the entry's own text.
const MAX_CONNECTIONS_CHARS = 20_000;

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

/** Scores sent text only, so 0 means the match came from an unsent field. */
function score(note: SharedNote, words: string[], phrase: string): number {
  const names = [note.title, ...note.aliases].join("\n").toLowerCase();
  const content = note.content.toLowerCase();
  const lore = note.lore.toLowerCase();
  if (words.length === 0) return names.includes(phrase) ? 1 : 0;
  return words.reduce(
    (sum, word) =>
      sum +
      (names.includes(word) ? 3 : 0) +
      (content.includes(word) || lore.includes(word) ? 1 : 0),
    0,
  );
}

/** IDs of the notes that match what a client is sent, best first. */
export function rankNotes(
  notes: SharedNote[],
  query: string,
  limit: number,
): string[] {
  const words = wordsOf(query);
  const phrase = query.trim().toLowerCase();
  if (!phrase) return [];
  return notes
    .map((note) => ({ id: note.id, score: score(note, words, phrase) }))
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ id }) => id);
}

const secrecy = ({ hidden }: { hidden: boolean }) =>
  hidden ? { hiddenFromPlayers: true } : {};

/** Normalised labels capped to `max`, plus how many were left out. */
function boundLabels(labels: readonly unknown[] | undefined, max: number) {
  const normalized = normalizeEntityLabels(labels);
  const kept = normalized.slice(0, max);
  const omitted = normalized.length - kept.length;
  return {
    labels: kept,
    ...(omitted > 0 ? { labelsOmitted: omitted } : {}),
  };
}

/** An excerpt around the match. One taken from lore is marked as a secret. */
function excerptOf(note: SharedNote, words: string[]) {
  const has = (text: string) =>
    words.some((word) => text.toLowerCase().includes(word));
  const fromLore = !has(note.content) && has(note.lore);
  return fromLore
    ? { gmOnlyExcerpt: excerptAround(note.lore, words) }
    : { excerpt: excerptAround(note.content, words) };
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
      ...secrecy(note),
      ...boundLabels(note.labels, MAX_SEARCH_LABELS),
      ...excerptOf(note, words),
    }));
  return JSON.stringify(results);
}

/** As many links as fit, and how many were left out. */
function describeConnections(connections: SharedConnection[]) {
  const kept: object[] = [];
  let size = 0;
  for (const link of connections) {
    const entry = {
      id: link.id,
      title: link.title.slice(0, EXCERPT_CHARS),
      type: link.type,
      direction: link.direction,
      relation: link.relation.slice(0, MAX_LABEL_CHARS),
      ...(link.label ? { label: link.label.slice(0, MAX_LABEL_CHARS) } : {}),
      ...secrecy(link),
    };
    size += JSON.stringify(JSON.stringify(entry)).length;
    if (size > MAX_CONNECTIONS_CHARS) break;
    kept.push(entry);
  }
  const omitted = connections.length - kept.length;
  return {
    connections: kept,
    ...(omitted > 0 ? { connectionsOmitted: omitted } : {}),
  };
}

function describe(note: SharedNote, connections: SharedConnection[]): string {
  const { id, title, type, aliases, content, lore } = note;
  const links = describeConnections(connections);
  const labels = boundLabels(note.labels, MAX_ENTITY_LABELS);
  // Escaping can lengthen text, so shorten until the whole answer fits.
  let limit = MAX_CONTENT_CHARS;
  for (;;) {
    const answer = JSON.stringify({
      id,
      title: title.slice(0, EXCERPT_CHARS),
      type,
      ...secrecy(note),
      aliases: aliases
        .slice(0, MAX_ALIASES)
        .map((alias) => alias.slice(0, EXCERPT_CHARS)),
      ...labels,
      // Never name this "content": ChatGPT then shows the whole answer as {}.
      text: content.slice(0, limit),
      ...(lore ? { gmOnlyLore: lore.slice(0, limit) } : {}),
      ...(Math.max(content.length, lore.length) > limit
        ? { truncated: true }
        : {}),
      ...links,
    });
    // The answer is escaped once more inside the message that carries it.
    if (JSON.stringify(answer).length <= MAX_REPLY_CHARS - 200) return answer;
    limit = Math.floor(limit / 2);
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
  if (command.name === "list_labels") {
    if (!source.listLabels) return null;
    const args = parseListLabelsArgs(command.value);
    if (!args) return null;
    const summaries = await source.listLabels();
    if (!isGrantCurrent(grant, source, now())) return null;
    return formatListLabelsPage(summaries, args);
  }
  if (command.name !== "get_entity") return null;
  const note = await readShared(command.value, grant, source, now);
  return note ? describe(note, source.connectionsOf(note.id)) : null;
}
