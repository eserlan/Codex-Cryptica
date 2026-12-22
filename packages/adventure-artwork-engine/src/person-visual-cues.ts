import {
  isArtworkCue,
  isKnownArtworkCue,
  isNpcAgeCue,
  isNpcAncestryCue,
  isNpcGenderCue,
  isNpcGenericRoleCue,
  isNpcPersonCue,
  isSettingCue,
  lookupArtworkAlias,
  NON_CUE_META_LABELS,
  normalizeArtworkCue,
  normalizeKnownArtworkCue,
  normalizeKnownArtworkCues,
  type ArtworkAliases,
} from "./cues";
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

function normalizeCompoundLabel(
  collapsed: string,
  aliases?: ArtworkAliases,
): string[] | undefined {
  if (!/\s/.test(collapsed)) return undefined;
  if (!/^[a-z -]+$/.test(collapsed)) return [];
  const words = extractVisualCueTokens([collapsed], aliases);
  const known = words.map((word) => normalizeKnownArtworkCue(word, aliases));
  if (known.every((cue) => cue !== undefined)) {
    return isKnownPersonCompound(known)
      ? known.filter((cue): cue is string => cue !== undefined)
      : [];
  }
  const hasSettingWithoutPerson =
    known.some((cue) => cue !== undefined && isSettingCue(cue)) &&
    !known.some((cue) => cue !== undefined && isNpcPersonCue(cue));
  return hasSettingWithoutPerson ? [] : undefined;
}

function normalizeStructuredLabel(
  label: string,
  aliases?: ArtworkAliases,
): string[] {
  const collapsed = label.trim().toLowerCase().replace(/\s+/g, " ");
  if (!collapsed) return [];
  const aliased = lookupArtworkAlias(collapsed, aliases);
  if (aliased !== undefined) {
    const target = aliased.trim().toLowerCase();
    return isArtworkCue(target) && !NON_CUE_META_LABELS.has(target)
      ? [target]
      : [];
  }
  const compound = normalizeCompoundLabel(collapsed, aliases);
  if (compound) return compound;
  // Unlike a place's, a person's unrecognised phrase may be a name, not a role.
  if (/\s/.test(collapsed)) return [];
  const exact = normalizeArtworkCue(collapsed, aliases);
  return exact ? [exact] : [];
}

/**
 * Structured cues accept open kebab-case tags (e.g. "farmer", "guild-auditor"),
 * while rejecting apostrophe fragments ("wizard's apprentice") and compound
 * space-separated setting phrases ("old road", "dark forest") that contain no
 * known person cue.
 */
function structuredLabelCues(
  labels: readonly string[],
  aliases?: ArtworkAliases,
): string[] {
  return [
    ...new Set(
      labels.flatMap((label) => normalizeStructuredLabel(label, aliases)),
    ),
  ].slice(0, 100);
}

/** Untrusted UI/Vault labels only retain known lexicon descriptors. */
function knownLabelCues(
  labels: readonly string[],
  aliases?: ArtworkAliases,
): string[] {
  const tokens = labels.flatMap((label) => {
    const exact = normalizeKnownArtworkCue(label, aliases);
    if (exact) return [exact];
    if (!/^[a-z -]+$/i.test(label.trim())) return [];
    const words = extractVisualCueTokens([label], aliases);
    const knownWords = words.map((word) =>
      normalizeKnownArtworkCue(word, aliases),
    );
    return isKnownPersonCompound(knownWords)
      ? knownWords.filter((cue): cue is string => cue !== undefined)
      : [];
  });
  return [...new Set(tokens)].slice(0, 100);
}

/** An unrecognised explicit descriptor is not a licence to substitute another role.
 * Return only a boolean; raw player-visible cue text is never added to matcher inputs. */
export function hasUnmappedPersonCue(
  labels: readonly string[],
  aliases?: ArtworkAliases,
): boolean {
  return labels.some(
    (label) =>
      label.trim() && structuredLabelCues([label], aliases).length === 0,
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
  featureCues?: readonly string[];
  settingCues?: readonly string[];
  moodCues?: readonly string[];
  timeCues?: readonly string[];
  aliases?: ArtworkAliases;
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
  const structured = structuredLabelCues(
    input.structuredCues ?? [],
    input.aliases,
  ).filter((cue) => !blockedNameAliases.has(cue));
  const labels = knownLabelCues(input.labels ?? [], input.aliases);
  const names = normalizeKnownArtworkCues(
    extractVisualCueTokens(
      (input.names ?? []).map((name) => name && ownDescription(name)),
      input.aliases,
    ),
    100,
    input.aliases,
  );
  const facts = normalizeKnownArtworkCues(
    extractVisualCueTokens(
      (input.facts ?? []).map(ownDescription),
      input.aliases,
    ),
    100,
    input.aliases,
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
  const projected = partitionVisualCues(
    "npc",
    all.filter(
      (cue) =>
        identity.has(cue) ||
        (!isNpcPersonCue(cue) && !isNpcGenderCue(cue) && !isNpcAgeCue(cue)),
    ),
  );
  const normalizeExtra = (
    values: readonly string[] | undefined,
    limit: number,
  ) =>
    values?.length
      ? structuredLabelCues(values, input.aliases).slice(0, limit)
      : [];
  const featureCues = [
    ...new Set([
      ...(projected.featureCues ?? []),
      ...normalizeExtra(input.featureCues, 16),
    ]),
  ].slice(0, 16);
  const settingCues = [
    ...new Set([
      ...projected.settingCues,
      ...normalizeExtra(input.settingCues, 24),
    ]),
  ].slice(0, 24);
  const moodCues = [
    ...new Set([...projected.moodCues, ...normalizeExtra(input.moodCues, 24)]),
  ].slice(0, 24);
  const timeCues = [
    ...new Set([...projected.timeCues, ...normalizeExtra(input.timeCues, 24)]),
  ].slice(0, 24);
  return {
    ...projected,
    settingCues,
    moodCues,
    timeCues,
    ...(featureCues.length ? { featureCues } : {}),
  };
}
