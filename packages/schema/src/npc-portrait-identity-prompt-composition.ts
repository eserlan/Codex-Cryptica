import {
  isMedievalFantasyGenre,
  type GenreStyleBucket,
  type IdentityValidationContext,
} from "./npc-portrait-identity-types";
import {
  AGE_CONFLICTS,
  PRESENTATION_CONFLICTS,
  PHYSIQUE_CONFLICTS,
  HISTORICAL_TECH_GEAR_RE,
  TECH_MEDIEVAL_GEAR_RE,
  FANTASY_ERA_ANACHRONISM_RE,
  BEARD_TERMS_RE,
  TIGHT_CROP_OUT_OF_FRAME_RE,
  BOOTS_RE,
  BARE_OR_FURRED_FEET_RE,
} from "./npc-portrait-identity-patterns";
import { stripWeaponBeards } from "./npc-portrait-identity-helpers";

const CLOSE_UP_OUT_OF_CROP_RULES: readonly {
  readonly pattern: RegExp;
  readonly allowedTokens: readonly string[];
  readonly label: string;
}[] = [
  { pattern: /\btail\b/i, allowedTokens: ["tail"], label: "tail" },
  {
    pattern: /\bcoin\s+pouch\b/i,
    allowedTokens: ["coin-pouch", "pouch"],
    label: "coin pouch",
  },
  { pattern: /\bwaist\b/i, allowedTokens: ["waist"], label: "waist" },
  { pattern: /\bknees?\b/i, allowedTokens: ["knees"], label: "knees" },
];

function checkCloseUpTightCropLeaks(
  prompt: string,
  framing: "close-up" | "medium-close",
  tokens: ReadonlySet<string>,
  issues: string[],
): void {
  if (TIGHT_CROP_OUT_OF_FRAME_RE.test(prompt)) {
    issues.push(
      `Prompt describes out-of-frame full-body or footwear details for "${framing}" framing`,
    );
  }
  if (framing !== "close-up") return;
  for (const rule of CLOSE_UP_OUT_OF_CROP_RULES) {
    const allowed = rule.allowedTokens.some((tok) => tokens.has(tok));
    if (!allowed && rule.pattern.test(prompt)) {
      issues.push(
        `Prompt depicts out-of-crop "${rule.label}" in "close-up" framing`,
      );
    }
  }
}

const FRAMING_RANGE_CONFLICTS: Record<
  string,
  { readonly pattern: RegExp; readonly message: string }
> = {
  "waist-up": {
    pattern: /\bfull[- ]?length\b|\bhead[- ]?to[- ]?toe\b/i,
    message:
      'Prompt conflicts with "waist-up" framing by specifying full-length body',
  },
  "three-quarter": {
    pattern: /\bfull[- ]?length\b|\bhead[- ]?to[- ]?toe\b/i,
    message:
      'Prompt conflicts with "three-quarter" framing by specifying full-length body',
  },
  "full-figure": {
    pattern:
      /\btight\s+close[- ]up\b|\bhead[- ]and[- ]shoulders\b|\bchest[- ]up\b/i,
    message:
      'Prompt conflicts with "full-figure" framing by specifying tight crop',
  },
};

function checkPromptCropAndFraming(
  prompt: string,
  framing: string | undefined,
  tokens: ReadonlySet<string>,
  issues: string[],
): void {
  if (BOOTS_RE.test(prompt) && BARE_OR_FURRED_FEET_RE.test(prompt)) {
    issues.push("Prompt simultaneously depicts boots and bare or furred feet");
  }
  if (!framing) return;
  if (framing === "close-up" || framing === "medium-close") {
    checkCloseUpTightCropLeaks(prompt, framing, tokens, issues);
    return;
  }
  const rangeConflict = FRAMING_RANGE_CONFLICTS[framing];
  if (rangeConflict?.pattern.test(prompt)) issues.push(rangeConflict.message);
}

const CAMERA_ANGLE_CONFLICTS: Record<
  string,
  { readonly pattern: RegExp; readonly message: string }
