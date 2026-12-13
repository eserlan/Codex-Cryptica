import type { AdventureSession } from "./types";
import {
  createBoundaryMatcher,
  isFreeTextMatchableId,
} from "./adventure-json/term-matcher";
import { normalize } from "./hidden-leakage-fields";

export interface CompiledPackageTextGuard {
  readonly shortSecrets: ReadonlySet<string>;
  readonly matchesShortNumeric: (text: string) => boolean;
  readonly matchesLong: (text: string) => boolean;
}

export const EMPTY_TEXT_GUARD: CompiledPackageTextGuard = {
  shortSecrets: new Set(),
  matchesShortNumeric: () => false,
  matchesLong: () => false,
};

const compiledPackageTextGuards = new WeakMap<
  readonly string[],
  CompiledPackageTextGuard
>();

export function compilePackageTextGuard(
  secrets: readonly string[] | undefined,
): CompiledPackageTextGuard {
  if (!secrets || secrets.length === 0) return EMPTY_TEXT_GUARD;
  const cached = compiledPackageTextGuards.get(secrets);
  if (cached) return cached;

  const longSecrets: string[] = [];
  const shortSecrets = new Set<string>();
  const shortNumericSecrets: string[] = [];
  for (const secret of secrets) {
    const needle = normalize(secret);
    if (!needle) continue;
    if (needle.length < 3) {
      shortSecrets.add(needle);
      if (needle.length >= 2 && /^\d+$/.test(needle))
        shortNumericSecrets.push(needle);
    } else longSecrets.push(needle);
  }
  const compiled: CompiledPackageTextGuard = {
    shortSecrets,
    matchesShortNumeric: createBoundaryMatcher(shortNumericSecrets),
    matchesLong: createBoundaryMatcher(longSecrets),
  };
  compiledPackageTextGuards.set(secrets, compiled);
  return compiled;
}

export function matchesPackageTextGuard(
  guard: CompiledPackageTextGuard,
  normalizedText: string,
): boolean {
  return (
    guard.shortSecrets.has(normalizedText) ||
    guard.matchesShortNumeric(normalizedText) ||
    guard.matchesLong(normalizedText)
  );
}

export interface CompiledPackageIdGuard {
  readonly plainWordIds: ReadonlySet<string>;
  readonly matchesFreeTextId: (text: string) => boolean;
}

export const EMPTY_ID_GUARD: CompiledPackageIdGuard = {
  plainWordIds: new Set(),
  matchesFreeTextId: () => false,
};

const compiledPackageIdGuards = new WeakMap<
  readonly string[],
  CompiledPackageIdGuard
>();

export function compilePackageIdGuard(
  ids: readonly string[] | undefined,
): CompiledPackageIdGuard {
  if (!ids || ids.length === 0) return EMPTY_ID_GUARD;
  const cached = compiledPackageIdGuards.get(ids);
  if (cached) return cached;

  const plainWordIds = new Set<string>();
  const freeTextIds: string[] = [];
  for (const id of ids) {
    if (isFreeTextMatchableId(id)) freeTextIds.push(id);
    else {
      const normalized = normalize(id);
      if (normalized) plainWordIds.add(normalized);
    }
  }
  const compiled: CompiledPackageIdGuard = {
    plainWordIds,
    matchesFreeTextId: createBoundaryMatcher(freeTextIds),
  };
  compiledPackageIdGuards.set(ids, compiled);
  return compiled;
}

export function matchesPackageIdGuard(
  guard: CompiledPackageIdGuard,
  value: string,
): boolean {
  return (
    guard.plainWordIds.has(normalize(value)) || guard.matchesFreeTextId(value)
  );
}

interface ProgressSnapshot {
  readonly eventCount: number;
  readonly lastEventId: string | undefined;
  readonly actorEventCount: number;
  readonly lastActorEventId: string | undefined;
  readonly actorFactCount: number;
}

interface CachedProgressGuards extends ProgressSnapshot {
  readonly textGuard: CompiledPackageTextGuard;
  readonly idGuard: CompiledPackageIdGuard;
}

const EMPTY_PROGRESS_GUARDS: {
  readonly textGuard: CompiledPackageTextGuard;
  readonly idGuard: CompiledPackageIdGuard;
} = {
  textGuard: EMPTY_TEXT_GUARD,
  idGuard: EMPTY_ID_GUARD,
};

const cachedProgressGuards = new WeakMap<
  NonNullable<AdventureSession["packageProgress"]>,
  CachedProgressGuards
>();

function collectStoredProgressInputs(
  progress: NonNullable<AdventureSession["packageProgress"]>,
): { readonly texts: string[]; readonly ids: string[] } {
  const texts: string[] = [];
  const ids: string[] = [];
  for (const event of progress.events ?? []) {
    ids.push(event.id);
    texts.push(event.note);
  }
  for (const event of progress.actorEvents ?? []) {
    ids.push(event.id);
    texts.push(event.note);
    if (event.fact) texts.push(event.fact);
  }
  for (const actor of progress.actors ?? []) {
    texts.push(...actor.facts);
  }
  return { texts, ids };
}

function countActorFacts(
  actors: NonNullable<AdventureSession["packageProgress"]>["actors"],
): number {
  let total = 0;
  for (const actor of actors ?? []) total += actor.facts.length;
  return total;
}

function progressSnapshot(
  progress: NonNullable<AdventureSession["packageProgress"]>,
): ProgressSnapshot | null {
  const events = progress.events ?? [];
  const actorEvents = progress.actorEvents ?? [];
  const actorFactCount = countActorFacts(progress.actors);
  if (events.length === 0 && actorEvents.length === 0 && actorFactCount === 0) {
    return null;
  }
  return {
    eventCount: events.length,
    lastEventId: events.at(-1)?.id,
    actorEventCount: actorEvents.length,
    lastActorEventId: actorEvents.at(-1)?.id,
    actorFactCount,
  };
}

function sameProgressSnapshot(
  cached: ProgressSnapshot | undefined,
  next: ProgressSnapshot,
): boolean {
  return Boolean(
    cached &&
    cached.eventCount === next.eventCount &&
    cached.lastEventId === next.lastEventId &&
    cached.actorEventCount === next.actorEventCount &&
    cached.lastActorEventId === next.lastActorEventId &&
    cached.actorFactCount === next.actorFactCount,
  );
}

export function progressGuardsFor(
  progress?: AdventureSession["packageProgress"],
): {
  readonly textGuard: CompiledPackageTextGuard;
  readonly idGuard: CompiledPackageIdGuard;
} {
  if (!progress) return EMPTY_PROGRESS_GUARDS;
  const snapshot = progressSnapshot(progress);
  if (!snapshot) return EMPTY_PROGRESS_GUARDS;
  const cached = cachedProgressGuards.get(progress);
  if (sameProgressSnapshot(cached, snapshot)) return cached!;
  const { texts, ids } = collectStoredProgressInputs(progress);
  const entry: CachedProgressGuards = {
    ...snapshot,
    textGuard: compilePackageTextGuard(texts),
    idGuard: compilePackageIdGuard(ids),
  };
  cachedProgressGuards.set(progress, entry);
  return entry;
}
