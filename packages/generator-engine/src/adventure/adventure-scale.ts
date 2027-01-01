/**
 * Scale Profiles, Premise Ambition Tiers, and Asset-Centricity Heuristics
 * for the Ambitious Adventure Generator (Phase 1).
 */

import { trimmedText } from "../adventure-name";
import type { AdventurePrepMode } from "./adventure-scenario-types";

export type AdventureScaleId = "one-shot" | "short-arc" | "campaign-arc";

export interface AdventureCountRange {
  target: number;
  min: number;
  max: number;
}

export interface AdventureScaleProfile {
  id: AdventureScaleId;
  label: string;
  premiseTierLabel: string;
  premiseAmbitionDirective: string;
  antiMundaneDirective: string;
  acts: readonly (1 | 2 | 3 | 4)[];
  actFraming: string;
  keyLocations: AdventureCountRange;
  npcs: AdventureCountRange;
  minDistinctAgendas: number;
  threats: AdventureCountRange;
  discoveries: AdventureCountRange;
  complications: AdventureCountRange;
  rewards: AdventureCountRange;
  outcomes: AdventureCountRange;
  hooks: AdventureCountRange;
  escalationBeats: AdventureCountRange;
  climaxSetPieces: AdventureCountRange;
  maxAssetPlaces: number;
  maxAssetHolders: number;
}

export const ANTI_MUNDANE_PAPERWORK_GUARDRAIL =
  "Do NOT default to mundane paperwork, auditing a second set of guild ledgers, recovering duplicate toll manifests, or tax stamps unless the user's seed explicitly asks for an audit or ledger plot.";

const ASSET_ARCHETYPE_PATTERN =
  /heist|theft|rescue|recovery|escort|delivery|smuggl|extraction|salvage/i;

const CUSTODY_SEED_PATTERN =
  /\b(cargo|ledger|manifest|relic|artifact|artefact|prisoner|hostage|vip|witness|courier|convoy|shipment|crate|vault|treaty|affidavit|seal|deed|key|map|payload|sample|specimen|prototype|heir|captive|package|parcel)\b/i;

const PAPERWORK_SEED_PATTERN =
  /\b(ledger|audit|toll|manifest|tax|affidavit|account book|clerk|receipt)\b/i;

export const ADVENTURE_SCALE_PROFILES: Record<
  AdventureScaleId,
  AdventureScaleProfile
> = {
  "one-shot": {
    id: "one-shot",
    label: "One-Shot (Single Session)",
    premiseTierLabel: "Pressure-Cooker Flashpoint",
    premiseAmbitionDirective:
      "Immediate high-voltage crisis with one striking genre hook, tight physical stakes, and decisive choices within a single session.",
    antiMundaneDirective: ANTI_MUNDANE_PAPERWORK_GUARDRAIL,
    acts: [1, 2, 3],
    actFraming:
      "Tight single-session pressure arc: Cold Open flashpoint -> Escalating Midpoint Turn -> Single-Site Climax Crucible.",
    keyLocations: { target: 3, min: 2, max: 3 },
    npcs: { target: 3, min: 2, max: 4 },
    minDistinctAgendas: 2,
    threats: { target: 2, min: 1, max: 2 },
    discoveries: { target: 3, min: 2, max: 3 },
    complications: { target: 2, min: 2, max: 3 },
    rewards: { target: 2, min: 1, max: 3 },
    outcomes: { target: 3, min: 2, max: 3 },
    hooks: { target: 2, min: 2, max: 3 },
    escalationBeats: { target: 3, min: 3, max: 3 },
    climaxSetPieces: { target: 1, min: 1, max: 1 },
    maxAssetPlaces: 3,
    maxAssetHolders: 3,
  },
  "short-arc": {
    id: "short-arc",
    label: "Short Arc (2-3 Sessions)",
    premiseTierLabel: "Escalating Regional Crisis",
    premiseAmbitionDirective:
      "A local flashpoint that cracks open a wider conspiracy, metaphysical breach, or multi-faction clash with irreversible regional consequences.",
    antiMundaneDirective: ANTI_MUNDANE_PAPERWORK_GUARDRAIL,
    acts: [1, 2, 3],
    actFraming:
      "Act I (Flashpoint & Opening Web) -> Act II (Midpoint Turn & Cross-Faction Escalation) -> Act III (Convergence & Climax Crucible).",
    // Up to five places so mid-size plans vary in size (#6147).
    keyLocations: { target: 4, min: 3, max: 5 },
    npcs: { target: 4, min: 3, max: 5 },
    minDistinctAgendas: 3,
    threats: { target: 3, min: 2, max: 3 },
    discoveries: { target: 4, min: 3, max: 4 },
    complications: { target: 3, min: 2, max: 4 },
    rewards: { target: 3, min: 2, max: 3 },
    outcomes: { target: 3, min: 3, max: 4 },
    hooks: { target: 3, min: 2, max: 3 },
    escalationBeats: { target: 3, min: 3, max: 3 },
    climaxSetPieces: { target: 1, min: 1, max: 1 },
    maxAssetPlaces: 4,
    maxAssetHolders: 4,
  },
  "campaign-arc": {
    id: "campaign-arc",
    label: "Campaign Arc (4-6 Sessions)",
    premiseTierLabel: "World-Tilting Epic Arc",
    premiseAmbitionDirective:
      "Audacious, high-concept stakes that reshape a city, realm, sector, or faction order — ancient powers waking, regimes fracturing, or frontiers tipping.",
    antiMundaneDirective: ANTI_MUNDANE_PAPERWORK_GUARDRAIL,
    acts: [1, 2, 3, 4],
    actFraming:
      "Act I (Inciting Fracture) -> Act II (Factional Realignment, ending on the Midpoint Truth) -> Act III (Rival Moves Converge) -> Act IV (Climax Crucible, fought on more than one front).",
    keyLocations: { target: 5, min: 4, max: 6 },
    npcs: { target: 6, min: 5, max: 6 },
    minDistinctAgendas: 3,
    threats: { target: 4, min: 3, max: 4 },
    discoveries: { target: 5, min: 4, max: 5 },
    complications: { target: 4, min: 3, max: 5 },
    rewards: { target: 3, min: 3, max: 4 },
    outcomes: { target: 4, min: 3, max: 5 },
    hooks: { target: 3, min: 3, max: 4 },
    escalationBeats: { target: 4, min: 4, max: 4 },
    climaxSetPieces: { target: 1, min: 1, max: 1 },
    maxAssetPlaces: 6,
    maxAssetHolders: 6,
  },
};

