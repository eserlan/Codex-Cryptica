import {
  MAX_TEXT_CHARS,
  type PlayerCharacter,
  type ScenarioState,
} from "@codex/adventure-engine";
import {
  generateAdventureLocal,
  selectAdventureForPlay,
} from "generator-engine";
import { buildReadyAdventureScenario } from "#lib/stores/oracle/rumour-adventure-handoff.svelte.js";

export type SoloThemeId =
  | "fantasy"
  | "modern"
  | "scifi"
  | "horror"
  | "cyberpunk"
  | "western";
export type SoloRulesId = "story-first" | "classic-d20" | "powered-2d6";

export interface SoloReadyCharacterPreset {
  id: string;
  name: string;
  tagline: string;
  description: string;
  defaultThemeId: SoloThemeId;
  matchKeywords?: readonly string[];
  isNeutralFallback?: boolean;
}

export interface SoloThemeOption {
  id: SoloThemeId;
  label: string;
  genre: string;
}

export interface SoloRulesOption {
  id: SoloRulesId;
  label: string;
  description: string;
  dicePresets: ReadonlyArray<{ label: string; expression: string }>;
}

export interface SoloStartDraft {
  characterPresetId: string | null;
  characterName: string;
  characterNotes: string;
  premise: string;
  title: string;
  themeId: SoloThemeId;
  rulesId: SoloRulesId;
}

/** Strictly player-safe subset shown during opening generation. */
export interface SoloStartLoadingPreview {
  title: string;
  characterName: string;
}

export interface SoloResolvedStartSeed {
  title: string;
  premise: string;
  playerCharacter: PlayerCharacter;
  scenarioSeed?: ScenarioState;
  dicePresets: ReadonlyArray<{ label: string; expression: string }>;
  draftKey: string;
  loadingPreview: SoloStartLoadingPreview;
}

export const SOLO_READY_CHARACTERS: readonly SoloReadyCharacterPreset[] = [
  {
    id: "mara-vale",
    name: "Mara Vale",
    tagline: "Harbor Scout",
    description:
      "Observant coastal scout who trusts rope, lantern light, and local gossip.",
    defaultThemeId: "fantasy",
  },
  {
    id: "kaelen-ward",
    name: "Kaelen Ward",
    tagline: "Archivist Investigator",
    description:
      "Patient investigator skilled at reading ledgers, spotting omissions, and staying calm under scrutiny.",
    defaultThemeId: "modern",
  },
  {
    id: "sera-vance",
    name: "Sera Vance",
    tagline: "Frontier Salvager",
    description:
      "Resourceful deep-space salvager who improvises repairs and negotiates hard bargains.",
    defaultThemeId: "scifi",
  },
  {
    id: "toren-ash",
    name: "Toren Ash",
    tagline: "Lantern-Bearer Tracker",
    description:
      "Quiet tracker who keeps watch on fog-bound roads and listens before drawing steel.",
    defaultThemeId: "horror",
  },
  {
    id: "rin-sato",
    name: "Rin Sato",
    tagline: "Grid Courier",
    description:
      "Agile street courier who slips past corporate ICE, reads dead-drops, and keeps a backup deck in her coat.",
    defaultThemeId: "cyberpunk",
  },
  {
    id: "caleb-rye",
    name: "Caleb Rye",
    tagline: "Dustland Outrider",
    description:
      "Weathered trail rider who reads tracks in alkali dust, keeps cool in standoffs, and knows every dry waterhole.",
    defaultThemeId: "western",
  },
  {
    id: "lyra-thorn",
    name: "Lyra Thorn",
    tagline: "Arcane Wayfarer",
    description:
      "Quick-witted spell-scholar who carries chalk, ward charms, and field notes on forgotten sigils.",
    defaultThemeId: "fantasy",
  },
  {
    id: "rowan-hale",
    name: "Rowan Hale",
    tagline: "Adaptable Wayfarer",
    description:
      "Observant wanderer who reads a room quickly, packs light, and adapts when plans unravel.",
    defaultThemeId: "modern",
    isNeutralFallback: true,
  },
];

