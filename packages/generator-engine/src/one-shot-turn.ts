/**
 * The turn in the middle of a one-shot: one moment, set off by the party,
 * after which the adventure is about something else. It is planned with the
 * scenes, so the scene that holds it and the finale are written knowing it.
 */

import { rec, str } from "./one-shot-json";
import type {
  OneShotAdventure,
  OneShotGap,
  OneShotScene,
  OneShotTurn,
} from "./one-shot-types";
import { type Rng, pickFrom } from "./random-utils";

/** Where the turn may fall: a middle scene every party plays, if there is one. */
export function turnScenes(scenes: OneShotScene[]): OneShotScene[] {
  const middle = scenes.filter((s) => s.kind === "middle");
  const essential = middle.filter((s) => s.essential);
  return essential.length ? essential : middle;
}

/**
 * A plan can mark every middle scene optional, and the review may not change
 * that. The scene that holds the turn is then essential, so no party skips it.
 */
export function keepTurnScene(
  scenes: OneShotScene[],
  turn: OneShotTurn | undefined,
): OneShotScene[] {
  if (!turn || scenes.some((s) => s.kind === "middle" && s.essential)) {
    return scenes;
  }
  return scenes.map((s) =>
    s.kind === "middle" && s.id === turn.sceneId
      ? { ...s, essential: true, skip: undefined }
      : s,
  );
}

/** A turn needs what sets it off and what changes; an unknown scene is left for the check. */
export function parseTurn(
  raw: unknown,
  sceneIds: (id: string) => string | undefined,
): OneShotTurn | undefined {
  const t = rec(raw);
  const trigger = str(t.trigger);
  const change = str(t.change);
  if (!trigger || !change) return undefined;
  return {
    sceneId: sceneIds(str(t.sceneId)) ?? "",
    trigger,
    change,
    after: str(t.after),
  };
}

/** The review's turn when it gives a whole one, otherwise the turn as it was. */
export const repairTurn = (
  turn: OneShotTurn | undefined,
  raw: unknown,
  sceneIds: (id: string) => string | undefined,
): OneShotTurn | undefined => parseTurn(raw, sceneIds) ?? turn;

export function checkTurn(adventure: OneShotAdventure): OneShotGap[] {
  const allowed = turnScenes(adventure.scenes);
  if (!allowed.length) return [];
  const where = allowed.map((s) => `"${s.title}"`).join(" or ");
  const { turn } = adventure;
  if (!turn) {
    return [
      {
        area: "scene",
        message: `Nothing changes the adventure halfway. Give ${where} a turn: what the party does to set it off, what changes, and what they have to weigh afterwards.`,
      },
    ];
  }
  const gap = (message: string): OneShotGap => ({
    area: "scene",
    id: turn.sceneId || undefined,
    message,
  });
  return [
    ...(allowed.some((s) => s.id === turn.sceneId)
      ? []
      : [gap(`Move the turn to ${where}, a middle scene no party skips.`)]),
    ...(turn.after
      ? []
      : [
          gap(
            "Say what the party has to weigh after the turn, and how the finale differs because of it.",
          ),
        ]),
  ];
}

interface TurnNames {
  patron: string;
  villain: string;
  witness: string;
  item: string;
}

interface LocalTurn extends Omit<OneShotTurn, "sceneId"> {
  /** What the turn leaves the party to decide in the finale. */
  question: string;
  /** What each answer adds to the good and the costly ending. */
  yes: string;
  no: { condition: string; consequence: string };
}

