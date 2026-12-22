/**
 * The "find it" beat (#6099). When the objective asks the party to find,
 * rescue or recover someone or something, a place before the climax must be
 * where that target is located or caught up with; otherwise the adventure
 * jumps from "they are loose" to "they are captured" with no scene between.
 * The skeleton names that place in `findAt`, before any prose is written.
 */

import { asArray, asRecord } from "../llm-response-utils";
import { sameName, trimmedText as text } from "../adventure-name";
import { type Skeleton, type SkeletonNode } from "./adventure-skeleton";
import { climaxApproaches, locationNodes } from "./adventure-skeleton-graph";
import { sideTrips } from "./adventure-skeleton-quality";

/** Verbs in the objective that mean a target must be located first. */
const FIND_VERBS =
  "find|finds|locate|rescue|recover|retrieve|track down|catch up with|free";
const FINDS = new RegExp(`\\b(?:${FIND_VERBS})\\b`, "i");
/** What each find verb asks for: the words up to the end of its clause. */
const FOUND = new RegExp(
  `\\b(?:${FIND_VERBS})\\b(.*?)(?=[.,;:]|\\b(?:and|then|to|before|so)\\b|$)`,
  "gi",
);
/** A find verb in either case, so what follows it can be matched as lowercase. */
const FIND_VERB_CASED = FIND_VERBS.split("|")
  .map((v) => `[${v[0]!.toUpperCase()}${v[0]}]${v.slice(1)}`)
  .join("|");
/** Further verbs sharing the find verb's object: "locate, free and protect X". */
const SHARED_VERBS = new RegExp(
  `\\b(${FIND_VERB_CASED})(?:(?:\\s*,)?\\s+(?:and\\s+then|and|then)\\s+\\p{Ll}+(?:\\s+(?:back|down|out|up|over|home)\\b)?|\\s*,\\s*\\p{Ll}+)+`,
  "gu",
);

export function objectiveNeedsFind(
  situation: Record<string, unknown>,
): boolean {
  return FINDS.test(text(situation.primaryObjective));
}

/** Whether the objective asks the party to find this person: "Find Imani Rusk and persuade her". */
export function objectiveFinds(
  situation: Record<string, unknown>,
  name: string,
): boolean {
  const words = name.split(/\s+/).filter((w) => /^\p{Lu}/u.test(w));
  const objective = text(situation.primaryObjective).replace(
    SHARED_VERBS,
    "$1",
  );
  return [...objective.matchAll(FOUND)].some((m) => {
    const target = new Set<string>(m[1]!.match(/[\p{L}\p{N}-]+/gu));
    return words.some((w) => target.has(w));
  });
}

/** The place before the climax where the target is located, if one is marked. */
export function findBeatNode(s: Skeleton): SkeletonNode | undefined {
  return locationNodes(s).find(
    (n) => n.id === s.findAt && n.id !== s.climax.at,
  );
}

/** The skeleton with a find place before the climax; one it already has is kept. */
export function ensureFindBeat(s: Skeleton): Skeleton {
  if (findBeatNode(s)) return s;
  const findAt = pickFindPlace(s)?.id;
  return findAt ? { ...s, findAt } : s;
}

/**
 * The place just ahead of the final scene: on the quickest way in where there
 * is one, else a place that leads there, else the latest. Never a side trip,
 * which the party may skip, and the entry only when there is nowhere else.
 */
function pickFindPlace(s: Skeleton): SkeletonNode | undefined {
  const { ids, fastest } = climaxApproaches(s);
  const optional = new Set(sideTrips(s));
  const before = locationNodes(s).filter((n) => n.id !== s.climax.at);
  const rank = (n: SkeletonNode) =>
    n.role === "entry"
      ? 0
      : optional.has(n.id)
        ? 1
        : n.id === fastest
          ? 4
          : ids.includes(n.id)
            ? 3
            : 2;
  return before.reduce<SkeletonNode | undefined>(
    (best, n) =>
      !best ||
      rank(n) > rank(best) ||
      (rank(n) === rank(best) && n.act >= best.act)
        ? n
        : best,
    undefined,
  );
}

/**
 * Cast check: the NPC who is or holds the objective's target must be at the
 * find place (`holdsTarget: true`), or match `targetName` when supplied. An
 * unrelated resident at the same place does not satisfy this check (#6121).
 */
export function checkFindBeatCast(
  cast: Record<string, unknown>,
  s: Skeleton,
  names: ReadonlyMap<string, string>,
  targetName?: string,
): string[] {
  const node = findBeatNode(s);
  const place = node ? names.get(node.id) : undefined;
  if (!node || !place) return [];
  const npcsAtPlace = asArray(cast.npcs)
    .map(asRecord)
    .filter((n) => sameName(text(n.operatesAt), place));
  const hasTarget = npcsAtPlace.some(
    (n) =>
      n.holdsTarget === true ||
      Boolean(targetName && sameName(text(n.name), targetName)),
  );
  return hasTarget
    ? []
    : [
        `the objective's target is found at "${place}" (slot ${node.id}); write the person who is or holds it as an npc with "holdsTarget": true and "operatesAt": "${place}"`,
      ];
}
