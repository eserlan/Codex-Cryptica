/**
 * Final consistency check for staged Adventure Ideas. After the three stages
 * are written, the model reads the whole adventure back and tests five
 * things: antagonist logic, causality, resolution, timeline and player
 * agency. It may revise only the text of fields that break a check it
 * failed; every revision is validated here before it is applied:
 *
 * - it must name a failed check, so passing material is never rewritten;
 * - it targets an existing text field: titles, names, `involves` and the
 *   list lengths stay locked, so nothing new is added;
 * - it may not introduce a proper noun the adventure has not already used,
 *   so the fix cannot invent lore. This is a capitalisation heuristic: it
 *   errs towards dropping a good fix (a common word capitalised mid-sentence
 *   reads as a name), and it cannot see new lore written in lower case ("a
 *   hidden tunnel"). The prompt forbids both; this check is the backstop;
 * - only a few revisions are kept, each of bounded length.
 *
 * Invalid revisions are dropped one by one, not the whole reply. The check is
 * a refinement: when it is unusable the adventure is kept as written.
 */

import { extractProperNouns } from "./campaign-context";
import { asArray, asRecord, asString } from "./llm-response-utils";
import { normName } from "./adventure-name";
import { firstClaimHint } from "./adventure-consistency-firsts";
import { NO_TRAVEL_TIMES_RULE } from "./adventure/adventure-writing-rules";
import {
  countTerms,
  MAX_KEY_TERM_USES,
  overusedTerms,
  repeatedPhrases,
} from "./adventure/adventure-writing-rules";

type Json = Record<string, unknown>;

export const CONSISTENCY_CHECKS = [
  "antagonist",
  "causality",
  "resolution",
  "timeline",
  "agency",
  "repetition",
  "continuity",
  "redundancy",
] as const;

export type ConsistencyCheckId = (typeof CONSISTENCY_CHECKS)[number];

/** Most revisions kept from one check, so it cannot rewrite the adventure. */
export const MAX_REVISIONS = 8;
/** Longest revised text kept. */
export const MAX_REVISION_LENGTH = 900;

const SITUATION_TARGETS = [
  "summary",
  "throughline",
  "coldOpen",
  "initialSituation",
  "primaryObjective",
  "hiddenTruth",
  "midpointTurn",
] as const;

const CONSEQUENCE_TARGETS = [
  "threats",
  "discoveries",
  "complications",
  "rewards",
  "outcomes",
  "hooks",
  "escalationBeats",
  "climaxSetPieces",
] as const;

const CONSEQUENCE_SUBFIELDS: Partial<
  Record<(typeof CONSEQUENCE_TARGETS)[number], readonly string[]>
> = {
  escalationBeats: ["trigger", "consequence"],
  climaxSetPieces: ["situation", "dynamicElements", "stakes"],
};

const CAST_TARGETS: Record<"keyLocations" | "npcs", readonly string[]> = {
  keyLocations: [
    "description",
    "hazard",
    "role",
    "relation",
    "leverage",
    "dilemma",
  ],
  npcs: [
    "role",
    "agenda",
    "tactic",
    "relation",
    "goal",
    "secret",
    "leverage",
    "dilemma",
  ],
};

/** The three stage outputs the check reads and may revise. */
export interface AdventureParts {
  situation: Json;
  cast: Json;
  consequences: Json;
}

export interface ConsistencyRevision {
  fixes: ConsistencyCheckId;
  target: string;
  text: string;
}

export interface ConsistencyReview {
  /** Checks the model reported as failing. */
  flagged: ConsistencyCheckId[];
  /** Revisions that passed validation, contradictions before wording. */
  revisions: ConsistencyRevision[];
  /** Why each rejected revision was dropped. */
  dropped: string[];
}

const text = (v: unknown): string => asString(v).trim();

/** Where a target string points, or `null` when it is not revisable. */
type Slot =
  | { part: "situation"; field: string }
  | { part: "consequences"; list: string; index: number; field: string }
  | {
      part: "cast";
      list: "keyLocations" | "npcs";
      index: number;
      field: string;
    };

function defaultConsequenceField(list: string): string {
  if (list === "escalationBeats") return "consequence";
  if (list === "climaxSetPieces") return "situation";
  return "text";
}

