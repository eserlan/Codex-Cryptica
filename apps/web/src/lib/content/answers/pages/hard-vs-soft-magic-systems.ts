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
        "In both versions, a fishing fleet is trapped by unnatural calm outside a reef. A storm is moving towards the harbour, and a bell stands on the breakwater. The crews need a passage through the shoal before the storm reaches them. Only what the audience knows about the bell changes.",
      ],
      items: [
        {
          term: "Hard version",
          text: "Show readers or players this rule in an earlier scene: at falling tide, three strikes open a narrow current towards the breakwater. It lasts for the length of a song, moves water but not boats, and the ringer loses their voice for the night. At the table, the players know these limits before they act. They send a light skiff through first to mark the safe line, then row the other boats after it. The skiff reaches harbour, but the last heavy boat misses the fading current and must anchor at the reef while the storm closes in. The magic makes a passage possible. The crews' order and the players' timing decide who gets home.",
        },
        {
          term: "Soft version",
          text: "The only account of the bell opening water is a local story: a widow rang it in fog, a current carried a lost fleet home, and afterwards she never dreamed. No one knows whether the bell caused either event or whether the same thing will happen again. The GM tells the players this history and makes clear that ringing may open a path, but neither the result nor the price is known. The crews could try the shoal under oar and risk grounding instead. The player chooses to ring. A passage opens long enough for the fleet; later, the tide-reader finds that their dreams have stopped. The intervention follows a known story and a voluntary risk, though no one can turn it into a repeatable technique.",
        },
        {
          term: "What changes",
          text: "The hard version makes the rescue a plan against known limits. The soft version makes it an appeal with uncertain consequences. In each, the bell's role is prepared before the climax, so mystery can coexist with warning and choice.",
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
