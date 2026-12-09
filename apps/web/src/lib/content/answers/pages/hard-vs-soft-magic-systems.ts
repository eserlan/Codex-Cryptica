import metadata from "./metadata/hard-vs-soft-magic-systems";
import type { AnswerConfigInput } from "../schema";

export const hardVsSoftMagicSystems: AnswerConfigInput = {
  slug: "hard-vs-soft-magic-systems",
  category: metadata.summary.category,
  labels: metadata.summary.labels,
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "The scale describes what the audience can predict",
      paragraphs: [
        "Hard and soft describe how much of the system the reader or player is allowed to understand, not how powerful the magic is and not how many rules the writer keeps in a notebook. In a hard system, the audience learns what magic can do, what it costs and where it stops, clearly enough to predict the outcome of a new use before it happens. In a soft system, some or all of that stays unknown, so the audience shares the characters' uncertainty about what magic will do next.",
        "Treat the labels as points on a scale rather than two boxes. A system can be hard about one kind of magic and soft about another, or hard about costs while soft about origins. A writer may also know settled rules privately and choose not to explain them on the page. That choice still reads as soft to the audience, because what matters is the knowledge the audience can act on. Soft magic needs its own consistency behind the scenes: recurring limits, costs and consequences that hold even when nobody explains them. When those change only to rescue a scene, readers notice the shift even if they cannot name the rule that broke.",
      ],
    },
    {
      kind: "table",
      heading: "What changes as magic gets harder or softer",
      headers: ["Question", "Harder magic", "Softer magic"],
      rows: [
        [
          "Can the audience predict outcomes?",
          "Usually yes, within stated limits and costs",
          "Often no, or only in broad terms such as likely cost or danger",
        ],
        [
          "Where does tension come from?",
          "Scarce resources, hard choices and opponents who know the same rules",
          "Uncertainty, awe, dread and forces larger than the characters",
        ],
        [
          "Can magic resolve the central conflict?",
          "Yes, when the characters earn the means and pay the stated cost",
          "Rarely on its own; characters usually resolve the conflict by choice, sacrifice or ordinary action while magic sets the stakes",
        ],
        [
          "What does it ask of the writer or game master (GM)?",
          "State rules early, apply them evenly and track costs at the table",
          "Hold consistent hidden limits and show consequences the audience can learn from",
        ],
        [
          "Common failure",
          "Rule lawyering, loophole hunting and solutions that feel like arithmetic",
          "A rescue or reversal that feels invented for the moment because no limit was ever shown",
        ],
      ],
    },
    {
      kind: "list",
      heading: "Choose by the job magic must do in the story",
      intro:
        "Start from the scenes you actually want to write or run, then pick the point on the scale that supports them:",
      items: [
        {
          term: "Use harder magic for fair problem solving",
          text: "If characters will plan around magic, combine abilities in new ways, or beat an opponent by understanding a limit better than they do, the audience needs those rules in advance. At the table, this is the natural fit when players should be able to declare a use of magic and know roughly what success, failure and cost will look like before they commit.",
        },
        {
          term: "Use softer magic for wonder, horror and the numinous",
          text: "If magic marks the places where human knowledge runs out, such as old gods, deep places, curses or first encounters with a power nobody has mapped, keeping it opaque protects that effect. Explaining the mechanism in full would shrink the thing you want the audience to feel.",
        },
        {
          term: "Use harder magic when magic is a profession",
          text: "Trained casters who sell services, sit examinations or serve in armies imply teachable, repeatable practice. Readers will expect at least the working rules of that trade to be visible, even if higher mysteries stay hidden. The linked prevalence and society answers cover how widely such practice spreads and what institutions grow around it.",
        },
        {
          term: "Use softer magic sparingly as a problem solver",
          text: "Soft magic can open a story, complicate it and raise its cost. When it also supplies the final answer without any earlier sign of its limits, the resolution tends to feel granted rather than earned. Keep its interventions bounded by shown consequences, such as a price always paid, a place it cannot enter or a kind of request it never grants.",
        },
        {
          term: "Let the protagonist's knowledge set the hardness",
          text: "A system can harden as the viewpoint character learns. Early scenes may present a mentor's magic as soft and strange, then make the same working legible once she is trained. This only works if the later rules still fit the earlier wonders; a contradiction reads as a rewrite, not a revelation.",
        },
      ],
    },
    {
      kind: "example",
      heading: "Worked example: the same premise as hard and soft magic",
      paragraphs: [
        "Premise: a harbour town loses its fishing fleet to a storm barrier of unnatural calm that no ship can cross, and a young tide-reader must get the fleet home. The premise stays fixed. Only the legibility of the magic changes.",
      ],
      items: [
        {
          term: "The hard version",
          text: "Tide-reading has three stated rules the reader learns in the first act: a reader can move water she can see, moving it tires her in proportion to its weight, and she cannot affect water beyond the harbour chain. Players or readers can therefore judge the plan she builds. She cannot part the barrier at sea, so she works inside her limits: she times the visible edge of the calm, uses the chain markers to stay within range, and spends her strength moving harbour water to carry a signal raft out and guide the fleet along the one channel she can keep open. The cost is exhaustion that leaves her unable to work for days, and the antagonist, a rival reader, uses the same rules to close the channel behind her. The climax turns on who applies the shared rules better under pressure.",
        },
        {
          term: "The soft version",
          text: "Nobody in town can say what raised the calm. The tide-reader has dreamed of drowned bells since childhood and once, at her mother's funeral, the harbour went briefly still. She does not command water and cannot be taught to repeat it. She rows out alone, rings the harbour bell she carried from the chapel, and something answers: the calm breaks for one night at a price the story shows but never explains, the bell comes back warm and she never dreams again. The fleet comes home because she chose to give up the one strange gift she had, not because she operated a known mechanism. Magic sets the terms of the sacrifice; her decision, and the town's choice to trust her and sail in the dark, resolves the conflict.",
        },
        {
          term: "What to copy from this",
          text: "Both versions keep faith with the audience. The hard version teaches its rules before the climax and then pays them off. The soft version never pretends to teach rules, shows one clear limit and one clear cost early, and lets human choices finish the story. Trouble starts when a draft borrows the soft version's mystery and the hard version's convenience: unexplained magic that also arrives on cue to solve the final problem.",
        },
      ],
    },
    {
      kind: "prose",
      heading: "Hybrid designs place different magics at different points",
      paragraphs: [
        "Most long works and campaigns end up hybrid, and that is a deliberate design rather than indecision. A common pattern keeps everyday, taught magic fairly hard, because characters rely on it and plan with it, while older, rarer or divine magic stays soft. A healer's craft can have stated costs and failures that players can weigh before a journey, while the thing sleeping under the barrow that the healer refuses to discuss has no such contract. The contrast also tells the audience how to feel about each kind: the known craft belongs to daily life, and the unknown power does not.",
        "A second pattern hardens one axis and softens another. A system might state costs precisely, so every working visibly takes memory, blood or years, while leaving the source of the power unexplained. Or it might explain the source in detail and keep the upper limits unknown, so characters know where magic comes from but not what the greatest practitioners can do. Choose which questions the audience may answer and hold the others back on purpose.",
        "At the table, hybrids need one extra safeguard. Players should be able to tell which kind of magic they are dealing with before they commit resources to it. An established signal does that work: guild-taught spells behave as written on the character sheet, while a relic, patron or ancient place is described from the first encounter as uncertain and costly. Surprise belongs in the outcome of the soft working, not in discovering after the fact that ordinary magic has stopped following its own rules.",
      ],
    },
    {
      kind: "checklist",
      heading: "Before you settle on hard, soft or hybrid",
      intro:
        "Answer these for the magic your audience will meet most often, then check the ending you have planned against your answers:",
      items: [
        "State what a reader or player can predict about a typical working: its effect, its cost and one thing it cannot do.",
        "Name where your tension comes from: clever use of known limits, or uncertainty about a power the characters cannot map.",
        "Check whether magic resolves your central conflict. If it does, confirm the rules and costs were shown early enough for the resolution to feel earned.",
        "If the magic is soft, write down the hidden limits you will hold to anyway, and show at least one limit or cost before the climax.",
        "If you are mixing both, mark which magics sit at which point on the scale and give players a visible signal for telling them apart.",
        "Build the institutions to match: teachable magic implies teachers, standards and people who regulate or exploit that knowledge.",
        "Run one test scene at the table or on the page and confirm the audience could judge the choice being made, or could feel why nobody in the scene could judge it.",
      ],
    },
  ],
  codexConnection: {
    heading: "Record the scale for each tradition in Codex Cryptica",
    paragraphs: [
      "When a setting holds more than one kind of magic, keep a short record for each tradition: what practitioners and players can predict, what it costs, what it cannot do and what remains unknown on purpose. Linking those records to the guilds, sites and patrons that control them keeps hybrid designs legible as the campaign grows.",
    ],
    linkText: "Explore the worldbuilding tool",
    href: "/solutions/worldbuilding-tool",
  },
  relatedAnswers: [
    "how-do-you-create-a-magic-system",
    "how-common-should-magic-be-in-a-fantasy-world",
    "how-does-magic-change-society-in-a-fantasy-world",
    "how-does-magic-affect-politics-and-government",
    "how-does-magic-create-social-classes-and-inequality",
    "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
  ],
  discovery: metadata.discovery,
  seo: {
    title: "Hard vs soft magic systems: which should you use? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image: "https://assets.codexcryptica.com/og/hard-vs-soft-magic-systems.jpg",
    imageAlt:
      "A harbour at dusk where one side shows charted tide markers and measured channels while mist hides the far side of the water",
  },
};
