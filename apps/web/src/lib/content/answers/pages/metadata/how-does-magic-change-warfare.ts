import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-does-magic-change-warfare.ts reuses this summary.
 */
const discovery = {
  id: "answer-magic-change-warfare",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding"],
  primaryIntent: "how does magic change warfare",
  intentAliases: [
    "how magic changes warfare in fantasy worldbuilding",
    "fantasy warfare with magic scouting logistics and signals",
    "magical warfare doctrine and counters guide",
    "how armies adapt to magic in a fantasy world",
    "fantasy military worldbuilding with bounded magic",
  ],
  userJob: "understand",
  uniqueValue:
    "A bounded-capability method for magical warfare: fix scarcity, cost, range and counters for one capability, then trace it through reconnaissance, logistics, communications, fortification, force concentration and doctrine, with a worked army redesign.",
  relatedIntents: [
    "answer-fantasy-city-defence-flight-teleportation",
    "answer-large-battle-pcs-in-army",
    "answer-magic-affects-politics-and-government",
    "answer-how-does-magic-change-society-in-a-fantasy-world",
    "answer-create-magic-system",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-fantasy-city-defence-flight-teleportation",
      reason:
        "The city-defence answer designs layered fortification against flight and teleportation in one settlement; this answer covers the wider conduct of war, including scouting, supply, signals, concentration and doctrine, and links to that answer for city detail.",
    },
    {
      with: "answer-magic-affects-politics-and-government",
      reason:
        "The politics answer follows magic through courts, licensing and state offices; this answer follows the same capabilities through armies in the field and the doctrine they adopt.",
    },
    {
      with: "answer-how-does-magic-change-society-in-a-fantasy-world",
      reason:
        "The society hub traces magic through schooling, work, faith, law and government; this answer takes warfare, one of its domains, and works it in operational detail.",
    },
    {
      with: "answer-create-magic-system",
      reason:
        "The magic-system answer designs rules, costs and limits; this answer assumes a bounded capability exists and shows what an army does because of it.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
  "how-do-i-run-a-large-battle-when-the-player-characters-are-part-of-an-army",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-does-magic-affect-politics-and-government",
  "how-do-you-create-a-magic-system",
  "how-common-should-magic-be-in-a-fantasy-world",
];

const summary: AnswerSummary = {
  slug: "how-does-magic-change-warfare",
  question: "How does magic change warfare?",
  kind: "framework",
  shortAnswer:
    "Magic changes warfare only as far as its bounds allow. Fix who can cast, what each casting costs, how reliable and far-reaching it is, and what stops it, then follow that one capability through reconnaissance, logistics, communications, fortification, counters, force concentration and doctrine. A rare, costly scrying rite makes generals protect a few seers and distrust single reports; cheap, reliable message magic lets dispersed columns coordinate and concentrate late. The spell list matters less than scarcity, reliability and the counter the enemy can afford.",
  category: "worldbuilding",
  publishedAt: "2026-12-09",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Bound one magical capability, then trace it through scouting, supply, signals, fortification, counters, concentration and doctrine, with a worked army.",
  },
};

export default { summary, discovery, relatedAnswers };