/** Resolve a scale label (or undefined) into its canonical AdventureScaleProfile. */
export function resolveAdventureScaleProfile(
  scale?: string,
): AdventureScaleProfile {
  const normalized = (scale ?? "").toLowerCase();
  if (
    normalized.includes("campaign") ||
    normalized.includes("epic") ||
    normalized.includes("4-6")
  ) {
    return ADVENTURE_SCALE_PROFILES["campaign-arc"];
  }
  if (/\b(?:one[- ]?shot|single[- ]session|1[- ]session)\b/.test(normalized)) {
    return ADVENTURE_SCALE_PROFILES["one-shot"];
  }
  // Short Arc is the default: the picker no longer offers a one-shot, which
  // is the One-Shot Adventure Builder's job, but older ones still resolve.
  return ADVENTURE_SCALE_PROFILES["short-arc"];
}

/**
 * Resolve prepMode: One-Shot always forces "full"; multi-session arcs honour "horizon".
 */
export function resolveAdventurePrepMode(
  scale?: string,
  requested?: AdventurePrepMode,
): AdventurePrepMode {
  if (resolveAdventureScaleProfile(scale).id === "one-shot") {
    return "full";
  }
  return requested === "horizon" ? "horizon" : "full";
}

/**
 * Determine whether the scenario revolves around physical asset custody/splitting.
 * Non-asset archetypes (mysteries, rebellions, diplomacy, sieges, survival)
 * default to `assets: []` unless the user's seed introduces custody items.
 */
export function isAssetCentricPremise(
  archetype?: string,
  seed?: string,
): boolean {
  if (archetype && ASSET_ARCHETYPE_PATTERN.test(archetype)) {
    return true;
  }
  if (seed && CUSTODY_SEED_PATTERN.test(seed)) {
    return true;
  }
  return false;
}

/** Build prompt-ready Premise Ambition & Wonder directives matched to scale. */
export function buildPremiseAmbitionDirectives(
  profile: AdventureScaleProfile,
  options: { genre: string; archetype: string; seed?: string },
): string {
  const seedWantsPaperwork = Boolean(
    options.seed && PAPERWORK_SEED_PATTERN.test(options.seed),
  );
  const lines = [
    `Premise Ambition Tier — ${profile.premiseTierLabel} (${profile.label}):`,
    `- ${profile.premiseAmbitionDirective}`,
    `- Ground the premise in vivid ${options.genre} wonder, spectacle, and high-stakes ${options.archetype} conflict.`,
  ];
  if (!seedWantsPaperwork) {
    lines.push(`- ${profile.antiMundaneDirective}`);
  }
  return lines.join("\n");
}

/** Format Act progression guidance for prompts and escalation beats. */
/**
 * Most dilemmas a whole cast (locations and NPCs together) may carry, so the
 * few that exist mark the choices that matter (#6080).
 */
export const MAX_CAST_DILEMMAS = 3;

export function buildActFraming(profile: AdventureScaleProfile): string {
  return `Act Framing (${profile.label}): ${profile.actFraming}
- Write exactly one escalation beat per act, in act order, with "phase" starting "Act I", "Act II" and so on. Each beat is a scene the party plays at a named place, not a description of how the world has changed.
- Write exactly one climax set piece. If the climax has several fronts, put them inside that one set piece.`;
}

