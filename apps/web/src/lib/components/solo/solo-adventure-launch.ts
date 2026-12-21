import {
  AdventureJsonV1Schema,
  adventureJsonGmOnlyText,
  computeAdventureJsonHash,
  entrySceneId as resolveEntrySceneId,
  validateAdventureJson,
  type AdventureJsonV1,
} from "@codex/adventure-engine";
import {
  SOLO_READY_CHARACTERS,
  SOLO_RULES_OPTIONS,
  SOLO_THEME_OPTIONS,
  type SoloResolvedStartSeed,
  type SoloRulesId,
  type SoloThemeId,
} from "./solo-adventure-start.js";
import type { SoloSavedAdventureItem } from "./solo-adventure-saves.js";

export interface SoloPublishedCatalogEntry {
  id: string;
  title: string;
  assetPath: string;
  kind: "package";
  teaser: string;
  themes: readonly string[];
  tone: string;
}

export interface SoloPremiseStarter {
  id: string;
  title: string;
  kind: "premise";
  teaser: string;
  premise: string;
  theme: SoloThemeId;
  rules: SoloRulesId;
  characterId: string;
}

export interface SoloSpoilerSafePackageCard {
  id: string;
  title: string;
  version: string;
  kind: "package";
  teaser: string;
  themes: string[];
  tone?: string;
  playerVisibleSceneCount: number;
  entrySceneId: string;
}

export interface SoloPackageSaveMatch {
  kind: "same-version" | "changed-version";
  item: SoloSavedAdventureItem;
}

export interface SoloPendingConsentLaunch {
  pkg: AdventureJsonV1;
  hash: string;
  entrySceneId: string;
  card: SoloSpoilerSafePackageCard;
  ownerToken?: string;
  forceFresh?: boolean;
}

export interface SoloPendingLaunchPrompt {
  source: "pending" | "published";
  pkg: AdventureJsonV1;
  hash: string;
  card: SoloSpoilerSafePackageCard;
  entrySceneId: string;
  ownerToken?: string;
  match: SoloPackageSaveMatch;
}

export type SoloLaunchIntent =
  | { kind: "pending" }
  | { kind: "published"; packageId: string }
  | { kind: "invalid"; reason: string };

export interface ValidatedIncomingPackage {
  ok: true;
  pkg: AdventureJsonV1;
  entrySceneId: string;
  card: SoloSpoilerSafePackageCard;
}

export type ValidatePackageResult =
  | ValidatedIncomingPackage
  | { ok: false; error: string };

export const SOLO_PUBLISHED_PACKAGES: ReadonlyArray<SoloPublishedCatalogEntry> =
  [
    {
      id: "the-last-grind",
      title: "The Last Grind",
      assetPath: "/schemas/adventure-json/examples/reference-one-shot.v1.json",
      kind: "package",
      teaser:
        "Maren Holt meets you at the ferry landing and asks you to restart the village flour mill before Greywater Bend runs out of bread.",
      themes: ["mystery", "investigation", "rural-intrigue"],
      tone: "tense, grounded",
    },
    {
      id: "minimal-watchtower",
      title: "The Silent Watchtower",
      assetPath: "/schemas/adventure-json/examples/minimal.v1.json",
      kind: "package",
      teaser:
        "The village Reeve asks you to ride up the ridge and relight the watchtower beacon before the winter caravan arrives.",
      themes: ["mystery", "travel"],
      tone: "grounded",
    },
  ];

export const SOLO_PREMISE_STARTERS: ReadonlyArray<SoloPremiseStarter> = [
  {
    id: "harbor-watch",
    title: "Lanterns at Low Tide",
    kind: "premise",
    teaser:
      "The harbor bell stopped ringing before dusk. Follow the wet dockside lamps before the night ferry departs.",
    premise:
      "The harbor bell stopped ringing before dusk. Trace why the dockside watch went quiet before the night ferry departs.",
    theme: "fantasy",
    rules: "story-first",
    characterId: SOLO_READY_CHARACTERS[0]!.id,
  },
  {
    id: "iron-road",
    title: "Toll at Iron Bridge",
    kind: "premise",
    teaser:
      "A merchant caravan waits in the rain on the far bank while the bridge keeper refuses to lower the chain.",
    premise:
      "A merchant caravan waits in the rain on the far bank while the bridge keeper refuses to lower the chain.",
    theme: "horror",
    rules: "classic-d20",
    characterId: SOLO_READY_CHARACTERS[1]?.id ?? SOLO_READY_CHARACTERS[0]!.id,
  },
];

