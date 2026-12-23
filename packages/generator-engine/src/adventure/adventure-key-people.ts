/**
 * The people the objective hangs on are known before the finale (#6315). The
 * plan places someone to persuade at the climax unless they belong at the
 * start, which suits one queen in her court, but not a bargain between two
 * people the party has never met or heard of.
 */

import { sameName, trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";
import { normalizeToken, parsePersonName } from "./adventure-cast-names";
import type { AdventurePlan } from "./adventure-plan";
import { keyPeopleOf } from "./adventure-plan-cast";
import { entryNode } from "./adventure-skeleton-graph";

type Json = Record<string, unknown>;

/** Whether the prose names a person, by their given name or surname. */
function namesPerson(prose: string, name: string): boolean {
  const person = parsePersonName(name);
  if (!person) return prose.includes(name);
  const words = new Set(
    prose
      .split(/[\s\-—–/]+/)
      .map((w) => normalizeToken(w.replace(/['’]s?(?=\P{L}*$)/u, ""))),
  );
  return [person.given, person.surname].some((n) => n && words.has(n));
}

/**
 * The situation with at least one side of a bargain met at the start: the one
 * the opening already shows, else the first. Unchanged when fewer than two
 * people must be persuaded, or the party meets one of them early anyway.
 */
export function withEarlyBargainer(situation: Json): Json {
  const sides = keyPeopleOf(situation).filter((p) => p.part === "persuade");
  if (sides.length < 2 || sides.some((p) => p.atStart || p.found)) {
    return situation;
  }
  const shown = [situation.coldOpen, situation.initialSituation].flatMap(
    (prose) => sides.filter((p) => namesPerson(text(prose), p.name)),
  );
  const { name } = shown[0] ?? sides[0]!;
  return {
    ...situation,
    keyPeople: asArray(situation.keyPeople).map((raw) => {
      const person = asRecord(raw);
      return sameName(text(person.name), name)
        ? { ...person, meet: "start" }
        : raw;
    }),
  };
}

/** Everyone whose decision the objective hangs on and who waits at the finale. */
function finaleDeciders(plan: AdventurePlan | undefined): string[] {
  if (!plan) return [];
  const { climax } = plan.skeleton;
  if (entryNode(plan.skeleton)?.id === climax.at) return [];
  return plan.npcs.flatMap((p) =>
    p.part === "persuade" && p.home === climax.at && p.name ? [p.name] : [],
  );
}

/** Stage 3 lines: who must be introduced before the finale. */
export function finaleDecidersLine(plan: AdventurePlan | undefined): string {
  return finaleDeciders(plan)
    .map(
      (name) =>
        `- The objective hangs on "${name}", whom the party meets only in the final scene. Before then, an act or a discovery must name them and show what they want or fear, so the party can prepare: a letter, an envoy, an order they gave or someone who knows them. They stay where they are.\n`,
    )
    .join("");
}

/** Soft problems: someone the objective hangs on is unheard of until the finale. */
export function unseenDeciderProblems(
  situation: Json,
  consequences: Json,
  plan: AdventurePlan | undefined,
): string[] {
  const beats = asArray(consequences.escalationBeats).map(asRecord);
  const early = [
    situation.coldOpen,
    situation.midpointTurn,
    ...beats.slice(0, -1).flatMap((b) => [b.trigger, b.consequence]),
    ...asArray(consequences.discoveries)
      .map(asRecord)
      .flatMap((d) => [d.title, d.text]),
  ]
    .map(text)
    .join(" ");
  return finaleDeciders(plan)
    .filter((name) => !namesPerson(early, name))
    .map(
      (name) =>
        `the objective hangs on "${name}", but nothing before the final scene names them; have an earlier act or a discovery name them and show what they want`,
    );
}
