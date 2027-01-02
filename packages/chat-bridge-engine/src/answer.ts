import {
  normalizeEntityLabels,
  type ConnectionSummary,
  type RequestEnvelope,
  type VaultConnectionIndex,
} from "schema";
import {
  boundAliases,
  computeAmbiguousMatchIds,
  findExactNameMatches,
  matchNoteNameOrAlias,
  MAX_ENTITY_ALIASES,
  MAX_SEARCH_ALIASES,
  normalizeSearchTitleKey,
  scoreNameOrAlias,
  type ExactNameMatch,
} from "./aliases";
import { makeEntityRevision, normalizeParentId } from "./edits";
import {
  computeEntityTruncationLimit,
  ENTITY_REPLY_BUDGET_CHARS,
  truncatedFieldMaskForLimit,
} from "./entity-revision";
import {
  formatListEntityImagesPage,
  parseListEntityImagesArgs,
  resolveEntityImagesCursor,
} from "./image-discovery";
import {
  formatListLabelsPage,
  parseListLabelsArgs,
  resolveLabelsCursor,
} from "./labels";
import {
  compareByTitleAndId,
  DEFAULT_SEARCH_LIMIT,
  formatSearchPage,
  matchesNoteFilters,
  MAX_UNFILTERED_CANDIDATES,
  parseSearchEntitiesArgs,
  READ_BATCH_SIZE,
  resolveSearchCursor,
  type SearchEntitiesRequest,
  type SearchPageMeta,
  type SearchPageScope,
} from "./search";
import {
  filterSearchSummariesWithGraph,
  getConnectionCountForSummary,
  hasExtendedSearchFields,
  shouldEmitTotalMatches,
} from "./search-graph";
import { executeGetEntityField } from "./entity-field-reads";
import { listEntityMapsCommand } from "./map-reads";
import {
  buildOutdatedReply,
  buildStructuredErrorReply,
  type SafeClientDiagnostics,
} from "./capabilities";
import type { DiagnosticCommandOps } from "./diagnostics-shared";
import { executeAnalyzeGraph } from "./graph-analysis-command";
import { executeGetSubgraph } from "./subgraph-command";
import { isEnvelopeCurrent } from "./scope";
import { executeAuditVault } from "./vault-audit-command";
import {
  MAX_REPLY_CHARS,
  type BridgeCommand,
  type NoteSource,
  type ReadNoteOptions,
  type SharedConnection,
  type SharedNote,
  type ShareGrant,
} from "./types";

export { MAX_REPLY_CHARS };

// Extra candidates, because some match only on unsent fields and are dropped.
const MAX_CANDIDATES = 30;
const EXCERPT_CHARS = 240;
const MAX_ENTITY_LABELS = 64;
const MAX_SEARCH_LABELS = 20;
const MAX_LABEL_CHARS = 160;
// Counted as sent. It leaves most of an answer for the entry's own text.
const MAX_CONNECTIONS_CHARS = 20_000;

/** Whether the grant (and optional immutable envelope) still covers the target vault now. */
export function isGrantCurrent(
  grant: ShareGrant,
  source: Pick<NoteSource, "activeVaultId">,
  now: number,
  envelope?: RequestEnvelope,
): boolean {
  if (now >= grant.expiresAt) return false;
  if (envelope) {
    if (!isEnvelopeCurrent(envelope, now, false)) return false;
    if (envelope.vaultId !== grant.vaultId) return false;
    return source.activeVaultId() === envelope.vaultId;
  }
  return source.activeVaultId() === grant.vaultId;
}

async function readShared(
  id: string,
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  envelope?: RequestEnvelope,
  readOptions?: ReadNoteOptions,
): Promise<SharedNote | null> {
  if (!isGrantCurrent(grant, source, now(), envelope)) return null;
  const note =
    readOptions !== undefined
      ? await source.readNote(id, readOptions)
      : await source.readNote(id);
  // The vault can change while a note loads, and two vaults can hold the same
  // ID, so check again before anything leaves the device.
  if (!isGrantCurrent(grant, source, now(), envelope)) return null;
  return note?.id === id ? note : null;
}