const ALLOWED_SOLO_URL_KEYS = new Set([
  "vault",
  "session",
  "launch",
  "published",
]);

const GENERIC_SAFE_TEASER = "A prepared adventure ready to play in solo mode.";
const MIN_GM_PHRASE_LEN = 4;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeBase(base: string): string {
  return base.replace(/\/+$/, "");
}

function findCatalogEntry(
  packageId: string,
): SoloPublishedCatalogEntry | undefined {
  return SOLO_PUBLISHED_PACKAGES.find((entry) => entry.id === packageId);
}

/**
 * Parses and validates URL launch intents strictly against allowlisted values,
 * rejecting embedded payloads, secrets, or credentials without echoing them.
 */
export function parseSoloLaunchIntent(
  params: Pick<URLSearchParams, "get" | "has" | "keys">,
): SoloLaunchIntent | null {
  for (const rawKey of params.keys()) {
    if (!ALLOWED_SOLO_URL_KEYS.has(rawKey)) {
      return {
        kind: "invalid",
        reason:
          "Adventure payloads and credentials cannot be passed in the URL. Start from the catalog or generator instead.",
      };
    }
  }
  const launch = params.get("launch")?.trim() ?? "";
  if (launch) {
    return launch === "pending"
      ? { kind: "pending" }
      : { kind: "invalid", reason: "That launch link isn't supported here." };
  }
  const published = params.get("published")?.trim() ?? "";
  if (published) {
    return findCatalogEntry(published)
      ? { kind: "published", packageId: published }
      : {
          kind: "invalid",
          reason: "That published adventure isn't available here.",
        };
  }
  return null;
}

/** Builds a payload-free URL pointing `/play/solo` at the staged generated adventure. */
export function buildSoloPendingLaunchUrl(base: string): string {
  return `${normalizeBase(base)}/play/solo?launch=pending`;
}

/** Builds a payload-free URL for an allowlisted published adventure package. */
export function buildSoloPublishedLaunchUrl(
  base: string,
  packageId: string,
): string {
  if (!findCatalogEntry(packageId)) {
    throw new Error("Unsupported published adventure ID.");
  }
  return `${normalizeBase(base)}/play/solo?published=${encodeURIComponent(packageId)}`;
}

interface PackageGmTermSet {
  longPhrases: string[];
  shortTermMatchers: RegExp[];
}

function pushGmTerm(
  raw: unknown,
  longOut: Set<string>,
  shortOut: Set<string>,
): void {
  if (typeof raw !== "string") return;
  const norm = raw.trim().toLowerCase();
  if (!norm) return;
  if (norm.length >= MIN_GM_PHRASE_LEN) {
    longOut.add(norm);
  } else {
    shortOut.add(norm);
  }
}

function collectGmPhrasesFromRecords(
  records: ReadonlyArray<{
    visibility?: unknown;
    gmNotes?: string;
    name?: string;
    title?: string;
    summary?: string;
    text?: string;
  }>,
  longOut: Set<string>,
  shortOut: Set<string>,
): void {
  for (const record of records) {
    pushGmTerm(record.gmNotes, longOut, shortOut);
    if (record.visibility !== "player-visible") {
      pushGmTerm(record.name, longOut, shortOut);
      pushGmTerm(record.title, longOut, shortOut);
      pushGmTerm(record.summary, longOut, shortOut);
      pushGmTerm(record.text, longOut, shortOut);
    }
  }
}