/** Words whose full stop does not end a sentence: "Dr. Anik", "J. Vale". */
const ABBREVIATION_END =
  /(?:^|[\s("'“‘])(?:Dr|Mr|Mrs|Ms|Mx|Prof|St|Fr|Rev|Hon|Capt|Cmdr|Col|Gen|Lt|Maj|Sgt|No|vs|e\.g|i\.e|\p{Lu})\.$/u;

/** Where the last whole sentence within `maxChars` ends, or 0 if none does. */
function lastSentenceEnd(value: string, maxChars: number): number {
  let end = 0;
  for (const match of value.matchAll(/[.!?]["'”’)]*(?=\s|$)/g)) {
    const stop = match.index + match[0].length;
    if (stop > maxChars) break;
    if (!ABBREVIATION_END.test(value.slice(0, stop))) end = stop;
  }
  return end;
}

/**
 * Clamp prose to at most `maxChars` on a clean sentence boundary when possible.
 */
export function clampSentenceBoundary(value: string, maxChars = 550): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxChars) return trimmed;
  const end = lastSentenceEnd(trimmed, maxChars);
  if (end > Math.floor(maxChars * 0.45)) return trimmed.slice(0, end);
  return `${trimmed.slice(0, maxChars - 1).trimEnd()}…`;
}

const ROMAN_ACTS: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4 };

/** The act number a beat's "phase" starts with ("Act II: ..."), if any. */
export function beatActNumber(phase: string): number | undefined {
  const match = /^\s*act\s+(iv|iii|ii|i|[1-4])\b/i.exec(phase);
  if (!match) return undefined;
  const label = match[1]!.toLowerCase();
  return ROMAN_ACTS[label] ?? Number(label);
}

/** An act label and what sets it off from a title: "Act I: ", "Act 2 - ". */
const LEADING_ACT = /^\s*(?:act\s+(?:iv|iii|ii|i|[1-4]))\s*[:.\-–—]+\s*/i;

/** The text without the labels of this act that it opens with. */
function withoutActLabels(value: string, act: number): string {
  let rest = value;
  while (beatActNumber(rest) === act && LEADING_ACT.test(rest))
    rest = rest.replace(LEADING_ACT, "");
  return rest.trim();
}

/** The scene without the act's title, when it opens with the whole of it; empty when it is only that. */
function withoutActTitle(scene: string, title: string): string {
  if (!title || !scene.startsWith(title)) return scene;
  const after = scene.slice(title.length);
  const rest = after.replace(/^\s*[:.\-–—]+(?:\s+|$)/, "");
  return after && rest === after ? scene : rest;
}

/**
 * The beat with its act named once (#6350): "Act I: Act I: The Wet Petition"
 * and a trigger that opens with its own act's label or whole title both print
 * it twice. Another act's label is left for the order check to report.
 */
export function withoutRepeatedActLabel<T extends Record<string, unknown>>(
  beat: T,
): T {
  const phase = trimmedText(beat.phase);
  const trigger = trimmedText(beat.trigger);
  const act = beatActNumber(phase);
  if (act === undefined) return beat;
  const title = withoutActLabels(phase, act);
  const label = LEADING_ACT.exec(phase)?.[0] ?? "";
  const scene = withoutActLabels(trigger, act);
  return {
    ...beat,
    phase: label && title ? label + title : phase,
    // Without a label of its own, the scene only happens to use those words.
    ...(scene !== trigger
      ? { trigger: withoutActTitle(scene, label && title) }
      : {}),
  };
}

/** {@link withoutRepeatedActLabel} for a beat written as one line, with or without a bold label. */
export function withoutRepeatedActInLine(line: string): string {
  const bold = /^\*\*([^*]+?):?\*\*\s*:?\s*(.*)$/s.exec(line);
  if (!bold) return trimmedText(withoutRepeatedActLabel({ phase: line }).phase);
  const beat = { phase: bold[1]!, trigger: bold[2]! };
  const { phase, trigger } = withoutRepeatedActLabel(beat);
  if (phase === beat.phase && trigger === beat.trigger) return line;
  return trigger ? `**${phase}**: ${trigger}` : `**${phase}**`;
}

/**
 * "Act" followed by a number the parser can't place: a Roman numeral, digits
 * or a number word ("Act V", "Act 12", "Act Five"). Ordinary phrases such as
 * "Act of Defiance" are not act labels.
 */
const UNREADABLE_ACT =
  /^\s*act\s+(?:[ivxlc]+|\d+|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|final|last)\b/i;

/**
 * Whether a beat names its own act: a readable "Act II" must match its
 * position, an unreadable act number is never in place, and anything else
 * ("Flashpoint", "Actual Fallout", "Act of Defiance") names no act.
 */
function beatActLabelInPlace(phase: string, position: number): boolean {
  const act = beatActNumber(phase);
  if (act !== undefined) return act === position;
  return !UNREADABLE_ACT.test(phase);
}

/**
 * Beats come one per act, so a beat that names an act must name its own
 * position; unlabelled beats ("Flashpoint") are left alone.
 */
export function beatActOrderProblem(phases: readonly string[]): string | null {
  return phases.some((phase, i) => !beatActLabelInPlace(phase, i + 1))
    ? `label escalationBeats "Act I", "Act II" and so on, one per act in order (got ${phases.map((p) => `"${p}"`).join(", ")})`
    : null;
}