export const SOLO_THEME_OPTIONS: readonly SoloThemeOption[] = [
  { id: "fantasy", label: "Classic Fantasy", genre: "Classic Fantasy" },
  { id: "modern", label: "Modern Mystery", genre: "Modern Conspiracy" },
  { id: "scifi", label: "Sci-Fi / Space Opera", genre: "Sci-Fi / Space Opera" },
  { id: "horror", label: "Gothic Horror", genre: "Gothic Horror" },
];

export const SOLO_RULES_OPTIONS: readonly SoloRulesOption[] = [
  {
    id: "story-first",
    label: "Story-first",
    description: "Narrative choices first; dice only when stakes are high.",
    dicePresets: [],
  },
  {
    id: "classic-d20",
    label: "Classic d20",
    description: "Adds a quick 1d20 check preset in your tray.",
    dicePresets: [{ label: "d20 check", expression: "1d20" }],
  },
  {
    id: "powered-2d6",
    label: "2d6",
    description: "Adds a quick 2d6 move preset in your tray.",
    dicePresets: [{ label: "2d6 roll", expression: "2d6" }],
  },
];

export function createDefaultSoloStartDraft(): SoloStartDraft {
  return {
    characterPresetId: null,
    characterName: "",
    characterNotes: "",
    premise: "",
    title: "",
    themeId: "fantasy",
    rulesId: "story-first",
  };
}

export function clampSoloText(text: string, max = MAX_TEXT_CHARS): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

const clamp = clampSoloText;

function themeOptionFor(themeId: SoloThemeId): SoloThemeOption {
  return (
    SOLO_THEME_OPTIONS.find((item) => item.id === themeId) ??
    SOLO_THEME_OPTIONS[0]!
  );
}

function rulesOptionFor(rulesId: SoloRulesId): SoloRulesOption {
  return (
    SOLO_RULES_OPTIONS.find((item) => item.id === rulesId) ??
    SOLO_RULES_OPTIONS[0]!
  );
}

function deriveTitleFromPremise(premise: string): string {
  const firstClause = premise.split(/[.!?\n;]/)[0]?.trim() ?? "";
  const words = firstClause.split(/\s+/).filter(Boolean).slice(0, 6).join(" ");
  return clamp(words || "Solo Adventure", 80);
}

function buildCharacterDescription(
  baseNotes: string,
  characterName: string,
  theme: SoloThemeOption,
  rules: SoloRulesOption,
): string {
  const parts = [baseNotes.trim() || characterName.trim()];
  parts.push(`Tone: ${theme.label}.`);
  if (rules.id !== "story-first") {
    parts.push(`Rules preference: ${rules.label}.`);
  }
  return clamp(parts.join(" "), MAX_TEXT_CHARS);
}

