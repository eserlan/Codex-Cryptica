import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-create-a-fictional-language-for-an-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-fictional-language",
  parentCluster: "naming",
  primaryIntent: "how to create a fictional language for an rpg",
  intentAliases: [
    "lightweight conlang for tabletop games",
    "how to design a fantasy language for roleplaying",
  ],
  userJob: "understand",
  uniqueValue:
    "A playable language kit with a pronunciation key, reusable roots, three structural rules and a worked harbour encounter, with a stopping point short of full conlang construction.",
  relatedIntents: ["generator-language-generator"],
  acknowledgedOverlap: [
    {
      with: "generator-language-generator",
      reason:
        "The answer teaches and demonstrates a manual language-design workflow; the generator creates a draft language profile.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-believable-fictional-religion",
  "what-should-an-rpg-settlement-contain",
  "how-do-you-make-an-alien-species-feel-believable",
  "how-do-i-make-different-cultures-feel-distinct-without-relying-on-stereotypes",
];

const summary: AnswerSummary = {
  slug: "how-do-you-create-a-fictional-language-for-an-rpg",
  question: "How do you create a fictional language for an RPG?",
  kind: "how-to",
  shortAnswer:
    "Create a fictional language for an RPG by choosing a small set of sounds, repeatable naming patterns, three simple structural rules and a dozen words the party will encounter. Write a pronunciation key, build names from recurring roots, and tie greetings or titles to local customs. Test it on a sign, an NPC introduction and a place name before expanding the vocabulary.",
  category: "worldbuilding",
  publishedAt: "2026-09-05",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Build a playable fictional language with sound rules, naming patterns, a small glossary and cultural customs. Includes a worked harbour scene and prep checklist.",
  },
};

export default { summary, discovery, relatedAnswers };
