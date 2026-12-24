/**
 * The plan's facts as the later stages need them, with the cast's names on:
 * who is met where, and what the party can have before the final scene. The
 * consequences stage and the consistency review are given the same block, so
 * a beat cannot use someone the party has not met yet.
 */

import { findBeatNode } from "./adventure-find-target";
import type { AdventurePlan, PlanNpc } from "./adventure-plan";
import type { SlotNames } from "./adventure-structure-slots";

const quoted = (names: readonly string[]) =>
  names.map((n) => `"${n}"`).join(", ");

/** `places` and `people` map the plan's slots to the names the cast gave them. */
export function storyFactsBlock(
  plan: AdventurePlan,
  places: SlotNames,
  people: SlotNames,
  midpoint?: string,
): string {
  const { climax } = plan.skeleton;
  const find = findBeatNode(plan.skeleton);
  const final = places.get(climax.at) ?? climax.at;
  const named = (keep: (p: PlanNpc) => boolean) =>
    plan.npcs.filter(keep).flatMap((p) => people.get(p.id) ?? []);
  const atClimax = named((p) => p.home === climax.at);
  const found = find ? named((p) => !!p.part && p.home === find.id) : [];
  const { delivery } = plan;
  const lines = [
    ...(midpoint ? [midpoint] : []),
    ...(delivery && find
      ? [
          `The party takes "${delivery.what}" at "${places.get(find.id) ?? find.id}" and brings it to "${final}". The climax is that delivery, never the taking, and nobody has "${delivery.what}" at "${final}" before the party brings it. A beat or midpoint that uses "${delivery.what}" must come after the party has taken it, and an earlier one may not need it. The climax must say what the party can still do if they arrive without it.`,
        ]
      : []),
    ...(atClimax.length
      ? [
          `First met in person in the final scene, at "${final}": ${quoted(atClimax)}. They can act from afar before that, but no clue, escalation beat or midpoint may need the party to have met them, or to have something only they hold.`,
        ]
      : []),
    ...(find && found.length
      ? [
          `The party finds ${quoted(found)} at "${places.get(find.id) ?? find.id}", not at "${final}", and can bring them along from there. Nothing before that may need them or what they hold.`,
          `The party can also reach "${final}" without going there. The climax must say what changes if they arrive without ${quoted(found)}.`,
        ]
      : []),
  ];
  return lines.length
    ? `\nWHO IS WHERE (fixed). These facts win over anything written earlier, the midpoint turn included:\n${lines.map((l) => `- ${l}`).join("\n")}\n`
    : "";
}
