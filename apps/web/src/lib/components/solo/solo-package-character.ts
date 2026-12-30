import {
  MAX_TEXT_CHARS,
  type AdventureJsonV1,
  type PlayerCharacter,
  type SourceRecordReference,
} from "@codex/adventure-engine";
import {
  clampSoloText as clamp,
  SOLO_READY_CHARACTERS,
  type SoloReadyCharacterPreset,
} from "./solo-adventure-start.js";

export type SoloPackageCharacterChoice =
  | { kind: "preset"; presetId: string }
  | { kind: "custom"; name: string; description: string }
  | { kind: "vault"; recordId: string; name: string };

export type ResolvedPackageCharacter =
  | {
      ok: true;
      playerCharacter: PlayerCharacter;
      sourceRecords?: SourceRecordReference[];
    }
  | { ok: false; message: string };

function tokenizeField(raw: string): Set<string> {
  const normalized = raw.toLowerCase();
  const tokens = new Set<string>();
  if (normalized.trim()) {
    tokens.add(normalized.trim());
  }
  for (const part of normalized.split(/[^a-z0-9]+/g)) {
    if (part) tokens.add(part);
  }
  // Normalize hyphenated forms like "sci-fi" -> "scifi" as well.
  const collapsed = normalized.replace(/[^a-z0-9]+/g, "");
  if (collapsed) tokens.add(collapsed);
  return tokens;
}

function scoreFieldTokens(
  fieldTokens: ReadonlySet<string>,
  keywords: readonly string[],
  weight: number,
): number {
  let score = 0;
  for (const kw of keywords) {
    const lower = kw.toLowerCase();
    const collapsed = lower.replace(/[^a-z0-9]+/g, "");
    if (fieldTokens.has(lower) || (collapsed && fieldTokens.has(collapsed))) {
      score += weight;
    }
  }
  return score;
}

const PRESET_MATCH_KEYWORDS: Record<string, readonly string[]> = {
  "mara-vale": [
    "fantasy",
    "high-fantasy",
    "low-fantasy",
    "medieval",
    "dungeon",
    "magic",
    "sword",
    "harbor",
    "coastal",
    "tavern",
    "dragon",
    "quest",
    "faerie",
    "kingdom",
  ],
  "kaelen-ward": [
    "modern",
    "mystery",
    "noir",
    "detective",
    "investigation",
    "conspiracy",
    "intrigue",
    "rural-intrigue",
    "urban",
    "crime",
    "spy",
    "thriller",
  ],
  "sera-vance": [
    "scifi",
    "sci-fi",
    "science-fiction",
    "space",
    "space-opera",
    "starship",
    "orbital",
    "station",
    "alien",
    "galaxy",
    "void",
    "colony",
    "derelict",
    "cosmos",
    "mech",
  ],
  "toren-ash": [
    "horror",
    "gothic",
    "haunted",
    "occult",
    "cursed",
    "dread",
    "undead",
    "eldritch",
    "crypt",
    "ghost",
    "macabre",
    "nightmare",
    "supernatural",
  ],
  "rin-sato": [
    "cyberpunk",
    "cyber",
    "neon",
    "chrome",
    "netrunner",
    "hacker",
    "megacorp",
    "synth",
    "dystopian",
    "corpo",
    "augmentation",
    "grid",
  ],
  "caleb-rye": [
    "western",
    "weird-west",
    "frontier",
    "canyon",
    "dust",
    "saloon",
    "outlaw",
    "railroad",
    "sheriff",
    "bounty",
    "badlands",
    "mesa",
    "revolver",
    "cowboy",
  ],
  "lyra-thorn": [
    "arcane",
    "wizard",
    "sorcery",
    "relic",
    "academy",
    "spell",
    "enchanted",
    "eldritch-fantasy",
  ],
  "rowan-hale": [
    "survival",
    "expedition",
    "travel",
    "pulp",
    "historical",
    "general",
  ],
};

