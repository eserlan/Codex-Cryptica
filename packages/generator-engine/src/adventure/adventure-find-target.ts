/**
 * The "find it" beat (#6099). When the objective asks the party to find,
 * rescue or recover someone or something, a place before the climax must be
 * where that target is located or caught up with; otherwise the adventure
 * jumps from "they are loose" to "they are captured" with no scene between.
 * The skeleton marks that place with a purpose that starts with "Find:".
 */

import { asArray, asRecord } from "../llm-response-utils";
import { sameName, trimmedText as text } from "../adventure-name";
import { type Skeleton, type SkeletonNode } from "./adventure-skeleton";

/** Verbs in the objective that mean a target must be located first. */
const FIND_VERBS =
  /\b(find|finds|locate|rescue|recover|retrieve|track down|catch up with|free)\b/i;

export const FIND_PURPOSE_PREFIX = "Find:";

export function objectiveNeedsFind(
  situation: Record<string, unknown>,
): boolean {
  return FIND_VERBS.test(text(situation.primaryObjective));
}

const isFindPlace = (n: SkeletonNode) =>
  n.kind === "location" &&
  n.purpose.trim().toLowerCase().startsWith(FIND_PURPOSE_PREFIX.toLowerCase());

/** The place before the climax where the target is located, if one is marked. */
export function findBeatNode(s: Skeleton): SkeletonNode | undefined {
  return s.nodes.find((n) => isFindPlace(n) && n.id !== s.climax.at);
}

const stripMarker = (purpose: string) =>
  purpose.replace(/^\s*find:\s*/i, "").trim();

/**
 * The skeleton with exactly one find place before the climax. The first valid
 * marker the model gave is kept and every other marker (extra ones, or one on
 * the climax) is removed; with no valid marker, the latest place before the
 * climax is marked, so the party meets the target just ahead of the final scene.
 */
export function ensureFindBeat(s: Skeleton): Skeleton {
  const keep = findBeatNode(s) ?? pickFindPlace(s);
  const marked = s.nodes.filter(isFindPlace).length;
  if (!keep) return s;
  if (findBeatNode(s) === keep && marked === 1) return s;
  return {
    ...s,
    nodes: s.nodes.map((n) => {
      if (n.id === keep.id) {
        return isFindPlace(n)
          ? n
          : {
              ...n,
              purpose:
                `${FIND_PURPOSE_PREFIX} the party locates or catches up with what the objective asks them to find. ${n.purpose}`.trim(),
            };
      }
      return isFindPlace(n) ? { ...n, purpose: stripMarker(n.purpose) } : n;
    }),
  };
}

function pickFindPlace(s: Skeleton): SkeletonNode | undefined {
  const before = s.nodes.filter(
    (n) => n.kind === "location" && n.id !== s.climax.at,
  );
  const pool = before.filter((n) => n.role !== "entry");
  const candidates = pool.length > 0 ? pool : before;
  if (candidates.length === 0) return undefined;
  return candidates.reduce((best, n) => (n.act >= best.act ? n : best));
}

/** Structure-stage rule, added only when the objective needs a find beat. */
export const FIND_BEAT_RULE = `- The objective asks the party to find, rescue or recover someone or something. Exactly one place before the climax (never the objective place) must be where they are located or caught up with: start that place's "purpose" with "${FIND_PURPOSE_PREFIX}" and say who or what is found there.`;

/** Cast check: someone who holds or is the target must be at the find place. */
export function checkFindBeatCast(
  cast: Record<string, unknown>,
  s: Skeleton,
  names: ReadonlyMap<string, string>,
): string[] {
  const node = findBeatNode(s);
  const place = node ? names.get(node.id) : undefined;
  if (!node || !place) return [];
  const here = asArray(cast.npcs)
    .map(asRecord)
    .some((n) => sameName(text(n.operatesAt), place));
  return here
    ? []
    : [
        `the objective's target is found at "${place}" (slot ${node.id}); write the person who is or holds it as an npc whose "operatesAt" is "${place}"`,
      ];
}
