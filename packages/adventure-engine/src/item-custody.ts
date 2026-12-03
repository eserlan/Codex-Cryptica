import type {
  AdventureSession,
  AdventureTurnProposal,
  CausalCommitment,
  ProvisionalFact,
} from "./types";

export interface EstablishedItemCustody {
  item: string;
  itemKey: string;
  custodian: string;
  custodianKey: string;
  factId?: string;
  source: "known-fact" | "provisional-item" | "causal-commitment";
}

export interface ItemCustodyContradiction {
  item: string;
  expectedCustodian: string;
  claimedCustodian: string;
  excerpt: string;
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

const TRANSFER_VERB_RE =
  /\b(?:hands?\s+(?:over\s+)?|handed\s+(?:over\s+)?|gives?\s+|gave\s+|passes?\s+|passed\s+|delivers?\s+|delivered\s+|surrenders?\s+|surrendered\s+|transfers?\s+|transferred\s+|returns?\s+|returned\s+|places?\s+.+?\s+in\s+|placed\s+.+?\s+in\s+|tucks?\s+|slips?\s+|takes?\s+.+?\s+from\s+|took\s+.+?\s+from\s+|receives?\s+.+?\s+from\s+|received\s+.+?\s+from\s+|retrieves?\s+.+?\s+from\s+|retrieved\s+.+?\s+from\s+)\b/i;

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
const PRONOUN_CUSTODIANS = new Set(["her", "him", "them", "me", "my"]);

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

interface ParsedCustodyClause {
  item: string;
  custodianRaw: string;
}

function parseCustodyClause(clause: string): ParsedCustodyClause | null {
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
    if (lower.includes(entry.itemKey)) byItemKey.delete(key);
  }
}

function recordCustodyFromText(
  text: string,
  session: AdventureSession,
  source: EstablishedItemCustody["source"],
  factId: string | undefined,
  byItemKey: Map<string, EstablishedItemCustody>,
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
      source,
    });
  }
}

