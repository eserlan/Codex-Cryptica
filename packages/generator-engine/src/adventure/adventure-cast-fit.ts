/**
 * Fits the cast stage's reply to the plan where code can do it safely, so a
 * near miss does not cost the whole staged adventure: extra people are dropped
 * (#6253) and places the situation fixed are never overwritten (#6254).
 */

import { normName, sameName, trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";
import type { AdventurePlan } from "./adventure-plan";
import { withFixedNames } from "./adventure-plan-cast";
import { namesBySlot } from "./adventure-structure-slots";

type Json = Record<string, unknown>;

/** The place slot free to take the name fixed for `id`, following names the cast put on each other's slots. */
function freePlaceSlot(
  id: string,
  given: ReadonlyMap<string, string>,
  fixed: ReadonlyMap<string, string>,
): string {
  const seen = new Set<string>();
  let slot = id;
  while (!seen.has(slot)) {
    seen.add(slot);
    const name = given.get(slot);
    const owner = [...fixed].find(([, f]) => name && sameName(f, name))?.[0];
    if (!owner) break;
    slot = owner;
  }
  return slot;
}

/**
 * Fixed place names no card carries, each with a slot of its own to take it:
 * the one its moved name left free, else any card that is not a fixed place.
 */
function leftOutPlaces(
  cast: Json,
  fixed: ReadonlyMap<string, string>,
): Map<string, string> {
  const given = namesBySlot(cast.keyLocations);
  const names = asArray(cast.keyLocations).map((e) => text(asRecord(e).name));
  const spare = [...given]
    .filter(([, n]) => ![...fixed.values()].some((name) => sameName(n, name)))
    .map(([slot]) => slot);
  const placed = new Map<string, string>();
  for (const [id, name] of fixed) {
    if (names.some((n) => sameName(n, name))) continue;
    const own = freePlaceSlot(id, given, fixed);
    const slot = placed.has(own) ? spare.find((s) => !placed.has(s)) : own;
    if (slot) placed.set(slot, name);
  }
  return placed;
}

/**
 * The cast with every place the situation fixed on a card (#6254). A card that
 * already has one of those names keeps it, whatever its slot, so its text still
 * fits; a name left out goes to the slot that is then free.
 */
export const withFixedPlaces = (
  cast: Json,
  fixed: ReadonlyMap<string, string>,
): Json => {
  const given = namesBySlot(cast.keyLocations);
  // On its own slot, perhaps worded a little differently, and exactly nowhere else.
  const own = [...fixed].filter(
    ([id, name]) =>
      sameName(given.get(id) ?? "", name) &&
      ![...given.values()].some((n) => normName(n) === normName(name)),
  );
  return withFixedNames(
    cast,
    "keyLocations",
    new Map([...own, ...leftOutPlaces(cast, fixed)]),
  );
};

/** Fixed places the cast wrote no card for: soft, as code can only rename one. */
export const leftOutPlaceProblems = (
  cast: Json,
  fixed: ReadonlyMap<string, string>,
): string[] =>
  [...leftOutPlaces(cast, fixed)].map(
    ([slot, name]) =>
      `"${name}" has no keyLocations card; make slot ${slot} that place, with its name and a description to match`,
  );

/** The entries on a person's slot, and the one that has the name the plan gave them. */
function entriesFor(
  entries: readonly Json[],
  p: AdventurePlan["npcs"][number],
) {
  const own = entries.filter((e) => text(e.slot) === p.id);
  const named = own.find((e) => p.name && sameName(text(e.name), p.name));
  return { own, named };
}

/**
 * Slots written more than once with no planned name to tell which entry is
 * right: soft, so the retry chooses before {@link withoutExtraPeople} keeps
 * the first.
 */
export function doubledPeopleProblems(
  cast: Json,
  plan: AdventurePlan,
): string[] {
  const entries = asArray(cast.npcs).map(asRecord);
  return plan.npcs.flatMap((p) => {
    const { own, named } = entriesFor(entries, p);
    return own.length > 1 && !named
      ? [
          `person slot ${p.id} is used ${own.length} times; keep only the entry that fits that person`,
        ]
      : [];
  });
}

/**
 * The cast without entries that are nobody in the plan, usually its factions,
 * and without second entries for one person (#6253). Done when everyone planned
 * is there or the cast is over the limit; otherwise an extra may be standing in
 * for someone, so it is left for the retry.
 */
export function withoutExtraPeople(
  cast: Json,
  plan: AdventurePlan,
  maxNpcs: number,
): Json {
  const entries = asArray(cast.npcs).map(asRecord);
  const planned = plan.npcs.flatMap((p) => {
    const { own, named } = entriesFor(entries, p);
    return named ?? own[0] ?? [];
  });
  return planned.length === plan.npcs.length || entries.length > maxNpcs
    ? { ...cast, npcs: entries.filter((e) => planned.includes(e)) }
    : cast;
}
