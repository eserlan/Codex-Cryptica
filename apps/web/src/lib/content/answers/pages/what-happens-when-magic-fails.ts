import metadata from "./metadata/what-happens-when-magic-fails";
import type { AnswerConfigInput } from "../schema";

export const whatHappensWhenMagicFails: AnswerConfigInput = {
  slug: "what-happens-when-magic-fails",
  category: metadata.summary.category,
  labels: metadata.summary.labels,
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "Failure is a result, not an absence",
      paragraphs: [
        "A spell that simply does nothing wastes the decision to cast it. The player chose a target, spent time in the open and committed a scarce resource, and the scene afterwards looks exactly as it did before. Repeated often enough, that teaches a table to stop trying magic in tense moments, and it teaches a reader that casting carries no information about how the world works.",
        "Give the failure a shape instead. The working holds for ten breaths instead of an hour. The message arrives, but at the wrong shrine. The scrying shows the room as it was last winter. Each version tells the characters something true about the limits they are working against, and each one leaves them with a new problem they can act on rather than a blank turn.",
      ],
    },
    {
      kind: "table",
      heading: "Separate the price of casting from the price of failing",
      headers: [
        "Aspect",
        "Expected cost (paid on success too)",
        "Failure (paid only when it goes wrong)",
      ],
      rows: [
        [
          "Consumables",
          "The ash, salt or candle is used up whether the working holds or not.",
          "The focus cracks, the shrine is fouled, or the reagent burns off in a useless flare.",
        ],
        [
          "Time and exposure",
          "Chanting takes three rounds and can be heard through a door.",
          "The working takes twice as long, or holds only while the caster stays in place and keeps chanting.",
        ],
        [
          "Strain on the caster",
          "A nosebleed, a hoarse voice for an hour, shaking hands until they rest.",
          "The strain lands harder or in the wrong place: the caster takes the chill the spell was meant to move, or loses the memory they offered as an anchor.",
        ],
        [
          "Attention",
          "Local spirits, wardens or rival casters notice that magic was worked here.",
          "The failed working is louder, stranger or harder to explain than a successful one, and someone comes to look.",
        ],
      ],
    },
    {
      kind: "prose",
      heading: "Why the distinction matters",
      paragraphs: [
        "If every cost only appears on a failure, players read those costs as punishment and start avoiding the spells that carry them. If the same costs appear on every casting, they become part of planning: bring spare reagents, post a guard while the chant runs, rest afterwards. Failure then adds one further consequence on top of a price the table already accepted, which feels like the risk they were warned about rather than a second, hidden charge.",
        "Writers need the same separation on the page. A caster who pays the stated price and succeeds reads as competent. A caster who pays it and still fails reads as someone working at the edge of what the system allows, provided the limit was visible before the attempt.",
      ],
    },
    {
      kind: "table",
      heading: "Five ways magic can fail",
      headers: [
        "Mode",
        "What happens",
        "Use it when",
        "What the characters can still do",
      ],
      rows: [
        [
          "Partial success",
          "The effect works at reduced strength, scope or duration: the gate holds, but only while the caster holds it too.",
          "The attempt came close, or the caster is working beyond comfortable range, load or conditions.",
          "Choose how to spend the smaller effect: buy time, protect one person, or cover a retreat.",
        ],
        [
          "Backlash",
          "The energy, illness, cold or force the spell was meant to move lands on the caster or their focus instead.",
          "The caster pushed past a stated limit, used a damaged focus, or worked against a stronger opposing power.",
          "Endure it, pass it to a prepared vessel, or stop the working and accept the original problem.",
        ],
        [
          "Misdirection",
          "The spell works as designed but on the wrong target, place or moment: the blessing settles on the decoy, the sending reaches the namesake.",
          "Targets are ambiguous, disguised, substituted or named imprecisely, and the system follows names, blood or symbols literally.",
          "Warn or protect the accidental recipient, exploit the mistake, or correct the naming and try again at a price.",
        ],
        [
          "Delay",
          "The effect is coming but not yet: the rain arrives after the fire, the summoned help is three days out, the ward sets at dawn.",
          "The working is large, distant or dependent on conditions that have not lined up yet.",
          "Survive until it lands, hurry the conditions along, or abandon the plan and act without it.",
        ],
        [
          "Uncertain outcome",
          "Something answers, but the result cannot be read with confidence: the omen is genuine and contradictory, the spirit replies in a dead dialect.",
          "The magic gathers information or deals with minds, spirits and futures that resist plain answers.",
          "Act on a partial reading, seek a second source, or pay more for certainty and accept what that payment draws in.",
        ],
      ],
    },
    {
      kind: "list",
      heading: "Decide the triggers before anyone casts",
      intro:
        "Failure stays fair when the table or the reader can see the risk coming. Tie each failure mode to a trigger the characters can recognise, avoid or deliberately accept:",
      items: [
        {
          term: "Beyond the stated limit",
          text: "Range, weight, number of targets or duration past what the tradition promises. The caster can attempt it, and everyone knows the working may come back partial, late or turned aside.",
        },
        {
          term: "Damaged or improvised tools",
          text: "A cracked focus, a substitute reagent or a shrine built in haste. The flaw is visible in the fiction before the roll, so the failure points back to a choice.",
        },
        {
          term: "Contested ground",
          text: "Another caster, a ward, a jealous spirit or a place that resists this kind of working. Opposition explains misdirection and backlash better than chance does.",
        },
        {
          term: "Rushed or interrupted casting",
          text: "Chanting under fire, translating on the spot, holding a working while moving. Delay and partial success fit here, because the magic was never given its full shape.",
        },
        {
          term: "Routine work inside the limits",
          text: "A trained caster lighting the guild lamps with sound tools and no opposition should not roll for mishaps at all. Reserve failure for the triggers above, or ordinary magic becomes a lottery nobody sensible would build a life around.",
        },
      ],
    },
    {
      kind: "example",
      heading: "Worked example: the sluice gate at Millreach",
      paragraphs: [
        "A river town in a home game. The caster's tradition binds moving water by naming it and burning a twist of reed ash. The stated cost, paid on any casting, is the ash itself and a voice left hoarse until the caster rests. The stated limit is one gate's weight of water, held for one hour. Tonight the flood is carrying a broken mill wheel against the gate, which is plainly more than one gate's weight, so the trigger for failure is on the table before anyone rolls.",
      ],
      items: [
        {
          term: "The attempt",
          text: "The player states the goal: hold the gate long enough for the families in the lower lane to get out. Using an ordinary twenty-sided die check against a target of 12 for illustration, the player rolls 9. The group's agreed near-miss band is a miss by 3 or less, so this is a partial success rather than a clean failure or a backlash.",
        },
        {
          term: "The result",
          text: "The gate holds, but only while the caster stands in the flooded gatehouse and keeps naming the water. The ash is spent and the caster's voice is already going, as promised. Water finds a side channel and starts rising in the mill yard instead, where nobody is standing yet.",
        },
        {
          term: "The choice it creates",
          text: "The party must now split its effort: hold the caster's position, move the last family by cart through the mill yard before the side channel deepens, or let the gate go early and use the remaining time to get the caster out. The failed casting bought the evacuation and set its price in the same move.",
        },
        {
          term: "What a different mode would have changed",
          text: "Had the roll missed by more, the agreed backlash was ready: the current turns on the caster and pins them against the gate they tried to hold, and the party's problem becomes a rescue under time pressure. Either way the scene moves. At no point does the table roll on a random mishap list, because the two outcomes were named before the die was cast.",
        },
      ],
    },
    {
      kind: "prose",
      heading: "In fiction, let failure show the rule",
      paragraphs: [
        "A failed spell is one of the cheapest ways to teach a reader how a magic system works, because the limit appears at the moment it matters. Show the trigger first, in passing: the cracked focus, the substitute herb, the shrine built facing the wrong hill. When the working then comes back partial or misdirected, the reader recognises the cause and files the rule away without a lecture.",
        "Keep the consequence proportionate to the warning. A caster who ignores three visible warnings can meet a hard backlash. A caster caught by one ambiguous name should get a misdirected result they can still work with, and a character using magic in its ordinary, trained way should mostly be allowed to be good at it.",
      ],
    },
    {
      kind: "checklist",
      heading: "Failure design checklist",
      intro:
        "Answer these for each tradition or school in your setting, once, and reuse the answers at the table or on the page:",
      items: [
        "What does a successful casting always cost, and is that cost visible to the characters before they commit?",
        "Which of the five modes (partial, backlash, misdirection, delay, uncertain) can this magic produce, and which can it never produce?",
        "What triggers move a casting from routine to risky, and can a character see those triggers in the fiction?",
        "On a failure, what can the characters observe, choose or attempt next, in the same scene?",
        "What does a failure look like to bystanders, and who investigates, profits or takes offence afterwards?",
        "Which everyday castings are routine enough that no failure roll is made for them at all?",
      ],
    },
  ],
  codexConnection: {
    heading: "Keep each tradition's failure rules where you will find them",
    paragraphs: [
      "Failure rules only stay consistent if the GM or writer can check them mid-scene. In Codex Cryptica you can record a tradition's stated cost, hard limits and agreed failure modes on its own entity page and link it to the casters, shrines and factions who work under it, so the consequence you improvised in session three is the one the table meets again in session nine. The wider set of magic guides is gathered on the Magic Systems hub.",
    ],
    linkText: "Browse the Magic Systems hub",
    href: "/topics/magic-systems",
  },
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
    "how-does-magic-change-society-in-a-fantasy-world",
    "how-common-should-magic-be-in-a-fantasy-world",
    "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
  ],
  discovery: metadata.discovery,
  seo: {
    title: "What happens when magic fails? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/what-happens-when-magic-fails.jpg",
    imageAlt:
      "A hooded caster recoiling as a cracked magical ward bursts over a flooded stone gatehouse while two companions brace a timber sluice gate against the rising water",
  },
};
