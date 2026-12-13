import metadata from "./metadata/hard-vs-soft-magic-systems";
import type { AnswerConfigInput } from "../schema";

export const hardVsSoftMagicSystems: AnswerConfigInput = {
  slug: "hard-vs-soft-magic-systems",
  category: metadata.summary.category,
  publishedAt: metadata.summary.publishedAt,
  labels: metadata.summary.labels,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "Hardness is about what the audience can predict",
      paragraphs: [
        "Hardness measures how much the audience can predict. A system's power, rarity, price and source are separate design choices. Hard magic gives readers or players enough visible rules, conditions and limits to reason about what a spell or ritual might accomplish. That makes a success more legible, but it does not guarantee success: opposition and circumstance still matter. Soft magic keeps important effects, their reach or their cause uncertain.",
        "A creator can keep private rules for a soft system and still make it consistent. Repeated signs, boundaries and consequences let the audience recognise patterns while the cause stays hidden. In a tabletop game, keep fictional mystery separate from the procedure players rely on: a spell's source can remain unknown while its range and resolution are fixed. Before players commit to an uncertain attempt, tell them what their characters can observe, what may be at stake and how the game will resolve it.",
      ],
    },
    {
      kind: "table",
      heading: "What each approach does to a scene",
      headers: ["Design question", "Harder magic", "Softer magic"],
      rows: [
        [
          "What can the audience plan around?",
          "Likely effects, conditions and limits are clear enough to support a plan. A roll, opponent or changing circumstance can still alter the result.",
          "Readers may recognise warning signs or themes, but cannot count on an exact effect or outcome.",
        ],
        [
          "Where does tension come from?",
          "Choices between known costs, scarce resources, counters and inventive uses of established rules.",
          "The risk of dealing with a force whose response, reach or price remains uncertain.",
        ],
        [
          "Can it resolve the central conflict?",
          "Yes, when an established ability and its conditions make the solution possible. The payoff can reward preparation or clever use.",
          "Yes, when a pattern, relationship, symbol, sacrifice or choice prepares the intervention. A new effect that appears only to remove the final obstacle can feel convenient.",
        ],
        [
          "What story role does it support?",
          "Mastery, investigation and plans that work because characters understand the rules.",
          "Wonder, dread and choices about forces that characters cannot fully control.",
        ],
        [
          "Where can it disappoint?",
          "The story can stall on explanations that do not affect anyone's choices, or on an exception no one could anticipate.",
          "A sudden rescue can feel arbitrary if it ignores every pattern the audience has seen.",
        ],
      ],
    },
    {
      kind: "example",
      heading: "One harbour rescue, written both ways",
      paragraphs: [
        "At falling tide, a fishing fleet is trapped by unnatural calm outside a reef as a storm approaches. A bell stands on the breakwater, and the crews need a way through the shoal. The bell has the same effect, duration and cost in both versions. Only what the audience knows before it rings changes.",
      ],
      items: [
        {
          term: "Hard version",
          text: "An earlier scene establishes the full rule: at falling tide, three strikes open a narrow current towards the breakwater for the length of a song. It moves water but not boats, and the ringer loses their voice for the night. Knowing the limits, the crews queue their boats and agree to row as soon as the current opens. In this worked outcome, the fleet reaches the breakwater before the current fades. The audience can follow the plan and see why timing matters.",
        },
        {
          term: "Soft version",
          text: "The only clue is a harbour story: a widow struck the bell three times in fog, a current led a lost fleet home, and she was silent until sunrise. The tale may describe the bell's work or coincidence. The alternative is to row blindly through the shoal and risk grounding. Before the player chooses, the GM can say, 'If you ring it, we will use our usual uncertain-action procedure. Failure could leave the fleet in the shoal when the storm arrives. I cannot promise what the bell will do.' The player chooses to ring. The table resolves the attempt through its usual procedure, and it succeeds in this illustrative outcome. At falling tide, three strikes open the same narrow current towards the breakwater for the length of a song. It moves water but not boats, and the ringer loses their voice for the night. With no rowing order prepared, the crews choose which boats to row first; the last heavy boat misses the passage and must anchor at the reef as the storm closes in. The folklore gives them a reason to try, while the GM sets the stakes without revealing the bell's exact response.",
        },
        {
          term: "What changes",
          text: "The bell's effect, duration and cost stay fixed. Advance knowledge lets the hard-version crew prepare; in the soft version, the story informs the choice but the crew must react when the current appears. The mystery comes from what the characters can know, not from changing the magic to fit the outcome.",
        },
      ],
    },
    {
      kind: "prose",
      heading: "A hybrid can be hard in one way and soft in another",
      paragraphs: [
        "You do not have to make a setting uniformly hard or soft. Familiar, taught magic can be dependable while an ancient place, relic or spirit remains beyond explanation. You can also make an effect reliable while keeping its source unknown, or explain where power comes from while leaving its upper limits uncertain. These mixes work when the story shows which promises hold before a character builds a plan around them.",
        "For a GM, signal the boundary before a player commits. Keep the rules and resolution of dependable magic stable; when an effect is genuinely uncertain, state what can be known and what may be risked. That preserves room for mystery without changing the terms of a familiar ability midway through a scene.",
      ],
    },
    {
      kind: "checklist",
      heading: "Choose the point that serves your story",
      intro:
        "Use these questions for the magic your audience will rely on most:",
      items: [
        "What can a reader or player predict about its likely effect, conditions and limits before it matters?",
        "Should tension come from planning with known rules, or from choosing how to face an uncertain force?",
        "If magic can resolve the central conflict, what rule, pattern, relationship or choice prepares that payoff?",
        "If you mix approaches, how will readers or players know which workings they can rely on before they commit?",
      ],
    },
  ],
  relatedAnswers: [
    "how-do-you-create-a-magic-system",
    "what-are-the-different-types-of-magic-systems",
    "how-do-you-evaluate-a-magic-system",
    "how-does-magic-change-society-in-a-fantasy-world",
    "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
  ],
  relatedTopics: [
    {
      title: "Magic Systems Topic Hub",
      href: "/topics/magic-systems",
      description:
        "Find guides, examples and tools for designing magic and tracing its effects in a world.",
    },
  ],
  discovery: metadata.discovery,
  seo: {
    title: "Hard vs soft magic systems: which should you use? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image: "https://assets.codexcryptica.com/og/hard-vs-soft-magic-systems.jpg",
    imageAlt:
      "A bell stands over a misty harbour as fishing crews wait beside the quay",
  },
};
