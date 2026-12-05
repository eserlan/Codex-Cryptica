import type {
  AdventureSession,
  ProvisionalFact,
} from "@codex/adventure-engine";
import type { Entity, EntityType } from "schema";
import { ENTITY_TYPE_BY_FACT_KIND } from "./adventure-provisional-fact-creator.js";

export type PromotionCategory = "person" | "place" | "fact" | "chronicle";
export type ConflictResolution = "merge" | "separate";

export type VaultPromotionEntity = Pick<
  Entity,
  "id" | "title" | "type" | "content" | "aliases"
>;

export interface VaultEntityConflict {
  entityId: string;
  title: string;
  type: EntityType;
  matchedOn: string;
}

export interface VaultPromotionCandidate {
  key: string;
  sessionId: string;
  adventureTitle: string;
  category: PromotionCategory;
  entityType: EntityType;
  title: string;
  aliases: string[];
  summary: string;
  content: string;
  personId?: string;
  placeName?: string;
  factKind?: ProvisionalFact["kind"];
  conflict?: VaultEntityConflict;
}

export interface VaultPromotionDecision {
  selected: boolean;
  resolution?: ConflictResolution;
}

export interface VaultPromotionDeps {
  isCurrent(): boolean;
  getEntities(): VaultPromotionEntity[];
  createEntity(
    type: EntityType,
    title: string,
    data: { content: string; aliases?: string[] },
  ): Promise<string>;
  updateEntity(
    id: string,
    data: { content?: string; aliases?: string[] },
  ): Promise<boolean>;
  linkPlaceRecord(name: string, recordId: string): Promise<unknown>;
  linkPersonRecord(personId: string, recordId: string): Promise<unknown>;
}

export interface VaultPromotionFailure {
  key: string;
  title: string;
  reason: string;
}

export interface VaultPromotionResult {
  created: number;
  merged: number;
  skipped: number;
  failed: VaultPromotionFailure[];
  interrupted: boolean;
}

