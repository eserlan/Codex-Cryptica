/**
 * Who each person is in conflict with. The cast stage says so in the story's
 * own terms; code keeps an answer only when it names someone else in the
 * cast. The factions' leads are a fallback, used for as few people as it
 * takes to connect the conflicts the scale asks for: writing them for
 * everyone set the whole cast against one person, whatever the story said.
 */

import { sameName, trimmedText as text } from "../adventure-name";

type Json = Record<string, unknown>;

const personAt = (npcs: readonly Json[], name: string) =>
  name ? npcs.findIndex((o) => sameName(text(o.name), name)) : -1;

/** A group number per person: people linked by conflicts, directly or not, share one. */
function conflictGroups(npcs: readonly Json[]): number[] {
  const group = npcs.map((_, i) => i);
  npcs.forEach((e, i) => {
    const j = personAt(npcs, text(e.opposes));
    if (j < 0) return;
    const [from, to] = [group[i]!, group[j]!];
    group.forEach((g, k) => {
      if (g === from) group[k] = to;
    });
  });
  return group;
}

const largest = (group: readonly number[]) =>
  Math.max(0, ...group.map((g) => group.filter((h) => h === g).length));

/**
 * The cast with every "opposes" settled. `written` is the cast as the model
 * wrote it, in the same order, since code may have renamed people since then.
 * `leads` maps a person slot to the name of their faction's opponent.
 */
export function settleOpposition(
  npcs: readonly Json[],
  written: readonly Json[],
  leads: ReadonlyMap<string, string>,
  minActors: number,
): Json[] {
  const settled = npcs.map((e, i): Json => {
    if (!leads.has(text(e.slot))) return e;
    const answer = text(e.opposes);
    const target = answer
      ? npcs.findIndex(
          (o, j) =>
            sameName(text(o.name), answer) ||
            sameName(text(written[j]?.name), answer) ||
            text(o.slot) === answer,
        )
      : -1;
    const known = target >= 0 && target !== i;
    return { ...e, opposes: known ? text(npcs[target]!.name) : "" };
  });
  const enough = Math.min(minActors, npcs.length);
  for (const [i, e] of settled.entries()) {
    const group = conflictGroups(settled);
    if (largest(group) >= enough) break;
    const lead = leads.get(text(e.slot)) ?? "";
    const j = personAt(settled, lead);
    // Two people already linked gain nothing from another line between them.
    if (j >= 0 && group[i] !== group[j] && !text(e.opposes))
      settled[i] = { ...e, opposes: lead };
  }
  return settled;
}
