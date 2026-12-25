/**
 * Final consistency check for staged Adventure Ideas. After the three stages
 * are written, the model reads the whole adventure back and tests six
 * things: antagonist logic, causality, resolution, timeline, player agency
 * and continuity. It checks for contradictions only: fixes for repeated words
 * and facts made adventures vaguer and worse to run (#6267). It may revise only the text of fields that break a check it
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
 * - each revision is of bounded length.
 *
 * Invalid revisions are dropped one by one, not the whole reply. The check is
 * a refinement: when it is unusable the adventure is kept as written.
 */

import { extractProperNouns } from "./campaign-context";
import { asArray, asRecord, asString } from "./llm-response-utils";
import { normName } from "./adventure-name";
import { firstClaimHint } from "./adventure-consistency-firsts";
import { NO_TRAVEL_TIMES_RULE } from "./adventure/adventure-writing-rules";

type Json = Record<string, unknown>;

export const CONSISTENCY_CHECKS = [
  "antagonist",
  "causality",
  "resolution",
  "timeline",
  "agency",
  "continuity",
] as const;

export type ConsistencyCheckId = (typeof CONSISTENCY_CHECKS)[number];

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
  threats: ["escalates"],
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
  /** Revisions that passed validation, in reply order. */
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

/** "Ada", "Reyes" and "Ada Reyes" for each person called "Marshal Ada Reyes". */
function shortPersonNames({ situation, cast }: AdventureParts): string[] {
  return [
    text(situation.villain),
    ...[...asArray(situation.keyPeople), ...asArray(cast.npcs)].map((p) =>
      text(asRecord(p).name),
    ),
  ].flatMap((name) => {
    const words = name.split(/\s+/).filter(Boolean);
    return words.flatMap((_, from) =>
      words
        .slice(from)
        .map((__, i) => words.slice(from, from + i + 1).join(" ")),
    );
  });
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
    ...shortPersonNames(parts),
    ...extra,
  ];
}