function normalizePromotionName(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export function promotionMarker(
  sessionId: string,
  candidateKey: string,
): string {
  return `<!-- adventure-promotion:${sessionId}:${candidateKey} -->`;
}

function collectUniqueAliases(
  seen: Set<string>,
  rawAliases: string[],
): string[] {
  const result: string[] = [];
  for (const alias of rawAliases) {
    const cleaned = alias.trim().replace(/\s+/g, " ");
    const norm = normalizePromotionName(cleaned);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    result.push(cleaned);
  }
  return result;
}

function uniqueAliases(title: string, rawAliases: string[]): string[] {
  return collectUniqueAliases(
    new Set<string>([normalizePromotionName(title)]),
    rawAliases,
  );
}

function mergeAliases(
  existingTitle: string,
  existingAliases: string[] | undefined,
  incomingAliases: string[],
): string[] | undefined {
  const base = existingAliases ?? [];
  const seen = new Set<string>([
    normalizePromotionName(existingTitle),
    ...base.map(normalizePromotionName),
  ]);
  const added = collectUniqueAliases(seen, incomingAliases);
  return added.length > 0 ? [...base, ...added] : undefined;
}

/**
 * Appends an attributed adventure promotion block to existing entity Markdown
 * content. Guarded by an HTML comment marker so repeated promotions are
 * idempotent and never overwrite existing user prose.
 */
export function appendAdventurePromotionContent(
  existingContent: string | undefined,
  candidate: Pick<
    VaultPromotionCandidate,
    "sessionId" | "key" | "adventureTitle" | "summary"
  >,
): string {
  const base = existingContent ?? "";
  const marker = promotionMarker(candidate.sessionId, candidate.key);
  if (base.includes(marker)) return base;

  const heading = `## Adventure Notes — ${candidate.adventureTitle}`;
  const block = `${marker}\n${candidate.summary.trim()}`;
  const trimmed = base.trimEnd();

  if (trimmed.includes(heading)) {
    return `${trimmed}\n\n${block}\n`;
  }
  return `${trimmed ? `${trimmed}\n\n` : ""}${heading}\n\n${block}\n`;
}

/**
 * Finds the first existing Vault entity matching a candidate's title or
 * aliases (case-insensitive, whitespace-normalised).
 */
function findVaultEntityConflicts(
  candidates: VaultPromotionCandidate[],
  existingEntities: VaultPromotionEntity[],
): VaultPromotionCandidate[] {
  const index = new Map<string, VaultEntityConflict>();
  for (const entity of existingEntities) {
    const titleNorm = normalizePromotionName(entity.title);
    if (titleNorm && !index.has(titleNorm)) {
      index.set(titleNorm, {
        entityId: entity.id,
        title: entity.title,
        type: entity.type,
        matchedOn: entity.title,
      });
    }
    for (const alias of entity.aliases ?? []) {
      const aliasNorm = normalizePromotionName(alias);
      if (aliasNorm && !index.has(aliasNorm)) {
        index.set(aliasNorm, {
          entityId: entity.id,
          title: entity.title,
          type: entity.type,
          matchedOn: alias,
        });
      }
    }
  }

  return candidates.map((candidate) => {
    const keysToCheck = [candidate.title, ...candidate.aliases];
    for (const key of keysToCheck) {
      const match = index.get(normalizePromotionName(key));
      if (match) {
        return { ...candidate, conflict: match };
      }
    }
    return candidate;
  });
}

function buildPersonCandidates(
  session: AdventureSession,
  visibleFacts: ProvisionalFact[],
  consumedFactIds: Set<string>,
): VaultPromotionCandidate[] {
  const candidates: VaultPromotionCandidate[] = [];
  for (const person of session.people ?? []) {
    if (person.sourceRecordId) continue;
    const title = person.name.trim();
    if (!title) continue;
    const personNames = new Set([
      normalizePromotionName(title),
      ...person.aliases.map(normalizePromotionName),
    ]);
    const linkedIdSet = new Set(person.linkedFactIds);
    const matchingFacts = visibleFacts.filter(
      (fact) =>
        fact.kind === "person" &&
        (linkedIdSet.has(fact.id) ||
          personNames.has(normalizePromotionName(fact.name))),
    );
    for (const fact of matchingFacts) consumedFactIds.add(fact.id);

    const summaries = matchingFacts
      .map((fact) => fact.summary.trim())
      .filter(Boolean);
    const summary =
      summaries.length > 0
        ? summaries.join("\n\n")
        : `Met during the adventure “${session.title}”.`;
    const aliases = uniqueAliases(title, person.aliases);
    candidates.push({
      key: `person:${person.id}`,
      sessionId: session.id,
      adventureTitle: session.title,
      category: "person",
      entityType: "character",
      title,
      aliases,
      summary,
      content: `${summary}\n\n*Introduced during the adventure “${session.title}”.*`,
      personId: person.id,
    });
  }
  return candidates;
}

function buildPlaceSummary(
  relation: string | undefined,
  matchingFacts: ProvisionalFact[],
  adventureTitle: string,
): string {
  const parts: string[] = [];
  if (relation?.trim()) parts.push(relation.trim());
  for (const fact of matchingFacts) {
    const text = fact.summary.trim();
    if (text && !parts.includes(text)) parts.push(text);
  }
  return parts.length > 0
    ? parts.join("\n\n")
    : `Visited during the adventure “${adventureTitle}”.`;
}

function buildPlaceCandidates(
  session: AdventureSession,
  visibleFacts: ProvisionalFact[],
  consumedFactIds: Set<string>,
): VaultPromotionCandidate[] {
  const candidates: VaultPromotionCandidate[] = [];
  for (const place of session.places ?? []) {
    if (place.sourceRecordId) continue;
    const title = place.name.trim();
    if (!title) continue;
    const placeAliases = place.aliases ?? [];
    const placeNames = new Set([
      normalizePromotionName(title),
      ...placeAliases.map(normalizePromotionName),
    ]);
    const matchingFacts = visibleFacts.filter(
      (fact) =>
        fact.kind === "place" &&
        placeNames.has(normalizePromotionName(fact.name)),
    );
    for (const fact of matchingFacts) consumedFactIds.add(fact.id);

    const summary = buildPlaceSummary(
      place.relation,
      matchingFacts,
      session.title,
    );
    candidates.push({
      key: `place:${place.id}`,
      sessionId: session.id,
      adventureTitle: session.title,
      category: "place",
      entityType: "location",
      title,
      aliases: uniqueAliases(title, placeAliases),
      summary,
      content: `${summary}\n\n*Visited during the adventure “${session.title}”.*`,
      placeName: title,
    });
  }
  return candidates;
}

function buildFactCandidates(
  session: AdventureSession,
  visibleFacts: ProvisionalFact[],
  consumedFactIds: Set<string>,
): VaultPromotionCandidate[] {
  const candidates: VaultPromotionCandidate[] = [];
  const seenNames = new Set<string>();
  for (const fact of visibleFacts) {
    if (consumedFactIds.has(fact.id)) continue;
    const title = fact.name.trim();
    const norm = normalizePromotionName(title);
    if (!norm || seenNames.has(norm)) continue;
    seenNames.add(norm);
    const summary = fact.summary.trim();
    candidates.push({
      key: `fact:${fact.id}`,
      sessionId: session.id,
      adventureTitle: session.title,
      category: "fact",
      entityType: ENTITY_TYPE_BY_FACT_KIND[fact.kind],
      title,
      aliases: [],
      summary,
      content: `${summary}\n\n*Introduced during the adventure “${session.title}”.*`,
      factKind: fact.kind,
    });
  }
  return candidates;
}

function buildChronicleCandidate(
  session: AdventureSession,
): VaultPromotionCandidate | null {
  const story = session.storySoFar?.text?.trim();
  if (!story) return null;
  const title = `${session.title} — Chronicle`;
  return {
    key: `chronicle:${session.id}`,
    sessionId: session.id,
    adventureTitle: session.title,
    category: "chronicle",
    entityType: "note",
    title,
    aliases: [],
    summary: story,
    content: `${story}\n\n*Chronicle from the adventure “${session.title}”.*`,
  };
}

/**
 * Extracts selectable Vault promotion candidates across people, places,
 * player-visible provisional facts, and the rolling chronicle, annotated with
 * any title or alias conflicts against existing Vault entities.
 */
export function buildVaultPromotionCandidates(
  session: AdventureSession,
  existingEntities: VaultPromotionEntity[],
): VaultPromotionCandidate[] {
  const dismissed = new Set(session.dismissedProvisionalFactIds ?? []);
  const visibleFacts = (session.provisionalFacts ?? []).filter(
    (fact) => fact.visibility === "player-visible" && !dismissed.has(fact.id),
  );
  const consumedFactIds = new Set<string>();

  const raw: VaultPromotionCandidate[] = [
    ...buildPersonCandidates(session, visibleFacts, consumedFactIds),
    ...buildPlaceCandidates(session, visibleFacts, consumedFactIds),
    ...buildFactCandidates(session, visibleFacts, consumedFactIds),
  ];
  const chronicle = buildChronicleCandidate(session);
  if (chronicle) raw.push(chronicle);

  return findVaultEntityConflicts(raw, existingEntities);
}

async function bestEffortLink(
  candidate: VaultPromotionCandidate,
  recordId: string,
  deps: VaultPromotionDeps,
): Promise<void> {
  try {
    if (candidate.category === "person" && candidate.personId) {
      await deps.linkPersonRecord(candidate.personId, recordId);
    } else if (candidate.category === "place" && candidate.placeName) {
      await deps.linkPlaceRecord(candidate.placeName, recordId);
    } else if (
      candidate.category === "fact" &&
      candidate.factKind === "place"
    ) {
      await deps.linkPlaceRecord(candidate.title, recordId);
    }
  } catch {
    // Linking is best-effort after canonical Vault persistence succeeds.
  }
}

type SingleOutcome =
  | { status: "created" | "merged" | "skipped"; recordId?: string }
  | { status: "failed"; reason: string };

async function mergeCandidate(
  candidate: VaultPromotionCandidate,
  entityId: string,
  deps: VaultPromotionDeps,
): Promise<SingleOutcome> {
  const target = deps.getEntities().find((entity) => entity.id === entityId);
  if (!target) {
    return {
      status: "failed",
      reason: "The conflicting Vault entity could not be found.",
    };
  }
  const nextContent = appendAdventurePromotionContent(
    target.content,
    candidate,
  );
  const nextAliases = mergeAliases(
    target.title,
    target.aliases,
    candidate.aliases,
  );
  const contentChanged = nextContent !== (target.content ?? "");
  const aliasesChanged = nextAliases !== undefined;
  if (!contentChanged && !aliasesChanged) {
    return { status: "skipped", recordId: target.id };
  }
  const ok = await deps.updateEntity(target.id, {
    ...(contentChanged ? { content: nextContent } : {}),
    ...(aliasesChanged ? { aliases: nextAliases } : {}),
  });
  return ok
    ? { status: "merged", recordId: target.id }
    : { status: "failed", reason: "Vault update was rejected." };
}

async function createCandidate(
  candidate: VaultPromotionCandidate,
  deps: VaultPromotionDeps,
): Promise<SingleOutcome> {
  const recordId = await deps.createEntity(
    candidate.entityType,
    candidate.title,
    {
      content: candidate.content,
      ...(candidate.aliases.length > 0 ? { aliases: candidate.aliases } : {}),
    },
  );
  return { status: "created", recordId };
}

async function runSingleCandidate(
  candidate: VaultPromotionCandidate,
  decision: VaultPromotionDecision,
  deps: VaultPromotionDeps,
): Promise<SingleOutcome> {
  const useMerge =
    Boolean(candidate.conflict) && (decision.resolution ?? "merge") === "merge";
  try {
    return useMerge && candidate.conflict
      ? await mergeCandidate(candidate, candidate.conflict.entityId, deps)
      : await createCandidate(candidate, deps);
  } catch (error) {
    return {
      status: "failed",
      reason:
        error instanceof Error ? error.message : "Could not save to Vault.",
    };
  }
}

/**
 * Executes user-confirmed Vault promotions sequentially, checking `isCurrent()`
 * before and after each async write so switching Vaults or adventures aborts
 * cleanly without corrupting the newly active Vault.
 */
export async function executeVaultPromotion(
  candidates: VaultPromotionCandidate[],
  decisions: Record<string, VaultPromotionDecision>,
  deps: VaultPromotionDeps,
): Promise<VaultPromotionResult> {
  const counts = { created: 0, merged: 0, skipped: 0 };
  const failed: VaultPromotionFailure[] = [];

  for (const candidate of candidates) {
    const decision = decisions[candidate.key];
    if (!decision?.selected) {
      counts.skipped += 1;
      continue;
    }
    if (!deps.isCurrent()) {
      return { ...counts, failed, interrupted: true };
    }

    const outcome = await runSingleCandidate(candidate, decision, deps);
    if (outcome.status === "failed") {
      failed.push({
        key: candidate.key,
        title: candidate.title,
        reason: outcome.reason,
      });
      continue;
    }
    counts[outcome.status] += 1;

    if (!deps.isCurrent()) {
      return { ...counts, failed, interrupted: true };
    }
    if (outcome.recordId) {
      await bestEffortLink(candidate, outcome.recordId, deps);
    }
  }

  return { ...counts, failed, interrupted: false };
}
