import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-do-you-do-with-murder-hobos-in-an-rpg-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-murder-hobos-in-rpg-campaign",
  parentCluster: "table-management",
  primaryIntent: "what to do with murder hobos in an rpg campaign",
  intentAliases: [
    "how to deal with murder hobos",
    "murder hobo player",
    "how to stop murder hobos",
    "players kill every npc",
    "players attack everyone in dnd",
  ],
  userJob: "understand",
  uniqueValue:
    "Separates a genuinely disruptive playstyle from a chaotic-but-fun one before recommending any fix, and treats the actual fix as an out-of-game conversation and Session 0 realignment first, with in-fiction consequences following naturally from what happened rather than escalating as GM punishment.",
  relatedIntents: [
    "answer-session-zero",
    "answer-players-going-off-script",
    "answer-how-much-rule-of-cool-should-a-dm-allow",
    "for-sandbox-campaigns",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-run-a-successful-session-0",
  "how-do-you-handle-players-going-off-script-as-a-gm",
  "how-do-i-get-my-rpg-party-to-work-together",
  "how-much-rule-of-cool-should-a-dm-allow",
];

const summary: AnswerSummary = {
  slug: "what-do-you-do-with-murder-hobos-in-an-rpg-campaign",
  question: "What do you do with murder hobos in your RPG campaign?",
  kind: "framework",
  shortAnswer:
    "First check whether murder hobo behaviour is actually a problem: if everyone at the table enjoys a violent, chaotic playstyle, there is nothing to fix. A violent character can still be played cooperatively; the concern is whether the player's choices repeatedly break agreed expectations, limit other players' agency, or make the game less enjoyable. Address a mismatch out of game, while letting proportionate in-fiction consequences follow from the established world. Escalating with tougher enemies to punish the behaviour treats a table disagreement as a combat problem and usually makes it worse.",
  category: "session-prep",
  publishedAt: "2026-09-27",
  labels: [],
  discovery: { ...{ clusters: [], acknowledgedOverlap: [] }, ...discovery },
  seo: {
    description:
      "Tell a real problem from harmless chaos, fix murder hobo behaviour with an out-of-game talk and a Session 0 reset, and use believable consequences instead of escalating.",
  },
};

export default { summary, discovery, relatedAnswers };
