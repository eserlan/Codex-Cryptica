/**
 * Structure for the one-pass route (#6099). No extra model call: code builds
 * a skeleton from the seeded random source, the prompt gives it to the model
 * as fixed slots, and the reply is checked and wired to it afterwards. A reply
 * that ignores a slot is told so on the existing retry; it never fails the run.
 */

import { asArray, asRecord } from "../llm-response-utils";
import type { Rng } from "../random-utils";
import type { AdventureScaleProfile } from "./adventure-scale";
import { buildRandomSkeleton, shapeLocationRange } from "./adventure-shapes";
import type { StageStructure } from "./adventure-scenario-graph";
import { type Skeleton, locationNodes } from "./adventure-skeleton";
import {
  applyStructureToCast,
  checkCastSlots,
  checkConsequenceSlots,
  climaxApproachesLine,
  slotNames,
  structureOf,
  unfilledSlots,
} from "./adventure-structure-slots";
import { travelCostLabel } from "./adventure-scenario-graph";

type Json = Record<string, unknown>;

/** The one-pass skeleton: the shape comes from the seed, the size from the places already chosen. */
export function buildOnePassSkeleton(
  profile: AdventureScaleProfile,
  knownPlaces: number,
  rng: Rng,
): Skeleton {
  const range = shapeLocationRange(profile);
  const locations = Math.min(range.max, Math.max(range.min, knownPlaces));
  const s = buildRandomSkeleton(profile.id, rng, { locations });
  // The prompt states this clock as the story's own, so its times are real.
  return { ...s, clock: { ...s.clock, moves: "time" } };
}

/** Schema line for each key location: the slot it fills. */
export const ONE_PASS_SLOT_FIELD =
  '"slot": "The slot id this place fills (from LOCKED STRUCTURE)",';

/** Schema field that says where each conclusion is found. */
export const ONE_PASS_STRUCTURE_FIELD = `"structure": {
    "discoveries": [
      { "conclusion": "A conclusion id from LOCKED STRUCTURE", "foundAt": ["Exact keyLocations names where it is found"], "opens": "Exact keyLocations name this unlocks, or empty string" }
    ]
  },`;

/** The prompt block: places, routes, clues, midpoint and climax, all fixed. */
export function onePassStructureBlock(s: Skeleton): string {
  const places = locationNodes(s)
    .map((n) => `- ${n.id} (${n.role}, act ${n.act}): ${n.purpose}`)
    .join("\n");
  const routes = s.links
    .map(
      (l) =>
        `- ${l.from} to ${l.to}: ${travelCostLabel(l.cost ?? 1, s.clock.unit)}${l.gatedBy ? `, locked until clue ${l.gatedBy} is found` : ""}`,
    )
    .join("\n");
  const conclusions = s.conclusions
    .map((k) => {
      const clues = s.clues
        .filter((c) => c.supports === k.id)
        .map(
          (c) =>
            `${c.id} at ${c.at}${c.foreshadowsMidpoint ? " (leads towards the midpoint)" : ""}`,
        )
        .join("; ");
      return `- ${k.id}: "${k.statement}". Clues: ${clues}.`;
    })
    .join("\n");
  const { kind, ref } = s.midpoint.trigger;
  const trigger =
    kind === "clue"
      ? `finding clue ${ref}`
      : kind === "conclusion"
        ? `working out conclusion ${ref}`
        : `this action: ${ref}`;
  const approaches = climaxApproachesLine(s);
  return `LOCKED STRUCTURE (fixed by code; fill it in, do not redesign it). The shape is "${s.shape}" and the clock is ${s.clock.length} ${s.clock.unit}.
Places: write exactly one keyLocations entry for each, set its "slot" to the slot id, and write no other place. Leave every "connectsTo" as [] and every "gatedBy" as ""; code fills them in. Set "isEntry" true only for the entry. Keep distances and travel times out of the descriptions.
${places}
Routes between places (fixed):
${routes}
Conclusions and where their clues are found: write one entry in "structure.discoveries" for each conclusion, with "foundAt" set to the exact names of the places at those slots, and name the place it unlocks in "opens" when a route above is locked until it. Say the same thing in every place it is found, and in the "discoveries" text name the places the clue is found at and the place it opens.
Each conclusion below is only the question it answers. Write its discovery as the specific answer for this adventure: who, what or where, in this premise's own terms, never the question itself.
${conclusions}
The climax happens at ${s.climax.at}: climaxSetPieces[0].location must be that place's name. The objective needs: ${s.climax.objectiveNeeds}.${approaches ? `\n${approaches}` : ""}
The midpoint is set off by ${trigger}, never by arriving somewhere.`;
}

export interface OnePassStructureResult {
  /** Key locations with the skeleton's entry and links written in, or the reply's own when slots are missing. */
  locations: unknown[];
  /** Links and costs for the graph; null when a slot is missing, so the reply's own links stand. */
  structure: StageStructure | null;
  /** Soft problems for the retry message. */
  problems: string[];
}

/**
 * Check a one-pass reply against its skeleton and write the skeleton's
 * links into it. A missing slot is a problem for the retry, never a failure.
 */
export function applyOnePassStructure(
  parsed: Json,
  locations: unknown[],
  skeleton: Skeleton,
): OnePassStructureResult {
  const cast: Json = { keyLocations: locations };
  const problems = checkCastSlots(cast, skeleton);
  if (unfilledSlots(cast, skeleton).length > 0) {
    return { locations, structure: null, problems };
  }
  const names = slotNames(cast);
  problems.push(
    ...checkConsequenceSlots(
      {
        discoveries: asArray(asRecord(parsed.structure).discoveries),
        climaxSetPieces: parsed.climaxSetPieces,
      },
      skeleton,
      names,
    ),
  );
  const applied = applyStructureToCast(cast, skeleton);
  return {
    locations: asArray(applied.keyLocations),
    structure: structureOf(skeleton, names),
    problems,
  };
}
