/**
 * Deterministic Stage 2 cast repair and opposition-web topology helpers (#6425).
 *
 * Merges same-list duplicate `keyLocations` or `npcs` whose normalised names
 * match (`normName(a) === normName(b)`), rewrites cast references without
 * introducing self-loops or self-opposition, and shares undirected `opposes`
 * component helpers across Stage 2, Stage 3, assembly, and Horizon patching.
 */

import {
  normName,
  trimmedText as text,
  trimmedTexts as texts,
} from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";
import { deliveryOf } from "./adventure-delivery";
import type { AdventurePlan } from "./adventure-plan";
import { type Skeleton, locationNodes } from "./adventure-skeleton";
import { npcHolderName } from "./adventure-staged-route-hints";

type Json = Record<string, unknown>;

/** Sizes of every connected component in an undirected `opposes` adjacency map. */
export function opposesComponentSizes(
  adj: ReadonlyMap<string, ReadonlySet<string>>,
): number[] {
  const seen = new Set<string>();
  const sizes: number[] = [];
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    let size = 0;
    const stack = [start];
    seen.add(start);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      size++;
      for (const next of adj.get(cur) ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
    sizes.push(size);
  }
  return sizes;
}

/** Whether any connected component of `opposes` links at least 3 actors. */
export function hasThreeActorWeb(
  adj: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  return opposesComponentSizes(adj).some((size) => size >= 3);
}

/**
 * Whether `opposes` forms at least two separate rivalry pairs (each size >= 2)
 * without reaching a 3+ actor component.
 */
export function hasSeparateRivalryPairs(
  adj: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  return (
    !hasThreeActorWeb(adj) &&
    opposesComponentSizes(adj).filter((size) => size >= 2).length >= 2
  );
}

interface IndexedEntry {
  entry: Json;
  index: number;
}

const SKIPPED_STRING_FILL = new Set([
  "name",
  "slot",
  "connectsTo",
  "isEntry",
  "act",
  "holdsTarget",
]);

function countNonEmptyStringFields(entry: Json): number {
  return Object.values(entry).filter(
    (v) => typeof v === "string" && v.trim().length > 0,
  ).length;
}

function stage1FixedNames(situation: Json): {
  places: string[];
  people: string[];
} {
  const villain = text(situation.villain);
  const keyPeople = asArray(situation.keyPeople)
    .map((p) => text(asRecord(p).name))
    .filter(Boolean);
  const namedPeople = new Set(
    [villain, ...keyPeople].map(normName).filter(Boolean),
  );
  const rawAssets = asArray(situation.assets).map(asRecord);
  const assetPlaces = rawAssets
    .map((a) => text(a.place))
    .filter((p) => p && !namedPeople.has(normName(p)));
  const placeSet = new Set(assetPlaces.map(normName));
  const assetHolders = rawAssets
    .filter((a) => text(a.holderKind).toLowerCase() !== "thing")
    .map((a) => npcHolderName(text(a.heldBy)))
    .filter((h) => h && !placeSet.has(normName(h)));
  const delivery = deliveryOf(situation);
  return {
    places: [...assetPlaces, delivery?.to ?? "", delivery?.from ?? ""].filter(
      Boolean,
    ),
    people: [villain, ...keyPeople, ...assetHolders].filter(Boolean),
  };
}

function stage1Match(
  name: string,
  fixed: readonly string[],
): { tier: 0 | 1 | 2; canonical: string } {
  const exact = fixed.find((f) => f === name);
  if (exact) return { tier: 0, canonical: exact };
  const key = normName(name);
  const byNorm = key ? fixed.find((f) => normName(f) === key) : undefined;
  return byNorm ? { tier: 1, canonical: byNorm } : { tier: 2, canonical: name };
}

function compareSortTuples(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) {
    const diff = a[i]! - b[i]!;
    if (diff !== 0) return diff;
  }
  return 0;
}

function locationSortTuple(
  item: IndexedEntry,
  fixedPlaces: readonly string[],
  validSlots: ReadonlySet<string>,
): number[] {
  return [
    stage1Match(text(item.entry.name), fixedPlaces).tier,
    validSlots.has(text(item.entry.slot)) ? 0 : 1,
    item.entry.isEntry === true ? 0 : 1,
    -countNonEmptyStringFields(item.entry),
    -text(item.entry.description).length,
    item.index,
  ];
}

function compareLocationItems(
  a: IndexedEntry,
  b: IndexedEntry,
  fixedPlaces: readonly string[],
  validSlots: ReadonlySet<string>,
): number {
  return compareSortTuples(
    locationSortTuple(a, fixedPlaces, validSlots),
    locationSortTuple(b, fixedPlaces, validSlots),
  );
}

function npcSlotTier(
  entry: Json,
  validSlots: ReadonlySet<string>,
  planNameBySlot: ReadonlyMap<string, string>,
): 0 | 1 | 2 {
  const slot = text(entry.slot);
  if (!validSlots.has(slot)) return 2;
  const planned = planNameBySlot.get(slot);
  return planned && normName(planned) === normName(text(entry.name)) ? 0 : 1;
}

