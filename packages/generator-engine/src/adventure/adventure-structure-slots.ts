/**
 * Fixed slots from the skeleton (#6099): what Stages 2 and 3 are told, how
 * their answers are checked against it, and how the skeleton's links, clue
 * places and climax are written into their output. One home per fact: the
 * skeleton owns structure, the stages own prose.
 */

import { shortcutOpensAt } from "./adventure-free-shortcut";
import { finaleReasonLine } from "./adventure-finale-reason";
import { longDelay } from "./adventure-skeleton-quality";
import { asArray, asRecord } from "../llm-response-utils";
import {
  sameName,
  trimmedText as text,
  trimmedTexts as texts,
} from "../adventure-name";
import {
  type AdventureShapeLabel,
  type StageStructure,
  singularUnit,
  travelCostLabel,
} from "./adventure-scenario-graph";
import {
  type AdventureClockSpec,
  type AdventureClockStepMark,
  type AdventureRouteEntry,
  type AdventureRouteStatus,
  type AdventureRouteSummary,
} from "./adventure-scenario-types";
import { checkFindBeatCast, findBeatNode } from "./adventure-find-target";
import { turnSpends } from "./adventure-midpoint-clock";
import { SKELETON_SHAPES } from "./adventure-shapes";
import {
  type Skeleton,
  type SkeletonLink,
  locationNodes,
} from "./adventure-skeleton";
import {
  hasTravelTimes,
  climaxApproaches,
  entryNode,
  isWayPastLock,
  reachableFrom,
  shortestRouteCost,
  skeletonAdjacency,
  travelLinks,
  wayPastLock,
} from "./adventure-skeleton-graph";

type Json = Record<string, unknown>;

/** Skeleton slot id to the name the cast gave it. */
export type SlotNames = ReadonlyMap<string, string>;

/** Names the cast gave each slot, read from the `slot` field of its entries. */
export function slotNames(cast: Json): Map<string, string> {
  return namesBySlot(cast.keyLocations);
}

/** The first name given to each slot in a list of entries with "slot" and "name". */
export function namesBySlot(list: unknown): Map<string, string> {
  const names = new Map<string, string>();
  for (const entry of asArray(list)) {
    const e = asRecord(entry);
    const slot = text(e.slot);
    const name = text(e.name);
    if (slot && name && !names.has(slot)) names.set(slot, name);
  }
  return names;
}

/** The map with every road walkable both ways, as the Routes table prints it. */
const asWalked = (s: Skeleton): Skeleton => ({ ...s, links: travelLinks(s) });

export const nameOf = (names: SlotNames, id: string) => names.get(id) ?? id;

/** The name the cast gave the place where a clue is found. */
function holderName(names: SlotNames, id: string): string {
  return nameOf(names, id) || id;
}

/** How far apart the places are, so nobody puts a two-hour walk inside one small town (#6302). */
function distanceLine(s: Skeleton): string {
  if (s.clock.local) {
    return "\n- Every place is in or around one settlement, at most a few hours' walk from the others. Each is still a separate site, never two rooms of one building.";
  }
  const costs = s.links.flatMap((l) => (l.cost && l.cost > 0 ? [l.cost] : []));
  if (!hasTravelTimes(s) || costs.length < s.links.length || !costs.length) {
    return "";
  }
  const { unit, unitLasts } = s.clock;
  const lasts = unitLasts
    ? ` (each ${singularUnit(unit)} lasts ${unitLasts})`
    : "";
  return `\n- Linked places are at least ${travelCostLabel(Math.min(...costs), unit)} apart${lasts}; the links above give each time. Each place is a separate site that far from the next, never two rooms of one building or two corners of one village, and never under or inside another. If the story already puts two close together, describe what makes the way slow: checkpoints, crowds, a search or a hard climb.`;
}

/** What has to happen before a locked or closed link opens. */
function opensWhen(s: Skeleton, names: SlotNames, l: SkeletonLink): string {
  const opensAt = shortcutOpensAt(s, l);
  return opensAt
    ? `the party has been to "${nameOf(names, opensAt)}"`
    : `clue ${l.gatedBy} is found`;
}

/** What Stage 2 is told of a link that is locked or closed. */
function castLockNote(s: Skeleton, l: SkeletonLink): string {
  const opensAt = shortcutOpensAt(s, l);
  if (opensAt) {
    return ` (the direct way, closed until the party has been to ${opensAt}; say what in the story closes it and what at ${opensAt} opens it)`;
  }
  return l.gatedBy ? ` (locked until clue ${l.gatedBy} is found)` : "";
}