function collectPackageGmTerms(pkg: AdventureJsonV1): PackageGmTermSet {
  const longOut = new Set<string>();
  const shortOut = new Set<string>();
  for (const text of adventureJsonGmOnlyText(pkg)) {
    pushGmTerm(text, longOut, shortOut);
  }
  for (const secret of pkg.secrets ?? []) {
    pushGmTerm(secret.text, longOut, shortOut);
  }
  collectGmPhrasesFromRecords(pkg.locations ?? [], longOut, shortOut);
  collectGmPhrasesFromRecords(pkg.actors ?? [], longOut, shortOut);
  collectGmPhrasesFromRecords(pkg.factions ?? [], longOut, shortOut);
  collectGmPhrasesFromRecords(pkg.scenes ?? [], longOut, shortOut);
  collectGmPhrasesFromRecords(pkg.encounters ?? [], longOut, shortOut);
  collectGmPhrasesFromRecords(pkg.clues ?? [], longOut, shortOut);
  collectGmPhrasesFromRecords(pkg.rumours ?? [], longOut, shortOut);
  collectGmPhrasesFromRecords(pkg.items ?? [], longOut, shortOut);
  const shortTermMatchers = [...shortOut].map(
    (term) =>
      new RegExp(
        `(?<![\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`,
        "iu",
      ),
  );
  return { longPhrases: [...longOut], shortTermMatchers };
}

function sanitizeCardText(
  candidate: string | undefined,
  gmTerms: PackageGmTermSet,
  fallback: string,
): string {
  const trimmed = candidate?.trim() ?? "";
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  if (gmTerms.longPhrases.some((phrase) => lower.includes(phrase))) {
    return fallback;
  }
  if (gmTerms.shortTermMatchers.some((pattern) => pattern.test(lower))) {
    return fallback;
  }
  return trimmed;
}

/** Projects an Adventure JSON v1 package into a strictly spoiler-safe card. */
export function projectSpoilerSafePackageCard(
  pkg: AdventureJsonV1,
): SoloSpoilerSafePackageCard {
  const gmTerms = collectPackageGmTerms(pkg);
  const title = sanitizeCardText(pkg.title, gmTerms, "Prepared adventure");
  const hook = sanitizeCardText(pkg.premise.hook, gmTerms, "");
  const background = sanitizeCardText(pkg.premise.background, gmTerms, "");
  const teaser = hook || background || GENERIC_SAFE_TEASER;
  const themes = (pkg.premise.theme ?? []).filter((t) =>
    Boolean(sanitizeCardText(t, gmTerms, "")),
  );
  const tone = pkg.premise.tone
    ? sanitizeCardText(pkg.premise.tone, gmTerms, "") || undefined
    : undefined;
  const visibleScenes = pkg.scenes.filter(
    (scene) => scene.visibility === "player-visible",
  );
  return {
    id: pkg.id,
    title,
    version: pkg.version,
    kind: "package",
    teaser,
    themes,
    ...(tone ? { tone } : {}),
    playerVisibleSceneCount: visibleScenes.length,
    entrySceneId: resolveEntrySceneId(pkg) ?? pkg.scenes[0]?.id ?? "",
  };
}

/** Validates an incoming raw Adventure JSON v1 payload before provisioning a vault. */
export function validateIncomingAdventurePackage(
  raw: unknown,
): ValidatePackageResult {
  const parsed = AdventureJsonV1Schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "This adventure package is invalid or uses an unsupported format.",
    };
  }
  const validation = validateAdventureJson(parsed.data);
  if (!validation.ok) {
    return {
      ok: false,
      error: "This adventure package failed safety and structure checks.",
    };
  }
  const sceneId = resolveEntrySceneId(validation.value);
  if (!sceneId) {
    return {
      ok: false,
      error:
        "This adventure package does not contain a playable starting scene.",
    };
  }
  return {
    ok: true,
    pkg: validation.value,
    entrySceneId: sceneId,
    card: projectSpoilerSafePackageCard(validation.value),
  };
}

