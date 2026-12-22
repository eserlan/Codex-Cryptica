import {
  isTransientArtworkCue,
  isSceneCue,
  MAX_VISUAL_CUES,
  normalizeArtworkCue,
  normalizeArtworkCues,
  normalizeKnownArtworkCue,
  normalizeKnownArtworkCues,
} from "./cues";
import {
  extractVisualCueTokens,
  partitionVisualCues,
  type TypedVisualCues,
} from "./visual-cues";

export interface EnvironmentFact {
  placeId?: string;
  text?: string;
  cues?: readonly string[];
  /** Explicit event, null for ordinary situation; absence uses legacy detection. */
  sceneEvent?: string | null;
}
export interface VisibleEnvironment {
  location?: EnvironmentFact;
  situation?: EnvironmentFact;
}
export interface EnvironmentPlace {
  id: string;
  name: string;
  cues?: readonly string[];
}

export interface SceneProjection {
  event: string;
  cues: TypedVisualCues;
  unmappedCues: string[];
}
export interface AtmosphereProjection {
  cues: TypedVisualCues;
  rawCues: string[];
}

function currentFact(
  placeId: string | undefined,
  fact: EnvironmentFact | undefined,
) {
  return fact && (!fact.placeId || fact.placeId === placeId) ? fact : undefined;
}

/** Narrow legacy fallback: assertive present action in committed situation only.
 * Never scan names, previous turns, objectives, GM state, rumours or narration. */
const LEGACY_BEATS: readonly [string, RegExp][] = [
  [
    "ritual",
    /^(?:a|the) ritual (?:begins|is underway|continues)\b|^(?:you|they) (?:perform|begin) (?:a|the) ritual\b/,
  ],
  [
    "ambush",
    /^(?:an|the) ambush (?:erupts|begins|is underway)\b|^you are ambushed\b/,
  ],
  [
    "camp",
    /^(?:you|the party) (?:make|set up|pitch) camp\b|^(?:a|the) campfire burns\b/,
  ],
  ["council", /^(?:a|the) (?:war )?council (?:convenes|begins|is underway)\b/],
  [
    "delve",
    /^(?:a|the) delve begins\b|^exploring (?:dark |ancient )?ruins\b|^you delve into\b/,
  ],
  [
    "trade",
    /^(?:you|a merchant|the merchant) (?:trade|trades|barter|barters)\b/,
  ],
  [
    "celebration",
    /^(?:a|the) celebration (?:begins|is underway)\b|^(?:the crowd|they) celebrate\b/,
  ],
  [
    "announcement",
    /^(?:an? |the )?(?:official|herald) makes (?:a|the) (?:public )?announcement\b|^(?:an|the) announcement begins\b/,
  ],
];

function legacyEvent(text: string | undefined): string | undefined {
  const clause =
    text
      ?.trim()
      .toLowerCase()
      .split(/[.!?;\n]/, 1)[0] ?? "";
  // Preserve a conservative abstention for hypothetical or reported events.
  if (
    /\b(?:not|no|never|might|could|would|if|when|once|before|after|until|unless|tomorrow|later|soon|next\s+(?:day|week|month|year|night|morning|evening)|in\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:minutes?|hours?|days?|weeks?)|rumou?r|supposed)\b/.test(
      clause,
    )
  )
    return undefined;
  return LEGACY_BEATS.find(([, pattern]) => pattern.test(clause))?.[0];
}

function eventOf(fact: EnvironmentFact): string | undefined {
  if (fact.sceneEvent !== undefined) {
    const event = fact.sceneEvent?.trim().toLowerCase();
    const known = event && normalizeKnownArtworkCue(event);
    return event && (!known || isSceneCue(known)) ? event : undefined;
  }
  const tagged = normalizeKnownArtworkCues(fact.cues ?? []).find(isSceneCue);
  return tagged ?? legacyEvent(fact.text);
}

const LEGACY_ATMOSPHERE =
  /^(?:a |the |thick |heavy )?(?:fog|mist|rain|snow|storm) (?:settles|falls|rolls|pours|drifts|is falling)\b|^(?:night|dawn|dusk) (?:falls|breaks|approaches)\b/;

function legacyAtmosphere(fact: EnvironmentFact | undefined): string[] {
  const text = fact?.text?.trim().toLowerCase() ?? "";
  if (
    !LEGACY_ATMOSPHERE.test(text) ||
    /\b(?:not|no|never|might|could|would|if|rumou?r)\b/.test(text)
  )
    return [];
  return normalizeKnownArtworkCues(extractVisualCueTokens([text])).filter(
    isTransientArtworkCue,
  );
}

function explicitAtmosphereInput(
  situation: EnvironmentFact | undefined,
  location: EnvironmentFact | undefined,
): readonly string[] | undefined {
  if (situation?.cues === undefined) return location?.cues;
  if (situation.cues.length === 0) return [];
  return [...situation.cues, ...(location?.cues ?? [])];
}

function collectAtmosphereCues(values: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const cue = normalizeKnownArtworkCue(raw);
    if (cue && !isTransientArtworkCue(cue)) continue;
    const key = cue ?? normalizeArtworkCue(raw) ?? raw.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(raw);
    if (result.length >= MAX_VISUAL_CUES) break;
  }
  return result;
}

function atmosphereRaw(
  place: EnvironmentPlace | null,
  situation: EnvironmentFact | undefined,
  location: EnvironmentFact | undefined,
): string[] {
  const explicit = explicitAtmosphereInput(situation, location);
  if (explicit !== undefined) return collectAtmosphereCues(explicit);
  const legacy = legacyAtmosphere(situation ?? location);
  return legacy.length
    ? legacy
    : (place?.cues ?? [])
        .filter(isTransientArtworkCue)
        .slice(0, MAX_VISUAL_CUES);
}

/** Project only committed, current, player-visible facts. Durable place words
 * supply context, never event identity; explicit [] clears old weather. */
export function projectEnvironmentVisualCues(
  place: EnvironmentPlace | null,
  state: VisibleEnvironment | undefined,
): {
  scene?: SceneProjection;
  atmosphere?: AtmosphereProjection;
} {
  const situation = currentFact(place?.id, state?.situation);
  const location = currentFact(place?.id, state?.location);
  const placeNameCues = normalizeKnownArtworkCues(
    extractVisualCueTokens([place?.name]),
  );
  const placeStructuredCues = normalizeArtworkCues(place?.cues ?? []);
  const setting = [
    ...new Set([...placeStructuredCues, ...placeNameCues]),
  ].filter((cue) => !isTransientArtworkCue(cue) && !isSceneCue(cue));
  const rawCues = atmosphereRaw(place, situation, location);
  const context = [...normalizeKnownArtworkCues(rawCues), ...setting];
  const event = situation && eventOf(situation);
  const knownEvent = event && normalizeKnownArtworkCue(event);
  return {
    ...(event
      ? {
          scene: {
            event,
            cues: partitionVisualCues("scene", [
              ...(knownEvent && isSceneCue(knownEvent) ? [knownEvent] : []),
              ...context,
            ]),
            unmappedCues: knownEvent && isSceneCue(knownEvent) ? [] : [event],
          },
        }
      : {}),
    ...(rawCues.length
      ? {
          atmosphere: {
            rawCues,
            cues: partitionVisualCues("atmosphere", context),
          },
        }
      : {}),
  };
}
