/**
 * People the ending needs who start somewhere else (#6414). The plan lets the
 * party meet them early, so an act has to say how they get to the finale: two
 * people who must sign there are no use back at the café.
 */

import { trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";
import { namesPerson } from "./adventure-key-people";
import type { AdventurePlan } from "./adventure-plan";

type Json = Record<string, unknown>;

/** Whoever must be persuaded and is not at the finale; the objective itself moves anyone to rescue. */
const awayFromFinale = (plan: AdventurePlan | undefined): string[] =>
  (plan?.npcs ?? []).flatMap((p) =>
    p.part === "persuade" && p.name && p.home !== plan!.skeleton.climax.at
      ? [p.name]
      : [],
  );

/** Stage 3 line: who must travel to the finale; empty when everybody is there. */
export function finaleCompanyLine(
  plan: AdventurePlan | undefined,
  place: string,
): string {
  const people = awayFromFinale(plan).map((n) => `"${n}"`);
  return people.length
    ? `- The ending needs ${people.join(" and ")} at "${place}", but the party meets them elsewhere. In an act before the last, or as the last begins, say in one sentence how each gets there: they come with the party, or what makes them go.\n`
    : "";
}

const MOVES =
  /\b(?:go(?:es)?|com(?:e|es|ing)|travel\w*|join(?:s|ing)?|br(?:ing|ings|inging|ought)|escort\w*|accompan\w*|sets? out|follow\w*|arriv\w*|leaves?|heads?|walks?|rides?|summon\w*|carr(?:y|ies)|with the (?:party|crew))\b/i;

/** Soft problems: someone the ending needs is left behind. */
export function leftBehindProblems(
  consequences: Json,
  plan: AdventurePlan | undefined,
  place: string,
): string[] {
  const sentences = [
    ...asArray(consequences.escalationBeats)
      .map(asRecord)
      .flatMap((b) => [text(b.trigger), text(b.consequence)]),
    ...asArray(consequences.climaxSetPieces).map((c) =>
      text(asRecord(c).situation),
    ),
  ].flatMap((prose) => prose.split(/(?<=[.!?;])\s+/));
  return awayFromFinale(plan)
    .filter(
      (name) => !sentences.some((s) => namesPerson(s, name) && MOVES.test(s)),
    )
    .map(
      (name) =>
        `the ending needs "${name}" at "${place}", but nothing says how they get there; add a sentence to an act saying "${name}" comes with the party or what makes them go`,
    );
}
