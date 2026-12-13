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
        "At falling tide, a fishing fleet is trapped by unnatural calm outside a reef as a storm approaches. Several gaps look passable from outside, but shoals make most of them unsafe; a narrow current enters through one gap and leads towards the breakwater, where a crew member waits at the bell. While the water is still, boats outside the reef cannot tell which gap is safe; the running current marks the route. Its rule is fixed in both versions: three strikes at falling tide open that current for one song, but the bell opens only once each falling tide. Further strikes before the next falling tide produce no current. It moves water, not boats, and the ringer loses their voice until sunrise when the current opens. The audience gets different clues before the bell rings. At a table, the trigger is automatic; if crossing the shoal is uncertain, the usual navigation procedure decides which boats reach the breakwater before the current closes.",
      ],
      items: [
        {
          term: "Hard version",
          text: "An earlier scene gives readers or players the full rule, including the once-per-tide limit, and shows which gap the current enters. The crews line up there before the bell rings, with rowers ready to move together. They spend the brief opening on passage rather than finding the route. In this illustrative outcome, the fleet clears the shoal before the current closes.",
        },
        {
          term: "Soft version",
          text: "The audience knows only the harbour story: a widow struck the bell three times in fog, a current led a lost fleet home, and she was silent until sunrise. It could describe magic or coincidence, but it gives the crews a reason to prepare. They put rowers at the oars and queue outside the shoal, with a seaworthy skiff ready to scout. The story reveals neither route nor duration. Before they ring, the GM explains that the tale is no promise and the storm threatens any boats still outside the reef; the players choose the three strikes. Once the current opens, the skiff can see which gap it marks, so the fleet waits for its signal before committing to a route. The skiff finds the gap and signals, but waiting has used enough of the one-song opening that the trailing boat cannot cross before it closes. After it closes, the crew strike the bell three times again; it stays silent. With the storm closing in, they cannot count on another opening. The stranded crew can anchor in the reef's lee and ride it out, risking the anchor dragging, or ask the scouting skiff to return through the shoal with a towline, risking both boats. The GM explains what the table's navigation procedure will decide and what failure might cost before the players choose whether to try the tow.",
        },
      ],
    },
    {
      kind: "prose",
      heading: "A hybrid can be hard in one way and soft in another",
      paragraphs: [
        "You do not have to make a setting uniformly hard or soft. Familiar, taught magic can be dependable while an ancient place, relic or spirit remains beyond explanation. A village's healing charm might close ordinary wounds every time, while no one knows why it fails inside a ruined chapel.",
        "If you are starting a system, follow [the magic-system creation guide](/answers/how-do-you-create-a-magic-system); if you are testing a draft, use [the evaluation guide](/answers/how-do-you-evaluate-a-magic-system) or the [copyable evaluation worksheet](/resources/magic-system-evaluation-worksheet).",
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
        "For a hybrid, choose one upcoming scene. Name one effect the audience can plan around and one uncertainty that will shape a choice, then show that boundary before anyone commits.",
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
