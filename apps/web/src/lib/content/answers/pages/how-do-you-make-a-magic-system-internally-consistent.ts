import metadata from "./metadata/how-do-you-make-a-magic-system-internally-consistent";
import type { AnswerConfigInput } from "../schema";

export const howDoYouMakeAMagicSystemInternallyConsistent: AnswerConfigInput = {
  slug: "how-do-you-make-a-magic-system-internally-consistent",
  category: metadata.summary.category,
  labels: metadata.summary.labels,
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "Consistency means the same behaviour, not the same spectacle",
      paragraphs: [
        "A system is internally consistent when the same conditions produce the same kind of result in chapter three, in chapter twenty and at the gaming table. The effect can vary in scale, in success or in side effects. It cannot quietly gain a new capability because the plot needs an exit, or lose a limit because a limit would make the next scene harder to write.",
        "That is a narrower job than two neighbouring ones. [Searching for loopholes](/answers/how-do-you-find-loopholes-in-a-magic-system) assumes the rules are fixed and pushes combinations of them until something breaks; that tests what a clever character could do with the rules as written. Evaluating a system judges whether it suits the story, the themes and the kind of play you want. Consistency work comes before both. It asks only whether the behaviour you have shown matches the behaviour you have claimed.",
        "Hard and soft systems both need this check, but they keep different promises. A hard system promises conditions a reader can reason from: if sight is required, a blindfold matters. A soft system promises a pattern of cost, mood and consequence rather than a mechanism: magic may stay unexplained, yet it should not be terrifying in one scene, free and convenient in the next, and forgotten in the third without a reason the reader can feel. Record the promise you are actually making, then hold scenes to it.",
      ],
    },
    {
      kind: "list",
      heading: "Keep a rule ledger you can check in under a minute",
      intro:
        "Write one row per rule, in plain language. If a row needs a paragraph to explain, split it until each part can be checked on its own:",
      items: [
        {
          term: "Effect",
          text: "What changes in the world, stated as an action: moves water, closes a wound, carries a voice to a named person. Avoid effect lists copied from spell names; record what the spell does when it works.",
        },
        {
          term: "Requirement",
          text: "What must be true for the effect to be attempted: sight of the target, touch, a spoken name, daylight, a prepared circle. Requirements are the conditions later scenes most often forget.",
        },
        {
          term: "Cost and failure",
          text: "What the attempt spends, risks or leaves behind, and what a failed attempt does. If failure has no stated result, note that gap rather than inventing one mid-scene.",
        },
        {
          term: "Hard limit",
          text: "What this magic can never do, however skilled the user. One clear limit per tradition is worth more than a page of vague warnings.",
        },
        {
          term: "Depends on",
          text: "Which other rules, facts or resources this one relies on. Sight depends on light and line of sight; healing that knits flesh depends on the body still having blood to circulate.",
        },
        {
          term: "First shown and exceptions",
          text: "Where the reader or players first saw the rule hold, and any exception you have already allowed, with its extra cost and boundary. An exception with no boundary recorded here becomes the new rule by accident.",
        },
      ],
    },
    {
      kind: "prose",
      heading: "Trace causal dependencies before you admire the effect",
      paragraphs: [
        "Most contradictions do not come from the headline effect. They come from a dependency nobody carried forward. If a healing spell closes wounds but cannot replace lost blood, then a character healed after heavy bleeding still needs rest, food and time, and a field hospital still needs supplies. If it later restores a character from near exsanguination to full strength in a breath, the dependency has been broken, not the healing rule alone.",
        "Work through each new effect with three questions. What must already be true for this to work? What does it change that other rules, people or places will react to? What does it leave behind that the next scene inherits? Write the answers in the Depends on column. In play, this is also what players can observe and plan around: a blindfold, a covered well or a silenced room only matters as a countermeasure if the requirement behind it stays stable.",
        "Follow one step of consequence further than feels necessary, then stop. If callers move harbour water to fight a fire, the salt and silt go somewhere, and someone notices by morning. You do not need to simulate the whole economy. You need the consequences your own scenes will later touch.",
      ],
    },
    {
      kind: "list",
      heading: "An exception is a smaller rule, not a pardon",
      intro:
        "Scenes will pressure you to bend a rule. Bend it in a way a reader can later reason from:",
      items: [
        {
          term: "Hint before use",
          text: "Plant the possibility before it decides an outcome: an old scar, a rumour, a failed half-success. A hint does not need to explain the exception, only to make its arrival recognisable as part of the system.",
        },
        {
          term: "Narrower than the rule",
          text: "Bound the exception by place, person, material or circumstance. Feeling water through bare feet might give direction where seeing it gives control; it should not quietly grant both.",
        },
        {
          term: "Priced higher",
          text: "Charge more than the ordinary route: greater cost, slower working, lasting harm or a debt owed. If the exception is cheaper and broader, every earlier character who used the ordinary route looks foolish.",
        },
        {
          term: "Consequences persist",
          text: "Let the exception leave the mark the ledger says it leaves. If it costs heat, memory or standing, that loss appears in later scenes rather than resetting between chapters or sessions.",
        },
      ],
    },
    {
      kind: "example",
      heading: "Worked example: the tide-callers and the hidden cistern",
      paragraphs: [
        "A coastal setting uses tide-calling. Its ledger, first version, holds four rows. A caller can move water only when she can see its open surface. Moved water keeps its volume, salt and silt; it goes somewhere rather than vanishing. Moving water draws heat from the caller's body, so a large working needs rest and food afterwards. Tide-calling cannot move water inside a living body.",
        "An early scene honours the ledger. During a harbour fire, a caller stands on the quay, watches the harbour, and pulls a sheet of water over a burning warehouse. Salt ruins the stock the fire spared, silt fouls a neighbouring slipway, and the caller spends the evening shaking with cold beside a brazier while she eats. The reader learns the requirements, the conservation and the cost from one scene.",
      ],
      items: [
        {
          term: "The contradiction",
          text: "Six chapters later, besieged characters shelter beside the town's sealed cistern. The caller, who has never seen the cistern or the aquifer feeding it, diverts that hidden water through solid rock to flood the attackers' tunnel. No shaft is opened, no extra cost is paid, and nobody remarks on the feat. This breaks the sight requirement, sidesteps conservation by treating rock as empty space, and ignores the heat cost at the moment the party most needs her alert.",
        },
        {
          term: "The diagnosis",
          text: "The problem is not that flooding the tunnel is too powerful. The problem is that three ledger rows stop applying at once, without hint, boundary or price. A reader who reasoned from the harbour scene, that a covered well would defeat a caller, has been misled. At a table, players who paid for blindfolds and shutters in an earlier session would rightly object.",
        },
        {
          term: "The revision",
          text: "Keep the flood and repair the behaviour. The party first cracks the cistern's inspection shaft, so the caller sees a strip of open water and works only what that sightline governs. The attackers' sap has breached the cistern wall above the waterline, in view of the shaft, so she lifts the cistern's own water through it into the tunnel, a route she can see. The defenders lose their drinking reserve. She takes the full heat cost and must be carried from the chamber. If you would rather she work blind, plant a felt-current hint earlier, let it give direction only, and charge more than sight.",
        },
        {
          term: "What to log afterwards",
          text: "Add one ledger row: working through an inspection shaft counts as sight of the water visible in it, and of nothing beyond; moved water needs a visible route. Note the spent cistern as a consequence the next chapter inherits. The premise, that sight gives control and that water and heat are conserved, survives intact.",
        },
      ],
    },
    {
      kind: "prose",
      heading: "Continuity across scenes, chapters and sessions",
      paragraphs: [
        "Use the ledger twice. Before drafting or running a scene, name the effect you want and read its row across: requirement, cost, limit, dependencies. If the scene needs something the row forbids, decide now whether you are revising the scene or revising the rule. After the scene, spend a minute logging what changed: a new exception, a spent resource, an injury, a witness who now knows what magic can do. Continuity failures usually enter through that second step being skipped, so the next scene starts from the system as designed rather than the system as last used.",
        "When you do revise a rule, revise it everywhere. Change the ledger row, then search earlier scenes for moments that relied on the old wording and later plans that assumed it. In a campaign, tell the players what changed and why before it affects a decision they have already made; agree whether the change applies from now on or rewrites what happened. In fiction, the same discipline applies silently: a revised rule that only appears when convenient reads as convenience, however elegant the new rule is.",
        "Keep the ledger short enough to use. Ten checked rows protect a novel or campaign better than sixty rows nobody opens. Retire rules the story never tests, merge rows that always move together, and promote a repeated exception into a stated rule with its own cost once readers or players expect it.",
      ],
    },
    {
      kind: "checklist",
      heading: "Scene-by-scene consistency check",
      intro: "Run this before a scene that uses magic in a new way:",
      items: [
        "State the effect, its requirement, its cost and its hard limit from the ledger, without looking at the scene you want to write.",
        "Check each dependency: what must already be true, what the effect changes, and what it leaves behind for the next scene.",
        "If the scene needs an exception, give it an earlier hint, a narrower boundary and a higher price, then log it.",
        "Ask whether a character who understood the earlier scenes could predict this outcome, or at least recognise it as lawful after the fact.",
        "After the scene, record spent resources, lasting costs and witnesses, and update any row the scene changed.",
      ],
    },
  ],
  relatedTopics: [
    {
      title: "Magic Systems topic hub",
      description:
        "Creation, mechanics checks and societal consequences for fantasy magic, gathered in three pathways.",
      href: "/topics/magic-systems",
    },
  ],
  relatedAnswers: [
    "how-do-you-create-a-magic-system",
    "how-common-should-magic-be-in-a-fantasy-world",
    "how-does-magic-change-society-in-a-fantasy-world",
    "how-do-you-find-loopholes-in-a-magic-system",
    "how-do-you-design-limitations-for-a-magic-system",
    "how-do-you-balance-a-magic-system",
  ],
  discovery: metadata.discovery,
  seo: {
    title:
      "How Do You Make a Magic System Internally Consistent? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/how-do-you-make-a-magic-system-internally-consistent.jpg",
    imageAlt:
      "Tide-caller standing on a stone harbour quay at dawn, drawing a sheet of water toward a burning warehouse while onlookers watch",
  },
};
