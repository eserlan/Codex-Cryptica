import {
  adventureJsonGmOnlyText,
  authorisedPackageRevelationScope,
  authorisedRevealedSecretIds,
  collectRevealedSecretTexts,
  createHiddenTextMatcher,
  type AdventureJsonV1,
  type AdventureSession,
} from "@codex/adventure-engine";
import { setBoundedMapEntry } from "./solo-player-text.js";

const MAX_PACKAGE_SCOPE_CACHE = 16;
const EMPTY_GUARD_SESSION = {
  hiddenState: { secrets: [], gmThreads: [] },
  provisionalFacts: [],
  turns: [],
} as unknown as AdventureSession;

interface StaticPackageCache {
  normalizedPkg: AdventureJsonV1;
  packageSecretTexts: Record<string, string>;
  gmNotes: readonly string[];
  scopePhrases: Map<string, readonly string[]>;
  compiledGuards: Map<string, (text: string) => boolean>;
}
const packageGuardCaches = new WeakMap<AdventureJsonV1, StaticPackageCache>();

function normalizePhrase(raw: string): string {
  return raw.toLowerCase().replace(/\s+/g, " ").trim();
}

function recordsOrEmpty<T>(records: T[] | null | undefined): T[] {
  return records ?? [];
}

function normalizeSourcePackage(pkg: AdventureJsonV1): AdventureJsonV1 {
  return {
    ...pkg,
    locations: recordsOrEmpty(pkg.locations),
    actors: recordsOrEmpty(pkg.actors),
    factions: recordsOrEmpty(pkg.factions),
    scenes: recordsOrEmpty(pkg.scenes),
    encounters: recordsOrEmpty(pkg.encounters),
    clues: recordsOrEmpty(pkg.clues),
    rumours: recordsOrEmpty(pkg.rumours),
    items: recordsOrEmpty(pkg.items),
    secrets: recordsOrEmpty(pkg.secrets),
    endings: recordsOrEmpty(pkg.endings),
  };
}

function collectPackageSecretTexts(
  pkg: AdventureJsonV1,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const secret of pkg.secrets ?? []) {
    if (typeof secret.id === "string" && typeof secret.text === "string") {
      out[secret.id] = secret.text;
    }
  }
  return out;
}

function collectPackageGmNotes(pkg: AdventureJsonV1, out: Set<string>): void {
  const records = [
    ...pkg.locations,
    ...pkg.actors,
    ...pkg.factions,
    ...pkg.scenes,
    ...pkg.encounters,
    ...pkg.clues,
    ...pkg.rumours,
    ...pkg.items,
    ...pkg.secrets,
  ];
  for (const record of records) {
    const raw = (record as { gmNotes?: unknown }).gmNotes;
    if (typeof raw !== "string") continue;
    const norm = normalizePhrase(raw);
    if (norm) out.add(norm);
  }
}

function getStaticPackageCache(pkg: AdventureJsonV1): StaticPackageCache {
  const cached = packageGuardCaches.get(pkg);
  if (cached) return cached;
  const normalizedPkg = normalizeSourcePackage(pkg);
  const packageSecretTexts = collectPackageSecretTexts(normalizedPkg);
  const gmNoteSet = new Set<string>();
  collectPackageGmNotes(normalizedPkg, gmNoteSet);
  const created: StaticPackageCache = {
    normalizedPkg,
    packageSecretTexts,
    gmNotes: [...gmNoteSet],
    scopePhrases: new Map(),
    compiledGuards: new Map(),
  };
  packageGuardCaches.set(pkg, created);
  return created;
}

function sortedKey(values: Iterable<string>): string {
  return [...values].sort().join("\0");
}

function getCachedScopePhrases(
  cache: StaticPackageCache,
  session: AdventureSession,
): { scopeKey: string; basePhrases: readonly string[] } {
  const scope = authorisedPackageRevelationScope(session.packageProgress);
  const scopeKey = `${sortedKey(scope.revealedReadAloudSceneIds ?? [])}\u0001${sortedKey(scope.revealedEndingIds ?? [])}`;
  const cached = cache.scopePhrases.get(scopeKey);
  if (cached) return { scopeKey, basePhrases: cached };
  const phrases = new Set<string>(cache.gmNotes);
  for (const raw of adventureJsonGmOnlyText(cache.normalizedPkg, scope)) {
    const norm = normalizePhrase(raw);
    if (norm) phrases.add(norm);
  }
  const list = [...phrases];
  setBoundedMapEntry(
    cache.scopePhrases,
    scopeKey,
    list,
    MAX_PACKAGE_SCOPE_CACHE,
  );
  return { scopeKey, basePhrases: list };
}

export function getCachedPackageMatcher(
  pkg: AdventureJsonV1 | null | undefined,
  session: AdventureSession,
): {
  packageMatcher: ((text: string) => boolean) | null;
  packageSecretTexts: Record<string, string>;
  revealedIdsKey: string;
  packageGuardKey: string;
} {
  if (!pkg) {
    const revealedIds = authorisedRevealedSecretIds(session);
    return {
      packageMatcher: null,
      packageSecretTexts: {},
      revealedIdsKey: sortedKey(revealedIds),
      packageGuardKey: "",
    };
  }
  const cache = getStaticPackageCache(pkg);
  const { scopeKey, basePhrases } = getCachedScopePhrases(cache, session);
  const revealedIds = authorisedRevealedSecretIds(
    session,
    undefined,
    cache.packageSecretTexts,
  );
  const revealedIdsKey = sortedKey(revealedIds);
  const revealedTexts = collectRevealedSecretTexts(
    revealedIds,
    session,
    cache.packageSecretTexts,
  );
  const revealedTextsKey = sortedKey(revealedTexts);
  const packageGuardKey = `${scopeKey}\x1f${revealedTextsKey}`;
  const cachedMatcher = cache.compiledGuards.get(packageGuardKey);
  if (cachedMatcher) {
    return {
      packageMatcher: cachedMatcher,
      packageSecretTexts: cache.packageSecretTexts,
      revealedIdsKey,
      packageGuardKey,
    };
  }
  const filteredPhrases =
    revealedTexts.size > 0
      ? basePhrases.filter((phrase) => !revealedTexts.has(phrase))
      : basePhrases;
  const compiled = createHiddenTextMatcher(EMPTY_GUARD_SESSION, {
    extraHiddenTexts: filteredPhrases,
  });
  setBoundedMapEntry(
    cache.compiledGuards,
    packageGuardKey,
    compiled,
    MAX_PACKAGE_SCOPE_CACHE,
  );
  return {
    packageMatcher: compiled,
    packageSecretTexts: cache.packageSecretTexts,
    revealedIdsKey,
    packageGuardKey,
  };
}
