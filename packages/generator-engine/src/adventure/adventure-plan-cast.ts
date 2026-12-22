/**
 * The plan's people in the cast stage (#6147 PR 2). The plan fixes who each
 * person is to the story: their faction, their role, where the party meets
 * them and the clue they are the source of. The cast stage writes one npcs
 * entry per person slot and only names and describes them; code writes
 * where they operate and whom they oppose from the plan.
 */

import { sameName, trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";
import { findBeatNode } from "./adventure-find-target";
import { entryNode, locationNodes } from "./adventure-skeleton-graph";
import { npcHolderName } from "./adventure-staged-route-hints";
import { namesBySlot } from "./adventure-structure-slots";
import type {
  AdventurePlan,
  FactionStance,
  PlanFaction,
  PlanNpc,
} from "./adventure-plan";

type Json = Record<string, unknown>;

const STANCE_TEXT: Record<FactionStance, string> = {
  threat:
    "the threat: the power behind the crisis; loses if the party succeeds",
  patron: "the patron: wants the party to succeed",
  rival: "the rival: wants the same prize for itself",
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
  rival: "the rival's leader",
  informant: "an informant",
};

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
}

const MAX_KEY_PEOPLE = 2;
const MAX_NAME_CHARS = 60;

function keyPersonHome(
  plan: AdventurePlan,
  part: KeyPerson["part"],
): string | undefined {
  return part === "persuade"
    ? plan.skeleton.climax.at
    : (findBeatNode(plan.skeleton)?.id ?? entryNode(plan.skeleton)?.id);
}

function availableInformants(
  npcs: readonly PlanNpc[],
  assigned: ReadonlyMap<string, string>,
): PlanNpc[] {
  return npcs.filter(
    (npc) => npc.role === "informant" && !assigned.has(npc.id),
  );
}

function keyPersonSlot(
  npcs: readonly PlanNpc[],
  informants: readonly PlanNpc[],
  home: string,
  maxNpcs: number,
): string | undefined {
  const resident = informants.find((npc) => npc.home === home);
  return (
    resident?.id ??
    (npcs.length < maxNpcs ? `p${npcs.length + 1}` : informants.at(-1)?.id)
  );
}

function keyPersonNpc(
  living: PlanNpc | undefined,
  id: string,
  patronId: string,
  home: string,
  part: KeyPerson["part"],
  plan: AdventurePlan,
): PlanNpc {
  if (!living) return { id, faction: patronId, role: "informant", home, part };

  const heldClue = living.holds
    ? plan.skeleton.clues.find(
        (clue) => clue.id === living.holds && clue.at === home,
      )
    : undefined;
  const { holds: _holds, ...reused } = living;
  return { ...reused, home, ...(heldClue ? { holds: heldClue.id } : {}), part };
}

function replaceOrAppendNpc(
  npcs: readonly PlanNpc[],
  person: PlanNpc,
): PlanNpc[] {
  return npcs.some((npc) => npc.id === person.id)
    ? npcs.map((npc) => (npc.id === person.id ? person : npc))
    : [...npcs, person];
}

/** The people the objective hangs on, as the situation named them. */
export function keyPeopleOf(situation: Json): KeyPerson[] {
  const people: KeyPerson[] = [];
  for (const raw of asArray(situation.keyPeople)) {
    const { name: rawName, part } = asRecord(raw);
    const name = npcHolderName(text(rawName));
    if (!name || name.length > MAX_NAME_CHARS) continue;
    if (part !== "protect" && part !== "persuade") continue;
    if (!people.some((p) => sameName(p.name, name)))
      people.push({ name, part });
  }
  return people.slice(0, MAX_KEY_PEOPLE);
}

/**
 * The plan with a slot for each person the objective hangs on, so they always
 * get an npcs entry. Someone to protect is met where the target is found, else
 * at the start; someone to persuade is at the climax. They join the plan while
 * the scale has room, else take over an informant's slot.
 */