/** Turns that hold for any locally built one-shot, whatever its truth. */
const LOCAL_TURNS: ((n: TurnNames) => LocalTurn)[] = [
  (n) => ({
    trigger: `The party asks why ${n.patron} wanted strangers for this job, or finds the answer among what it has gathered.`,
    change: `${n.patron} had a hand in how this began, and hired outsiders so that nobody who knew would ask.`,
    after: `The party must decide whether it still works for ${n.patron}. In the finale, ${n.villain} offers to keep the secret in return for being let go.`,
    question: `Does the party refuse ${n.villain}'s offer and bring ${n.patron}'s part in this into the open?`,
    yes: `What ${n.patron} did comes out, and people can judge it for themselves.`,
    no: {
      condition: `The party accepts ${n.villain}'s offer or keeps ${n.patron}'s secret.`,
      consequence: `${n.patron}'s part in it stays hidden, and ${n.villain} can use it again.`,
    },
  }),
  (n) => ({
    trigger: "The party gets what it came to this scene for.",
    change: `${n.villain} makes the people who helped them pay for it, starting with those closest to ${n.witness}.`,
    after: `The party can press on at once or help ${n.witness} first. In the finale, ${n.villain} offers to leave them alone if the party walks away.`,
    question: `Does the party refuse ${n.villain}'s offer and still protect ${n.witness}?`,
    yes: `${n.witness} and those close to them are safe.`,
    no: {
      condition: `The party takes ${n.villain}'s offer, or leaves ${n.witness} to face them alone.`,
      consequence: `${n.witness} pays for helping the party, and remembers it.`,
    },
  }),
  (n) => ({
    trigger: `The party learns what ${n.villain} wants ${n.item} for.`,
    change: `${n.villain} is right about part of it: leaving ${n.item} where it was would have hurt people too.`,
    after: `Stopping ${n.villain} is no longer enough. The finale also asks what the party will do about the harm they were right about.`,
    question: `Does the party also deal with the harm ${n.villain} was right about?`,
    yes: `The harm ${n.villain} was right about is dealt with too.`,
    no: {
      condition: `The party stops ${n.villain} but leaves the harm they were right about for someone else.`,
      consequence: `The harm ${n.villain} warned of goes on, and more people start to agree with them.`,
    },
  }),
];

/** Adds a turn to a locally built one-shot, and makes its finale answer it. */
export function addLocalTurn(
  adventure: OneShotAdventure,
  names: TurnNames,
  rng: Rng,
): void {
  const allowed = turnScenes(adventure.scenes);
  if (!allowed.length) return;
  const sceneId = allowed[Math.floor(allowed.length / 2)].id;
  const { question, yes, no, ...turn } = pickFrom(LOCAL_TURNS, rng)(names);
  adventure.turn = { sceneId, ...turn };
  adventure.decisions = adventure.decisions?.map((d) =>
    d.id === "clean"
      ? { ...d, question, introducedIn: sceneId, fromTurn: true }
      : d,
  );
  adventure.endings = adventure.endings.map((e) => {
    if (e.requires?.clean === true) {
      return { ...e, consequence: `${e.consequence} ${yes}` };
    }
    return e.requires?.clean === false ? { ...e, ...no } : e;
  });
  adventure.solution?.steps.push(`Settle what the turn left open: ${question}`);
}

/** Fields may arrive without a full stop; run together they need one. */
const sentence = (text: string) =>
  /[.!?…]["”’')]*$/.test(text) ? text : `${text}.`;

/** The turn as the GM reads it in its scene. */
export function turnBlock(
  adventure: OneShotAdventure,
  scene: OneShotScene,
): string {
  const { turn } = adventure;
  if (!turn || turn.sceneId !== scene.id) return "";
  return `**The turn:** ${sentence(turn.trigger)} ${sentence(turn.change)}${turn.after ? `\n\n**After the turn:** ${turn.after}` : ""}`;
}

/** The turn on the cheat sheet, with the scene it falls in. */
export function sheetTurn(adventure: OneShotAdventure): string {
  const { turn } = adventure;
  if (!turn) return "";
  const scene = adventure.scenes.find((s) => s.id === turn.sceneId);
  const decision = adventure.decisions?.find((d) => d.fromTurn);
  return `\n## The Turn\n${[
    `- Set off by: ${turn.trigger}${scene ? ` _(${scene.title})_` : ""}`,
    `- What changes: ${turn.change}`,
    turn.after && `- Afterwards: ${turn.after}`,
    decision && `- The finale asks: ${decision.question}`,
  ]
    .filter(Boolean)
    .join("\n")}\n`;
}