/** Computes a package match among readable active saved runs for resume vs fresh choice. */
export function findMatchingSavedPackageRun(
  items: readonly SoloSavedAdventureItem[],
  packageId: string,
  incomingHash?: string,
): SoloPackageSaveMatch | null {
  const candidates = items.filter(
    (item) =>
      item.entry.status === "active" &&
      item.entry.loadCondition !== "unreadable" &&
      item.entry.sourcePackage?.packageId === packageId,
  );
  if (candidates.length === 0) return null;
  if (!incomingHash) {
    return { kind: "same-version", item: candidates[0]! };
  }
  const exact = candidates.find(
    (item) => item.entry.sourcePackage?.hash === incomingHash,
  );
  if (exact) return { kind: "same-version", item: exact };
  return { kind: "changed-version", item: candidates[0]! };
}

/** Fetches an allowlisted static published Adventure JSON v1 package safely. */
export async function fetchPublishedAdventurePackage(
  packageId: string,
  base: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; raw: unknown } | { ok: false; error: string }> {
  const entry = findCatalogEntry(packageId);
  if (!entry) {
    return {
      ok: false,
      error: "That published adventure isn't available here.",
    };
  }
  const url = `${normalizeBase(base)}${entry.assetPath}`;
  try {
    const response = await fetchImpl(url, { referrerPolicy: "no-referrer" });
    if (!response.ok) {
      return {
        ok: false,
        error: `Could not load "${entry.title}" right now. Try again in a moment.`,
      };
    }
    const raw: unknown = await response.json();
    return { ok: true, raw };
  } catch {
    return {
      ok: false,
      error: `Could not load "${entry.title}" right now. Check your connection and try again.`,
    };
  }
}

/** Builds an emergent solo seed from a clearly labeled premise starter card. */
export function buildPremiseStarterSeed(
  starterId: string,
): SoloResolvedStartSeed | null {
  const starter = SOLO_PREMISE_STARTERS.find((item) => item.id === starterId);
  if (!starter) return null;
  const preset =
    SOLO_READY_CHARACTERS.find((item) => item.id === starter.characterId) ??
    SOLO_READY_CHARACTERS[0]!;
  const rules =
    SOLO_RULES_OPTIONS.find((item) => item.id === starter.rules) ??
    SOLO_RULES_OPTIONS[0]!;
  const themeLabel =
    SOLO_THEME_OPTIONS.find((item) => item.id === starter.theme)?.label ??
    starter.theme;
  return {
    draftKey: `premise:${starter.id}`,
    title: starter.title,
    premise: themeLabel
      ? `${starter.premise}\n\nTone: ${themeLabel}.`
      : starter.premise,
    playerCharacter: {
      kind: "provisional",
      name: preset.name,
      description: preset.description,
    },
    dicePresets: rules.dicePresets,
    loadingPreview: {
      title: starter.title,
      characterName: preset.name,
    },
  };
}

export function buildPackageStartDraftKey(
  hash: string,
  forceFresh: boolean,
  nonce: string,
): string {
  return forceFresh ? `pkg:fresh:${hash.slice(0, 16)}:${nonce}` : `pkg:${hash}`;
}

export async function preparePackageLaunchData(
  raw: unknown,
  items: readonly SoloSavedAdventureItem[],
  source: "pending" | "published",
  ownerToken?: string,
): Promise<
  | {
      ok: true;
      validated: ValidatedIncomingPackage;
      hash: string;
      match: SoloPackageSaveMatch | null;
      prompt: SoloPendingLaunchPrompt | null;
    }
  | { ok: false; error: string }
> {
  const validated = validateIncomingAdventurePackage(raw);
  if (!validated.ok) return validated;
  const hash = await computeAdventureJsonHash(validated.pkg);
  const match = findMatchingSavedPackageRun(items, validated.pkg.id, hash);
  const prompt: SoloPendingLaunchPrompt | null = match
    ? {
        source,
        pkg: validated.pkg,
        hash,
        card: validated.card,
        entrySceneId: validated.entrySceneId,
        ...(ownerToken ? { ownerToken } : {}),
        match,
      }
    : null;
  return { ok: true, validated, hash, match, prompt };
}