function compareNpcItems(
  a: IndexedEntry,
  b: IndexedEntry,
  fixedPeople: readonly string[],
  validSlots: ReadonlySet<string>,
  planNameBySlot: ReadonlyMap<string, string>,
): number {
  const tierA = stage1Match(text(a.entry.name), fixedPeople).tier;
  const tierB = stage1Match(text(b.entry.name), fixedPeople).tier;
  if (tierA !== tierB) return tierA - tierB;
  const slotA = npcSlotTier(a.entry, validSlots, planNameBySlot);
  const slotB = npcSlotTier(b.entry, validSlots, planNameBySlot);
  if (slotA !== slotB) return slotA - slotB;
  const fieldsDiff =
    countNonEmptyStringFields(b.entry) - countNonEmptyStringFields(a.entry);
  if (fieldsDiff !== 0) return fieldsDiff;
  return a.index - b.index;
}

function resolvedSlot(
  ordered: readonly Json[],
  validSlots: ReadonlySet<string>,
): string | undefined {
  const valid = ordered.map((e) => text(e.slot)).find((s) => validSlots.has(s));
  if (valid) return valid;
  const nonEmpty = ordered.map((e) => text(e.slot)).find(Boolean);
  if (nonEmpty) return nonEmpty;
  return ordered.some((e) => "slot" in e) ? "" : undefined;
}

function fillEmptyStringFields(winner: Json, losers: readonly Json[]): Json {
  const out: Json = { ...winner };
  for (const loser of losers) {
    for (const [key, value] of Object.entries(loser)) {
      if (SKIPPED_STRING_FILL.has(key)) continue;
      if (typeof value === "string" && value.trim() && !text(out[key])) {
        out[key] = value;
      }
    }
  }
  return out;
}

function dedupeConnectsTo(
  targets: readonly string[],
  selfName: string,
  winnerByNorm: ReadonlyMap<string, string>,
): string[] {
  const selfNorm = normName(selfName);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of targets) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = normName(trimmed);
    const rewritten = winnerByNorm.get(key) ?? trimmed;
    const rewrittenKey = normName(rewritten);
    if (!rewrittenKey || rewrittenKey === selfNorm || seen.has(rewrittenKey)) {
      continue;
    }
    seen.add(rewrittenKey);
    out.push(rewritten);
  }
  return out;
}

function mergeLocationGroup(
  sorted: readonly IndexedEntry[],
  fixedPlaces: readonly string[],
  validSlots: ReadonlySet<string>,
): { entry: Json; canonicalName: string } {
  const ordered = sorted.map((s) => s.entry);
  const [winner, ...losers] = ordered as [Json, ...Json[]];
  const canonicalName = stage1Match(text(winner.name), fixedPlaces).canonical;
  const out = fillEmptyStringFields(winner, losers);
  out.name = canonicalName;
  const slot = resolvedSlot(ordered, validSlots);
  if (slot !== undefined) out.slot = slot;
  if (ordered.some((e) => e.isEntry === true)) out.isEntry = true;
  if (out.act === undefined || out.act === null || out.act === "") {
    const fallbackAct = losers.find(
      (l) => l.act !== undefined && l.act !== null && l.act !== "",
    )?.act;
    if (fallbackAct !== undefined) out.act = fallbackAct;
  }
  const hasConnectsTo = ordered.some((e) => Array.isArray(e.connectsTo));
  if (hasConnectsTo) {
    out.connectsTo = dedupeConnectsTo(
      ordered.flatMap((e) => texts(e.connectsTo)),
      canonicalName,
      new Map(),
    );
  }
  return { entry: out, canonicalName };
}

function mergeNpcGroup(
  sorted: readonly IndexedEntry[],
  fixedPeople: readonly string[],
  validSlots: ReadonlySet<string>,
): { entry: Json; canonicalName: string } {
  const ordered = sorted.map((s) => s.entry);
  const [winner, ...losers] = ordered as [Json, ...Json[]];
  const canonicalName = stage1Match(text(winner.name), fixedPeople).canonical;
  const out = fillEmptyStringFields(winner, losers);
  out.name = canonicalName;
  const slot = resolvedSlot(ordered, validSlots);
  if (slot !== undefined) out.slot = slot;
  if (ordered.some((e) => e.holdsTarget === true)) out.holdsTarget = true;
  return { entry: out, canonicalName };
}