> = {
  "low-angle": {
    pattern: /\bhigh[- ]angle\b|\blooking\s+downward\b/i,
    message: 'Prompt conflicts with "low-angle" camera perspective',
  },
  "high-angle": {
    pattern: /\blow[- ]angle\b|\blooking\s+upward\b/i,
    message: 'Prompt conflicts with "high-angle" camera perspective',
  },
  "side-profile": {
    pattern: /\bfront[- ]facing\b|\bstraight[- ]on\b/i,
    message: 'Prompt conflicts with "side-profile" camera perspective',
  },
  "front-facing": {
    pattern:
      /\bside[- ]profile\b|\bprofile\s+view\b|\bfacing\s+away\b|\b(?:viewed|seen|shot)\s+from\s+behind\b/i,
    message: 'Prompt conflicts with "front-facing" camera perspective',
  },
};

const GENRE_GEAR_CONFLICTS: Partial<
  Record<
    GenreStyleBucket,
    { readonly pattern: RegExp; readonly message: string }
  >
> = {
  historical: {
    pattern: HISTORICAL_TECH_GEAR_RE,
    message: "Prompt includes modern/cyberpunk gear in a historical genre",
  },
  tech: {
    pattern: TECH_MEDIEVAL_GEAR_RE,
    message: "Prompt includes medieval fantasy gear in a tech genre",
  },
};

const NIGHT_OR_FIRE_LIGHT_TOKENS = [
  "moonlit",
  "torchlit",
  "candlelit",
  "neon-lit",
] as const;

function checkPromptCameraLightingGenre(
  prompt: string,
  composition: IdentityValidationContext["composition"],
  genreBucket: GenreStyleBucket,
  tokens: ReadonlySet<string>,
  issues: string[],
  genre?: string,
): void {
  const camConflict = composition.cameraAngle
    ? CAMERA_ANGLE_CONFLICTS[composition.cameraAngle]
    : undefined;
  if (camConflict?.pattern.test(prompt)) issues.push(camConflict.message);

  const allowsDarkLighting = NIGHT_OR_FIRE_LIGHT_TOKENS.some((tok) =>
    tokens.has(tok),
  );
  if (
    composition.lightingMood === "overcast-soft" &&
    !allowsDarkLighting &&
    /\b(?:moonlit|torchlit|candlelit|neon[- ]lit)\b/i.test(prompt)
  ) {
    issues.push('Prompt lighting conflicts with "overcast-soft" daylight');
  }
  const genreConflict = GENRE_GEAR_CONFLICTS[genreBucket];
  if (genreConflict?.pattern.test(prompt)) issues.push(genreConflict.message);
  if (
    isMedievalFantasyGenre(genre) &&
    FANTASY_ERA_ANACHRONISM_RE.test(prompt)
  ) {
    issues.push(
      "Prompt includes post-medieval Victorian/modern tailoring, stationery, or firearm anachronisms in a medieval fantasy genre",
    );
  }
}

export function checkPromptCompositionAndGenre(
  prompt: string,
  context: IdentityValidationContext,
  genreBucket: GenreStyleBucket,
  tokens: ReadonlySet<string>,
  issues: string[],
  genre?: string,
): void {
  const { composition } = context;
  const axisChecks: readonly [RegExp | undefined, string][] = [
    [
      AGE_CONFLICTS[composition.age],
      `Prompt conflicts with age axis "${composition.age}"`,
    ],
    [
      PRESENTATION_CONFLICTS[composition.genderPresentation],
      `Prompt conflicts with gender axis "${composition.genderPresentation}"`,
    ],
    [
      PHYSIQUE_CONFLICTS[composition.physique],
      `Prompt conflicts with physique axis "${composition.physique}"`,
    ],
  ];
  for (const [re, msg] of axisChecks) {
    if (re && re.test(prompt)) issues.push(msg);
  }
  if (
    composition.genderPresentation === "female" &&
    !tokens.has("bearded") &&
    BEARD_TERMS_RE.test(stripWeaponBeards(prompt))
  ) {
    issues.push(
      'Prompt introduces facial hair without an explicit "bearded" cue',
    );
  }
  checkPromptCropAndFraming(prompt, composition.framing, tokens, issues);
  checkPromptCameraLightingGenre(
    prompt,
    composition,
    genreBucket,
    tokens,
    issues,
    genre,
  );
}
