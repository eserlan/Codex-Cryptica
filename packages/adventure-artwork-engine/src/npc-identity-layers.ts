import { isKnownArtworkCue } from "./cues";
import type { RoleCandidateEntry } from "./public-generator-cues";
import { ARTWORK_ALIASES } from "./static-lexicon";
import type {
  ArtworkCueLookup,
  IdentityFacetResolution,
  SingleValueIdentityFacet,
} from "./npc-identity-schema";
import { normalizeIdentityToken } from "./npc-identity-vocabulary";

const EMPTY_MARKERS = new Set(["random", "any"]);
const UNSPECIFIED_MARKERS = new Set([
  "none",
  "n/a",
  "na",
  "unknown",
  "unspecified",
  "not-specified",
  "not specified",
  "not applicable",
  "-",
]);
const AMBIGUOUS_EXACT = new Set([
  "ambiguous",
  "unclear",
  "undetermined",
  "mixed",
  "varies",
  "unknown-origin",
  "multiple",
]);
const AMBIGUOUS_PATTERN =
  /\b(?:or|either|maybe|perhaps|possibly|unclear|ambiguous)\b|\//i;
const NEGATION_PATTERN = /^(?:not|no|never)\s+/i;
const TOKEN_RE = /[a-z][a-z'-]*/gi;

export function extractTokens(values: readonly unknown[]): Set<string> {
  const out = new Set<string>();
  for (const value of values) {
    if (typeof value !== "string") continue;
    for (const match of value.matchAll(TOKEN_RE)) {
      const token = match[0].toLowerCase().replace(/^['-]+|['-]+$/g, "");
      if (!token) continue;
      out.add(token);
      for (const part of token.split(/['-]/)) if (part) out.add(part);
    }
  }
  return out;
}

export function nonEmptyStrings(
  values: readonly unknown[] | undefined,
): string[] {
  return (values ?? [])
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean);
}

export function toRawItems(raw: unknown): string[] {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    return /[,;]/.test(trimmed)
      ? trimmed
          .split(/[,;]+/)
          .map((part) => part.trim())
          .filter(Boolean)
      : [trimmed];
  }
  if (Array.isArray(raw)) {
    return raw.flatMap((entry) =>
      typeof entry === "string" ? toRawItems(entry) : [],
    );
  }
  return [];
}

function isBlockedToken(raw: string, blocked: ReadonlySet<string>): boolean {
  if (blocked.size === 0) return false;
  const normalized = normalizeIdentityToken(raw);
  if (!normalized) return false;
  if (blocked.has(normalized) || blocked.has(normalized.replace(/ /g, "-"))) {
    return true;
  }
  return normalized.split(/[ '-]/).some((part) => part && blocked.has(part));
}

export type LayerResult =
  | { kind: "empty"; unsupportedCount: number }
  | { kind: "ambiguous"; unsupportedCount: number }
  | { kind: "contradictory"; unsupportedCount: number }
  | { kind: "explicit"; values: string[]; unsupportedCount: number };

type TokenOutcome =
  | { kind: "skip" }
  | { kind: "unspecified" }
  | { kind: "ambiguous" }
  | { kind: "negation" }
  | { kind: "resolved"; value: string }
  | { kind: "unsupported" };

function classifyLayerItem(
  item: string,
  resolveTerm: (item: string) => string | undefined,
  blocked: ReadonlySet<string>,
): TokenOutcome {
  const lower = normalizeIdentityToken(item);
  if (!lower || EMPTY_MARKERS.has(lower)) return { kind: "skip" };
  if (UNSPECIFIED_MARKERS.has(lower)) return { kind: "unspecified" };
  if (AMBIGUOUS_EXACT.has(lower) || AMBIGUOUS_PATTERN.test(lower)) {
    return { kind: "ambiguous" };
  }
  if (NEGATION_PATTERN.test(lower)) return { kind: "negation" };
  if (isBlockedToken(lower, blocked)) return { kind: "skip" };
  const resolved = resolveTerm(item);
  return resolved
    ? { kind: "resolved", value: resolved }
    : { kind: "unsupported" };
}

function finalizeLayer(
  values: string[],
  sawUnspecified: boolean,
  sawNegation: boolean,
  unsupportedCount: number,
  options: { maxValues: number; allowMultiple: boolean },
): LayerResult {
  if (sawNegation || (sawUnspecified && values.length > 0)) {
    return { kind: "contradictory", unsupportedCount };
  }
  if (!options.allowMultiple && values.length > 1) {
    return { kind: "contradictory", unsupportedCount };
  }
  if (values.length === 0) return { kind: "empty", unsupportedCount };
  return {
    kind: "explicit",
    values: values.slice(0, options.maxValues),
    unsupportedCount,
  };
}

export function resolveLayer(
  raw: unknown,
  resolveTerm: (item: string) => string | undefined,
  blocked: ReadonlySet<string>,
  options: { maxValues: number; allowMultiple: boolean },
): LayerResult {
  const items = toRawItems(raw);
  if (items.length === 0) return { kind: "empty", unsupportedCount: 0 };

  const values: string[] = [];
  const seen = new Set<string>();
  let sawUnspecified = false;
  let sawNegation = false;
  let unsupportedCount = 0;

  for (const item of items) {
    const outcome = classifyLayerItem(item, resolveTerm, blocked);
    switch (outcome.kind) {
      case "ambiguous":
        return { kind: "ambiguous", unsupportedCount };
      case "unspecified":
        sawUnspecified = true;
        break;
      case "negation":
        sawNegation = true;
        break;
      case "unsupported":
        unsupportedCount += 1;
        break;
      case "resolved":
        if (!seen.has(outcome.value)) {
          seen.add(outcome.value);
          values.push(outcome.value);
        }
        break;
      case "skip":
        break;
    }
  }

  return finalizeLayer(
    values,
    sawUnspecified,
    sawNegation,
    unsupportedCount,
    options,
  );
}

function sameValueSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((value) => setA.has(value));
}

export function combineExplicitLayers(layers: readonly LayerResult[]): {
  status: IdentityFacetResolution;
  values: string[];
} {
  for (const layer of layers) {
    if (layer.kind === "contradictory")
      return { status: "contradictory", values: [] };
    if (layer.kind === "ambiguous") return { status: "ambiguous", values: [] };
  }
  const explicit = layers.filter(
    (layer): layer is Extract<LayerResult, { kind: "explicit" }> =>
      layer.kind === "explicit",
  );
  if (explicit.length === 0) return { status: "unspecified", values: [] };
  const first = explicit[0]!;
  if (
    explicit.slice(1).some((other) => !sameValueSet(first.values, other.values))
  ) {
    return { status: "contradictory", values: [] };
  }
  return { status: "explicit", values: first.values };
}

export function toSingleFacet(result: {
  status: IdentityFacetResolution;
  values: string[];
}): SingleValueIdentityFacet {
  return {
    status: result.status,
    value: result.status === "explicit" ? (result.values[0] ?? null) : null,
  };
}

const ROLE_CANDIDATE_SHAPE = /^[a-z](?:[a-z]|['-](?=[a-z])){2,23}$/;
const ROLE_STOPLIST = new Set(["the", "and", "with", "none", "unknown"]);

export function resolveArtworkFacet(
  raw: string,
  lookup: ArtworkCueLookup,
  predicate: (cue: string) => boolean,
): string | undefined {
  const lower = normalizeIdentityToken(raw);
  const aliased = ARTWORK_ALIASES.get(lower) ?? lower;
  const cue =
    lookup.normalizeCue(aliased) ??
    lookup.normalizeCue(aliased.replace(/ /g, "-"));
  return cue && predicate(cue) ? cue : undefined;
}

export function sanitizeRoleCandidates(
  entries: readonly RoleCandidateEntry[],
): Array<{ word: string; source: "role" }> {
  return entries
    .filter(
      (entry): entry is { word: string; source: "role" } =>
        entry.source === "role" &&
        ROLE_CANDIDATE_SHAPE.test(entry.word) &&
        !ROLE_STOPLIST.has(entry.word) &&
        !isKnownArtworkCue(entry.word),
    )
    .slice(0, 4);
}