/** Stage 2 message block: one slot per place, plus the fixed links between them. */
export function castStructureBlock(s: Skeleton): string {
  const places = locationNodes(s)
    .map((n) => `- ${n.id} (${n.role}, act ${n.act}): ${n.purpose}`)
    .join("\n");
  const links = travelLinks(s)
    .map((l) => {
      const arrow = l.twoWay ? "↔" : "→";
      const lock = castLockNote(s, l);
      const long = isWayPastLock(s, l)
        ? " (another way in, slower and not locked; say what it is, such as a roof or a drain)"
        : l.long
          ? " (the long way round)"
          : "";
      const time =
        hasTravelTimes(s) && l.cost
          ? `, ${travelCostLabel(l.cost, s.clock.unit)}`
          : "";
      return `- ${l.from} ${arrow} ${l.to}${time}${long}${lock}`;
    })
    .join("\n");
  const linksBlock = links
    ? `\n- The links between places are fixed. Leave every "connectsTo" as [] and every "gatedBy" as ""; code fills them in. Set "isEntry" true only for the entry. Do not describe connections between places that are not listed here, and do not describe locked links as open or passable:\n${links}`
    : `\n- The links between places are fixed. Leave every "connectsTo" as [] and every "gatedBy" as ""; code fills them in. Set "isEntry" true only for the entry.`;
  const find = findBeatNode(s);
  const findLine = find
    ? `\n- The objective's target is found at ${find.id}. Write the person who is it, or who holds it, as an npc with "holdsTarget": true and "operatesAt" set to that place's name, so the party can reach them before the climax.`
    : "";
  return `
LOCKED STRUCTURE. The shape is "${s.shape}"${hasTravelTimes(s) ? ` and the clock is ${s.clock.length} ${s.clock.unit}` : ""}. This is fixed by an earlier step; fill it in, do not redesign it.
- Write exactly one keyLocations entry for each of these places, and set its "slot" to the slot id. Do not write any other place:
${places}${linksBlock}
- The entry is the place where "coldOpen" happens: its description must match what the party sees there. If "midpointTurn" depends on a site of its own, such as a bridge or causeway, describe that site as part of the place it belongs to.
- Keep travel out of the descriptions: do not say how far or how long it is between places.${distanceLine(s)}${findLine}${finaleReasonLine(s, s.climax.at)}
`;
}

/** Prompt line listing every climax approach and marking the fastest route. */
export function climaxApproachesLine(s: Skeleton, names?: SlotNames): string {
  const { ids, fastest } = climaxApproaches(asWalked(s));
  if (!ids.length) return "";
  const fmt = (id: string) =>
    `${names ? `"${nameOf(names, id)}"` : id}${id === fastest ? " (fastest route)" : ""}`;
  const ordered = fastest
    ? [fastest, ...ids.filter((id) => id !== fastest)]
    : ids;
  const climax = names ? `"${nameOf(names, s.climax.at)}"` : s.climax.at;
  const tail =
    ids.length > 1
      ? " Do not describe arrival as coming from only some of these; you may leave arrival out because the Routes table covers it."
      : "";
  return `${names ? "- " : ""}Places linking into ${climax}: ${ordered.map(fmt).join(", ")}.${tail}`;
}

/** Stage 3 message block: one discovery per conclusion, at fixed places. */
export function consequencesStructureBlock(
  s: Skeleton,
  names: SlotNames,
): string {
  const lines = s.conclusions.map((k) => {
    const found = foundAtFor(s, names, k.id).join(", ");
    const lock = lockedLinkFor(s, k.id);
    const opens = opensFor(s, names, k.id);
    const foreshadows = foreshadowsFor(s, k.id);
    const opensClause = opens
      ? lock && !isGatedNode(s, lock.to)
        ? ` It opens the locked route "${opens}", which is closed until the party learns this.`
        : ` It opens "${opens}", which is locked until the party learns this.`
      : "";
    return `- conclusion ${k.id}: "${k.statement}". Found at: ${found}.${opensClause}${foreshadows ? " It leads towards the midpoint." : ""}`;
  });
  const approaches = climaxApproachesLine(s, names);
  return `
LOCKED STRUCTURE. Fixed by an earlier step; fill it in, do not redesign it.
- Write exactly one discovery for each conclusion, set its "conclusion" to the id, and set "foundAt" to exactly the names listed (spelled exactly). Do not write any other discovery. Say the same thing in every place it is found; do not restate it in other sections.
${lines.join("\n")}
- climaxSetPieces[0].location must be "${nameOf(names, s.climax.at)}". The objective needs: ${s.climax.objectiveNeeds}.${finaleReasonLine(s, `"${nameOf(names, s.climax.at)}"`)}${approaches ? `\n${approaches}` : ""}
- The midpoint is set off by ${triggerText(s)}. Do not set it off by arriving somewhere.
`;
}

