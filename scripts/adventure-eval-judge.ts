/**
 * The LLM rubric for a generated adventure (#6099): what counting cannot
 * see. Scores are only comparable between runs judged by the same model
 * with this exact prompt.
 */

import { parseFencedJson } from "../packages/generator-engine/src/llm-response-utils";

export const JUDGE_SCORES = [
  "earnedMidpoint",
  "climaxStaging",
  "geography",
  "consistency",
  "gmUsability",
  "novelty",
] as const;

export type JudgeScoreId = (typeof JUDGE_SCORES)[number];

export interface JudgeResult {
  scores: Record<JudgeScoreId, number>;
  midpointTriggeredByArrival: boolean;
  climaxHoldsObjective: boolean;
  notes: string;
}

export const JUDGE_SYSTEM =
  "You are an experienced tabletop RPG game master reviewing a generated adventure you might run. Be strict and specific. A score of 3 means usable after editing; 5 is rare.";

export function judgeMessage(content: string, lore: string): string {
  return `Score this adventure from 1 to 5 on each of:
- earnedMidpoint: the midpoint turn follows from what the players found or did, not from simply arriving somewhere.
- climaxStaging: the climax happens where the primary objective can actually be achieved, and a GM can picture the scene.
- geography: places differ in purpose, travel between them matters, and routes offer a real choice.
- consistency: no fact, timeline or physical detail contradicts another. The "Routes" and "Clock" lines are calculated by code and their sums are correct, locked links included; do not dispute their arithmetic. Do report prose that conflicts with them.
- gmUsability: a GM can run it from the page without reconstructing the plot.
- novelty: the premise and set pieces avoid the obvious.

Also answer:
- midpointTriggeredByArrival: does the midpoint turn fire just because the party enters a place?
- climaxHoldsObjective: is what the primary objective needs present where the climax happens?

Note: any **Routes:** and **Clock:** lines are calculated by code from the adventure's fixed graph and are correct; do not dispute their arithmetic unless prose elsewhere contradicts them.

Return ONLY JSON:
{"scores": {${JUDGE_SCORES.map((id) => `"${id}": 3`).join(", ")}}, "midpointTriggeredByArrival": false, "climaxHoldsObjective": true, "notes": "one or two sentences on the biggest weakness"}

<adventure>
${content}

${lore}
</adventure>`;
}

const isScore = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5;

type Json = Record<string, unknown>;

function readJson(reply: string): Json {
  try {
    return parseFencedJson<Json>(reply) ?? {};
  } catch {
    return {};
  }
}

function readScores(value: unknown): Record<JudgeScoreId, number> | null {
  const scores = (value ?? {}) as Json;
  if (!JUDGE_SCORES.every((id) => isScore(scores[id]))) return null;
  return Object.fromEntries(
    JUDGE_SCORES.map((id) => [id, scores[id] as number]),
  ) as Record<JudgeScoreId, number>;
}

/** The reply's verdict, or `null` when any part is missing or out of range. */
export function parseJudgeReply(reply: string): JudgeResult | null {
  const raw = readJson(reply);
  const scores = readScores(raw.scores);
  const { midpointTriggeredByArrival, climaxHoldsObjective } = raw;
  const answered = [midpointTriggeredByArrival, climaxHoldsObjective].every(
    (v) => typeof v === "boolean",
  );
  if (!scores || !answered) return null;
  return {
    scores,
    midpointTriggeredByArrival: midpointTriggeredByArrival as boolean,
    climaxHoldsObjective: climaxHoldsObjective as boolean,
    notes: typeof raw.notes === "string" ? raw.notes : "",
  };
}
