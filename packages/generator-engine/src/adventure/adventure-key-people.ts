/**
 * The people the objective hangs on are known before the finale (#6315). The
 * plan places someone to persuade at the climax unless they belong at the
 * start, which suits one queen in her court, but not a bargain between two
 * people the party has never met or heard of.
 */

import { sameName, trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";
import { normalizeToken, parsePersonName } from "./adventure-cast-names";
import { planActPlaces } from "./adventure-journey";
import type { AdventurePlan } from "./adventure-plan";
import { keyPeopleOf } from "./adventure-plan-cast";
import { entryNode } from "./adventure-skeleton-graph";

type Json = Record<string, unknown>;

/** Whether the prose names a person, by their given name or surname. */
export function namesPerson(prose: string, name: string): boolean {
  const person = parsePersonName(name);
  if (!person) return prose.includes(name);
  const words = new Set(
    prose
      .split(/[\s\-—–/]+/)
      .map((w) => normalizeToken(w.replace(/['’]s?(?=\P{L}*$)/u, ""))),
  );
  return [person.given, person.surname].some((n) => n && words.has(n));
}

const ANYBODY =
  "(?:someone|somebody|(?:a|an|any|one|some)\\s+(?:of\\s+the\\s+)?(?:[a-z-]+\\s+){0,2}?(?:villagers?|townsperson|townsfolk|citizens?|residents?|locals?|neighbou?rs?|donors?|volunteers?|witness(?:es)?|elders?|survivors?|mourners?|descendants?|relatives?|person))";
const GIVES =
  "(?:apolog|confess|forgiv|volunteer|consent|admit|testif|sacrific|swear|vow|agree|speak|offer|renounc|give\\s+up)";
/** "a villager publicly offers a true apology", "persuade someone to speak". */
const UNNAMED_DECIDER = new RegExp(
  `\\b(?:${ANYBODY}\\b[^.;,]{0,40}?\\b${GIVES}|(?:persuade|convince)\\s+${ANYBODY}\\b)`,
  "i",
);

/** Soft problem: the objective hangs on somebody the situation never names (#6411). */
export function unnamedDeciderProblems(situation: Json): string[] {
  const found = UNNAMED_DECIDER.exec(text(situation.primaryObjective));
  if (!found || keyPeopleOf(situation).length > 0) return [];
  return [
    `"primaryObjective" hangs on nobody in particular ("${found[0]}"); name the one person who must do it there and in "keyPeople" ("part": "persuade", "meet": "start"), and say in "hiddenTruth" what they did, to whom, and why they hold back. Use the villain only if that is who must do it`,
  ];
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

/**
 * The plan with at most one person to persuade waiting at the finale: when
 * three sides must agree, one is met at the start and another on the way
 * (#6350). If nobody is at the start because one must be found, whoever would
 * wait is moved there instead. Done once the map is settled, so that an act goes where they are.
 */
export function withBargainerOnTheWay(
  plan: AdventurePlan | undefined,
  acts: number,
): AdventurePlan | undefined {
  if (!plan) return undefined;
  const { climax } = plan.skeleton;
  const sides = plan.npcs.filter((p) => p.part === "persuade");
  const waiting = sides.filter((p) => p.home === climax.at);
  const places = planActPlaces(plan.skeleton, acts)?.slice(0, -1) ?? [];
  const startsWithNobody = !sides.some((p) => p.home === places[0]);
  const home = startsWithNobody
    ? places[0]
    : places.findLast((id) => id !== climax.at);
  if (waiting.length < 2 || !home) return plan;
  const moved = new Set(waiting.slice(1));
  return {
    ...plan,
    npcs: plan.npcs.map((p) => {
      if (!moved.has(p)) return p;
      const { holds: _holds, ...rest } = p;
      return { ...rest, home };
    }),
  };
}

/**
 * Everyone the objective hangs on who waits at the finale: whoever must be
 * persuaded there, and the villain when the objective itself names them, as
 * with a hermit captain who is both the threat and the one to win over.
 */
function finaleDeciders(
  situation: Json,
  plan: AdventurePlan | undefined,
): string[] {
  if (!plan) return [];
  const { climax } = plan.skeleton;
  if (entryNode(plan.skeleton)?.id === climax.at) return [];
  const objective = text(situation.primaryObjective);
  return plan.npcs.flatMap((p) =>
    p.home === climax.at &&
    p.name &&
    (p.part === "persuade" ||
      (p.role === "antagonist" && namesPerson(objective, p.name)))
      ? [p.name]
      : [],
  );
}

/**
 * Stage 3 lines: who the party must hear of before the finale, and that they
 * are found at its place.
 */
export function finaleDecidersLine(
  situation: Json,
  plan: AdventurePlan | undefined,
  place: string,
): string {
  return finaleDeciders(situation, plan)
    .map(
      (name) =>
        `- The objective hangs on "${name}", whom the party meets only in the final scene. The players do not know this yet. One discovery's "text" must name "${name}" and "${place}", so the party learns who they need, why, and where to go. An act or a discovery also shows what they want or fear: a letter, an envoy, an order they gave or someone who knows them. They stay where they are.\n`,
    )
    .join("");
}

/** What the party can learn on the way: the discoveries, and what people and places before the finale offer. */
function learnedOnTheWay(
  consequences: Json,
  cast: Json,
  place: string,
): string[] {
  const records = (list: unknown) => asArray(list).map(asRecord);
  return [
    ...records(consequences.discoveries).map(
      (d) => `${text(d.title)}. ${text(d.text)}`,
    ),
    ...records(cast.keyLocations)
      .filter((l) => !sameName(text(l.name), place))
      .map((l) => text(l.leverage)),
    ...records(cast.npcs)
      .filter((n) => !sameName(text(n.operatesAt), place))
      .map((n) => text(n.leverage)),
  ];
}

/** Everyone at the finale the objective hangs on whom nothing on the way points to. */
function unseenDeciders(
  situation: Json,
  consequences: Json,
  cast: Json,
  place: string,
  plan: AdventurePlan | undefined,
): string[] {
  const where = place.replace(/^the\s+/i, "").toLowerCase();
  const directions = learnedOnTheWay(consequences, cast, place).filter((t) =>
    t.toLowerCase().includes(where),
  );
  return finaleDeciders(situation, plan).filter(
    (name) => !directions.some((t) => namesPerson(t, name)),
  );
}

/**
 * Soft problems: nothing on the way tells the party who the objective hangs on
 * and where they are. A name in passing is not enough: "Brindle's order is
 * still missing" says neither (#6348).
 */
export function unseenDeciderProblems(
  ...args: Parameters<typeof unseenDeciders>
): string[] {
  const place = args[3];
  return unseenDeciders(...args).map(
    (name) =>
      `the objective hangs on "${name}" at "${place}", but the party cannot learn that; have one discovery's "text" name both "${name}" and "${place}" and say why they are needed`,
  );
}

/** The discovery best placed to say where `name` is: found before the finale, and about them if any is. */
function discoveryToExtend(
  discoveries: readonly Json[],
  cast: Json,
  place: string,
  name: string,
): Json | undefined {
  const atFinale = [
    place,
    ...asArray(cast.npcs)
      .map(asRecord)
      .filter((n) => sameName(text(n.operatesAt), place))
      .map((n) => text(n.name)),
  ];
  const early = discoveries.filter((d) =>
    asArray(d.foundAt).some(
      (at) => text(at) && !atFinale.some((late) => sameName(late, text(at))),
    ),
  );
  return (
    early.find((d) => namesPerson(`${text(d.title)}. ${text(d.text)}`, name)) ??
    early[0]
  );
}

/**
 * The consequences with a sentence added to a discovery for each person the
 * party still cannot learn about, for when the model leaves it so (#6350).
 */
export function withDeciderDirections(
  situation: Json,
  consequences: Json,
  cast: Json,
  place: string,
  plan: AdventurePlan | undefined,
): Json {
  const names = unseenDeciders(situation, consequences, cast, place, plan);
  if (names.length === 0) return consequences;
  const discoveries = asArray(consequences.discoveries).map(asRecord);
  for (const name of names) {
    const chosen = discoveryToExtend(discoveries, cast, place, name);
    if (!chosen) continue;
    const said = text(chosen.text).replace(/([^.!?…"'”’)])$/, "$1.");
    discoveries[discoveries.indexOf(chosen)] = {
      ...chosen,
      text: `${said} It also shows that the party needs ${name}, who is at ${place}.`.trim(),
    };
  }
  return { ...consequences, discoveries };
}

/** Final-check hint when that is still so after the retry, or empty. */
export function unseenDeciderHint(
  ...args: Parameters<typeof unseenDeciderProblems>
): string {
  const problems = unseenDeciderProblems(...args);
  return problems.length > 0
    ? ` The party cannot find its way to the ending: ${problems.join(" | ")}. Treat this as a resolution failure and revise that discovery.`
    : "";
}
