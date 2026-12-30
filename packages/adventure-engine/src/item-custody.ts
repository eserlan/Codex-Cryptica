import { createBoundaryMatcher } from "./adventure-json/term-matcher";
import { MAX_ITEM_CUSTODY_RECORDS } from "./session-schema";
import type {
  AdventureSession,
  CausalCommitment,
  ItemCustodyRecord,
  ItemCustodyUpdateProposal,
  ItemCustodyVisibility,
  ProvisionalFact,
} from "./types";

export interface EstablishedItemCustody {
  item: string;
  itemKey: string;
  custodian: string;
  custodianKey: string;
  factId?: string;
  visibility?: ItemCustodyVisibility;
  source:
    | "known-fact"
    | "provisional-item"
    | "causal-commitment"
    | "structured";
}

export interface ExtractCustodyOptions {
  visibility?: ItemCustodyVisibility | "all";
}

const ARTICLE_RE = /^(?:the|an?|separate)\s+/i;
const TRAILING_PUNCT_RE = /[.,;:!?'"”’)\]]+$/;
const LEADING_PUNCT_RE = /^['"“‘([]+/;

const INTENTION_RE =
  /\b(?:plans?\s+to|intends?\s+to|will\s+(?:give|hand|pass|bring|deliver|take|keep|hold|carry|return)|going\s+to|wants?\s+to|hopes?\s+to|meant\s+to|supposed\s+to|agreed\s+to\s+(?:hand|give|deliver|pass|return)|would\s+(?:give|hand|hold|keep))\b/i;

const DISPUTED_OR_UNVERIFIED_RE =
  /\b(?:claims?|claiming|insists?|insisting|alleges?|alleging|swears?|believes?|thinks?|supposes?|rumoured|rumored|falsely|mistakenly|erroneously|wrongly|according\s+to|unverified|disputed|pretends?|pretending)\b/i;

const PAST_OR_HYPOTHETICAL_RE =
  /\b(?:used\s+to\s+(?:hold|carry|keep|have)|once\s+(?:held|carried|kept|had)|had\s+(?:held|carried|kept)|previously\s+(?:held|carried|kept)|before\s+(?:handing|giving|passing)|if\s+\S+\s+(?:held|had|carried|kept))\b/i;

const UNKNOWN_OR_NEGATED_RE =
  /\b(?:unknown|missing|lost|unaccounted\s+for|nobody\s+(?:knows|holds|has|carries)|no\s+one\s+(?:knows|holds|has|carries)|neither\s+(?:holds|has|carries)|not\s+(?:hold|carry|have|possess)|does\s+not\s+(?:hold|carry|have)|doesn't\s+(?:hold|carry|have)|no\s+longer\s+(?:holds?|carries?|has|keeps?))\b/i;

const SUMMARY_HELD_BY_RE =
  /(?:held|carried|kept|retained)\s+by\s+([^.;,]+)|in\s+([^.;,]+?)(?:'s|’s)\s+(?:possession|keeping|custody|hands)/i;

const CUSTODY_CLAUSE_PATTERNS: ReadonlyArray<{
  re: RegExp;
  itemGroup: 1 | 2;
  custodianGroup: 1 | 2;
}> = [
  {
    re: /^(.+?)\s+(?:is|are|remains?|remained|stays?)\s+(?:still\s+)?(?:held|carried|kept|retained)\s+by\s+([A-Za-z0-9'’\-\s]{2,60})$/i,
    itemGroup: 1,
    custodianGroup: 2,
  },
  {
    re: /^(.+?)\s+(?:is|are|remains?|remained|stays?)\s+(?:still\s+)?with\s+([A-Za-z0-9'’\-\s]{2,60})$/i,
    itemGroup: 1,
    custodianGroup: 2,
  },
  {
    re: /^(.+?)\s+(?:is|are|remains?)\s+in\s+([A-Za-z0-9'’\-\s]{2,60}?)(?:'s|’s)\s+(?:possession|keeping|custody|hands|pack|pocket|satchel)$/i,
    itemGroup: 1,
    custodianGroup: 2,
  },
  {
    re: /^([A-Za-z0-9'’\-\s]{2,60}?)\s+(?:still\s+)?(?:holds?|carries?|carrying|keeps?|possesses?|retains?|bears?|has)\s+(?:the\s+|an?\s+)?(.+)$/i,
    custodianGroup: 1,
    itemGroup: 2,
  },
];

const HERO_TOKENS = new Set([
  "i",
  "me",
  "my",
  "myself",
  "you",
  "your",
  "hero",
  "the hero",
  "player",
  "the player",
  "player character",
  "the player character",
  "pc",
]);

const UNKNOWN_CUSTODIANS = new Set(["unknown", "nobody", "no one", "someone"]);

function cleanPhrase(value: string): string {
  return value
    .trim()
    .replace(LEADING_PUNCT_RE, "")
    .replace(TRAILING_PUNCT_RE, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeItemKey(raw: string): string {
  let normalized = cleanPhrase(raw).toLowerCase();
  while (ARTICLE_RE.test(normalized)) {
    normalized = normalized.replace(ARTICLE_RE, "").trim();
  }
  return normalized;
}

function stripLeadingThe(value: string): string {
  return value.replace(/^the\s+/i, "").trim();
}

function isHeroCustodian(
  lower: string,
  withoutThe: string,
  heroName: string | undefined,
): boolean {
  if (HERO_TOKENS.has(lower) || HERO_TOKENS.has(withoutThe)) return true;
  if (!heroName) return false;
  const heroLower = heroName.toLowerCase();
  return lower === heroLower || withoutThe === heroLower;
}

function findMatchingPerson(
  lower: string,
  withoutThe: string,
  people: AdventureSession["people"],
): { custodian: string; custodianKey: string } | null {
  for (const person of people ?? []) {
    const candidates = [person.name, ...(person.aliases ?? [])]
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean);
    const matched = candidates.some(
      (c) =>
        c === lower || c === withoutThe || stripLeadingThe(c) === withoutThe,
    );
    if (matched) {
      return { custodian: person.name, custodianKey: `person:${person.id}` };
    }
  }
  return null;
}

function resolveCustodianIdentity(
  rawCustodian: string,
  session: AdventureSession,
): { custodian: string; custodianKey: string } | null {
  const cleaned = cleanPhrase(rawCustodian);
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();
  const withoutThe = stripLeadingThe(lower);

  const heroName = session.playerCharacter?.name?.trim();
  if (isHeroCustodian(lower, withoutThe, heroName)) {
    const label = heroName || "Hero";
    return { custodian: label, custodianKey: `hero:${label.toLowerCase()}` };
  }

  const person = findMatchingPerson(lower, withoutThe, session.people);
  if (person) return person;

  if (UNKNOWN_CUSTODIANS.has(lower)) return null;
  return { custodian: cleaned, custodianKey: `name:${withoutThe}` };
}

function splitClauses(text: string): string[] {
  return text
    .split(/(?:[.;!?]+|\n+)/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function isNonCustodyStatement(text: string): boolean {
  return (
    INTENTION_RE.test(text) ||
    DISPUTED_OR_UNVERIFIED_RE.test(text) ||
    PAST_OR_HYPOTHETICAL_RE.test(text) ||
    UNKNOWN_OR_NEGATED_RE.test(text)
  );
}

function parseCustodyClause(
  clause: string,
): { item: string; custodianRaw: string } | null {
  if (isNonCustodyStatement(clause)) return null;
  for (const pattern of CUSTODY_CLAUSE_PATTERNS) {
    const match = pattern.re.exec(clause);
    const item = match?.[pattern.itemGroup];
    const custodian = match?.[pattern.custodianGroup];
    if (item && custodian) {
      return { item: cleanPhrase(item), custodianRaw: cleanPhrase(custodian) };
    }
  }
  return null;
}

function clearUnknownCustody(
  clause: string,
  byItemKey: Map<string, EstablishedItemCustody>,
): void {
  const lower = clause.toLowerCase();
  for (const [key, entry] of byItemKey.entries()) {
    if (!lower.includes(entry.itemKey)) continue;
    if (createBoundaryMatcher([entry.itemKey])(clause)) {
      byItemKey.delete(key);
    }
  }
}

function recordCustodyFromText(
  text: string,
  session: AdventureSession,
  source: EstablishedItemCustody["source"],
  factId: string | undefined,
  byItemKey: Map<string, EstablishedItemCustody>,
  visibility: ItemCustodyVisibility,
): void {
  for (const clause of splitClauses(text)) {
    if (UNKNOWN_OR_NEGATED_RE.test(clause)) {
      clearUnknownCustody(clause, byItemKey);
      continue;
    }
    const parsed = parseCustodyClause(clause);
    if (!parsed) continue;

    const itemKey = normalizeItemKey(parsed.item);
    if (itemKey.length < 3 || itemKey.length > 90) continue;

    const custodian = resolveCustodianIdentity(parsed.custodianRaw, session);
    if (!custodian) {
      byItemKey.delete(itemKey);
      continue;
    }

    byItemKey.set(itemKey, {
      item: cleanPhrase(parsed.item).replace(/^(?:the|an?)\s+/i, ""),
      itemKey,
      custodian: custodian.custodian,
      custodianKey: custodian.custodianKey,
      ...(factId ? { factId } : {}),
      visibility,
      source,
    });
  }
}

function isActiveVisibleProvisionalItem(fact: ProvisionalFact): boolean {
  return (
    fact.kind === "item" &&
    !fact.supersededById &&
    fact.visibility === "player-visible"
  );
}

function resolveSummaryCustodian(
  summary: string,
  session: AdventureSession,
): { custodian: string; custodianKey: string } | null {
  const heldMatch = SUMMARY_HELD_BY_RE.exec(summary);
  const rawCustodian = heldMatch?.[1] ?? heldMatch?.[2];
  return rawCustodian ? resolveCustodianIdentity(rawCustodian, session) : null;
}

function recordProvisionalItemCustody(
  fact: ProvisionalFact,
  session: AdventureSession,
  byItemKey: Map<string, EstablishedItemCustody>,
): void {
  if (!isActiveVisibleProvisionalItem(fact)) return;
  const summary = fact.summary.trim();
  const itemKey = normalizeItemKey(fact.name);
  if (!summary || !itemKey || isNonCustodyStatement(summary)) return;

  const custodian = resolveSummaryCustodian(summary, session);
  if (custodian) {
    byItemKey.set(itemKey, {
      item: cleanPhrase(fact.name),
      itemKey,
      custodian: custodian.custodian,
      custodianKey: custodian.custodianKey,
      factId: fact.id,
      visibility: "player-visible",
      source: "provisional-item",
    });
    return;
  }
  recordCustodyFromText(
    summary,
    session,
    "provisional-item",
    fact.id,
    byItemKey,
    "player-visible",
  );
}

function recordCommitmentCustody(
  commitment: CausalCommitment,
  session: AdventureSession,
  byItemKey: Map<string, EstablishedItemCustody>,
): void {
  if (
    commitment.status !== "committed" ||
    commitment.commitmentClass !== "supporting-explanation"
  ) {
    return;
  }
  recordCustodyFromText(
    commitment.summary,
    session,
    "causal-commitment",
    undefined,
    byItemKey,
    "gm-only",
  );
}

function overlayStructuredCustody(
  records: readonly ItemCustodyRecord[] | undefined,
  visibility: ItemCustodyVisibility,
  byItemKey: Map<string, EstablishedItemCustody>,
): void {
  for (const record of records ?? []) {
    if (record.visibility !== visibility) continue;
    if (record.status === "cleared") {
      byItemKey.delete(record.itemKey);
      continue;
    }
    if (!record.custodian || !record.custodianKey) continue;
    byItemKey.set(record.itemKey, {
      item: record.item,
      itemKey: record.itemKey,
      custodian: record.custodian,
      custodianKey: record.custodianKey,
      visibility,
      source: "structured",
    });
  }
}

function extractChannelCustody(
  session: AdventureSession,
  visibility: ItemCustodyVisibility,
): EstablishedItemCustody[] {
  const byItemKey = new Map<string, EstablishedItemCustody>();
  if (visibility === "player-visible") {
    for (const fact of session.visibleState?.knownFacts ?? []) {
      recordCustodyFromText(
        fact.text,
        session,
        "known-fact",
        fact.id,
        byItemKey,
        "player-visible",
      );
    }
    for (const fact of session.provisionalFacts ?? []) {
      recordProvisionalItemCustody(fact, session, byItemKey);
    }
  } else {
    for (const commitment of session.causalCommitments ?? []) {
      recordCommitmentCustody(commitment, session, byItemKey);
    }
  }
  overlayStructuredCustody(session.itemCustody, visibility, byItemKey);
  return [...byItemKey.values()];
}

/**
 * Derive authoritative item custody from structured `session.itemCustody` records
 * overlaid onto legacy committed session state (`knownFacts`, active
 * `provisionalFacts` of kind `item`, and `supporting-explanation` commitments).
 * Channels (`player-visible` vs `gm-only`) remain strictly isolated.
 */
export function extractEstablishedItemCustody(
  session: AdventureSession,
  options?: ExtractCustodyOptions,
): EstablishedItemCustody[] {
  const visibility = options?.visibility ?? "all";
  if (visibility === "player-visible") {
    return extractChannelCustody(session, "player-visible");
  }
  if (visibility === "gm-only") {
    return extractChannelCustody(session, "gm-only");
  }
  return [
    ...extractChannelCustody(session, "player-visible"),
    ...extractChannelCustody(session, "gm-only"),
  ];
}

function custodyChannelKey(
  visibility: ItemCustodyVisibility,
  itemKey: string,
): string {
  return `${visibility}:${itemKey}`;
}

function trimBounded(value: string, max = 120): string {
  return value.length <= max ? value : value.slice(0, max).trim();
}

function evictExcessCustodyRecords(
  records: ItemCustodyRecord[],
): ItemCustodyRecord[] {
  while (records.length > MAX_ITEM_CUSTODY_RECORDS) {
    const clearedIdx = records.findIndex(
      (record) => record.status === "cleared",
    );
    records.splice(clearedIdx >= 0 ? clearedIdx : 0, 1);
  }
  return records;
}

function setCustodyRecord(
  byKey: Map<string, ItemCustodyRecord>,
  key: string,
  record: ItemCustodyRecord,
): void {
  byKey.delete(key);
  byKey.set(key, record);
}

function applySingleCustodyUpdate(
  session: AdventureSession,
  byKey: Map<string, ItemCustodyRecord>,
  update: ItemCustodyUpdateProposal,
  turnId: string,
  dropped: string[],
): void {
  const cleanedItem = cleanPhrase(update.item);
  const itemKey = trimBounded(normalizeItemKey(cleanedItem));
  const item = trimBounded(
    cleanedItem.replace(/^(?:the|an?)\s+/i, "").trim() || cleanedItem,
  );
  if (!itemKey || !item) {
    dropped.push("custodyUpdates: invalid item name");
    return;
  }
  const key = custodyChannelKey(update.visibility, itemKey);
  const turnMeta = turnId ? { updatedOnTurnId: turnId } : {};
  if (update.action === "clear") {
    setCustodyRecord(byKey, key, {
      item,
      itemKey,
      status: "cleared",
      visibility: update.visibility,
      ...turnMeta,
    });
    return;
  }
  const rawCustodian = update.custodian ? cleanPhrase(update.custodian) : "";
  if (!rawCustodian) {
    dropped.push(`custodyUpdates: missing custodian for ${item}`);
    return;
  }
  const resolved = resolveCustodianIdentity(rawCustodian, session);
  if (!resolved) {
    setCustodyRecord(byKey, key, {
      item,
      itemKey,
      status: "cleared",
      visibility: update.visibility,
      ...turnMeta,
    });
    return;
  }
  setCustodyRecord(byKey, key, {
    item,
    itemKey,
    status: "held",
    custodian: trimBounded(resolved.custodian),
    custodianKey: trimBounded(resolved.custodianKey, 200),
    visibility: update.visibility,
    ...turnMeta,
  });
}

/**
 * Apply structured `custodyUpdates` onto `session.itemCustody`, isolating
 * `player-visible` and `gm-only` channels and soft-dropping incomplete entries.
 */
export function applyCustodyUpdates(
  session: AdventureSession,
  updates: readonly ItemCustodyUpdateProposal[],
  turnId: string,
  dropped: string[],
): ItemCustodyRecord[] {
  const byKey = new Map<string, ItemCustodyRecord>();
  for (const existing of session.itemCustody ?? []) {
    byKey.set(custodyChannelKey(existing.visibility, existing.itemKey), {
      ...existing,
    });
  }
  const boundedTurnId = trimBounded(turnId, 160);
  for (const update of updates) {
    applySingleCustodyUpdate(session, byKey, update, boundedTurnId, dropped);
  }
  return evictExcessCustodyRecords([...byKey.values()]);
}
