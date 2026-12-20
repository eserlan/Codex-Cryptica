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
import { namesBySlot } from "./adventure-structure-slots";
import type {
  AdventurePlan,
  FactionStance,
  PlanFaction,
  PlanNpc,
} from "./adventure-plan";

type Json = Record<string, unknown>;

const STANCE_TEXT: Record<FactionStance, string> = {
  threat: "the threat: the power behind the crisis",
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

function personLine(plan: AdventurePlan, p: PlanNpc): string {
  const { skeleton: s } = plan;
  const clue = p.holds ? s.clues.find((c) => c.id === p.holds) : undefined;
  const conclusion = clue
    ? s.conclusions.find((k) => k.id === clue.supports)
    : undefined;
  const source = conclusion
    ? `; the source of the clue there that shows ${conclusion.id} ("${conclusion.statement}")`
    : "";
  return `- ${p.id}: ${ROLE_TEXT[p.role]}, of ${p.faction}, met at place slot ${p.home}${source}`;
}

const factionLine = (f: PlanFaction) =>
  `- ${f.id} (${STANCE_TEXT[f.stance]})${f.brief ? `: ${f.brief}` : ""}`;

/** Stage 2 message block: one npcs slot per person, in their factions. */
export function castPeopleBlock(plan: AdventurePlan): string {
  return `
PEOPLE (fixed by code; fill them in, do not add anyone). Write exactly one npcs entry for each person below and set its "slot" to the person id. Write no other npcs entry.
Factions:
${plan.factions.map(factionLine).join("\n")}
People:
${plan.npcs.map((p) => personLine(plan, p)).join("\n")}
- A person's "agenda" is their faction's aim, in their own terms. A source of a clue knows or holds it, and their "secret" or "leverage" is how the party gets it.
- Leave every "operatesAt" and "opposes" as ""; code fills them in from the places and factions.
`;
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
): Json {
  const names = personNames(cast);
  const npcs = asArray(cast.npcs).map((raw) => {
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
  return { ...cast, npcs };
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
