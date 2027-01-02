/**
 * The plan's people in the cast stage (#6147 PR 2). The plan fixes who each
 * person is to the story: their faction, their role, where the party meets
 * them and the clue they are the source of. The cast stage writes one npcs
 * entry per person slot and only names and describes them; code writes
 * where they operate from the plan, and settles whom they oppose.
 */

import { sameName, trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";
import { withBackWay } from "./adventure-back-way";
import { deliveryOf } from "./adventure-delivery";
import {
  ensureFindBeat,
  findBeatNode,
  objectiveFinds,
  objectiveNeedsFind,
} from "./adventure-find-target";
import { entryNode, locationNodes } from "./adventure-skeleton-graph";
import type { Skeleton } from "./adventure-skeleton";
import { isPartyName, npcHolderName } from "./adventure-staged-route-hints";
import { namesBySlot } from "./adventure-structure-slots";
import { settleOpposition } from "./adventure-opposition";
import type { AdventurePlan, FactionStance, PlanNpc } from "./adventure-plan";

type Json = Record<string, unknown>;

const STANCE_TEXT: Record<FactionStance, string> = {
  threat:
    "the threat: the power behind the crisis; loses if the party succeeds",
  patron: "the patron: wants the party to succeed",
  rival: "a third side: wants the same prize for itself",
};

/** Whom each stance stands against. */
const OPPOSED: Record<FactionStance, FactionStance> = {
  threat: "patron",
  patron: "threat",
  rival: "threat",
};

const ROLE_TEXT: Record<PlanNpc["role"], string> = {
  antagonist: "the antagonist",
  ally: "the party's ally",
  rival: "the leader of their own side",
  informant: "someone who knows something the party needs",
};

const NON_VILLAIN_THREAT =
  "the threat: the danger or the group reacting to/profiting from it (do not invent a secret controller if Stage 1 left villain empty)";
const NON_VILLAIN_ANTAGONIST =
  "the main opposing figure (do not make them a secret controller if Stage 1 left villain empty)";

/**
 * The plan with someone at the place where the objective's target is found,
 * when the skeleton marks one and nobody lives there: an informant moves
 * there, keeping their clue only if it is found there too. With no informant,
 * one joins the patron there while the scale has room for another person.
 */
export function withFindPerson(
  plan: AdventurePlan,
  maxNpcs: number,
): AdventurePlan {
  const find = findBeatNode(plan.skeleton);
  if (!find || plan.npcs.some((p) => p.home === find.id)) return plan;
  const held = new Set(plan.npcs.map((p) => p.holds));
  const clue = plan.skeleton.clues.find(
    (c) => c.at === find.id && !held.has(c.id),
  );
  const mover = plan.npcs.findLast((p) => p.role === "informant");
  if (!mover) {
    const patron = plan.factions.find((f) => f.stance === "patron");
    if (!patron || plan.npcs.length >= maxNpcs) return plan;
    const added: PlanNpc = {
      id: `p${plan.npcs.length + 1}`,
      faction: patron.id,
      role: "informant",
      home: find.id,
      ...(clue ? { holds: clue.id } : {}),
    };
    return { ...plan, npcs: [...plan.npcs, added] };
  }
  return {
    ...plan,
    npcs: plan.npcs.map((p) => {
      if (p !== mover) return p;
      const { holds: _holds, ...rest } = p;
      return { ...rest, home: find.id, ...(clue ? { holds: clue.id } : {}) };
    }),
  };
}

/** Someone the objective cannot succeed without, named by the situation. */
export interface KeyPerson {
  name: string;
  part: NonNullable<PlanNpc["part"]>;
  /** The objective asks the party to find them. */
  found?: true;
  /** They belong to the place where the party starts (#6282). */
  atStart?: true;
}

/** One for each side of an agreement between up to three groups (#6350). */
const MAX_KEY_PEOPLE = 3;
const MAX_NAME_CHARS = 60;

/**
 * Someone the party must find is met where they are found, whatever else is
 * asked of them. Someone to persuade waits at the climax, unless they belong
 * to the place where the party starts. With something to deliver, anyone who
 * belongs at the start stays there.
 */
function keyPersonHome(
  { skeleton: s, delivery }: AdventurePlan,
  { part, found, atStart }: KeyPerson,
): string | undefined {
  const entry = entryNode(s)?.id;
  const findPlace = findBeatNode(s)?.id ?? entry;
  if (found) return findPlace;
  if (part === "persuade") return atStart ? entry : s.climax.at;
  // The find place is for what is delivered, not for whoever sends the party.
  return delivery && atStart ? entry : findPlace;
}

function keyPersonSlot(
  npcs: readonly PlanNpc[],
  informants: readonly PlanNpc[],
  home: string,
  maxNpcs: number,
): string | undefined {
  // The ally is on the party's side too, so a third person can be them.
  const ally = npcs.find((npc) => npc.role === "ally" && !npc.name);
  const resident = informants.find((npc) => npc.home === home);
  return (
    resident?.id ??
    (npcs.length < maxNpcs
      ? `p${npcs.length + 1}`
      : (informants.at(-1) ?? ally)?.id)
  );
}

function keyPersonNpc(
  reused: PlanNpc | undefined,
  id: string,
  patronId: string,
  home: string,
  { name, part }: KeyPerson,
  plan: AdventurePlan,
): PlanNpc {
  if (!reused)
    return { id, faction: patronId, role: "informant", home, part, name };
  const { holds, ...rest } = reused;
  const clue = plan.skeleton.clues.find((c) => c.id === holds && c.at === home);
  // The slot may have been the villain's informant; this person is not.
  return {
    ...rest,
    faction: patronId,
    home,
    ...(clue ? { holds: clue.id } : {}),
    part,
    name,
  };
}

function replaceOrAppendNpc(
  npcs: readonly PlanNpc[],
  person: PlanNpc,
): PlanNpc[] {
  return npcs.some((npc) => npc.id === person.id)
    ? npcs.map((npc) => (npc.id === person.id ? person : npc))
    : [...npcs, person];
}

/** A person's name from the situation; empty when it is no usable name. */
function personName(value: unknown): string {
  const name = npcHolderName(text(value));
  return name.length <= MAX_NAME_CHARS ? name : "";
}

/**
 * Why a situation's villain cannot be used, when {@link personName} would drop
 * it unsaid. "" and "none" are real answers: a flood has no name to give.
 */
export function villainProblem(villain: unknown): string | undefined {
  const name = text(villain);
  if (
    typeof villain !== "string" ||
    (villain !== "" && !name) ||
    isPartyName(name)
  )
    return 'include "villain": the name of the person who leads the threat, or "" when no person leads it';
  return npcHolderName(name).length > MAX_NAME_CHARS
    ? `"villain" must be a name only, at most ${MAX_NAME_CHARS} characters, with no description`
    : undefined;
}

/** The people the objective hangs on, as the situation named them. */
export function keyPeopleOf(situation: Json): KeyPerson[] {
  const villain = personName(situation.villain);
  const taken = deliveryOf(situation)?.what;
  const people: KeyPerson[] = [];
  for (const raw of asArray(situation.keyPeople)) {
    const { name: rawName, part, meet } = asRecord(raw);
    const name = personName(rawName);
    if (!name || sameName(name, villain)) continue;
    if (part !== "protect" && part !== "persuade") continue;
    if (people.some((p) => sameName(p.name, name))) continue;
    people.push({
      name,
      part,
      ...(objectiveFinds(situation, name) || (taken && sameName(taken, name))
        ? { found: true }
        : {}),
      ...(meet === "start" ? { atStart: true } : {}),
    });
  }
  return people.slice(0, MAX_KEY_PEOPLE);
}

/**
 * The plan with a slot for each person the objective hangs on, so they always
 * get an npcs entry. Someone to protect or find is met where the target is
 * found, else at the start; anyone else to persuade is at the climax, or at
 * the start when they belong there. They join the plan while the scale has room,
 * else take over an informant's slot, or the ally's when no informant is left.
 */
export function withKeyPeople(
  plan: AdventurePlan,
  keyPeople: readonly KeyPerson[],
  maxNpcs: number,
): AdventurePlan {
  const patron = plan.factions.find((f) => f.stance === "patron");
  let npcs = plan.npcs;
  for (const person of keyPeople) {
    const home = keyPersonHome(plan, person);
    if (!home || !patron) continue;
    const free = npcs.filter((n) => n.role === "informant" && !n.name);
    const id = keyPersonSlot(npcs, free, home, maxNpcs);
    if (!id) continue;
    const reused = npcs.find((n) => n.id === id);
    npcs = replaceOrAppendNpc(
      npcs,
      keyPersonNpc(reused, id, patron.id, home, person, plan),
    );
  }
  return npcs === plan.npcs ? plan : { ...plan, npcs };
}

/**
 * The plan with everyone the situation names in their place: where the
 * objective's target is found, the people it hangs on, and the villain as the
 * antagonist. Done before any prose is written, so every stage words the same
 * people in the same places.
 */
export function placeStoryPeople(
  plan: AdventurePlan,
  situation: Json,
  maxNpcs: number,
): AdventurePlan {
  const delivery = deliveryOf(situation);
  const skeleton =
    delivery || objectiveNeedsFind(situation)
      ? withBackWay(ensureFindBeat(plan.skeleton))
      : plan.skeleton;
  const placed = withKeyPeople(
    withFindPerson(
      { ...plan, skeleton, ...(delivery ? { delivery } : {}) },
      maxNpcs,
    ),
    keyPeopleOf(situation),
    maxNpcs,
  );
  const villain = personName(situation.villain);
  return villain
    ? {
        ...placed,
        npcs: placed.npcs.map((p) =>
          p.role === "antagonist" ? { ...p, name: villain } : p,
        ),
      }
    : placed;
}

/** The names the plan already gives its people, by person slot. */
export const plannedNames = (plan: AdventurePlan): Map<string, string> =>
  new Map(plan.npcs.flatMap((p) => (p.name ? [[p.id, p.name]] : [])));

/** Everyone in the plan and where they are, for the structure prompt. */
export const planPeopleText = (plan: AdventurePlan): string =>
  plan.npcs
    .map(
      (p) =>
        `  - ${p.name ? `"${p.name}", ` : ""}${p.part ? PART_TEXT[p.part] : ROLE_TEXT[p.role]}, at ${p.home}`,
    )
    .join("\n");

const PART_TEXT: Record<NonNullable<PlanNpc["part"]>, string> = {
  protect: "the person the objective is about, whom the party must keep safe",
  persuade: "the person whose decision the objective hangs on, still undecided",
};

/** What it means for the party that a key person is met before the climax. */
function meetingNote(s: Skeleton, p: PlanNpc): string {
  if (p.part && p.home === findBeatNode(s)?.id)
    return " (the party finds them here, before the climax, and can bring them along)";
  if (p.part !== "persuade" || p.home === s.climax.at) return "";
  const when = p.home === entryNode(s)?.id ? "at the start" : "on the way";
  return ` (the party meets them here ${when} and can bring them along; what would settle their decision is still ahead)`;
}

function personLine(
  plan: AdventurePlan,
  p: PlanNpc,
  roleText: Record<PlanNpc["role"], string>,
): string {
  const { skeleton: s } = plan;
  const clue = p.holds ? s.clues.find((c) => c.id === p.holds) : undefined;
  const conclusion = clue
    ? s.conclusions.find((k) => k.id === clue.supports)
    : undefined;
  const source = conclusion
    ? `; the source of the clue there that shows ${conclusion.id} ("${conclusion.statement}")`
    : "";
  const role = p.part ? PART_TEXT[p.part] : roleText[p.role];
  return `- ${p.id}: ${role}, of ${p.faction}, met at place slot ${p.home}${meetingNote(s, p)}${source}`;
}

/** A plan's label in the text leaves the GM guessing who is meant (#6272). */
const NAME_NOT_ROLE_RULE =
  'The descriptions of factions and people above are planning notes. In every field, name the person ("Ines Roe\'s lookouts"), or say what the group is ("the ferrymen"), so the GM knows who is meant. Never write "the rival", "the informant", "the patron", "the antagonist" or "the third side"';

/** Names the situation already fixed, by place slot and person slot. */
export interface PlanNames {
  places: Map<string, string>;
  people: Map<string, string>;
}

const NO_NAMES: PlanNames = { places: new Map(), people: new Map() };

const hasName = (names: Map<string, string>, name: string) =>
  [...names.values()].some((n) => sameName(n, name));

/** The place slots a delivery names: where the thing is taken, and where it goes. */
function deliveryPlaces({
  skeleton: s,
  delivery,
}: AdventurePlan): Map<string, string> {
  const find = findBeatNode(s);
  if (!delivery || !find) return new Map();
  return new Map([
    [s.climax.at, delivery.to],
    ...(delivery.from ? [[find.id, delivery.from] as const] : []),
  ]);
}

/**
 * Give each place and holder the situation's items name a slot (#6147): an
 * item's place goes to a free place slot, the climax last, and its holder
 * to someone who lives there, else an informant, else anyone left. `named`
 * holds the slots already named by {@link placeStoryPeople}. What must be
 * delivered is at the find place, and its destination is the climax (#6284).
 */
export function assetNames(
  plan: AdventurePlan,
  assets: readonly { place: string; heldBy: string }[],
  named: ReadonlyMap<string, string> = plannedNames(plan),
): PlanNames {
  const { skeleton: s } = plan;
  const climax = s.climax.at;
  const slots = [
    ...locationNodes(s).filter((n) => n.id !== climax),
    ...locationNodes(s).filter((n) => n.id === climax),
  ].map((n) => n.id);
  const places = deliveryPlaces(plan);
  const people = new Map<string, string>(named);
  for (const a of assets) {
    if (!a.place || hasName(places, a.place)) continue;
    const free = slots.find((id) => !places.has(id));
    if (free) places.set(free, a.place);
  }
  const slotOf = (place: string) =>
    [...places].find(([, n]) => sameName(n, place))?.[0];
  const order: PlanNpc["role"][] = ["informant", "rival", "ally", "antagonist"];
  for (const a of assets) {
    const holder = npcHolderName(a.heldBy);
    if (!holder || hasName(people, holder) || hasName(places, holder)) continue;
    const free = plan.npcs.filter((p) => !people.has(p.id));
    const home = slotOf(a.place);
    const pick =
      free.find((p) => home !== undefined && p.home === home) ??
      order.map((r) => free.find((p) => p.role === r)).find(Boolean);
    if (pick) people.set(pick.id, holder);
  }
  return { places, people };
}

function namesLine(names: PlanNames): string {
  const fixed = [
    ...[...names.places].map(([id, n]) => `place slot ${id} is "${n}"`),
    ...[...names.people].map(([id, n]) => `person ${id} is "${n}"`),
  ];
  return fixed.length
    ? `- Names fixed by the situation (use them exactly; a person can be a group): ${fixed.join("; ")}.\n`
    : "";
}

/** What is taken where, and that whoever holds it does not have it at the climax. */
function deliveryLine({ skeleton: s, delivery }: AdventurePlan): string {
  const find = findBeatNode(s);
  if (!delivery || !find) return "";
  return `- The party takes "${delivery.what}" at place slot ${find.id} and brings it to place slot ${s.climax.at}, where the climax happens. It is kept at ${find.id} from the start, by the person there or under guard, even if someone met elsewhere owns it. That person or place says how the party can get it. Nobody has it at ${s.climax.at}.
`;
}

/** Stage 2 message block: one npcs slot per person, in their factions. */
export function castPeopleBlock(
  plan: AdventurePlan,
  names: PlanNames = NO_NAMES,
  hasPersonVillain = true,
): string {
  const [stanceText, roleText] = hasPersonVillain
    ? [STANCE_TEXT, ROLE_TEXT]
    : [
        { ...STANCE_TEXT, threat: NON_VILLAIN_THREAT },
        { ...ROLE_TEXT, antagonist: NON_VILLAIN_ANTAGONIST },
      ];
  return `
PEOPLE (fixed by code; fill them in, do not add anyone). Write exactly one npcs entry for each person below and set its "slot" to the person id. Write no other npcs entry. The factions only say whose side each person is on: never write an npcs entry for one.
Factions:
${plan.factions.map((f) => `- ${f.id} (${stanceText[f.stance]})${f.brief ? `: ${f.brief}` : ""}`).join("\n")}
People:
${plan.npcs.map((p) => personLine(plan, p, roleText)).join("\n")}
- A person's "agenda" is what they want for themselves within their faction's aim: their own stake in it, and what they would risk or refuse. No two people share an agenda, even in one faction. A source of a clue knows or holds it, and their "secret" or "leverage" is how the party gets it.
- ${NAME_NOT_ROLE_RULE}.
- Leave every "operatesAt" as ""; code fills it in from the places.
- "opposes": the exact "name" of the one person here whose aims most clash with this person's own, judged from what each of them wants in this story and not from their faction. Fearing or disliking the danger is not enough: a witness whose quarrel is with a captain opposes the captain. Use "" for someone in conflict with nobody here, and do not set everyone against the same person.
${deliveryLine(plan)}${namesLine(names)}`;
}

/** The name the cast gave each person slot. */
const personNames = (cast: Json) => namesBySlot(cast.npcs);

/** Who a person stands against: the lead of the faction their faction opposes. */
function opposedLead(plan: AdventurePlan, p: PlanNpc): PlanNpc | undefined {
  const stance = plan.factions.find((f) => f.id === p.faction)?.stance;
  if (!stance) return undefined;
  const against = plan.factions.find((f) => f.stance === OPPOSED[stance]);
  return plan.npcs.find(
    (q) => q.faction === against?.id && q.role !== "informant",
  );
}

/**
 * The cast with each person's place written in from the plan and their
 * opponent settled, so at least `minActors` people are connected by conflict.
 * `placeNames` maps place slots to the names the cast gave them.
 */
export function applyPlanToCast(
  cast: Json,
  plan: AdventurePlan,
  placeNames: ReadonlyMap<string, string>,
  fixed: ReadonlyMap<string, string> = new Map(),
  minActors = 3,
): Json {
  const named = withFixedNames(cast, "npcs", fixed);
  const names = personNames(named);
  const findAt = findBeatNode(plan.skeleton)?.id;
  const npcs = asArray(named.npcs).map((raw) => {
    const e = asRecord(raw);
    const p = plan.npcs.find((q) => q.id === text(e.slot));
    if (!p) return e;
    return {
      ...e,
      operatesAt: placeNames.get(p.home) ?? text(e.operatesAt),
      ...(p.part && p.home === findAt ? { holdsTarget: true } : {}),
    };
  });
  const leads = new Map(
    plan.npcs.map((p) => {
      const lead = opposedLead(plan, p);
      return [p.id, (lead && names.get(lead.id)) ?? ""] as const;
    }),
  );
  const written = asArray(cast.npcs).map(asRecord);
  return { ...named, npcs: settleOpposition(npcs, written, leads, minActors) };
}

/**
 * The cast with the situation's fixed names written onto their slots. A name
 * the cast already gave some entry stays where the cast put it.
 */
export function withFixedNames(
  cast: Json,
  list: "keyLocations" | "npcs",
  fixed: ReadonlyMap<string, string>,
): Json {
  if (fixed.size === 0) return cast;
  const given = asArray(cast[list]).map((raw) => text(asRecord(raw).name));
  const entries = asArray(cast[list]).map((raw) => {
    const e = asRecord(raw);
    const name = fixed.get(text(e.slot));
    const usedElsewhere = given.some(
      (g) => name && sameName(g, name) && !sameName(text(e.name), name),
    );
    return name && !usedElsewhere ? { ...e, name } : e;
  });
  return { ...cast, [list]: entries };
}

/** Names the plan fixed that the cast put on another person's slot. */
function misplacedNameProblems(
  entries: readonly Json[],
  plan: AdventurePlan,
): string[] {
  const known = new Set(plan.npcs.map((p) => p.id));
  return plan.npcs.flatMap((p) => {
    const { name } = p;
    if (!name) return [];
    const holders = entries
      .filter((e) => sameName(text(e.name), name))
      .map((e) => text(e.slot));
    // Own slot first: "Orson Venn's Riders" elsewhere also matches.
    if (holders.includes(p.id)) return [];
    const other = holders.find((slot) => known.has(slot));
    if (!other) return [];
    const role = p.part ? PART_TEXT[p.part] : ROLE_TEXT[p.role];
    return [
      `"${name}" is ${role} and belongs on person slot ${p.id}, not ${other}; give ${other} another name`,
    ];
  });
}

/**
 * Person slots the cast left empty, doubled or invented, and fixed names on the
 * wrong one: soft, so the stage is retried.
 */
export function checkCastPeople(cast: Json, plan: AdventurePlan): string[] {
  const entries = asArray(cast.npcs).map(asRecord);
  const problems: string[] = [];
  for (const p of plan.npcs) {
    const count = entries.filter((e) => text(e.slot) === p.id).length;
    if (count === 0) {
      problems.push(
        `person slot ${p.id} (${ROLE_TEXT[p.role]}) has no npcs entry; write one with "slot": "${p.id}"`,
      );
    } else if (count > 1) {
      problems.push(`person slot ${p.id} is used ${count} times; use it once`);
    }
  }
  const known = new Set(plan.npcs.map((p) => p.id));
  entries.forEach((e, i) => {
    if (!known.has(text(e.slot))) {
      problems.push(
        `npcs[${i}] invents a person; use only the person slots given, each with its "slot"`,
      );
    }
  });
  const names = entries.map((e) => text(e.name)).filter(Boolean);
  if (names.some((n, i) => names.findIndex((m) => sameName(m, n)) !== i)) {
    problems.push("two npcs entries share a name; give each person their own");
  }
  problems.push(...misplacedNameProblems(entries, plan));
  return problems;
}