function triggerText(s: Skeleton): string {
  const { kind, ref } = s.midpoint.trigger;
  if (kind === "clue") return `finding clue ${ref}`;
  if (kind === "conclusion") return `working out conclusion ${ref}`;
  return `this action: ${ref}`;
}

const cluesFor = (s: Skeleton, conclusionId: string) =>
  s.clues.filter((c) => c.supports === conclusionId);

/** Whether the party can walk there from the entry by open roads, short of passing the climax. */
function hasOpenWayIn(s: Skeleton, nodeId: string): boolean {
  const entry = entryNode(s);
  if (!entry) return false;
  const open = skeletonAdjacency(asWalked(s), (l) => !l.gatedBy);
  return reachableFrom(open, entry.id, s.climax.at).has(nodeId);
}

/**
 * Whether a place is locked, not just one road to it. Every road can be walked
 * both ways, so a road that leaves the place may also be an open way in (#6438).
 */
function isGatedNode(s: Skeleton, nodeId: string): boolean {
  const inbound = s.links.filter((l) => l.to === nodeId);
  return (
    inbound.length > 0 &&
    inbound.every((l) => Boolean(l.gatedBy)) &&
    !hasOpenWayIn(s, nodeId)
  );
}

function lockedLinkFor(s: Skeleton, id: string): SkeletonLink | undefined {
  const keys = new Set(cluesFor(s, id).map((c) => c.id));
  return travelLinks(s).find(
    (l) => l.gatedBy && !l.closedShortcut && keys.has(l.gatedBy),
  );
}

function foundAtFor(s: Skeleton, names: SlotNames, id: string): string[] {
  const all = [...new Set(cluesFor(s, id).map((c) => holderName(names, c.at)))];
  const lock = lockedLinkFor(s, id);
  if (!lock || !isGatedNode(s, lock.to)) return all;
  const target = holderName(names, lock.to);
  const filtered = all.filter((place) => !sameName(place, target));
  return filtered.length > 0 ? filtered : all;
}

const foreshadowsFor = (s: Skeleton, id: string) =>
  cluesFor(s, id).some((c) => c.foreshadowsMidpoint);

/**
 * What a conclusion unlocks when one of its clues is the key to a link:
 * the gated destination when every inbound link is locked, or the `A ↔ B`
 * route label when the destination is already reachable another way.
 */
function opensFor(s: Skeleton, names: SlotNames, id: string): string | null {
  const link = lockedLinkFor(s, id);
  if (!link) return null;
  if (isGatedNode(s, link.to)) return nameOf(names, link.to);
  return `${nameOf(names, link.from)} ${link.twoWay ? "↔" : "→"} ${nameOf(names, link.to)}`;
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.some((y) => sameName(x, y)));

const TRAVEL_DURATION_RE =
  /\b(?:travel|journey|trek|march|walk|ride|sail|hike|climb)\s+(?:takes?\s+)?(?:about\s+|roughly\s+|nearly\s+)?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|a|an|half(?:\s+an?)?)\s+(?:hour|hours|day|days|watch|watches|dawn|dawns|bell|bells|night|nights|week|weeks)\b/i;
const DIRECT_LINK_RE =
  /\b(?:leads?\s+(?:directly\s+|straight\s+)?to|connects?\s+to|opens?\s+onto|(?:path|trail|road|bridge|tunnel|stairway|passage|door|gate)\s+(?:directly\s+|straight\s+)?to|directly\s+from|straight\s+to)\b/i;
const OPEN_ROUTE_RE =
  /\b(?:open|passable|clear|unblocked|unguarded|shortcut|direct\s+path|easy\s+path)\b/i;
const BLOCKED_ROUTE_RE =
  /\b(?:not\s+open|locked|sealed|gated|blocked|closed|impassable|barred|until)\b/i;