const wordsOf = (text: string): string[] => [
  ...new Set(
    text
      .normalize("NFC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]{3,}/gu) ?? [],
  ),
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
function score(
  note: SharedNote,
  words: string[],
  phraseKey: string | null,
): number {
  const nameScore = scoreNameOrAlias(note, words, phraseKey);
  const content = note.content.toLowerCase();
  const lore = note.lore.toLowerCase();
  if (words.length === 0) return nameScore;
  const bodyScore = words.reduce(
    (sum, word) =>
      sum + (content.includes(word) || lore.includes(word) ? 1 : 0),
    0,
  );
  return nameScore + bodyScore;
}

/** IDs of the notes that match what a client is sent, best first. */
export function rankNotes(
  notes: SharedNote[],
  query: string,
  limit: number,
): string[] {
  const words = wordsOf(query);
  const phraseKey = normalizeSearchTitleKey(query);
  if (!query.trim()) return [];
  return notes
    .map((note) => ({ note, score: score(note, words, phraseKey) }))
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score || compareByTitleAndId(a.note, b.note))
    .slice(0, limit)
    .map(({ note }) => note.id);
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
  if (words.length === 0) {
    return !note.content.trim() && note.lore.trim()
      ? { gmOnlyExcerpt: excerptAround(note.lore, []) }
      : { excerpt: excerptAround(note.content, []) };
  }
  const has = (text: string) =>
    words.some((word) => text.toLowerCase().includes(word));
  const fromLore = !has(note.content) && has(note.lore);
  return fromLore
    ? { gmOnlyExcerpt: excerptAround(note.lore, words) }
    : { excerpt: excerptAround(note.content, words) };
}

function formatSearchResult(
  note: SharedNote,
  words: string[],
  phraseKey: string | null = null,
  ambiguousIds: ReadonlySet<string> = new Set(),
  connectionCount?: ConnectionSummary,
) {
  const exact =
    phraseKey !== null ? matchNoteNameOrAlias(note, phraseKey) : null;
  return {
    id: note.id,
    title: note.title.slice(0, EXCERPT_CHARS),
    type: note.type,
    ...secrecy(note),
    ...boundAliases(note.aliases, MAX_SEARCH_ALIASES),
    ...boundLabels(note.labels, MAX_SEARCH_LABELS),
    ...(exact ? exact : {}),
    ...(exact && ambiguousIds.has(note.id)
      ? { ambiguousMatch: true as const }
      : {}),
    ...excerptOf(note, words),
    ...(connectionCount ? { connectionCount } : {}),
  };
}

async function readMissingNotesMap(
  ids: readonly string[],
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  envelope?: RequestEnvelope,
): Promise<Map<string, SharedNote> | null> {
  if (ids.length === 0) return new Map();
  const fetchedNotes = await Promise.all(
    ids.map((id) => readShared(id, grant, source, now, envelope)),
  );
  if (!isGrantCurrent(grant, source, now(), envelope)) return null;
  const byId = new Map<string, SharedNote>();
  for (let i = 0; i < ids.length; i++) {
    const note = fetchedNotes[i];
    if (note) byId.set(ids[i], note);
  }
  return byId;
}

function appendChunkScores(
  chunk: readonly string[],
  words: string[],
  phraseKey: string | null,
  preloadedNotes: ReadonlyMap<string, SharedNote> | undefined,
  fetchedById: ReadonlyMap<string, SharedNote>,
  scored: Array<{ note: SharedNote; score: number }>,
): void {
  for (const id of chunk) {
    const note = preloadedNotes?.get(id) ?? fetchedById.get(id);
    if (!note) continue;
    const value = score(note, words, phraseKey);
    if (value > 0) scored.push({ note, score: value });
  }
}

async function readAndScoreIds(
  ids: string[],
  words: string[],
  phraseKey: string | null,
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  envelope?: RequestEnvelope,
  preloadedNotes?: ReadonlyMap<string, SharedNote>,
): Promise<Array<{ note: SharedNote; score: number }> | null> {
  const uniqueIds = [...new Set(ids)];
  const scored: Array<{ note: SharedNote; score: number }> = [];
  for (let i = 0; i < uniqueIds.length; i += READ_BATCH_SIZE) {
    if (!isGrantCurrent(grant, source, now(), envelope)) return null;
    const chunk = uniqueIds.slice(i, i + READ_BATCH_SIZE);
    const missingInChunk = chunk.filter((id) => !preloadedNotes?.has(id));
    const fetchedById = await readMissingNotesMap(
      missingInChunk,
      grant,
      source,
      now,
      envelope,
    );
    if (!fetchedById) return null;
    appendChunkScores(
      chunk,
      words,
      phraseKey,
      preloadedNotes,
      fetchedById,
      scored,
    );
  }
  scored.sort(
    (a, b) => b.score - a.score || compareByTitleAndId(a.note, b.note),
  );
  return scored;
}

interface ScorePageExtra {
  preloadedNotes?: ReadonlyMap<string, SharedNote>;
  req?: SearchEntitiesRequest;
  connectionIndex?: VaultConnectionIndex;
}

async function scoreAndFormatPage(
  ids: string[],
  words: string[],
  phraseKey: string | null,
  req: { limit: number; offset: number },
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  envelope?: RequestEnvelope,
  pageScope?: SearchPageScope,
  extra?: ScorePageExtra,
): Promise<string | null> {
  const scored = await readAndScoreIds(
    ids,
    words,
    phraseKey,
    grant,
    source,
    now,
    envelope,
    extra?.preloadedNotes,
  );
  if (!scored) return null;
  const ambiguousIds = computeAmbiguousMatchIds(
    scored.map((entry) => entry.note),
    phraseKey,
  );
  const meta: SearchPageMeta = {
    ...(ambiguousIds.size >= 2
      ? { ambiguousMatch: true as const, ambiguousCount: ambiguousIds.size }
      : {}),
    ...(extra?.req && shouldEmitTotalMatches(extra.req)
      ? { totalMatches: scored.length }
      : {}),
  };
  const slice = scored.slice(req.offset, req.offset + req.limit);
  return formatSearchPage(
    slice.map(({ note }) =>
      formatSearchResult(
        note,
        words,
        phraseKey,
        ambiguousIds,
        extra?.req
          ? getConnectionCountForSummary(
              note.id,
              extra.req,
              extra.connectionIndex,
            )
          : undefined,
      ),
    ),
    req.offset,
    scored.length,
    MAX_REPLY_CHARS,
    pageScope,
    Object.keys(meta).length > 0 ? meta : undefined,
  );
}

async function readFilteredSlice(
  ids: string[],
  preloaded: ReadonlyMap<string, SharedNote>,
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  envelope?: RequestEnvelope,
): Promise<Array<SharedNote | null> | null> {
  const resolved = new Map<string, SharedNote>();
  const missing: string[] = [];
  for (const id of ids) {
    const note = preloaded.get(id);
    if (note) {
      resolved.set(id, note);
    } else if (!missing.includes(id)) {
      missing.push(id);
    }
  }
  for (let i = 0; i < missing.length; i += READ_BATCH_SIZE) {
    if (!isGrantCurrent(grant, source, now(), envelope)) return null;
    const chunk = missing.slice(i, i + READ_BATCH_SIZE);
    const notes = await Promise.all(
      chunk.map((id) => readShared(id, grant, source, now, envelope)),
    );
    if (!isGrantCurrent(grant, source, now(), envelope)) return null;
    for (let j = 0; j < chunk.length; j++) {
      const note = notes[j];
      if (note) resolved.set(chunk[j], note);
    }
  }
  return ids.map((id) => resolved.get(id) ?? null);
}

async function searchFiltered(
  req: NonNullable<ReturnType<typeof parseSearchEntitiesArgs>>,
  words: string[],
  phrase: string,
  phraseKey: string | null,
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  envelope?: RequestEnvelope,
  pageScope?: SearchPageScope,
  options?: AnswerCommandOptions,
): Promise<string | null> {
  if (!source.listNotes) {
    return options?.structuredErrors
      ? buildStructuredErrorReply("app_outdated", {
          diagnostics: options.diagnostics,
          reason: "source_capability_missing",
        })
      : null;
  }
  const summaries = await source.listNotes();
  if (!isGrantCurrent(grant, source, now(), envelope)) return null;
  const filtered = await filterSearchSummariesWithGraph(summaries, req, {
    isCurrent: () => isGrantCurrent(grant, source, now(), envelope),
    readNote: (id) => readShared(id, grant, source, now, envelope),
    matchesMetadata: (entry) => matchesNoteFilters(entry, req),
  });
  if (!filtered) return null;
  const matched = filtered.matched.sort(compareByTitleAndId);
  if (phrase) {
    return scoreAndFormatPage(
      matched.map((entry) => entry.id),
      words,
      phraseKey,
      req,
      grant,
      source,
      now,
      envelope,
      pageScope,
      {
        preloadedNotes: filtered.hydratedNotes,
        req,
        connectionIndex: filtered.connectionIndex,
      },
    );
  }
  const slice = matched.slice(req.offset, req.offset + req.limit);
  const notes = await readFilteredSlice(
    slice.map((entry) => entry.id),
    filtered.hydratedNotes,
    grant,
    source,
    now,
    envelope,
  );
  if (!notes) return null;
  const meta: SearchPageMeta | undefined = shouldEmitTotalMatches(req)
    ? { totalMatches: matched.length }
    : undefined;
  return formatSearchPage(
    notes.map((note) =>
      note
        ? formatSearchResult(
            note,
            words,
            null,
            undefined,
            getConnectionCountForSummary(
              note.id,
              req,
              filtered.connectionIndex,
            ),
          )
        : null,
    ),
    req.offset,
    matched.length,
    MAX_REPLY_CHARS,
    pageScope,
    meta,
  );
}

function invalidCursorReply(vaultId: string): string {
  return JSON.stringify({
    status: "invalid",
    errorCode: "invalid_cursor",
    vaultId,
    message:
      "The pagination cursor is invalid or does not belong to this vault or query.",
  });
}

async function collectExactNameMatches(
  phraseKey: string | null,
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  envelope?: RequestEnvelope,
): Promise<ExactNameMatch[] | null> {
  if (phraseKey === null) return [];
  const summaries = source.findExactNotes
    ? await source.findExactNotes(phraseKey)
    : source.listNotes
      ? await source.listNotes()
      : null;
  if (summaries === null) return [];
  if (!isGrantCurrent(grant, source, now(), envelope)) return null;
  return findExactNameMatches(summaries, phraseKey);
}

async function hydrateExactPage(
  exactSlice: readonly ExactNameMatch[],
  words: string[],
  phraseKey: string | null,
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  envelope?: RequestEnvelope,
): Promise<Array<SharedNote | null> | null> {
  const results: Array<SharedNote | null> = [];
  for (let i = 0; i < exactSlice.length; i += READ_BATCH_SIZE) {
    if (!isGrantCurrent(grant, source, now(), envelope)) return null;
    const chunk = exactSlice.slice(i, i + READ_BATCH_SIZE);
    const notes = await Promise.all(
      chunk.map((entry) => readShared(entry.id, grant, source, now, envelope)),
    );
    if (!isGrantCurrent(grant, source, now(), envelope)) return null;
    for (const note of notes) {
      results.push(note && score(note, words, phraseKey) > 0 ? note : null);
    }
  }
  return results;
}

async function searchUnfilteredLargeExact(
  exactMatches: readonly ExactNameMatch[],
  nonExactIds: readonly string[],
  words: string[],
  phraseKey: string | null,
  req: { limit: number; offset: number },
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  envelope: RequestEnvelope | undefined,
  pageScope: SearchPageScope | undefined,
): Promise<string | null> {
  const exactTotal = exactMatches.length;
  const ambiguousIds = new Set(exactMatches.map((entry) => entry.id));
  const meta = {
    ambiguousMatch: true as const,
    ambiguousCount: exactTotal,
  };
  const exactSlice = exactMatches.slice(req.offset, req.offset + req.limit);
  const exactNotes = await hydrateExactPage(
    exactSlice,
    words,
    phraseKey,
    grant,
    source,
    now,
    envelope,
  );
  if (!exactNotes) return null;

  if (req.offset + req.limit < exactTotal) {
    return formatSearchPage(
      exactNotes.map((note) =>
        note ? formatSearchResult(note, words, phraseKey, ambiguousIds) : null,
      ),
      req.offset,
      exactTotal,
      MAX_REPLY_CHARS,
      pageScope,
      meta,
    );
  }

  const remainingBudget = Math.max(
    0,
    MAX_UNFILTERED_CANDIDATES - exactSlice.length,
  );
  const boundedNonExact = nonExactIds.slice(0, remainingBudget);
  const scoredNonExact =
    boundedNonExact.length > 0
      ? await readAndScoreIds(
          boundedNonExact,
          words,
          phraseKey,
          grant,
          source,
          now,
          envelope,
        )
      : [];
  if (!scoredNonExact) return null;

  const total = exactTotal + scoredNonExact.length;
  const nonExactOffset = Math.max(0, req.offset - exactTotal);
  const remainingLimit = Math.max(0, req.limit - exactSlice.length);
  const nonExactSlice = scoredNonExact.slice(
    nonExactOffset,
    nonExactOffset + remainingLimit,
  );
  const items: Array<object | null> = [
    ...exactNotes.map((note) =>
      note ? formatSearchResult(note, words, phraseKey, ambiguousIds) : null,
    ),
    ...nonExactSlice.map(({ note }) =>
      formatSearchResult(note, words, phraseKey, ambiguousIds),
    ),
  ];
  return formatSearchPage(
    items,
    req.offset,
    total,
    MAX_REPLY_CHARS,
    pageScope,
    meta,
  );
}

async function searchLegacyUnstructured(
  query: string,
  words: string[],
  phrase: string,
  phraseKey: string | null,
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  envelope?: RequestEnvelope,
): Promise<string | null> {
  if (!phrase) return "[]";
  const exactMatches = await collectExactNameMatches(
    phraseKey,
    grant,
    source,
    now,
    envelope,
  );
  if (exactMatches === null) return null;
  const ids = await source.findNotes(query, MAX_CANDIDATES);
  if (!isGrantCurrent(grant, source, now(), envelope)) return null;
  const exactIds = exactMatches.map((entry) => entry.id);
  const merged = [...new Set([...exactIds, ...ids])].slice(0, MAX_CANDIDATES);
  const scored = await readAndScoreIds(
    merged,
    words,
    phraseKey,
    grant,
    source,
    now,
    envelope,
  );
  if (!scored) return null;
  const scoredAmbiguous = computeAmbiguousMatchIds(
    scored.map((entry) => entry.note),
    phraseKey,
  );
  const ambiguousIds =
    exactMatches.length >= 2
      ? new Set([...exactIds, ...scoredAmbiguous])
      : scoredAmbiguous;
  return JSON.stringify(
    scored
      .slice(0, DEFAULT_SEARCH_LIMIT)
      .map(({ note }) =>
        formatSearchResult(note, words, phraseKey, ambiguousIds),
      ),
  );
}

async function searchUnfiltered(
  effectiveReq: ReturnType<typeof parseSearchEntitiesArgs> & {},
  words: string[],
  phrase: string,
  phraseKey: string | null,
  isMultiVault: boolean,
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  envelope: RequestEnvelope | undefined,
  pageScope: SearchPageScope | undefined,
): Promise<string | null> {
  if (!phrase && isMultiVault) {
    return formatSearchPage([], 0, 0, MAX_REPLY_CHARS, pageScope);
  }
  const exactMatches = await collectExactNameMatches(
    phraseKey,
    grant,
    source,
    now,
    envelope,
  );
  if (exactMatches === null) return null;
  const candidateLimit = Math.min(
    MAX_UNFILTERED_CANDIDATES,
    Math.max(MAX_CANDIDATES, (effectiveReq.offset + effectiveReq.limit) * 3),
  );
  const exactIdSet = new Set(exactMatches.map((entry) => entry.id));

  if (exactMatches.length >= MAX_UNFILTERED_CANDIDATES) {
    const needsNonExact =
      effectiveReq.offset + effectiveReq.limit >= exactMatches.length;
    const ids = needsNonExact
      ? await source.findNotes(effectiveReq.query, candidateLimit)
      : [];
    if (needsNonExact && !isGrantCurrent(grant, source, now(), envelope)) {
      return null;
    }
    const nonExactIds = ids.filter((id) => !exactIdSet.has(id));
    return searchUnfilteredLargeExact(
      exactMatches,
      nonExactIds,
      words,
      phraseKey,
      effectiveReq,
      grant,
      source,
      now,
      envelope,
      pageScope,
    );
  }

  const ids = await source.findNotes(effectiveReq.query, candidateLimit);
  if (!isGrantCurrent(grant, source, now(), envelope)) return null;
  const exactIds = exactMatches.map((entry) => entry.id);
  const nonExactBudget = Math.max(
    0,
    MAX_UNFILTERED_CANDIDATES - exactIds.length,
  );
  const nonExactIds = ids
    .filter((id) => !exactIdSet.has(id))
    .slice(0, nonExactBudget);
  const merged = [...exactIds, ...nonExactIds];
  return scoreAndFormatPage(
    merged,
    words,
    phraseKey,
    effectiveReq,
    grant,
    source,
    now,
    envelope,
    pageScope,
  );
}

async function prepareSearchContext(
  rawValue: string,
  grant: ShareGrant,
  envelope?: RequestEnvelope,
  options?: AnswerCommandOptions,
): Promise<
  | {
      ok: true;
      effectiveReq: ReturnType<typeof parseSearchEntitiesArgs> & {};
      isMultiVault: boolean;
      pageScope?: SearchPageScope;
    }
  | { ok: false; reply: string | null }
> {
  const req = parseSearchEntitiesArgs(rawValue);
  if (!req) {
    return {
      ok: false,
      reply: options?.structuredErrors
        ? buildStructuredErrorReply("invalid_arguments", {
            diagnostics: options.diagnostics,
            reason: "argument_validation_failed",
          })
        : null,
    };
  }
  const isMultiVault = envelope?.contractVersion === 2;
  const targetVaultId = envelope?.vaultId ?? grant.vaultId;
  const resolvedCursor = await resolveSearchCursor(req, {
    vaultId: targetVaultId,
    scoped: isMultiVault,
  });
  if (!resolvedCursor.ok) {
    return {
      ok: false,
      reply: isMultiVault ? invalidCursorReply(targetVaultId) : null,
    };
  }
  const pageScope: SearchPageScope | undefined = isMultiVault
    ? { vaultId: targetVaultId, fp: resolvedCursor.fp!, includeVaultId: true }
    : undefined;
  return {
    ok: true,
    effectiveReq: { ...req, offset: resolvedCursor.offset },
    isMultiVault,
    pageScope,
  };
}

async function search(
  rawValue: string,
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  envelope?: RequestEnvelope,
  options?: AnswerCommandOptions,
): Promise<string | null> {
  const ctx = await prepareSearchContext(rawValue, grant, envelope, options);
  if (!ctx.ok) return ctx.reply;
  const { effectiveReq, isMultiVault, pageScope } = ctx;
  const words = wordsOf(effectiveReq.query);
  const phrase = effectiveReq.query.trim().toLowerCase();
  const phraseKey = normalizeSearchTitleKey(effectiveReq.query);

  if (!effectiveReq.structured && !isMultiVault) {
    return searchLegacyUnstructured(
      effectiveReq.query,
      words,
      phrase,
      phraseKey,
      grant,
      source,
      now,
      envelope,
    );
  }

  if (
    effectiveReq.labels !== undefined ||
    effectiveReq.type !== undefined ||
    hasExtendedSearchFields(effectiveReq)
  ) {
    return searchFiltered(
      effectiveReq,
      words,
      phrase,
      phraseKey,
      grant,
      source,
      now,
      envelope,
      pageScope,
      options,
    );
  }

  return searchUnfiltered(
    effectiveReq,
    words,
    phrase,
    phraseKey,
    isMultiVault,
    grant,
    source,
    now,
    envelope,
    pageScope,
  );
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

function overflowAnswer(note: SharedNote, vaultId?: string): string {
  return JSON.stringify({
    ...(vaultId ? { vaultId } : {}),
    id: note.id.slice(0, EXCERPT_CHARS),
    ...secrecy(note),
    error: "reply_too_large",
    message: "Entity metadata exceeds the reply size limit.",
  });
}

export interface AnswerCommandOptions {
  /** Attach a full-note `revision` field on non-overflow `get_entity` replies. */
  includeRevision?: boolean;
  /** Emit privacy-safe structured JSON errors instead of `null` for invalid args / missing capabilities. */
  structuredErrors?: boolean;
  /** Safe client metadata attached to structured error replies. */
  diagnostics?: SafeClientDiagnostics;
}

async function describe(
  note: SharedNote,
  connections: SharedConnection[],
  vaultId?: string,
  options?: AnswerCommandOptions,
): Promise<string> {
  const { id, title, type, content, lore } = note;
  const links = describeConnections(connections);
  const aliases = boundAliases(note.aliases, MAX_ENTITY_ALIASES);
  const labels = boundLabels(note.labels, MAX_ENTITY_LABELS);
  const parentId = normalizeParentId(note.parentId);
  const imageCount = note.imageCount ?? 0;
  const hasImage = note.hasImage ?? imageCount > 0;
  const hiddenImageCount = note.hiddenImageCount ?? 0;
  const budget = ENTITY_REPLY_BUDGET_CHARS;
  const limit = computeEntityTruncationLimit(note, connections, vaultId);
  if (limit === null) {
    return overflowAnswer(note, vaultId);
  }
  const fixed = {
    ...(vaultId ? { vaultId } : {}),
    id,
    title: title.slice(0, EXCERPT_CHARS),
    type,
    ...secrecy(note),
    ...aliases,
    ...labels,
    parentId,
    hasImage,
    imageCount,
    ...(hiddenImageCount > 0 ? { hiddenImageCount } : {}),
  };
  const truncatedMask = truncatedFieldMaskForLimit(note, limit);
  const revision = options?.includeRevision
    ? await makeEntityRevision(note, vaultId, truncatedMask)
    : undefined;
  const answer = JSON.stringify({
    ...fixed,
    // Never name this "content": ChatGPT then shows the whole answer as {}.
    text: content.slice(0, limit),
    ...(lore ? { gmOnlyLore: lore.slice(0, limit) } : {}),
    ...(Math.max(content.length, lore.length) > limit
      ? { truncated: true }
      : {}),
    ...links,
    ...(revision ? { revision } : {}),
  });
  // Guard against unexpected overflow after attaching revision.
  if (JSON.stringify(answer).length > (revision ? MAX_REPLY_CHARS : budget)) {
    return overflowAnswer(note, vaultId);
  }
  return answer;
}

async function listLabelsCommand(
  rawValue: string,
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  envelope?: RequestEnvelope,
  options?: AnswerCommandOptions,
): Promise<string | null> {
  if (!source.listLabels) {
    return options?.structuredErrors
      ? buildStructuredErrorReply("app_outdated", {
          diagnostics: options.diagnostics,
          reason: "source_capability_missing",
        })
      : null;
  }
  const args = parseListLabelsArgs(rawValue);
  if (!args) {
    return options?.structuredErrors
      ? buildStructuredErrorReply("invalid_arguments", {
          diagnostics: options.diagnostics,
          reason: "argument_validation_failed",
        })
      : null;
  }
  const isMultiVault = envelope?.contractVersion === 2;
  const targetVaultId = envelope?.vaultId ?? grant.vaultId;
  const resolvedCursor = await resolveLabelsCursor(args, {
    vaultId: targetVaultId,
    scoped: isMultiVault,
  });
  if (!resolvedCursor.ok) {
    return isMultiVault ? invalidCursorReply(targetVaultId) : null;
  }
  const summaries = await source.listLabels();
  if (!isGrantCurrent(grant, source, now(), envelope)) return null;
  return formatListLabelsPage(
    summaries,
    { limit: args.limit, offset: resolvedCursor.offset },
    MAX_REPLY_CHARS,
    isMultiVault
      ? { vaultId: targetVaultId, fp: resolvedCursor.fp!, includeVaultId: true }
      : undefined,
  );
}

async function listEntityImagesCommand(
  rawValue: string,
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  envelope?: RequestEnvelope,
  options?: AnswerCommandOptions,
): Promise<string | null> {
  if (!source.readEntityImages) {
    return options?.structuredErrors
      ? buildStructuredErrorReply("app_outdated", {
          diagnostics: options.diagnostics,
          reason: "source_capability_missing",
        })
      : null;
  }
  const args = parseListEntityImagesArgs(rawValue);
  if (!args) {
    return options?.structuredErrors
      ? buildStructuredErrorReply("invalid_arguments", {
          diagnostics: options.diagnostics,
          reason: "argument_validation_failed",
        })
      : null;
  }
  const isMultiVault = envelope?.contractVersion === 2;
  const targetVaultId = envelope?.vaultId ?? grant.vaultId;
  const resolvedCursor = await resolveEntityImagesCursor(args, {
    vaultId: targetVaultId,
    scoped: isMultiVault,
  });
  if (!resolvedCursor.ok) {
    return isMultiVault ? invalidCursorReply(targetVaultId) : null;
  }
  const entity = await source.readEntityImages(args.id);
  if (!isGrantCurrent(grant, source, now(), envelope)) return null;
  if (!entity || entity.id !== args.id) return null;
  return formatListEntityImagesPage(
    entity,
    { limit: args.limit, offset: resolvedCursor.offset },
    MAX_REPLY_CHARS,
    isMultiVault
      ? {
          vaultId: targetVaultId,
          fp: resolvedCursor.fp!,
          includeVaultId: true,
          scopedRevision: true,
        }
      : undefined,
  );
}

async function isSourceCurrent(
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  envelope: RequestEnvelope | undefined,
  isLive: () => boolean | Promise<boolean>,
): Promise<boolean> {
  if (!(await isLive())) return false;
  if (!isGrantCurrent(grant, source, now(), envelope)) return false;
  if (source.isAuthorized && !(await source.isAuthorized())) return false;
  return true;
}

async function runDiagnosticCommand(
  command: BridgeCommand,
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  envelope?: RequestEnvelope,
  isLive: () => boolean | Promise<boolean> = () => true,
  options?: AnswerCommandOptions,
): Promise<string | null> {
  const isCurrent = () => isSourceCurrent(grant, source, now, envelope, isLive);
  const ops: DiagnosticCommandOps = {
    grant,
    source,
    now,
    envelope,
    isCurrent,
    readNote: async (id: string, readOptions?: ReadNoteOptions) =>
      (await isCurrent())
        ? readShared(id, grant, source, now, envelope, readOptions)
        : null,
    structuredErrors: options?.structuredErrors,
    diagnostics: options?.diagnostics,
  };
  const result =
    command.name === "audit_vault"
      ? await executeAuditVault(command.value, ops)
      : command.name === "get_subgraph"
        ? await executeGetSubgraph(command.value, ops)
        : await executeAnalyzeGraph(command.value, ops);
  return (await isCurrent()) ? result : null;
}

async function dispatchStandardRead(
  command: BridgeCommand,
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  targetVaultId: string | undefined,
  options?: AnswerCommandOptions,
): Promise<string | null> {
  const { envelope } = command;
  if (command.name === "search_entities") {
    return search(command.value, grant, source, now, envelope, options);
  }
  if (command.name === "list_labels") {
    return listLabelsCommand(
      command.value,
      grant,
      source,
      now,
      envelope,
      options,
    );
  }
  if (command.name === "list_entity_images") {
    return listEntityImagesCommand(
      command.value,
      grant,
      source,
      now,
      envelope,
      options,
    );
  }
  if (command.name === "get_entity_field") {
    return executeGetEntityField(command.value, {
      readNote: (id) => readShared(id, grant, source, now, envelope),
      isCurrent: () => isGrantCurrent(grant, source, now(), envelope),
      cursorVaultId: envelope?.vaultId ?? grant.vaultId,
      responseVaultId: targetVaultId,
    });
  }
  if (command.name !== "get_entity") {
    return buildOutdatedReply(
      command.name,
      options?.structuredErrors ? options.diagnostics : undefined,
    );
  }
  const note = await readShared(command.value, grant, source, now, envelope);
  return note
    ? describe(note, source.connectionsOf(note.id), targetVaultId, options)
    : null;
}

/** Answers one request from the shared vault, or null to refuse it. */
export async function answerCommand(
  command: BridgeCommand,
  grant: ShareGrant,
  source: NoteSource,
  now: () => number,
  isLive: () => boolean | Promise<boolean> = () => true,
  options?: AnswerCommandOptions,
): Promise<string | null> {
  const { envelope } = command;
  const isCurrent = () => isSourceCurrent(grant, source, now, envelope, isLive);
  if (!(await isCurrent())) return null;
  if (
    command.name === "audit_vault" ||
    command.name === "analyze_graph" ||
    command.name === "get_subgraph"
  ) {
    return runDiagnosticCommand(
      command,
      grant,
      source,
      now,
      envelope,
      isLive,
      options,
    );
  }
  if (command.name === "list_entity_maps") {
    const reply = await listEntityMapsCommand(command.value, {
      source,
      envelope,
      isCurrent: () => isGrantCurrent(grant, source, now(), envelope),
    });
    return (await isCurrent()) ? reply : null;
  }
  const targetVaultId =
    envelope?.contractVersion === 2
      ? (envelope?.vaultId ?? grant.vaultId)
      : undefined;
  const result = await dispatchStandardRead(
    command,
    grant,
    source,
    now,
    targetVaultId,
    options,
  );
  return (await isCurrent()) ? result : null;
}