function inventedNames(revised: string, vocabulary: readonly string[]) {
  const known = new Set(vocabulary.map(normalizeProperNoun));
  const sentences = revised.split(/(?<=[.!?;:\n])\s+/);
  return extractProperNouns(revised).filter((name) => {
    if (known.has(normalizeProperNoun(name))) return false;
    // "Get Corvina out": the first word is only capitalised by the sentence.
    const opens = sentences.some((s) => s.trim().startsWith(name));
    const rest = name.replace(/^\S+\s+/, "");
    return !(opens && rest !== name && known.has(normalizeProperNoun(rest)));
  });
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

/**
 * Validate the model's reply. Revisions are kept only when they fix a failed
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

  const proposed = asArray(reply.revisions)
    .map(asRecord)
    .map((r): ConsistencyRevision => ({
      fixes: text(r.fixes) as ConsistencyCheckId,
      target: canonicalTarget(text(r.target)),
      text: text(r.text),
    }));
  for (const revision of proposed) {
    const why = rejection(revision, {
      parts,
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
  // A fix corrects what is written; filling an empty field adds new material.
  (r, ctx) => (currentText(r, ctx) ? null : "has no text to correct"),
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
  ({ text: revised }, { vocabulary }) => {
    const invented = inventedNames(revised, vocabulary);
    return invented.length > 0
      ? `introduces new names: ${invented.join(", ")}`
      : null;
  },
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
export function consistencyTask(parts: AdventureParts, routeHint = ""): string {
  return `FINAL CHECK: adventure consistency.

Here is the finished adventure as JSON, in three parts:
${JSON.stringify(parts, null, 2)}

Read it as the GM who has to run it, and test six things:
${NO_TRAVEL_TIMES_RULE}.
1. antagonist: Are the antagonist's goals, methods and victory conditions compatible with each other, and why would the antagonist stop the party at the climax? If the party completing the primary objective also gives the antagonist what they want, mark this check failed. The antagonist is the main opposing person or faction in the threats and npcs. If Stage 1 left villain empty, verify the opposing hazard or rival faction still blocks the objective without inventing a controller.
2. causality: Does the history explain how the important people and objects (the assets) reached where they are now? Does hiddenTruth explain the strange thing the adventure opens with, in full (two villages have buried the same living woman: who dug the graves, why do they carry her name, what lies in them)? If not, add the missing cause to hiddenTruth, using only the people and events already established.
3. resolution: Can every outcome be reached through what the adventure establishes: its places, people, assets, discoveries and leverage? Does the outcome where the party completes the primary objective say exactly what happens to whoever or whatever the objective is about, and who pays any price hiddenTruth sets? Fail one that leaves it open ("the magic decides the child's fate"), and settle it with what the adventure already establishes. If the ending is a choice between sides, can a GM tell what happens to each side under each option? Fail one that rests on a word such as "released" or "sealed" when the text does not say whether that is good or bad for them, or uses it both ways. Can the party still achieve the primary objective under each option? Fail an option that gives up what success depends on (the only signs that show which roots to cut), and give it a different cost. If the objective says the party can manage without something, does the success outcome say what happens without it? If groups must agree, does each have a named person other than the villain who can give its answer? If not, say which established person does. If the party must reach someone or something at the final place, does a discovery, or the leverage of someone met earlier, tell them who or what it is and where? The GM's note and the objective do not count. If not, add it to one of those.
4. timeline: Can the primary objective plausibly be achieved within its deadline or pressure? Does every clock give a count or duration the GM can track, rather than "each stage" or "soon"? Is each step of the countdown still to come when play begins? Fail a step that coldOpen or initialSituation already shows as done (the prisoner is bound in the opening, and step two is binding the prisoner), and give the step a new, worse result. If events and not time move the clock, does the text say what the party does or fails to do that moves it one step? Fail a clock whose only cause is its own step ("each banner that arrives"), and name a cause.
5. agency: Do the discoveries, leverage and dilemmas give the players enough information to make the crucial choices and to find more than one solution?
6. continuity: Do any two sections contradict each other? For example: someone the final scene needs was last sent another way (the soldier hunts the town bell, then stands at the hermitage) and nothing says what brings them: say what does, or what the party can do to draw them; a step the party must take happens at one place in one section and at another place in another, or needs something kept elsewhere (a map made "at the mill before leaving", but an act makes it at the inn, and the bowl for it is at the mill); a person is already exposed in one place but chooses whether to reveal themselves in another; two sections disagree about who did something or who hired the party; a threat gives a crime or attack to someone other than the one hiddenTruth says is behind it (check every threat against hiddenTruth); the hooks contradict the cold open; coldOpen happens somewhere other than the key location with "isEntry" true (rewrite coldOpen to happen there, without naming a place the players have not met; pass it when the GIVEN SITUATION itself starts the party where coldOpen does); midpointTurn, a beat or an outcome depends on a place that is not one of the key locations, even an unnamed one ("the old causeway"): say which key location it is part of, or leave the place out if the GIVEN SITUATION does not name it, everywhere it is mentioned; the setup's own history disagrees with itself (a ship both missing and already docked); midpointTurn or an earlier act already does what the primary objective asks for, so the climax repeats it (both leaders give the order in act two, and the final scene is won by both leaders giving the order): keep the turn, but leave out one part the objective needs and say it is still missing; a discovery, secret or leverage says the midpoint act is safe or prevents what midpointTurn says it causes (reword it as a warning); hiddenTruth denies its own cause (a creature nobody angered, that has hunted them ever since they burned its nest); the climax is set at a place where the primary objective cannot be achieved, because the device, person or console it needs is somewhere else; the midpoint reveal is something a faction, person or earlier beat already knows or has shown, when the turn should be that someone acting on it (a faction may already know the secret; then the midpoint is the party learning it, or that faction moving, not the secret being new); a beat calls something "first" (the first eruption, the first attack) that the cold open or an earlier beat already shows; someone reacts to what the party learned in private, with no way to know it; the clock goes by two names, or one word names both the clock and something else; the party shows, uses or brings an object when nothing says how they get it from whoever holds it (the villain stole the fragment, yet the party shows it to the guilds), or a drawing, rubbing or copy of a thing is treated as the thing itself; a person is shown at one key location while their "operatesAt" is another, with nothing saying they went there (coldOpen may show anyone); the climax needs someone at another key location to act at the right moment, with no way for them to know when (say what tells them); a person's pronouns change between sections; or a midpoint turn, escalation beat or discovery promises or uses a route that is missing from the map, leaves too little time to reach the climax before the clock runs out (mark "timeline" and "continuity" failed), or opens a detour slower than an already open unopposed route to the goal.${firstClaimHint(parts.situation, parts.consequences)}${routeHint}

Only revise material with an identifiable contradiction. Repeated words or facts are not contradictions: leave them. Change as little of the field as the fix needs, and keep its names, numbers and concrete details. Do not rewrite sections that work, do not add new places, people, objects or history, and do not rename or alter graph links (connectsTo, gatedBy, operatesAt, opposes, foundAt, opens, involves, location). Each revision replaces the whole text of one field and must fix a check you marked as failing.

Revisable targets:
- ${SITUATION_TARGETS.join(", ")}
- ${CONSEQUENCE_TARGETS.map((l) => `${l}[i]`).join(", ")} (plus threats[i].escalates, escalationBeats[i].trigger|consequence, climaxSetPieces[i].situation|dynamicElements|stakes)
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