function defaultId(): string {
  return typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `solo-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function hashSeedPayload(payload: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < payload.length; i += 1) {
    const code = payload.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export function areSoloStartSeedsEqual(
  a: SoloResolvedStartSeed,
  b: SoloResolvedStartSeed,
): boolean {
  if (
    a.draftKey !== b.draftKey ||
    a.title !== b.title ||
    a.premise !== b.premise ||
    a.playerCharacter.kind !== b.playerCharacter.kind ||
    a.playerCharacter.name !== b.playerCharacter.name ||
    JSON.stringify(a.playerCharacter) !== JSON.stringify(b.playerCharacter) ||
    a.scenarioSeed?.id !== b.scenarioSeed?.id ||
    a.dicePresets.length !== b.dicePresets.length
  ) {
    return false;
  }
  return a.dicePresets.every(
    (preset, index) =>
      preset.label === b.dicePresets[index]?.label &&
      preset.expression === b.dicePresets[index]?.expression,
  );
}

export function resolveSoloCustomStart(
  draft: SoloStartDraft,
): { ok: true; seed: SoloResolvedStartSeed } | { ok: false; message: string } {
  const preset = draft.characterPresetId
    ? SOLO_READY_CHARACTERS.find((item) => item.id === draft.characterPresetId)
    : undefined;
  const characterName = clamp(
    draft.characterName.trim() || preset?.name || "",
    120,
  );
  if (!characterName) {
    return {
      ok: false,
      message: "Enter a character name or pick a ready-made character.",
    };
  }
  const premise = clamp(draft.premise, MAX_TEXT_CHARS);
  if (!premise) {
    return {
      ok: false,
      message: "Describe where your story starts before beginning.",
    };
  }
  const title = clamp(
    draft.title.trim() || deriveTitleFromPremise(premise),
    120,
  );
  const theme = themeOptionFor(draft.themeId);
  const rules = rulesOptionFor(draft.rulesId);
  const rawNotes = draft.characterNotes.trim() || preset?.description || "";
  const description = buildCharacterDescription(
    rawNotes,
    characterName,
    theme,
    rules,
  );
  const draftKey = `custom:${hashSeedPayload(
    JSON.stringify({
      title,
      premise,
      characterName,
      description,
      dicePresets: rules.dicePresets,
    }),
  )}`;

  return {
    ok: true,
    seed: {
      title,
      premise,
      playerCharacter: {
        kind: "provisional",
        name: characterName,
        description,
      },
      dicePresets: rules.dicePresets,
      draftKey,
      loadingPreview: { title, characterName },
    },
  };
}

function buildSurprisePremise(
  openingSituation: string,
  primaryObjective: string,
): string {
  const situation = openingSituation.trim();
  const objective = primaryObjective.trim();
  if (!objective) return clamp(situation, MAX_TEXT_CHARS);
  const combined = `${situation}\n\nGoal: ${objective}`;
  return combined.length <= MAX_TEXT_CHARS
    ? combined
    : clamp(situation, MAX_TEXT_CHARS);
}

/**
 * Generates a ready-made `#4534` scenario seed for Surprise me.
 * GM-only truth, threats, and hidden cast stay strictly inside `scenarioSeed`
 * and never enter `title`, `premise`, or `loadingPreview`.
 */
export function buildSoloSurpriseSeed(
  options: {
    themeId?: SoloThemeId;
    rulesId?: SoloRulesId;
    characterName?: string;
    characterNotes?: string;
    rng?: () => number;
    idGenerator?: () => string;
  } = {},
): SoloResolvedStartSeed {
  const rng = options.rng ?? Math.random;
  const makeId = options.idGenerator ?? defaultId;
  const pickedTheme = options.themeId
    ? themeOptionFor(options.themeId)
    : (SOLO_THEME_OPTIONS[Math.floor(rng() * SOLO_THEME_OPTIONS.length)] ??
      SOLO_THEME_OPTIONS[0]!);
  const rules = rulesOptionFor(options.rulesId ?? "story-first");
  const preset =
    SOLO_READY_CHARACTERS.find(
      (item) => item.defaultThemeId === pickedTheme.id,
    ) ?? SOLO_READY_CHARACTERS[0]!;
  const characterName = clamp(
    options.characterName?.trim() || preset.name,
    120,
  );
  const rawNotes = options.characterNotes?.trim() || preset.description;

  const generated = generateAdventureLocal(
    { themeId: pickedTheme.id, genre: pickedTheme.genre },
    rng,
  );
  const manualId = makeId();
  const selected = selectAdventureForPlay(generated, undefined, manualId);
  const scenarioSeed = buildReadyAdventureScenario(selected, manualId);

  const title = clamp(selected.playerVisible.title || "Solo Adventure", 120);
  const premise = buildSurprisePremise(
    selected.playerVisible.openingSituation,
    selected.playerVisible.primaryObjective,
  );

  return {
    title,
    premise,
    playerCharacter: {
      kind: "provisional",
      name: characterName,
      description: buildCharacterDescription(
        rawNotes,
        characterName,
        pickedTheme,
        rules,
      ),
    },
    scenarioSeed,
    dicePresets: rules.dicePresets,
    draftKey: `surprise:${manualId}`,
    loadingPreview: { title, characterName },
  };
}