function sentencesOf(loc: Json): string[] {
  return [loc.description, loc.hazard, loc.leverage, loc.dilemma]
    .map(text)
    .filter(Boolean)
    .flatMap((part) => part.split(/(?<=[.!?])\s+/));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const wordPattern = (value: string, flags = "i") =>
  new RegExp(`\\b${escapeRegExp(value)}\\b`, flags);

const mentionsPlace = (sentence: string, name: string) =>
  Boolean(name) && wordPattern(name).test(sentence);

const WAY_ROUND_RE =
  /\b(?:route|path|way|road|approach|trail|track|passage|tunnel|shortcut)\b[^.!?;]*\b(?:avoid(?:s|ing)?|bypass(?:es|ing)?|skirt(?:s|ing)?|without\s+(?:crossing|passing|entering))\b/i;

/**
 * A way round something that names no linked place: "a route to the exposed
 * trench that avoids the guarded cemetery" (#6336). The map cannot have it.
 */
function unnamedWayProblems(
  sentences: string[],
  i: number,
  linked: string[],
): string[] {
  return sentences
    .filter(
      (line) =>
        WAY_ROUND_RE.test(line) &&
        !BLOCKED_ROUTE_RE.test(line) &&
        !linked.some((name) => mentionsPlace(line, name)),
    )
    .map(
      (line) =>
        `keyLocations[${i}] offers a way round that is not on the map ("${line}"); name the linked place it leads to, or offer something else`,
    );
}

const LONG_UNIT_RE = /^(?:day|night|week|month)s?$/i;

/** The place a description puts this one under or inside, though the map has them a day or more apart. */
function nestedPlaceProblems(
  loc: Json,
  i: number,
  s: Skeleton,
  names: SlotNames,
): string[] {
  if (!hasTravelTimes(s) || !LONG_UNIT_RE.test(s.clock.unit)) return [];
  const slot = text(loc.slot);
  const description = text(loc.description);
  return s.links.flatMap((l) => {
    if (l.from !== slot && l.to !== slot) return [];
    if (!l.cost || l.cost < 1) return [];
    const other = names.get(l.from === slot ? l.to : l.from);
    if (!other) return [];
    const nested = new RegExp(
      `\\b(?:beneath|under|underneath|below|inside|within)\\s+(?:the\\s+)?${escapeRegExp(other.replace(/^the\s+/i, ""))}\\b`,
      "i",
    );
    return nested.test(description)
      ? [
          `keyLocations[${i}] is described as under or inside "${other}", but the map has them ${travelCostLabel(l.cost, s.clock.unit)} apart; make it a separate site away from "${other}"`,
        ]
      : [];
  });
}

/** Soft checks for location prose contradicting the fixed links, locks or travel-time rule. */
function checkCastLocationProse(
  places: Json[],
  s: Skeleton,
  names: SlotNames,
): string[] {
  const problems: string[] = [];
  const locIds = locationNodes(s).map((n) => n.id);
  const locSet = new Set(locIds);
  const linkedPairs = new Set<string>();
  for (const l of s.links) {
    linkedPairs.add(`${l.from}->${l.to}`);
    linkedPairs.add(`${l.to}->${l.from}`);
  }
  places.forEach((loc, i) => {
    const slot = text(loc.slot);
    if (!locSet.has(slot)) return;
    const sentences = sentencesOf(loc);
    if (sentences.some((line) => TRAVEL_DURATION_RE.test(line))) {
      problems.push(
        `keyLocations[${i}] states a travel duration; leave travel times out of location prose`,
      );
    }
    problems.push(...nestedPlaceProblems(loc, i, s, names));
    const linked = locIds
      .filter((id) => linkedPairs.has(`${slot}->${id}`))
      .map((id) => nameOf(names, id));
    problems.push(...unnamedWayProblems(sentences, i, linked));
    const outgoingLocked = s.links.filter(
      (l) =>
        l.gatedBy &&
        // With another way in, saying there is an open one is true.
        !wayPastLock(s, l) &&
        (l.from === slot || (l.twoWay && l.to === slot)),
    );
    for (const l of outgoingLocked) {
      const otherId = l.from === slot ? l.to : l.from;
      const otherName = nameOf(names, otherId);
      const contradicts = sentences.some(
        (line) =>
          mentionsPlace(line, otherName) &&
          OPEN_ROUTE_RE.test(line) &&
          !BLOCKED_ROUTE_RE.test(line),
      );
      if (contradicts) {
        problems.push(
          `keyLocations[${i}] describes the locked route to "${otherName}" as open or passable; it is locked until ${opensWhen(s, names, l)}`,
        );
      }
    }
    for (const otherId of locIds) {
      if (otherId === slot || linkedPairs.has(`${slot}->${otherId}`)) continue;
      const otherName = nameOf(names, otherId);
      const invents = sentences.some(
        (line) => mentionsPlace(line, otherName) && DIRECT_LINK_RE.test(line),
      );
      if (invents) {
        problems.push(
          `keyLocations[${i}] describes a direct connection to "${otherName}", which is not linked to "${nameOf(names, slot)}" in the fixed routes`,
        );
      }
    }
  });
  return problems;
}

/** Slots the cast left empty, doubled or invented: soft, so the stage is retried. */
export function checkCastSlots(cast: Json, s: Skeleton): string[] {
  const problems: string[] = [];
  const places = asArray(cast.keyLocations).map(asRecord);
  const slotCount = (list: Json[], id: string) =>
    list.filter((e) => text(e.slot) === id).length;
  for (const n of locationNodes(s)) {
    const count = slotCount(places, n.id);
    if (count === 0) {
      problems.push(
        `place slot ${n.id} (${n.role}) has no keyLocations entry; write one with "slot": "${n.id}"`,
      );
    } else if (count > 1) {
      problems.push(`place slot ${n.id} is used ${count} times; use it once`);
    }
  }
  const known = new Set(locationNodes(s).map((n) => n.id));
  places.forEach((p, i) => {
    if (!known.has(text(p.slot))) {
      problems.push(
        `keyLocations[${i}] invents a place; use only the slots given, each with its "slot"`,
      );
    }
  });
  const names = slotNames(cast);
  problems.push(...checkCastLocationProse(places, s, names));
  problems.push(...checkFindBeatCast(cast, s, names));
  return problems;
}

/** Slots with no usable name, so the skeleton cannot be applied. */
export function unfilledSlots(cast: Json, s: Skeleton): string[] {
  const names = slotNames(cast);
  return s.nodes.filter((n) => !names.has(n.id)).map((n) => n.id);
}

/** The cast with the skeleton's entry and links written into its places. */
export function applyStructureToCast(cast: Json, s: Skeleton): Json {
  const names = slotNames(cast);
  const links = travelLinks(s);
  const places = asArray(cast.keyLocations).map((raw) => {
    const e = asRecord(raw);
    const node = locationNodes(s).find((n) => n.id === text(e.slot));
    if (!node) return e;
    const locked = isGatedNode(s, node.id);
    return {
      ...e,
      isEntry: node.role === "entry",
      connectsTo: [
        ...new Set(
          links.flatMap((l) =>
            l.from === node.id
              ? [nameOf(names, l.to)]
              : l.twoWay && l.to === node.id
                ? [nameOf(names, l.from)]
                : [],
          ),
        ),
      ],
      gatedBy: locked ? "a clue found elsewhere" : "",
      act: node.act,
    };
  });
  return { ...cast, keyLocations: places };
}

/** The shape's id and plain label, for the canvas. */
export function shapeLabelOf(s: Skeleton): AdventureShapeLabel {
  const info = SKELETON_SHAPES.find((x) => x.id === s.shape);
  return { id: s.shape, label: info?.label ?? s.shape };
}

const pastLockOf = (s: Skeleton, lock: Skeleton["links"][number]) => {
  const past = wayPastLock(s, lock);
  return past ? { pastLock: past.cost ?? 1 } : {};
};

/** Links between place names, with their cost, for the scenario graph. */
export function structureOf(s: Skeleton, names: SlotNames): StageStructure {
  return {
    shape: shapeLabelOf(s),
    // The canvas draws one line between two places, so the locked road names
    // the way past it.
    links: travelLinks(s)
      .filter((l) => !isWayPastLock(s, l))
      .map((l) => ({
        from: nameOf(names, l.from),
        to: nameOf(names, l.to),
        cost: l.cost ?? 1,
        ...(hasTravelTimes(s) ? { unit: s.clock.unit } : {}),
        ...(l.gatedBy ? { locked: true } : {}),
        ...(l.twoWay ? { twoWay: true } : {}),
        ...pastLockOf(s, l),
      })),
  };
}

/** What the GM's Routes table says of a link that is not simply open. */
function lockNote(s: Skeleton, names: SlotNames, l: SkeletonLink): string {
  const opensAt = shortcutOpensAt(s, l);
  if (opensAt) {
    return ` (closed until the party has been to ${nameOf(names, opensAt)})`;
  }
  if (l.gatedBy) return " (locked)";
  return isWayPastLock(s, l) ? " (another way in, not locked)" : "";
}

/**
 * Every link's travel time and the fastest way to the climax, from the
 * skeleton's costs (#6149). The prose is told not to state travel times, so
 * this line is the only place they appear and they always agree with the map.
 * Without meaningful times it lists the links and the quickest way in.
 * Empty when a link has no cost.
 */
export function routesLine(s: Skeleton, names: SlotNames): string {
  if (s.links.length === 0 || s.links.some((l) => !(l.cost && l.cost > 0))) {
    return "";
  }
  const timed = hasTravelTimes(s);
  const legs = travelLinks(s).map((l) => {
    const arrow = l.twoWay ? "↔" : "→";
    const lock = lockNote(s, names, l);
    return `${nameOf(names, l.from)} ${arrow} ${nameOf(names, l.to)}${timed ? `, ${travelCostLabel(l.cost!, s.clock.unit)}` : ""}${lock}`;
  });
  if (!timed) return `${legs.join("; ")}.`;
  const fastest = shortestRouteCost(asWalked(s));
  const entry = entryNode(s);
  const from = entry ? ` from ${nameOf(names, entry.id)}` : "";
  const openNote = s.links.some((l) => l.gatedBy && !l.closedShortcut)
    ? " (assuming locked links are open)"
    : "";
  const tail =
    fastest === undefined
      ? ""
      : ` Fastest route${from} to ${nameOf(names, s.climax.at)}${openNote}: ${travelCostLabel(fastest, s.clock.unit)}.`;
  return `${legs.join("; ")}.${tail}`;
}

const roundTo = (value: number, step: number) =>
  Math.round(value / step) * step;

/** "The 3 steps come 5.5, 10.5 and 16 days in.", evenly spread; empty when each unit is a step. */
function clockStepsText({ steps, length, unit }: Skeleton["clock"]): string {
  if (!steps || steps < 2 || steps === length) return "";
  const step = length >= steps ? 0.5 : 0.25;
  const at = Array.from({ length: steps }, (_, i) =>
    i === steps - 1 ? length : roundTo((length * (i + 1)) / steps, step),
  );
  // Too many steps for the clock to tell apart: better no times than equal ones.
  if (new Set(at).size < steps) return "";
  return ` The ${steps} steps come ${at.slice(0, -1).join(", ")} and ${length} ${unit} in.`;
}

/**
 * How the countdown runs (#6188), from the skeleton's clock: where it starts,
 * when its steps fall, and what the party has to spare. A count moved by
 * events says so instead, since travel never spends it. Empty when the
 * structure stage didn't say what moves the count.
 */
export function clockLine(
  s: Skeleton,
  names: SlotNames,
  midpointTurn = "",
): string {
  const { moves, movedBy, steps, length, unit, unitLasts } = s.clock;
  if (moves === "events") {
    if (movedBy) {
      const count = steps ? `The count has ${steps} steps. It` : "The count";
      return `${count} moves one step when ${movedBy}. Time spent on travel or rest does not advance it unless it causes that.`;
    }
    const count = steps ? `The count has ${steps} steps and` : "The count";
    return `${count} moves only when the events it names happen. Time spent on travel or rest does not advance it unless it causes one. If it isn't clear when one happens, move it one step when the party fails at something important.`;
  }
  const entry = entryNode(s);
  // Inside one settlement the whole deadline is there to spend on delays.
  const fastest = s.clock.local ? 0 : shortestRouteCost(asWalked(s));
  if (moves !== "time" || !entry || fastest === undefined) return "";
  const slack = roundTo(length - fastest, 0.25);
  if (slack <= 0) return "";
  const lasts = unitLasts
    ? ` Each ${singularUnit(unit)} lasts ${unitLasts}.`
    : "";
  const delay = longDelay(slack);
  const spent = turnSpends(midpointTurn, unit);
  const turn = spent
    ? ` The midpoint turn takes ${travelCostLabel(spent, unit)} off the time left.`
    : "";
  const start = `Time runs out ${travelCostLabel(length, unit)} after the start at ${nameOf(names, entry.id)}.${lasts}${clockStepsText(s.clock)}`;
  if (s.clock.local) {
    return `${start} The places are close together, so going from one to another uses almost none of it; a long delay, such as going into hiding or a failed plan that must be set up again, spends ${travelCostLabel(delay, unit)}.${turn}`;
  }
  return `${start} The fastest route leaves ${travelCostLabel(slack, unit)} to spare, and any trip onward from ${nameOf(names, s.climax.at)} uses that time too. Travel spends the times above; a long delay, such as a rest or a failed attempt, spends ${travelCostLabel(delay, unit)}.${turn}`;
}

function computeStepMarks(
  clock: Skeleton["clock"],
): AdventureClockStepMark[] | undefined {
  const { steps, length } = clock;
  if (!steps || steps < 2) return undefined;
  const step = length >= steps ? 0.5 : 0.25;
  const at = Array.from({ length: steps }, (_, i) => {
    if (i === steps - 1) return length;
    if (steps === length) return i + 1;
    return roundTo((length * (i + 1)) / steps, step);
  });
  if (new Set(at).size < steps) return undefined;
  return at.map((val, i) => ({ step: i + 1, at: val }));
}

function buildEventClockSpec(clock: Skeleton["clock"]): AdventureClockSpec {
  const movedBy = clock.movedBy?.trim();
  return {
    mode: "events",
    hasTravelTimes: false,
    ...(clock.steps ? { steps: clock.steps } : {}),
    ...(movedBy ? { movedBy } : {}),
  };
}

/** Build a typed `AdventureClockSpec` across all 5 skeleton clock cases (#6420). */
export function buildClockSpec(
  s: Skeleton,
  names: SlotNames,
  midpointTurn = "",
): AdventureClockSpec | undefined {
  const { moves, steps, length, unit, unitLasts, local } = s.clock;
  if (moves === "events") return buildEventClockSpec(s.clock);
  if (moves !== "time") return undefined;

  const entry = entryNode(s);
  const fastest = local ? 0 : shortestRouteCost(asWalked(s));
  if (!entry || fastest === undefined) return undefined;

  const slack = roundTo(length - fastest, 0.25);
  if (slack <= 0) return undefined;

  const stepMarks = computeStepMarks(s.clock);
  const trimmedLasts = unitLasts?.trim();
  const spent = turnSpends(midpointTurn, unit);

  return {
    mode: "time",
    unit,
    length,
    ...(trimmedLasts ? { unitLasts: trimmedLasts } : {}),
    ...(steps ? { steps } : {}),
    ...(stepMarks ? { stepMarks } : {}),
    ...(local ? { local: true } : {}),
    startsAt: nameOf(names, entry.id),
    climaxAt: nameOf(names, s.climax.at),
    ...(!local ? { fastestRouteCost: fastest } : {}),
    spareBudget: slack,
    delayCost: longDelay(slack),
    ...(spent > 0 ? { midpointCost: spent } : {}),
    hasTravelTimes: hasTravelTimes(s),
  };
}

function resolveRouteStatus(
  s: Skeleton,
  names: SlotNames,
  l: SkeletonLink,
): { status: AdventureRouteStatus; opensAt?: string } {
  const opensAt = shortcutOpensAt(s, l);
  if (opensAt) {
    return { status: "closed-shortcut", opensAt: nameOf(names, opensAt) };
  }
  if (l.gatedBy) return { status: "locked" };
  if (isWayPastLock(s, l)) return { status: "alternate-open" };
  return { status: "open" };
}

/** Build a typed `AdventureRouteSummary` from skeleton links without inventing costs (#6420). */
export function buildRouteSummary(
  s: Skeleton,
  names: SlotNames,
): AdventureRouteSummary | undefined {
  if (s.links.length === 0) return undefined;
  const allCosted = s.links.every((l) => l.cost && l.cost > 0);
  const timed = hasTravelTimes(s) && allCosted;
  const walked = asWalked(s);
  const entry = entryNode(s);
  const assumesLocksOpen = s.links.some(
    (l) => Boolean(l.gatedBy) && !l.closedShortcut,
  );

  const entries: AdventureRouteEntry[] = travelLinks(s).map((l) => {
    const { status, opensAt } = resolveRouteStatus(s, names, l);
    const past = wayPastLock(s, l);
    return {
      from: nameOf(names, l.from),
      to: nameOf(names, l.to),
      twoWay: Boolean(l.twoWay),
      ...(timed ? { cost: l.cost!, unit: s.clock.unit } : {}),
      status,
      ...(opensAt ? { opensAt } : {}),
      ...(timed && past?.cost ? { pastLockCost: past.cost } : {}),
    };
  });

  if (!timed) {
    return {
      hasTravelTimes: false,
      ...(entry ? { entryPlace: nameOf(names, entry.id) } : {}),
      climaxPlace: nameOf(names, s.climax.at),
      ...(assumesLocksOpen ? { assumesLocksOpen: true } : {}),
      entries,
    };
  }

  const fastest = shortestRouteCost(walked);
  return {
    hasTravelTimes: true,
    unit: s.clock.unit,
    ...(entry ? { entryPlace: nameOf(names, entry.id) } : {}),
    climaxPlace: nameOf(names, s.climax.at),
    ...(fastest !== undefined ? { fastestRouteCost: fastest } : {}),
    ...(assumesLocksOpen ? { assumesLocksOpen: true } : {}),
    entries,
  };
}

/** Soft checks: climax prose must name all approaches or leave arrival out. */
function checkClimaxApproaches(first: Json, s: Skeleton, names: SlotNames) {
  const seen = new Set<string>();
  const approachNames = climaxApproaches(s)
    .ids.map((id) => nameOf(names, id))
    .filter(
      (n) => n && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase()),
    );
  const { title, situation, dynamicElements, stakes } = first;
  const prose = texts([title, situation, dynamicElements, stakes]).join(" ");
  if (approachNames.length < 2 || !prose) return [];
  const climax = nameOf(names, s.climax.at);
  let hay = climax ? prose.replace(wordPattern(climax, "gi"), " ") : prose;
  const matched = new Set<string>();
  for (const name of [...approachNames].sort((a, b) => b.length - a.length)) {
    let hit = false;
    hay = hay.replace(wordPattern(name, "gi"), () => ((hit = true), " "));
    if (hit) matched.add(name);
  }
  const mentioned = approachNames.filter((n) => matched.has(n));
  if (!mentioned.length || mentioned.length === approachNames.length) return [];
  const missing = approachNames.filter((n) => !matched.has(n));
  return [
    `climaxSetPieces[0] names some approaches (${mentioned.join(", ")}) but omits ${missing.join(", ")}; name every approach or leave arrival out since the Routes table covers it`,
  ];
}

