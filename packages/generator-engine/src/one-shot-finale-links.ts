/**
 * What the finale leans on has to come earlier: the turn decides something,
 * what each decision is about has been seen before, and in a mystery the
 * party has met the person behind it.
 */

import { rec } from "./one-shot-json";
import { whereaboutsTimeline } from "./one-shot-state";
import type {
  OneShotAdventure,
  OneShotDecision,
  OneShotGap,
  OneShotScene,
} from "./one-shot-types";

export const isMystery = (emphasis: string) =>
  emphasis === "Investigation / mystery";

/** Scenes every party plays before the finale. */
const earlierScenes = (scenes: OneShotScene[]) =>
  scenes.filter((s) => s.essential && s.kind !== "climax");

const titles = (scenes: OneShotScene[]) =>
  scenes.map((s) => `"${s.title}"`).join(" or ");

/** The questions whose subject the party first meets in this scene. */
export const introducedIn = (decisions: unknown[], sceneId: string): string[] =>
  decisions
    .map(rec)
    .filter((d) => d.introducedIn === sceneId && d.question)
    .map((d) => String(d.question));

/** Tells whoever writes a scene what the finale needs from it. */
export const introduceRule = (questions: string[]): string =>
  questions.length
    ? `The finale will ask: ${questions.map((q) => JSON.stringify(q)).join("; ")}. The party first meets what this is about here. Show it as something they see, hear or are told, without asking the question yet.`
    : "";

/** Merging a review keeps the links it left out. */
export const keepLinks = (
  before: OneShotDecision[] | undefined,
  after: OneShotDecision[] | undefined,
): OneShotDecision[] | undefined =>
  after?.map((d) => {
    const old = before?.find((b) => b.id === d.id);
    return {
      ...d,
      introducedIn: d.introducedIn ?? old?.introducedIn,
      fromTurn: d.fromTurn ?? old?.fromTurn,
    };
  }) ?? before;

/** The turn matters only if the ending depends on what the party makes of it. */
export function checkTurnDecides(adventure: OneShotAdventure): OneShotGap[] {
  const { turn, decisions, endings } = adventure;
  if (!turn || !decisions?.length) return [];
  const gap = (message: string): OneShotGap[] => [
    { area: "solution", message },
  ];
  const own = decisions.filter((d) => d.fromTurn);
  if (!own.length) {
    return gap(
      'The finale does not depend on the turn. Make one decision about what the turn left the party to weigh, mark it "fromTurn": true, and let the endings differ by its answer.',
    );
  }
  return own.some((d) =>
    endings.some((e) => Object.hasOwn(e.requires ?? {}, d.id)),
  )
    ? []
    : gap(
        `No ending depends on the turn's question, "${own[0].question}" Let its answer lead to different endings.`,
      );
}

/**
 * A choice about something the party has never heard of comes from nowhere.
 * One-shots saved before turns were planned never recorded this, so they are
 * left alone.
 */
export function checkDecisionsIntroduced(
  adventure: OneShotAdventure,
): OneShotGap[] {
  const allowed = earlierScenes(adventure.scenes);
  if (!allowed.length || !adventure.turn) return [];
  return (adventure.decisions ?? [])
    .filter((d) => !allowed.some((s) => s.id === d.introducedIn))
    .map((d) => ({
      area: "solution" as const,
      message: `Nothing before the finale prepares the party for "${d.question}" Show what it is about in ${titles(allowed)}, and name that scene in the decision's "introducedIn".`,
    }));
}

/** In a mystery, the party can talk to the culprit before knowing it is them. */
export function checkVillainMet(adventure: OneShotAdventure): OneShotGap[] {
  const villain = adventure.npcs.find((n) => n.id === adventure.antagonistId);
  const allowed = earlierScenes(adventure.scenes);
  if (!villain || !allowed.length || !isMystery(adventure.emphasis)) return [];
  // The same table the GM reads, so a state set in an earlier scene still holds.
  const met = whereaboutsTimeline(adventure).some(
    ({ scene, entries }) =>
      allowed.includes(scene) &&
      scene.npcIds.includes(villain.id) &&
      entries.some(
        (e) =>
          e.who === villain.id && (e.state === "free" || e.state === "here"),
      ),
  );
  return met
    ? []
    : [
        {
          area: "npc",
          id: villain.id,
          message: `The party never meets ${villain.name} before the finale, so they have nobody to suspect. Bring them into ${titles(allowed)} as someone to talk to, free and with an ordinary reason to be there, without giving them away.`,
        },
      ];
}
