/**
 * Stage 3 content rules for generated adventures (#6080, PR 2): core
 * dilemmas, a midpoint that grows out of the clues, no repeated events,
 * hooks that agree with the cold open, and journeys that cost something.
 *
 * The rule texts are shared by the staged Stage 3 prompt and the one-pass
 * system rules; the checks are deterministic and feed the stage retries.
 */

import { trimmedText } from "../adventure-name";

/** The main choices weigh the primary objective against a real cost. */
export const CORE_DILEMMA_RULE =
  "Core dilemmas: the adventure's main choices must tie back to the primary objective. Every complication that forces a choice puts the primary objective on one side and a real cost on the other. Do not restate a dilemma already given to a location or NPC";

/** The midpoint turn must be set up by what the party can find. */
export const MIDPOINT_CLUE_RULE =
  "Midpoint from clues: at least two discoveries, found at different places, must lead to or foreshadow the midpoint turn, so the turn grows out of what the party has found instead of appearing from nowhere. Foreshadowing points toward the turn (a symptom, warning sign or missing piece) without stating the hidden truth or what causes the midpoint turn outright";

/** Each beat, complication and outcome is its own event. */
export const NO_REPEAT_RULE =
  "No repetition: escalation beats, complications and outcomes must each describe a different event. Never restate the same event, fact or reveal in two entries, in the same list or across lists";

/** Hooks start where the cold open already puts the party. */
export const HOOK_COLD_OPEN_RULE =
  "Hooks agree with the cold open: every hook must fit the situation in the cold open and the initial situation, and must not contradict how or why the party is already there";

/** Moving between key locations is never free. */
export const TRAVEL_COST_RULE =
  "Travel costs: moving between key locations carries risk, exposure or a resource cost (do not invent a travel duration; travel times belong in the Routes table, and event or local clocks do not charge for walking). Make at least one threat or complication press on a journey between two named locations";

/** A rival's threat must not take over the crime the hidden truth explains. */
export const CULPRIT_RULE =
  "One culprit: every threat, clue, beat and outcome credits a crime or attack to whoever the hidden truth says is behind it. A rival group acts on its own aims with its own deeds; it never carries out that crime unless the hidden truth says it does";

/** Success answers the question the adventure asks, and names its price (#6327). */
export const SETTLED_SUCCESS_RULE =
  'Success is settled: the outcome where the party completes the primary objective says exactly what happens to the person, place or thing the objective is about, and who pays any price the hidden truth sets. Never leave it to "the magic decides" or "their fate is unknown"';

export const STAGE3_CONTENT_RULES = [
  CORE_DILEMMA_RULE,
  MIDPOINT_CLUE_RULE,
  NO_REPEAT_RULE,
  HOOK_COLD_OPEN_RULE,
  TRAVEL_COST_RULE,
  CULPRIT_RULE,
  SETTLED_SUCCESS_RULE,
] as const;

/** The same rules as a numbered block for the one-pass system instruction. */
export const ADVENTURE_CONTENT_RULES = `CONTENT RULES:
${STAGE3_CONTENT_RULES.map((rule) => `   - ${rule}.`).join("\n")}`;

/** Two entries sharing at least this share of their words restate each other. */
export const NEAR_DUPLICATE_OVERLAP = 0.6;

/** Entries with fewer distinct content words than this are too short to judge. */
export const NEAR_DUPLICATE_MIN_WORDS = 6;

const FILLER = new Set(
  `the and but for nor not yet with from into onto upon over under than then that this these those they them their there here when where which while who whom whose what will would could should can may might must has have had was were are is been being its it's his her hers our ours your yours you about after again against before behind below between beyond during through until within without each every some any all most more less only also just very own same other another such`.split(
    " ",
  ),
);

