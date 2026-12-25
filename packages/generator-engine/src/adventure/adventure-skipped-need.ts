/**
 * The ending works for a party that went around a place (#6375). An act may
 * say "if they never go there, they lack the rite" while the final scene needs
 * that rite: then the map offers a road that cannot finish the adventure, and
 * the time to spare counts that road.
 */

import { trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";
import type { Skeleton } from "./adventure-skeleton";
import { entryNode } from "./adventure-skeleton-graph";
import { beatPlace, skippablePlaces } from "./adventure-skippable-places";
import { type SlotNames, nameOf } from "./adventure-structure-slots";

type Json = Record<string, unknown>;

const sentencesOf = (prose: string): string[] =>
  prose.split(/(?<=[.!?])\s+/).filter(Boolean);

const has = (prose: string, name: string): boolean =>
  prose.toLowerCase().includes(name.replace(/^the\s+/i, "").toLowerCase());

/**
 * The places the party can go around whose loss the ending must survive. Where
 * the objective's target is taken or found is not one: the party has to go
 * there, and nothing can stand in for the target.
 */
const optionalPlaces = (s: Skeleton, names: SlotNames): string[] =>
  skippablePlaces(s)
    .filter((id) => id !== s.findAt)
    .flatMap((id) => names.get(id) ?? []);

const SKIPS =
  /\b(?:never|do(?:es)? not|don['’]t|doesn['’]t) (?:go|visit|reach)\b/i;
/** The skip ends the adventure: "the rite cannot be completed". */
const ENDS_IT =
  /(?:\b(?:cannot|can['’]t|unable to)\s+(?:be\s+)?(?:complete|finish|perform|succeed)|\bobjective\b[^,;]*\b(?:fails?|cannot|incomplete|out of reach|impossible)\b|\bimpossible\b)(.*)/i;
const LACKS =
  /\b(?:lacks?|miss(?:es)?|loses?|without|do(?:es)? not (?:learn|gain|get|have))\s+([^,;.!?]+)(.*)/i;
/** What is lost can be had or done without in another way. */
const OTHER_WAY = /\b(?:instead|rely on|copy|also|even so)\b/i;
const NEEDS = /\b(?:needs?|requires?|must (?:have|know|bring|use))\b/i;

/** The words that name a thing, cut to a stem so "teaches" matches "teaching". */
function keyWords(prose: string, ignore: readonly string[]): Set<string> {
  const skip = new Set(
    ignore.flatMap((n) => n.toLowerCase().match(/[\p{L}]+/gu) ?? []),
  );
  const words = prose.toLowerCase().match(/[\p{L}]{4,}/gu) ?? [];
  return new Set(
    words
      .filter((w) => !skip.has(w) && !COMMON.has(w))
      .map((w) => w.slice(0, 5)),
  );
}

const COMMON = new Set(
  "party they their them there that this with from have here must need needs will into what when where which final scene ending objective without".split(
    " ",
  ),
);

/** Whether a skip sentence loses something a line about the ending asks for. */
function losesNeed(
  sentence: string,
  needs: readonly string[],
  places: readonly string[],
  sure: readonly string[],
): boolean {
  const covered = (rest: string) =>
    OTHER_WAY.test(rest) || sure.some((p) => has(rest, p));
  const ended = ENDS_IT.exec(sentence);
  if (ended) return !covered(ended[1] ?? "");
  const [, lost = "", rest = ""] = LACKS.exec(sentence) ?? [];
  if (!lost || covered(rest)) return false;
  const words = keyWords(lost, places);
  return needs.some((need) => {
    const asked = keyWords(need, places);
    return [...words].filter((w) => asked.has(w)).length >= 2;
  });
}

/**
 * Soft problems: the final scene needs something from a place the party can go
 * around. Either an act says that skipping it loses that, or the scene names
 * the place as its source.
 */
export function skippedNeedProblems(
  consequences: Json,
  s: Skeleton,
  names: SlotNames,
): string[] {
  const optional = optionalPlaces(s, names);
  if (optional.length === 0) return [];
  const places = [...names.values()];
  const finale = nameOf(names, s.climax.at);
  const entry = entryNode(s);
  const sure = [finale, ...(entry ? [nameOf(names, entry.id)] : [])];
  const needs = asArray(consequences.climaxSetPieces)
    .flatMap((raw) => sentencesOf(text(asRecord(raw).situation)))
    .filter((line) => NEEDS.test(line));

  const lostAt = asArray(consequences.escalationBeats).flatMap((raw) => {
    const beat = asRecord(raw);
    const at = beatPlace(text(beat.trigger), places);
    return sentencesOf(text(beat.consequence))
      .filter((line) => SKIPS.test(line))
      .filter((line) => losesNeed(line, needs, places, sure))
      .map((line) => beatPlace(line, optional) ?? at);
  });
  const askedFrom = needs
    .filter(
      (l) =>
        !/\bor\b/i.test(l) &&
        !OTHER_WAY.test(l) &&
        !sure.some((p) => has(l, p)),
    )
    .map((line) => beatPlace(line, optional));

  return optional
    .filter((place) => lostAt.includes(place) || askedFrom.includes(place))
    .map(
      (place) =>
        `the ending needs something the party gets only at "${place}", which they can go around; have climaxSetPieces[0].situation say how they can still succeed without going there, at a cost, using what is already at "${finale}", and have the "If they never go to ${place}," sentence name that way instead of a loss`,
    );
}

/** Final-check hint when that is still so after the retry, or empty. */
export function skippedNeedHint(
  ...args: Parameters<typeof skippedNeedProblems>
): string {
  const problems = skippedNeedProblems(...args);
  return problems.length > 0
    ? ` A party that takes another road cannot finish: ${problems.join(" | ")}. Treat this as a resolution failure and revise those fields.`
    : "";
}

/** Stage 3 line: the ending does not hang on a place the party can go around. */
export function skippedNeedLine(s: Skeleton, names: SlotNames): string {
  const places = optionalPlaces(s, names).map((n) => `"${n}"`);
  return places.length > 0
    ? `- The party can still succeed if they never go to ${places.join(" or ")}. If what they get there helps in the final scene, that scene also offers a harder or costlier way to do the same thing, using what is already there.\n`
    : "";
}
