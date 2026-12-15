import {
  isKnownArtworkCue,
  isNpcAgeCue,
  isNpcAncestryCue,
  isNpcGenderCue,
  isNpcGenericRoleCue,
  isNpcPersonCue,
  isSettingCue,
  normalizeArtworkCue,
  normalizeArtworkCues,
  normalizeKnownArtworkCue,
  normalizeKnownArtworkCues,
} from "./cues";
import { ARTWORK_ALIASES } from "./static-lexicon";
import {
  extractVisualCueTokens,
  partitionVisualCues,
  type TypedVisualCues,
} from "./visual-cues";

/** Only the visible subject's leading description, not the people it mentions. */
function ownDescription(text: string): string {
  return (
    text
      .replace(/\b[\w-]+['’]s\b.*$/i, "")
      .split(
        /[.;!?]|(?<![-\w])(?:who|whom|whose|which|that|not|never|without|no|or|killed|met|saw|spoke|talked|with|beside|near|next to|helped|follows?|fought|stands?|waits?|awaits?|works?|serves?|approaches?|walks?|wears?|carrying|carries|friend of|friend|of the|greets?|visits?|speaks?|asks?|sees?|notices?|encounters?|is speaking to|and (?:an?|the|another))(?![-\w])/i,
        1,
      )[0] ?? ""
  );
}

function isKnownPersonCompound(
  known: ReadonlyArray<string | undefined>,
): boolean {
  return (
    known.some((cue) => cue !== undefined && isNpcPersonCue(cue)) &&
    known.every(
      (cue) =>
        cue !== undefined &&
        (isNpcPersonCue(cue) || isNpcAgeCue(cue) || isNpcGenderCue(cue)),
    )
  );
}

function normalizeCompoundLabel(collapsed: string): string[] | undefined {
  if (!/\s/.test(collapsed)) return undefined;
  if (!/^[a-z -]+$/.test(collapsed)) return [];
  const words = extractVisualCueTokens([collapsed]);
  const known = words.map(normalizeKnownArtworkCue);
  if (known.every((cue) => cue !== undefined)) {
    return isKnownPersonCompound(known) ? words : [];
  }
  const hasSettingWithoutPerson =
    known.some((cue) => cue !== undefined && isSettingCue(cue)) &&
    !known.some((cue) => cue !== undefined && isNpcPersonCue(cue));
  return hasSettingWithoutPerson ? [] : undefined;
}

function normalizeStructuredLabel(label: string): string[] {
  const collapsed = label.trim().toLowerCase().replace(/\s+/g, " ");
  if (!collapsed) return [];
  const aliased = ARTWORK_ALIASES.get(collapsed);
  if (aliased) {
    const normalized = normalizeArtworkCue(aliased);
    return normalized ? [normalized] : [];
  }
  const compound = normalizeCompoundLabel(collapsed);
  if (compound) return compound;
  const exact = normalizeArtworkCue(collapsed);
  return exact ? [exact] : [];
}

/**
 * Structured cues accept open kebab-case tags (e.g. "farmer", "guild-auditor"),
 * while rejecting apostrophe fragments ("wizard's apprentice") and compound
 * space-separated setting phrases ("old road", "dark forest") that contain no
 * known person cue.
 */
function structuredLabelCues(labels: readonly string[]): string[] {
  return normalizeArtworkCues(labels.flatMap(normalizeStructuredLabel), 100);
}

/** Untrusted UI/Vault labels only retain known lexicon descriptors. */
function knownLabelCues(labels: readonly string[]): string[] {
  const tokens = labels.flatMap((label) => {
    const exact = normalizeKnownArtworkCue(label);
    if (exact) return [exact];
    if (!/^[a-z -]+$/i.test(label.trim())) return [];
    const words = extractVisualCueTokens([label]);
    return isKnownPersonCompound(words.map(normalizeKnownArtworkCue))
      ? words
      : [];
  });
  return normalizeKnownArtworkCues(tokens, 100);
}

/** An unrecognised explicit descriptor is not a licence to substitute another role.
 * Return only a boolean; raw player-visible cue text is never added to matcher inputs. */
export function hasUnmappedPersonCue(labels: readonly string[]): boolean {
  return labels.some(
    (label) => label.trim() && structuredLabelCues([label]).length === 0,
  );
}

const role = (cue: string) => isNpcPersonCue(cue) && !isNpcAncestryCue(cue);
const specificRole = (cue: string) => role(cue) && !isNpcGenericRoleCue(cue);

function preferFacet(
  levels: readonly (readonly string[])[],
  predicate: (cue: string) => boolean,
): string[] {
  for (const level of levels) {
    const facet = level.filter(predicate);
    if (facet.length) return facet;
  }
  return [];
}

/**
 * Structured visible cues and entity labels outrank aliases, which outrank
 * cautious lexical fallback. An explicit facet is never supplemented with a
 * different value inferred from narration. Generic roles can be refined.
 */
export function projectPersonVisualCues(input: {
  structuredCues?: readonly string[];
  labels?: readonly string[];
  names?: readonly (string | undefined)[];
  facts?: readonly string[];
}): TypedVisualCues {
  const blockedNameAliases = new Set(
    (input.names ?? [])
      .map(
        (name) =>
          name
            ?.trim()
            .toLowerCase()
            .replace(/[\s_]+/g, "-") ?? "",
      )
      .filter((slug) => slug.length > 0 && !isKnownArtworkCue(slug)),
  );
  const structured = structuredLabelCues(input.structuredCues ?? []).filter(
    (cue) => !blockedNameAliases.has(cue),
  );
  const labels = knownLabelCues(input.labels ?? []);
  const names = normalizeKnownArtworkCues(
    extractVisualCueTokens(
      (input.names ?? []).map((name) => name && ownDescription(name)),
    ),
    100,
  );
  const facts = normalizeKnownArtworkCues(
    extractVisualCueTokens((input.facts ?? []).map(ownDescription)),
    100,
  );
  const levels = [structured, labels, names, facts];
  const all = [...new Set(levels.flat())];
  const identity = new Set([
    ...preferFacet(levels, isNpcAncestryCue),
    ...preferFacet(levels, specificRole),
    ...preferFacet(levels, isNpcGenericRoleCue),
    ...preferFacet(levels, isNpcGenderCue),
    ...preferFacet(levels, isNpcAgeCue),
  ]);
  return partitionVisualCues(
    "npc",
    all.filter(
      (cue) =>
        identity.has(cue) ||
        (!isNpcPersonCue(cue) && !isNpcGenderCue(cue) && !isNpcAgeCue(cue)),
    ),
  );
}