export function withKeyPeople(
  plan: AdventurePlan,
  keyPeople: readonly KeyPerson[],
  maxNpcs: number,
): { plan: AdventurePlan; people: Map<string, string> } {
  const patron = plan.factions.find((f) => f.stance === "patron");
  const people = new Map<string, string>();
  let npcs = plan.npcs;
  for (const { name, part } of keyPeople) {
    const home = keyPersonHome(plan, part);
    if (!home || !patron) continue;
    const free = availableInformants(npcs, people);
    const living = free.find((npc) => npc.home === home);
    const id = keyPersonSlot(npcs, free, home, maxNpcs);
    if (!id) continue;
    const person = keyPersonNpc(living, id, patron.id, home, part, plan);
    npcs = replaceOrAppendNpc(npcs, person);
    people.set(id, name);
  }
  return { plan: { ...plan, npcs }, people };
}

const PART_TEXT: Record<NonNullable<PlanNpc["part"]>, string> = {
  protect: "the person the objective is about, whom the party must keep safe",
  persuade: "the person whose decision the objective hangs on, still undecided",
};

function personLine(plan: AdventurePlan, p: PlanNpc): string {
  const { skeleton: s } = plan;
  const clue = p.holds ? s.clues.find((c) => c.id === p.holds) : undefined;
  const conclusion = clue
    ? s.conclusions.find((k) => k.id === clue.supports)
    : undefined;
  const source = conclusion
    ? `; the source of the clue there that shows ${conclusion.id} ("${conclusion.statement}")`
    : "";
  const role = p.part ? PART_TEXT[p.part] : ROLE_TEXT[p.role];
  return `- ${p.id}: ${role}, of ${p.faction}, met at place slot ${p.home}${source}`;
}

const factionLine = (f: PlanFaction) =>
  `- ${f.id} (${STANCE_TEXT[f.stance]})${f.brief ? `: ${f.brief}` : ""}`;

/** Stage 2 message block: one npcs slot per person, in their factions. */
/** Names the situation already fixed, by place slot and person slot. */
export interface PlanNames {
  places: Map<string, string>;
  people: Map<string, string>;
}

const NO_NAMES: PlanNames = { places: new Map(), people: new Map() };

const hasName = (names: Map<string, string>, name: string) =>
  [...names.values()].some((n) => sameName(n, name));

/**
 * Give each place and holder the situation's items name a slot (#6147): an
 * item's place goes to a free place slot, the climax last, and its holder
 * to someone who lives there, else an informant, else anyone left. `named`
 * holds the slots already taken by {@link withKeyPeople}.
 */
export function assetNames(
  plan: AdventurePlan,
  assets: readonly { place: string; heldBy: string }[],
  named: ReadonlyMap<string, string> = new Map(),
): PlanNames {
  const { skeleton: s } = plan;
  const climax = s.climax.at;
  const slots = [
    ...locationNodes(s).filter((n) => n.id !== climax),
    ...locationNodes(s).filter((n) => n.id === climax),
  ].map((n) => n.id);
  const places = new Map<string, string>();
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

export function castPeopleBlock(
  plan: AdventurePlan,
  names: PlanNames = NO_NAMES,
): string {
  return `
PEOPLE (fixed by code; fill them in, do not add anyone). Write exactly one npcs entry for each person below and set its "slot" to the person id. Write no other npcs entry.
Factions:
${plan.factions.map(factionLine).join("\n")}
People:
${plan.npcs.map((p) => personLine(plan, p)).join("\n")}
- A person's "agenda" is their faction's aim, in their own terms. A source of a clue knows or holds it, and their "secret" or "leverage" is how the party gets it.
- Leave every "operatesAt" and "opposes" as ""; code fills them in from the places and factions.
${namesLine(names)}`;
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
 * The cast with each person's place and opponent written in from the plan.
 * `placeNames` maps place slots to the names the cast gave them.
 */
export function applyPlanToCast(
  cast: Json,
  plan: AdventurePlan,
  placeNames: ReadonlyMap<string, string>,
  fixed: ReadonlyMap<string, string> = new Map(),
): Json {
  const named = withFixedNames(cast, "npcs", fixed);
  const names = personNames(named);
  const npcs = asArray(named.npcs).map((raw) => {
    const e = asRecord(raw);
    const p = plan.npcs.find((q) => q.id === text(e.slot));
    if (!p) return e;
    const lead = opposedLead(plan, p);
    return {
      ...e,
      operatesAt: placeNames.get(p.home) ?? text(e.operatesAt),
      opposes: (lead && names.get(lead.id)) ?? "",
    };
  });
  return { ...named, npcs };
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

/** Person slots the cast left empty, doubled or invented: soft, so the stage is retried. */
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
  return problems;
}