/** Distinct lower-case content words, with a plural "s" dropped. */
function contentWords(
  text: string,
  extraExcluded?: ReadonlySet<string>,
): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().match(/[a-z][a-z'’-]*/g) ?? []) {
    const word = raw.replace(/['’]s$/, "");
    if (word.length < 3 || FILLER.has(word) || extraExcluded?.has(word)) {
      continue;
    }
    const normalized =
      word.length > 4 && /[^s]s$/.test(word) ? word.slice(0, -1) : word;
    if (extraExcluded?.has(normalized)) continue;
    out.add(normalized);
  }
  return out;
}

/** Shared words over all distinct words (Jaccard), or 0 if either is too short. */
export function wordOverlap(a: string, b: string): number {
  const wa = contentWords(a);
  const wb = contentWords(b);
  if (
    wa.size < NEAR_DUPLICATE_MIN_WORDS ||
    wb.size < NEAR_DUPLICATE_MIN_WORDS
  ) {
    return 0;
  }
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared++;
  return shared / (wa.size + wb.size - shared);
}

export interface LabelledText {
  label: string;
  text: string;
}

/**
 * Pairs of entries whose words mostly overlap: the later entry restates the
 * earlier one. Each later entry is reported once, against its first match.
 */
export function nearDuplicateEntries(
  entries: readonly LabelledText[],
  threshold = NEAR_DUPLICATE_OVERLAP,
): { label: string; repeats: string }[] {
  const found: { label: string; repeats: string }[] = [];
  entries.forEach((entry, j) => {
    const earlier = entries
      .slice(0, j)
      .find((e) => wordOverlap(e.text, entry.text) >= threshold);
    if (earlier) found.push({ label: entry.label, repeats: earlier.label });
  });
  return found;
}

/** Minimum shared non-name content words to flag an NPC tactic as a spoiler (#6233). */
export const TACTIC_SPOILER_MIN_SHARED = 4;
/** Shared non-name count that flags a spoiler regardless of containment ratio (#6233). */
export const TACTIC_SPOILER_STRONG_SHARED = 6;
/** Minimum containment ratio required when shared count is between 4 and 5 (#6233). */
export const TACTIC_SPOILER_MIN_RATIO = 0.6;

const TACTIC_SPOILER_FILLER = new Set(
  `one two three four five six seven eight nine ten party player players character characters reveal reveals warn warns tell tells say says move moves make makes keep keeps`.split(
    " ",
  ),
);

export interface TacticSpoilerTargets {
  midpointTurn?: string;
  hiddenTruth?: string;
}

const SPOILER_TARGET_FIELDS = ["midpointTurn", "hiddenTruth"] as const;

/**
 * Soft-check helper (#6233): flags `npcs[i].tactic` entries that restate
 * `midpointTurn` or `hiddenTruth`, ignoring shared established names and
 * tactic-framing verbs. Never echoes target text in the returned warning.
 */
export function tacticSpoilerProblems(
  npcs: readonly Record<string, unknown>[],
  targets: TacticSpoilerTargets,
  establishedNames: readonly string[] = [],
): string[] {
  const excluded = new Set(TACTIC_SPOILER_FILLER);
  for (const name of establishedNames) {
    for (const w of contentWords(trimmedText(name))) excluded.add(w);
  }

  const targetWords = SPOILER_TARGET_FIELDS.flatMap((field) => {
    const text = trimmedText(targets[field]);
    if (!text) return [];
    const words = contentWords(text, excluded);
    return words.size >= TACTIC_SPOILER_MIN_SHARED ? [{ field, words }] : [];
  });
  if (targetWords.length === 0) return [];

  const warnings: string[] = [];
  npcs.forEach((npc, i) => {
    const tactic = trimmedText(npc.tactic);
    if (!tactic) return;
    const wt = contentWords(tactic, excluded);
    if (wt.size < TACTIC_SPOILER_MIN_SHARED) return;

    for (const { field, words: ws } of targetWords) {
      let shared = 0;
      for (const w of wt) if (ws.has(w)) shared++;
      const ratio = shared / Math.min(wt.size, ws.size);
      if (
        shared >= TACTIC_SPOILER_STRONG_SHARED ||
        (shared >= TACTIC_SPOILER_MIN_SHARED &&
          ratio >= TACTIC_SPOILER_MIN_RATIO)
      ) {
        warnings.push(
          `npcs[${i}].tactic appears to state "${field}" outright; move that knowledge into "secret" and keep only a hint or surrounding action in "tactic"`,
        );
      }
    }
  });
  return warnings;
}

/** Minimum normalised length for exact equality between an NPC secret and a clue (#6274). */
export const SECRET_CLUE_MIN_EQUAL_CHARS = 24;
/** Minimum distinct content words on the shorter side for substring matching (#6274). */
export const SECRET_CLUE_MIN_SUBSTRING_WORDS = 5;

const plain = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

function discoveryText(entry: unknown): string {
  if (typeof entry === "string") {
    return trimmedText(entry).replace(
      /^(?:[-*]\s*)?\*\*[^*]+(?:\s*[:—–-]\s*\*\*|\*\*\s*[:—–-])\s*/,
      "",
    );
  }
  if (entry && typeof entry === "object" && !Array.isArray(entry)) {
    const record = entry as Record<string, unknown>;
    return trimmedText(record.text) || trimmedText(record.title);
  }
  return "";
}

/**
 * Soft-check helper (#6274): flags `npcs[i].secret` entries that repeat a
 * discovery (exact/normalised equality, wrapped-substring match, or high
 * word overlap). Emits at most one warning per NPC, referencing its first
 * matching discovery, without echoing raw secret or clue text.
 */
export function secretRepeatsClueProblems(
  npcs: readonly Record<string, unknown>[],
  discoveries: readonly unknown[],
  options: { target?: "secret" | "discovery" } = {},
): string[] {
  if (!Array.isArray(npcs) || !Array.isArray(discoveries)) return [];
  const clues = discoveries.flatMap((entry, index) => {
    const text = discoveryText(entry);
    const normalised = plain(text);
    return normalised
      ? [{ index, text, plain: normalised, words: contentWords(text) }]
      : [];
  });
  if (clues.length === 0) return [];

  const target = options.target ?? "secret";
  const warnings: string[] = [];

  npcs.forEach((npc, i) => {
    if (!npc || typeof npc !== "object" || Array.isArray(npc)) return;
    const secret = trimmedText(npc.secret);
    const plainSecret = plain(secret);
    if (!plainSecret) return;
    const secretWords = contentWords(secret);

    const match = clues.find((clue) => {
      if (
        plainSecret === clue.plain &&
        plainSecret.length >= SECRET_CLUE_MIN_EQUAL_CHARS
      ) {
        return true;
      }
      if (
        (` ${clue.plain} `.includes(` ${plainSecret} `) ||
          ` ${plainSecret} `.includes(` ${clue.plain} `)) &&
        Math.min(secretWords.size, clue.words.size) >=
          SECRET_CLUE_MIN_SUBSTRING_WORDS
      ) {
        return true;
      }
      return wordOverlap(secret, clue.text) >= NEAR_DUPLICATE_OVERLAP;
    });
    if (!match) return;

    const label = trimmedText(npc.name) || `npcs[${i}]`;
    warnings.push(
      target === "discovery"
        ? `discoveries[${match.index}] repeats npcs[${i}].secret; rewrite discoveries[${match.index}] as the observable clue or evidence rather than copying "${label}"'s secret word for word`
        : `npcs[${i}].secret repeats discoveries[${match.index}]; rewrite "${label}"'s secret in the third person: what they did, want or fear about it`,
    );
  });

  return warnings;
}