function recordProvisionalItemCustody(
  fact: ProvisionalFact,
  session: AdventureSession,
  byItemKey: Map<string, EstablishedItemCustody>,
): void {
  if (
    fact.kind !== "item" ||
    fact.supersededById ||
    fact.visibility !== "player-visible"
  ) {
    return;
  }
  const summary = fact.summary.trim();
  const itemKey = normalizeItemKey(fact.name);
  if (!summary || !itemKey || isNonCustodyStatement(summary)) return;

  const heldMatch = SUMMARY_HELD_BY_RE.exec(summary);
  const rawCustodian = heldMatch?.[1] ?? heldMatch?.[2];
  const custodian = rawCustodian
    ? resolveCustodianIdentity(rawCustodian, session)
    : null;
  if (custodian) {
    byItemKey.set(itemKey, {
      item: cleanPhrase(fact.name),
      itemKey,
      custodian: custodian.custodian,
      custodianKey: custodian.custodianKey,
      factId: fact.id,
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
  );
}

/**
 * Derive authoritative item custody from existing committed session state
 * (`knownFacts`, active `provisionalFacts` of kind `item`, and `supporting-explanation`
 * causal commitments). Never introduces a separate item store.
 */
export function extractEstablishedItemCustody(
  session: AdventureSession,
): EstablishedItemCustody[] {
  const byItemKey = new Map<string, EstablishedItemCustody>();

  for (const fact of session.visibleState?.knownFacts ?? []) {
    recordCustodyFromText(fact.text, session, "known-fact", fact.id, byItemKey);
  }
  for (const fact of session.provisionalFacts ?? []) {
    recordProvisionalItemCustody(fact, session, byItemKey);
  }
  for (const commitment of session.causalCommitments ?? []) {
    recordCommitmentCustody(commitment, session, byItemKey);
  }

  return [...byItemKey.values()];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function clauseMentionsItem(
  clauseLower: string,
  entry: EstablishedItemCustody,
): boolean {
  return new RegExp(`\\b${escapeRegex(entry.itemKey)}\\b`, "i").test(
    clauseLower,
  );
}

function resolveClauseCustodian(
  rawCustodian: string,
  session: AdventureSession,
  lastNamedNonHero: { custodian: string; custodianKey: string } | undefined,
): { custodian: string; custodianKey: string } | null {
  const cleaned = cleanPhrase(rawCustodian).toLowerCase();
  if (PRONOUN_CUSTODIANS.has(cleaned) && lastNamedNonHero) {
    return lastNamedNonHero;
  }
  return resolveCustodianIdentity(rawCustodian, session);
}

function findLastNamedNonHero(
  text: string,
  session: AdventureSession,
): { custodian: string; custodianKey: string } | undefined {
  let bestIndex = -1;
  let best: { custodian: string; custodianKey: string } | undefined;
  const lower = text.toLowerCase();

  for (const person of session.people ?? []) {
    for (const alias of [person.name, ...(person.aliases ?? [])]) {
      const token = alias.trim().toLowerCase();
      const idx = token ? lower.lastIndexOf(token) : -1;
      if (idx > bestIndex) {
        bestIndex = idx;
        best = { custodian: person.name, custodianKey: `person:${person.id}` };
      }
    }
  }
  return best;
}

function extractCompoundCustodySpan(
  clause: string,
): { rawCustodian: string; itemSpan: string } | null {
  const remainsMatch =
    /(?:remains?|remained|stay(?:s)?|are|is)\s+(?:still\s+)?with\s+(her|him|them|me|you|[A-Z][A-Za-z0-9'’-]+(?:\s+[A-Z][A-Za-z0-9'’-]+){0,2})(?:\b|$)/i.exec(
      clause,
    ) ??
    /(?:held|carried|kept)\s+by\s+(her|him|them|me|you|[A-Z][A-Za-z0-9'’-]+(?:\s+[A-Z][A-Za-z0-9'’-]+){0,2})(?:\b|$)/i.exec(
      clause,
    );
  if (remainsMatch?.[1]) {
    return { rawCustodian: remainsMatch[1], itemSpan: clause };
  }
  const activeMatch =
    /^([A-Za-z0-9'’\-\s]{2,40}?)\s+(?:still\s+)?(?:holds?|carries?|keeps?|has)\s+(.+)$/i.exec(
      clause,
    );
  if (activeMatch?.[1] && activeMatch[2]) {
    return { rawCustodian: activeMatch[1], itemSpan: activeMatch[2] };
  }
  return null;
}

function checkCompoundCustodyClause(
  clause: string,
  established: readonly EstablishedItemCustody[],
  session: AdventureSession,
  lastNamedNonHero: { custodian: string; custodianKey: string } | undefined,
): ItemCustodyContradiction | null {
  if (isNonCustodyStatement(clause)) return null;
  const span = extractCompoundCustodySpan(clause);
  if (!span) return null;

  const claimed = resolveClauseCustodian(
    span.rawCustodian,
    session,
    lastNamedNonHero,
  );
  if (!claimed) return null;

  const spanLower = span.itemSpan.toLowerCase();
  const mismatch = established.find(
    (entry) =>
      clauseMentionsItem(spanLower, entry) &&
      claimed.custodianKey !== entry.custodianKey,
  );
  if (!mismatch) return null;

  return {
    item: mismatch.item,
    expectedCustodian: mismatch.custodian,
    claimedCustodian: claimed.custodian,
    excerpt: clause.slice(0, 160),
  };
}

function checkClauseForContradiction(
  clause: string,
  established: readonly EstablishedItemCustody[],
  session: AdventureSession,
  lastNamedNonHero: { custodian: string; custodianKey: string } | undefined,
): ItemCustodyContradiction | null {
  const parsed = parseCustodyClause(clause);
  if (parsed) {
    const parsedKey = normalizeItemKey(parsed.item);
    const match = established.find((e) => e.itemKey === parsedKey);
    if (match) {
      const claimed = resolveClauseCustodian(
        parsed.custodianRaw,
        session,
        lastNamedNonHero,
      );
      if (claimed && claimed.custodianKey !== match.custodianKey) {
        return {
          item: match.item,
          expectedCustodian: match.custodian,
          claimedCustodian: claimed.custodian,
          excerpt: clause.slice(0, 160),
        };
      }
    }
  }
  return checkCompoundCustodyClause(
    clause,
    established,
    session,
    lastNamedNonHero,
  );
}

/**
 * Detects when a completed turn's narration or visible state patch contradicts
 * established item custody without an explicit transfer, intention, or disputed-claim framing.
 */
export function detectItemCustodyContradiction(
  session: AdventureSession,
  proposal: AdventureTurnProposal,
  playerAction = "",
): ItemCustodyContradiction | null {
  const established = extractEstablishedItemCustody(session);
  if (established.length === 0) return null;

  const textsToCheck =
    proposal.kind === "complete"
      ? [
          proposal.narration,
          ...proposal.visiblePatch.knownFacts.add.map((f) => f.text),
          ...proposal.visiblePatch.knownFacts.update.map((f) => f.text),
          ...proposal.provisionalFacts
            .filter((fact) => fact.kind === "item")
            .flatMap((fact) => [
              fact.summary,
              `${fact.name} is ${fact.summary}`,
            ]),
          ...(proposal.causalCommitments ?? [])
            .filter(
              (commitment) =>
                commitment.commitmentClass === "supporting-explanation",
            )
            .map((commitment) => commitment.summary),
        ]
      : [proposal.setupNarration ?? "", proposal.uncertainty, proposal.stakes];
  const transferSources = [playerAction, ...textsToCheck];

  for (const text of textsToCheck) {
    let lastNamedNonHero:
      | { custodian: string; custodianKey: string }
      | undefined;
    for (const clause of splitClauses(text)) {
      lastNamedNonHero =
        findLastNamedNonHero(clause, session) ?? lastNamedNonHero;
      const hit = checkClauseForContradiction(
        clause,
        established,
        session,
        lastNamedNonHero,
      );
      if (
        hit &&
        !hasMatchingExplicitTransfer(
          transferSources,
          hit.item,
          hit.claimedCustodian,
          session,
        )
      )
        return hit;
    }
  }

  return null;
}

function hasMatchingExplicitTransfer(
  sources: readonly string[],
  item: string,
  custodian: string,
  session: AdventureSession,
): boolean {
  const itemKey = normalizeItemKey(item);
  const custodianEntry = resolveCustodianIdentity(custodian, session);
  if (!custodianEntry) return false;
  const aliases = custodianEntry.custodianKey.startsWith("person:")
    ? (session.people ?? [])
        .filter(
          (person) => `person:${person.id}` === custodianEntry.custodianKey,
        )
        .flatMap((person) => [person.name, ...(person.aliases ?? [])])
    : custodianEntry.custodianKey.startsWith("hero:")
      ? [session.playerCharacter?.name ?? "", "you", "your", "the hero"]
      : [custodianEntry.custodian];
  const custodianPattern = aliases
    .filter(Boolean)
    .map((alias) => new RegExp(`\\b${escapeRegex(alias.trim())}\\b`, "i"));
  const recipientPattern = aliases
    .filter(Boolean)
    .map(
      (alias) =>
        new RegExp(
          `\\b(?:to|into|in)\\s+(?:the\\s+)?${escapeRegex(alias.trim())}\\b|\\b${escapeRegex(alias.trim())}\\s+(?:receives?|takes?|retrieves?)\\b`,
          "i",
        ),
    );

  return sources.some((source) =>
    source
      .split(
        /(?:[.:;!?]+|\n+|,\s*|\s+\b(?:while|but|though|whereas|as)\b\s+|\s+\band\b(?=\s+(?:she|he|they|it|you|(?:the\s+)?[A-Z][A-Za-z'’.-]*(?:\s+[A-Z][A-Za-z'’.-]*){0,2})\s+(?:(?:now\s+)?(?:holds?|carries?|keeps?|has|tucks?|slips?|receives?|takes?|retrieves?|remains?|stays?)\b))\s+)/i,
      )
      .map((clause) => clause.trim())
      .filter(Boolean)
      .some(
        (clause) =>
          TRANSFER_VERB_RE.test(clause) &&
          !INTENTION_RE.test(clause) &&
          !DISPUTED_OR_UNVERIFIED_RE.test(clause) &&
          clauseMentionsItem(clause.toLowerCase(), {
            item,
            itemKey,
            custodian: custodianEntry.custodian,
            custodianKey: custodianEntry.custodianKey,
            source: "known-fact",
          }) &&
          custodianPattern.some((pattern) => pattern.test(clause)) &&
          recipientPattern.some((pattern) => pattern.test(clause)),
      ),
  );
}
