import {
  isNpcAgeCue,
  isNpcAncestryCue,
  isNpcGenderCue,
  isNpcGenericRoleCue,
  isNpcPersonCue,
  normalizeArtworkCues,
  normalizeArtworkCue,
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

/** A compound label is authoritative only if every component is reviewed.
 * Never mine a fragment from an unknown structured descriptor. */
function knownLabelCues(labels: readonly string[]): string[] {
  const tokens = labels.flatMap((label) => {
    const exact = normalizeArtworkCue(label);
    if (exact) return [exact];
    if (!/^[a-z -]+$/i.test(label.trim())) return [];
    const words = extractVisualCueTokens([label]);
    const known = words.map(normalizeArtworkCue);
    // Only combine compound identity descriptions, not arbitrary environmental
    // phrases such as "old road" (which is not an aged NPC).
    return known.some((cue) => cue !== undefined && isNpcPersonCue(cue)) &&
      known.every(
        (cue) =>
          cue !== undefined &&
          (isNpcPersonCue(cue) || isNpcAgeCue(cue) || isNpcGenderCue(cue)),
      )
      ? words
      : [];
  });
  return normalizeArtworkCues(tokens, 100);
}

/** An unrecognised explicit descriptor is not a licence to substitute another role.
 * Return only a boolean; raw player-visible cue text is never added to matcher inputs. */
export function hasUnmappedPersonCue(labels: readonly string[]): boolean {
  return labels.some(
    (label) => label.trim() && knownLabelCues([label]).length === 0,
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
  const structured = knownLabelCues(input.structuredCues ?? []);
  const labels = knownLabelCues(input.labels ?? []);
  const names = normalizeArtworkCues(
    extractVisualCueTokens(
      (input.names ?? []).map((name) => name && ownDescription(name)),
    ),
    100,
  );
  const facts = normalizeArtworkCues(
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