function parseListSlot(
  list: string,
  index: number,
  field: string | undefined,
): Slot | null {
  if ((CONSEQUENCE_TARGETS as readonly string[]).includes(list)) {
    if (!field) {
      return {
        part: "consequences",
        list,
        index,
        field: defaultConsequenceField(list),
      };
    }
    const allowed =
      CONSEQUENCE_SUBFIELDS[list as (typeof CONSEQUENCE_TARGETS)[number]];
    return allowed && allowed.includes(field)
      ? { part: "consequences", list, index, field }
      : null;
  }
  if (
    (list === "keyLocations" || list === "npcs") &&
    field &&
    CAST_TARGETS[list].includes(field)
  ) {
    return { part: "cast", list, index, field };
  }
  return null;
}

/**
 * One spelling per field. The model reads the adventure as nested JSON, so it
 * also writes "consequences.threats[0].text" for "threats[0]".
 */
function canonicalTarget(target: string): string {
  const path = target.replace(/^(?:situation|cast|consequences)\./, "");
  const item = path.match(/^([a-zA-Z]+)\[\d+\]/);
  const field = item && `.${defaultConsequenceField(item[1]!)}`;
  return field &&
    (CONSEQUENCE_TARGETS as readonly string[]).includes(item[1]!) &&
    path.endsWith(field)
    ? path.slice(0, -field.length)
    : path;
}

function parseTarget(target: string): Slot | null {
  if ((SITUATION_TARGETS as readonly string[]).includes(target)) {
    return { part: "situation", field: target };
  }
  const item = target.match(/^([a-zA-Z]+)\[(\d+)\](?:\.([a-zA-Z]+))?$/);
  if (!item) return null;
  return parseListSlot(item[1]!, Number(item[2]), item[3]);
}

/** The current text at a slot, or `null` when the slot does not exist. */
function readSlot(parts: AdventureParts, slot: Slot): string | null {
  if (slot.part === "situation") return text(parts.situation[slot.field]);
  const source = slot.part === "cast" ? parts.cast : parts.consequences;
  const entries = asArray(source[slot.list]);
  if (slot.index >= entries.length) return null;
  const entry = asRecord(entries[slot.index]);
  return text(entry[slot.field]);
}

/** Proper nouns the adventure already uses; a revision may only use these. */
export function adventureVocabulary(
  parts: AdventureParts,
  extra: readonly string[] = [],
): string[] {
  return [
    ...extractProperNouns(
      [parts.situation, parts.cast, parts.consequences]
        .map((p) => JSON.stringify(p))
        .join("\n"),
    ),
    ...extra,
  ];
}

function inventedNames(revised: string, vocabulary: readonly string[]) {
  return extractProperNouns(revised).filter(
    (name) =>
      !vocabulary.some(
        (known) => normalizeProperNoun(name) === normalizeProperNoun(known),
      ),
  );
}

const SENTENCE_OPENERS =
  /^(?:after|as|because|before|if|meanwhile|once|when|while) /;