function scorePresetForPackage(
  preset: SoloReadyCharacterPreset,
  pkg: AdventureJsonV1,
): number {
  const keywords = preset.matchKeywords ??
    PRESET_MATCH_KEYWORDS[preset.id] ?? [preset.defaultThemeId];
  let score = 0;
  for (const theme of pkg.premise?.theme ?? []) {
    score += scoreFieldTokens(tokenizeField(theme), keywords, 10);
  }
  const weightedFields: ReadonlyArray<[string | undefined, number]> = [
    [pkg.premise?.tone, 5],
    [pkg.system?.name, 5],
    [pkg.title, 3],
  ];
  for (const [text, weight] of weightedFields) {
    if (text) {
      score += scoreFieldTokens(tokenizeField(text), keywords, weight);
    }
  }
  return score;
}

/**
 * Ranks ready-made character presets by genre fit against the package's
 * player-safe metadata (`premise.theme`, `premise.tone`, `system.name`, `title`).
 * When no genre signal matches, a neutral archetype leads so fantasy defaults
 * do not bleed into unlabelled or non-fantasy adventures.
 */
export function matchPackageCharacterPresets(
  pkg: AdventureJsonV1,
): SoloReadyCharacterPreset[] {
  const scored = SOLO_READY_CHARACTERS.map((preset, index) => ({
    preset,
    index,
    score: scorePresetForPackage(preset, pkg),
  }));
  const hasAnyMatch = scored.some((item) => item.score > 0);
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (!hasAnyMatch) {
      const aNeutral = a.preset.isNeutralFallback ? 1 : 0;
      const bNeutral = b.preset.isNeutralFallback ? 1 : 0;
      if (bNeutral !== aNeutral) return bNeutral - aNeutral;
    }
    return a.index - b.index;
  });
  return scored.map((item) => item.preset);
}

/** Returns the default pre-selected character choice for a package launch. */
export function createDefaultPackageCharacterChoice(
  pkg: AdventureJsonV1,
): SoloPackageCharacterChoice {
  const top = matchPackageCharacterPresets(pkg)[0] ?? SOLO_READY_CHARACTERS[0]!;
  return { kind: "preset", presetId: top.id };
}

/** Resolves the default genre-matched provisional protagonist for a package. */
export function resolveDefaultPackageCharacter(
  pkg: AdventureJsonV1,
): PlayerCharacter {
  const top = matchPackageCharacterPresets(pkg)[0] ?? SOLO_READY_CHARACTERS[0]!;
  return {
    kind: "provisional",
    name: clamp(top.name, 120),
    description: clamp(top.description, MAX_TEXT_CHARS),
  };
}

/** Validates whether a package character choice is ready to launch. */
export function isPackageCharacterChoiceValid(
  choice: SoloPackageCharacterChoice,
): boolean {
  if (choice.kind === "custom") return choice.name.trim().length > 0;
  if (choice.kind === "vault") {
    return choice.recordId.trim().length > 0 && choice.name.trim().length > 0;
  }
  return choice.presetId.trim().length > 0;
}

/** Resolves a picker choice into `AdventureManager.start` character inputs. */
export function resolvePackagePlayerCharacter(
  choice: SoloPackageCharacterChoice,
  pkg: AdventureJsonV1,
): ResolvedPackageCharacter {
  if (choice.kind === "custom") {
    const name = clamp(choice.name, 120);
    if (!name) {
      return {
        ok: false,
        message: "Enter a character name before starting.",
      };
    }
    const description = clamp(choice.description, MAX_TEXT_CHARS) || name;
    return {
      ok: true,
      playerCharacter: {
        kind: "provisional",
        name,
        description,
      },
    };
  }

  if (choice.kind === "vault") {
    const recordId = choice.recordId.trim();
    const name = clamp(choice.name, 120);
    if (!recordId || !name) {
      return {
        ok: false,
        message: "Choose a valid Vault character before starting.",
      };
    }
    return {
      ok: true,
      playerCharacter: {
        kind: "canonical",
        name,
        recordId,
      },
      sourceRecords: [
        {
          recordId,
          recordType: "character",
          displayName: name,
          role: "player-character",
          availability: "available",
        },
      ],
    };
  }

  const preset =
    SOLO_READY_CHARACTERS.find((item) => item.id === choice.presetId) ??
    matchPackageCharacterPresets(pkg)[0] ??
    SOLO_READY_CHARACTERS[0]!;
  return {
    ok: true,
    playerCharacter: {
      kind: "provisional",
      name: clamp(preset.name, 120),
      description: clamp(preset.description, MAX_TEXT_CHARS),
    },
  };
}