/** One discovery per conclusion, at the right places, and the climax where it belongs. */
export function checkConsequenceSlots(
  d: Json,
  s: Skeleton,
  names: SlotNames,
): string[] {
  const problems: string[] = [];
  const found = asArray(d.discoveries).map(asRecord);
  const ids = new Set(s.conclusions.map((k) => k.id));
  for (const k of s.conclusions) {
    const own = found.filter((e) => text(e.conclusion) === k.id);
    if (own.length !== 1) {
      problems.push(
        `conclusion ${k.id} needs exactly one discovery with "conclusion": "${k.id}" (got ${own.length}); it must not be dropped or split`,
      );
      continue;
    }
    const want = foundAtFor(s, names, k.id);
    if (!sameSet(texts(own[0]!.foundAt), want)) {
      problems.push(
        `the discovery for conclusion ${k.id} must be found at exactly: ${want.join(", ")}`,
      );
    }
    const opens = opensFor(s, names, k.id);
    if (opens && !sameName(text(own[0]!.opens), opens)) {
      problems.push(
        `the discovery for conclusion ${k.id} must open "${opens}", which it unlocks`,
      );
    }
  }
  found.forEach((e, i) => {
    if (!ids.has(text(e.conclusion))) {
      problems.push(
        `discoveries[${i}] invents a discovery; write one per conclusion only`,
      );
    }
  });
  const first = asRecord(asArray(d.climaxSetPieces)[0]);
  const climax = nameOf(names, s.climax.at);
  if (!sameName(text(first.location), climax)) {
    problems.push(
      `climaxSetPieces[0].location must be "${climax}", the objective place; the climax cannot move`,
    );
  }
  problems.push(...checkClimaxApproaches(first, s, names));
  return problems;
}

/** The consequences with each discovery's places, key and midpoint flag from the skeleton. */
export function applyStructureToConsequences(
  d: Json,
  s: Skeleton,
  names: SlotNames,
): Json {
  const discoveries = asArray(d.discoveries).map((raw) => {
    const e = asRecord(raw);
    const k = s.conclusions.find((c) => c.id === text(e.conclusion));
    if (!k) return e;
    const opens = opensFor(s, names, k.id);
    return {
      ...e,
      foundAt: foundAtFor(s, names, k.id),
      foreshadowsMidpoint: foreshadowsFor(s, k.id),
      ...(opens ? { opens } : {}),
    };
  });
  return { ...d, discoveries };
}