function normalizeProperNoun(name: string): string {
  return normName(name.replace(/['’]s\b/gi, "")).replace(SENTENCE_OPENERS, "");
}

/** Whether a parsed model reply has the complete consistency-review shape. */
export function isConsistencyReviewReply(reply: Json): boolean {
  const checks = asRecord(reply.checks);
  return (
    CONSISTENCY_CHECKS.every(
      (id) =>
        Object.hasOwn(checks, id) &&
        typeof asRecord(checks[id]).ok === "boolean",
    ) && Array.isArray(reply.revisions)
  );
}

/** Checks about wording; their fixes give way to fixes for contradictions. */
const WORDING_CHECKS: readonly string[] = ["repetition", "redundancy"];

/**
 * Validate the model's reply. Contradictions are read before wording, so the
 * revision limit never drops one for a style fix. Revisions are kept only when they fix a failed
 * check, target an existing text field once, stay within the length limit
 * and introduce no new proper nouns.
 */
export function readConsistencyReview(
  reply: Json,
  parts: AdventureParts,
  vocabulary: readonly string[],
): ConsistencyReview {
  const checks = asRecord(reply.checks);
  const flagged = CONSISTENCY_CHECKS.filter(
    (id) => asRecord(checks[id]).ok === false,
  );
  const revisions: ConsistencyRevision[] = [];
  const dropped: string[] = [];
  const overused = overusedTerms(parts).map((t) => t.term);

  const isWording = (r: ConsistencyRevision) =>
    Number(WORDING_CHECKS.includes(r.fixes));
  const proposed = asArray(reply.revisions)
    .map(asRecord)
    .map((r): ConsistencyRevision => ({
      fixes: text(r.fixes) as ConsistencyCheckId,
      target: canonicalTarget(text(r.target)),
      text: text(r.text),
    }))
    .sort((a, b) => isWording(a) - isWording(b));
  for (const revision of proposed) {
    const why = rejection(revision, {
      parts,
      overused,
      vocabulary,
      flagged,
      revisions,
    });
    if (why) dropped.push(`${revision.target || "?"}: ${why}`);
    else revisions.push(revision);
  }
  return { flagged, revisions, dropped };
}

interface ReviewContext {
  parts: AdventureParts;
  /** Words the adventure overuses; repetition fixes must use them less. */
  overused: readonly string[];
  vocabulary: readonly string[];
  flagged: readonly ConsistencyCheckId[];
  /** Revisions accepted so far. */
  revisions: readonly ConsistencyRevision[];
}

type Rule = (
  revision: ConsistencyRevision,
  ctx: ReviewContext,
) => string | null;

const currentText = (
  { target }: ConsistencyRevision,
  { parts }: ReviewContext,
) => {
  const slot = parseTarget(target);
  return slot ? readSlot(parts, slot) : null;
};

/** Every reason a revision can be dropped, checked in order. */
const RULES: readonly Rule[] = [
  ({ fixes }, { flagged }) =>
    flagged.includes(fixes) ? null : `does not fix a failed check ("${fixes}")`,
  (r, ctx) =>
    currentText(r, ctx) === null ? "is not a revisable field" : null,
  ({ target }, { revisions }) =>
    revisions.some((r) => r.target === target)
      ? "is revised more than once"
      : null,
  (r, ctx) =>
    !r.text || r.text === currentText(r, ctx) ? "is empty or unchanged" : null,
  ({ text: revised }) =>
    revised.length > MAX_REVISION_LENGTH
      ? `is longer than ${MAX_REVISION_LENGTH} characters`
      : null,
  (r, ctx) =>
    r.fixes === "redundancy" &&
    r.text.length >= (currentText(r, ctx) ?? "").length
      ? "does not shorten the field"
      : null,
  (r, ctx) =>
    r.fixes === "repetition" &&
    countTerms(r.text, ctx.overused) >=
      countTerms(currentText(r, ctx) ?? "", ctx.overused)
      ? "does not use the overused words less"
      : null,
  ({ text: revised }, { vocabulary }) => {
    const invented = inventedNames(revised, vocabulary);
    return invented.length > 0
      ? `introduces new names: ${invented.join(", ")}`
      : null;
  },
  (_, { revisions }) =>
    revisions.length >= MAX_REVISIONS
      ? `exceeds the ${MAX_REVISIONS}-revision limit`
      : null,
];

/** Why a revision cannot be applied, or `null` when it can. */
function rejection(
  revision: ConsistencyRevision,
  ctx: ReviewContext,
): string | null {
  for (const rule of RULES) {
    const why = rule(revision, ctx);
    if (why) return why;
  }
  return null;
}

/** A copy of the parts with each validated revision applied in place. */
export function applyConsistencyRevisions(
  parts: AdventureParts,
  revisions: readonly ConsistencyRevision[],
): AdventureParts {
  const next: AdventureParts = structuredClone(parts);
  for (const { target, text: revised } of revisions) {
    const slot = parseTarget(target);
    if (!slot || readSlot(next, slot) === null) continue;
    if (slot.part === "situation") {
      next.situation[slot.field] = revised;
      continue;
    }
    const source = slot.part === "cast" ? next.cast : next.consequences;
    const entries = asArray(source[slot.list]);
    const entry = { ...asRecord(entries[slot.index]) };
    entry[slot.field] = revised;
    entries[slot.index] = entry;
    source[slot.list] = entries;
  }
  return next;
}

/** The user message for the check; the caller adds context and briefing. */
export function consistencyTask(parts: AdventureParts): string {
  const overused = overusedTerms(parts);
  const repetition = overused.length
    ? `These words are used too often: ${overused.map((t) => `"${t.term}" (${t.count})`).join(", ")}. Mark this check failed and rewrite the fields that lean on them hardest, varying or cutting the word so each appears at most ${MAX_KEY_TERM_USES} times. Keep the meaning.`
    : "No word is overused. Mark this check ok.";
  const phrases = repeatedPhrases(parts);
  const repeatedFacts = phrases.length
    ? ` These phrases appear in several fields and are a likely sign: ${phrases.map((p) => `"${p.phrase}" (${p.fields} fields)`).join(", ")}.`
    : "";
  return `FINAL CHECK: adventure consistency.

Here is the finished adventure as JSON, in three parts:
${JSON.stringify(parts, null, 2)}

Read it as the GM who has to run it, and test eight things:
${NO_TRAVEL_TIMES_RULE}.
1. antagonist: Are the antagonist's goals, methods and victory conditions compatible with each other, and why would the antagonist stop the party at the climax? If the party completing the primary objective also gives the antagonist what they want, mark this check failed. The antagonist is the main opposing person or faction in the threats and npcs. If Stage 1 left villain empty, verify the opposing hazard or rival faction still blocks the objective without inventing a controller.
2. causality: Does the history explain how the important people and objects (the assets) reached where they are now?
3. resolution: Can every outcome be reached through what the adventure establishes: its places, people, assets, discoveries and leverage?
4. timeline: Can the primary objective plausibly be achieved within its deadline or pressure? Does every clock give a count or duration the GM can track, rather than "each stage" or "soon"?
5. agency: Do the discoveries, leverage and dilemmas give the players enough information to make the crucial choices and to find more than one solution?
6. repetition: ${repetition}
7. continuity: Do any two sections contradict each other? For example: a person is already exposed in one place but chooses whether to reveal themselves in another; two sections disagree about who did something or who hired the party; a threat gives a crime or attack to someone other than the one hiddenTruth says is behind it (check every threat against hiddenTruth); the hooks contradict the cold open; a beat or outcome mentions a place that is not one of the key locations; the setup's own history disagrees with itself (a ship both missing and already docked); the climax is set at a place where the primary objective cannot be achieved, because the device, person or console it needs is somewhere else; the midpoint reveal is something a faction, person or earlier beat already knows or has shown, when the turn should be that someone acting on it (a faction may already know the secret; then the midpoint is the party learning it, or that faction moving, not the secret being new); a beat calls something "first" (the first eruption, the first attack) that the cold open or an earlier beat already shows; someone reacts to what the party learned in private, with no way to know it; the clock goes by two names, or one word names both the clock and something else; a person's pronouns change between sections.${firstClaimHint(parts.situation, parts.consequences)}
8. redundancy: Is the same fact stated in three or more sections? Each fact should have one home, with other sections referring to it briefly instead of restating it. In particular the hidden truth is stated in full once, in hiddenTruth; the GM note, faction secrets, clues and NPC entries only point to it ("the forged prophecy") without retelling it. Likewise each dilemma is stated in full once, where it is set; the midpoint, beats, discoveries, complications and climax only name it.${repeatedFacts} A redundancy fix must make the field shorter: cut the restated fact or replace it with a short reference.

Only revise material with an identifiable contradiction. Do not rewrite sections that work, do not add new places, people, objects or history, and do not rename or alter graph links (connectsTo, gatedBy, operatesAt, opposes, foundAt, opens, involves, location). Each revision replaces the whole text of one field and must fix a check you marked as failing.

Revisable targets:
- ${SITUATION_TARGETS.join(", ")}
- ${CONSEQUENCE_TARGETS.map((l) => `${l}[i]`).join(", ")} (plus escalationBeats[i].trigger|consequence, climaxSetPieces[i].situation|dynamicElements|stakes)
- keyLocations[i].${CAST_TARGETS.keyLocations.join("|")}
- npcs[i].${CAST_TARGETS.npcs.join("|")}

Return ONLY a JSON object with exactly these fields:
{
  "checks": {
${CONSISTENCY_CHECKS.map((id) => `    "${id}": { "ok": true, "problem": "the specific contradiction, or empty" }`).join(",\n")}
  },
  "revisions": [
    { "fixes": "one of: ${CONSISTENCY_CHECKS.join(", ")}", "target": "e.g. outcomes[1] or npcs[0].goal", "text": "the full replacement text" }
  ]
}
If every check passes, return an empty "revisions" list.`;
}