function mergeDuplicateList(
  rawList: unknown,
  validSlots: ReadonlySet<string>,
  compare: (a: IndexedEntry, b: IndexedEntry) => number,
  mergeGroup: (sorted: readonly IndexedEntry[]) => {
    entry: Json;
    canonicalName: string;
  },
): {
  entries: Json[];
  merged: boolean;
  winnerByNorm: Map<string, string>;
} {
  const entries = asArray(rawList).map(asRecord);
  const groups = new Map<string, IndexedEntry[]>();
  entries.forEach((entry, index) => {
    const key = normName(text(entry.name));
    if (!key) return;
    const list = groups.get(key) ?? [];
    list.push({ entry, index });
    groups.set(key, list);
  });

  const winnerByNorm = new Map<string, string>();
  const replacements = new Map<number, Json>();
  const dropped = new Set<number>();

  for (const [key, items] of groups.entries()) {
    if (items.length < 2) continue;
    const distinctSlots = new Set(
      items
        .map((item) => text(item.entry.slot))
        .filter((slot) => validSlots.has(slot)),
    );
    if (distinctSlots.size >= 2) continue;
    const sorted = [...items].sort(compare);
    const { entry, canonicalName } = mergeGroup(sorted);
    const keepIndex = Math.min(...items.map((item) => item.index));
    replacements.set(keepIndex, entry);
    for (const item of items) {
      if (item.index !== keepIndex) dropped.add(item.index);
    }
    winnerByNorm.set(key, canonicalName);
  }

  if (replacements.size === 0) {
    return { entries, merged: false, winnerByNorm };
  }

  const nextEntries: Json[] = [];
  entries.forEach((entry, index) => {
    if (dropped.has(index)) return;
    nextEntries.push(replacements.get(index) ?? entry);
  });
  return { entries: nextEntries, merged: true, winnerByNorm };
}

function rewriteNpcReferences(
  npc: Json,
  locWinnerByNorm: ReadonlyMap<string, string>,
  npcWinnerByNorm: ReadonlyMap<string, string>,
): Json {
  let next = npc;
  if (locWinnerByNorm.size > 0) {
    const base = text(npc.operatesAt);
    const baseWinner = base ? locWinnerByNorm.get(normName(base)) : undefined;
    if (baseWinner && baseWinner !== base) {
      next = { ...next, operatesAt: baseWinner };
    }
  }
  if (npcWinnerByNorm.size > 0) {
    const opp = text(next.opposes);
    const oppWinner = opp ? (npcWinnerByNorm.get(normName(opp)) ?? opp) : "";
    if (opp && normName(oppWinner) === normName(text(next.name))) {
      next = { ...next, opposes: "" };
    } else if (opp && oppWinner !== opp) {
      next = { ...next, opposes: oppWinner };
    }
  }
  return next;
}

function rewriteCastReferences(
  locations: readonly Json[],
  npcs: readonly Json[],
  locWinnerByNorm: ReadonlyMap<string, string>,
  npcWinnerByNorm: ReadonlyMap<string, string>,
): { keyLocations: Json[]; npcs: Json[] } {
  const keyLocations =
    locWinnerByNorm.size === 0
      ? [...locations]
      : locations.map((loc) =>
          Array.isArray(loc.connectsTo)
            ? {
                ...loc,
                connectsTo: dedupeConnectsTo(
                  texts(loc.connectsTo),
                  text(loc.name),
                  locWinnerByNorm,
                ),
              }
            : loc,
        );
  return {
    keyLocations,
    npcs: npcs.map((npc) =>
      rewriteNpcReferences(npc, locWinnerByNorm, npcWinnerByNorm),
    ),
  };
}

/**
 * Merge same-list `normName`-equal duplicate `keyLocations` and `npcs` without
 * mutating `cast`, returning the original `cast` reference when no group merged.
 */
export function mergeDuplicateCastEntries(
  cast: Json,
  situation: Json,
  skeleton: Skeleton,
  plan?: AdventurePlan,
): Json {
  const { places: fixedPlaces, people: fixedPeople } =
    stage1FixedNames(situation);
  const validLocSlots = new Set(locationNodes(skeleton).map((n) => n.id));
  const validNpcSlots = new Set((plan?.npcs ?? []).map((p) => p.id));
  const planNameBySlot = new Map(
    (plan?.npcs ?? []).flatMap((p) =>
      p.name ? [[p.id, p.name] as const] : [],
    ),
  );

  const locResult = mergeDuplicateList(
    cast.keyLocations,
    validLocSlots,
    (a, b) => compareLocationItems(a, b, fixedPlaces, validLocSlots),
    (sorted) => mergeLocationGroup(sorted, fixedPlaces, validLocSlots),
  );
  const npcResult = mergeDuplicateList(
    cast.npcs,
    validNpcSlots,
    (a, b) => compareNpcItems(a, b, fixedPeople, validNpcSlots, planNameBySlot),
    (sorted) => mergeNpcGroup(sorted, fixedPeople, validNpcSlots),
  );

  if (!locResult.merged && !npcResult.merged) return cast;

  const rewritten = rewriteCastReferences(
    locResult.entries,
    npcResult.entries,
    locResult.winnerByNorm,
    npcResult.winnerByNorm,
  );
  return {
    ...cast,
    keyLocations: rewritten.keyLocations,
    npcs: rewritten.npcs,
  };
}
