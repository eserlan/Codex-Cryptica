import metadata from "./metadata/how-do-you-design-limitations-for-a-magic-system";
import type { AnswerConfigInput } from "../schema";

export const howDoYouDesignLimitationsForAMagicSystem: AnswerConfigInput = {
  slug: "how-do-you-design-limitations-for-a-magic-system",
  category: metadata.summary.category,
  labels: metadata.summary.labels,
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "A limitation is not a price",
      paragraphs: [
        "Writers and game masters (GMs) often list a cost and call it a limitation. The two do different work. A price is what a caster pays when magic works as intended: fatigue, time, coin, a consumed reagent, pain, or a debt owed afterwards. A limitation is a boundary on the working itself. It says this effect cannot reach that target, cannot start until a condition is met, cannot hold more than so much, can never do this one thing, may not work even when performed correctly, or works differently in one named place.",
        "The distinction matters because a high price still leaves every problem soluble for anyone willing to pay. If speaking with the dead only costs exhaustion, a patient investigator can still ask every question until the mystery is empty. If the same working can only reach the recently drowned, can only be attempted where the body was found, and can only hold one question per tide, the investigator must choose which question matters, where to stand, and what to do when the answer conflicts with other evidence. For the broader build that surrounds this choice, source, cost and institutional consequences, see [How do you create a magic system?](/answers/how-do-you-create-a-magic-system). This page stays on the boundaries themselves.",
        "Design each kind of boundary on purpose. A system where every limit is really a price feels like a shop. A system where every limit is an absolute ban feels like a list of refusals. Mixing the kinds below gives players and characters different problems to solve, and gives a GM different ways for a scene to change without breaking a stated rule.",
      ],
    },
    {
      kind: "list",
      heading: "Six kinds of limitation, and the choice each one creates",
      intro:
        "Set these separately for each capability that matters in play. You do not need all six at full strength; you need to know which one is doing the work in a given scene:",
      items: [
        {
          term: "Scope: what the magic can reach",
          text: "Define the class of targets, places, times or information the effect can touch at all. Healing that closes wounds but cannot treat disease, divination that finds objects but not intentions, and flight that works only over water each leave whole categories of problem to other methods. Scope creates choice by forcing characters to combine magic with mundane work: investigation, travel, negotiation or craft. Keep scope in ordinary language a player can apply without asking the GM, such as only the dead, only worked stone, or only within sight of the sea.",
        },
        {
          term: "Prerequisites: what must be true first",
          text: "Name what must be present, known, prepared or permitted before the working can start: a true name, a sample of hair, unbroken silence, a consecrated place, the target's consent, or a guild seal or sworn office the rite itself requires. Prerequisites create preparation and risk. Characters must steal, earn, borrow or protect the condition, and opponents can interfere by removing it. A prerequisite the party can always satisfy in private quickly stops limiting anything, so tie at least one important prerequisite to place, timing or another person's cooperation.",
        },
        {
          term: "Capacity: how much at once, and for how long",
          text: "Set a ceiling on amount, range, number of targets, duration or frequency: one question per casting, a ward that holds a single doorway, a sending that carries twenty words, light for one hour. Capacity creates triage. When the ceiling is lower than the problem, characters must prioritise, repeat the working under worsening conditions, or accept partial success. Use countable ceilings for firm play, or named tendencies and exceptions for folkloric magic and looser tables, so players know how to plan.",
        },
        {
          term: "Hard prohibitions: what magic can never do",
          text: "Reserve this for the few impossibilities that define the setting: magic cannot reverse true death, cannot create matter from nothing, cannot compel sincere love, cannot read an unspoken thought. A prohibition protects a kind of story. If death cannot be undone, grief and succession keep their weight; if thoughts cannot be read, courts and conspiracies still need evidence. Keep prohibitions few, state them plainly to players when their characters would know them, and do not quietly add new ones to block a clever plan. A prohibition invented mid-scene to stop the party reads as a refusal, not a rule.",
        },
        {
          term: "Reliability: how it fails, and how anyone can tell",
          text: "Decide whether a correct working can fail, partly succeed, give a misleading result, or succeed with an unwanted extra effect. Reliability creates uncertainty without removing agency, provided players can judge the risk beforehand and can often tell afterwards which outcome they got. Divination that always delivers complete, accurate answers turns mystery into administration; divination that fails silently and at random turns it into guesswork. Prefer failure modes a character can recognise, test or insure against, such as an answer known to come only from the moment of death, or a ward that weakens audibly before it breaks.",
        },
        {
          term: "Exceptions: where the stated rule bends",
          text: "Name the narrow conditions under which a boundary changes: a prohibition that holds everywhere except one shrine, a scope that widens during a named festival, a capacity doubled inside the place where the tradition began. Exceptions create mystery and desire. They give factions something to guard, scholars something to argue about, and players a reason to travel or bargain rather than simply level up. An exception needs its own limit, such as place, date, lineage or a single use, otherwise it quietly replaces the rule.",
        },
      ],
    },
    {
      kind: "prose",
      heading: "Keep prices paid in their own column",
      paragraphs: [
        "After the six boundaries, state what a normal successful working costs the caster in effort, materials or obligation. Prices regulate how often magic is used and who can afford it. Boundaries regulate what problems magic can solve at all. If you find yourself solving a design problem by raising the price, check whether you actually need a boundary. Making resurrection merely very expensive still invites a rich faction to buy its way past death; deciding that magic can return a body to life but cannot return the person who left it is a prohibition with a built-in tragedy, and it produces different stories.",
        "The reverse mistake also happens. Designers sometimes ban an effect outright when a price or a capacity limit would have kept it interesting. Flight banned entirely removes a set of journeys; flight limited to short hops, fair weather and a tired caster keeps the journey and adds planning. Reach for a hard prohibition only when allowing the effect at any price would close a kind of story you want to keep open.",
      ],
    },
    {
      kind: "prose",
      heading: "Limitations should create choices or mystery, not paperwork",
      paragraphs: [
        "A useful test for any boundary is to name the decision it forces. Scope forces a choice of method. Prerequisites force a choice about preparation and exposure. Capacity forces a choice about priority. Reliability forces a choice about how much to trust a result and what to check independently. An exception forces a choice about whether the detour, bargain or risk is worth it. If a proposed rule forces no decision, only a longer calculation or a wait, consider cutting it or folding it into the price.",
        "Leave deliberate gaps where mystery matters. You do not need to explain why an exception works, how far a reliability quirk extends, or whether a prohibition has a second hidden exception. You do need consistency about what characters have observed so far, and honesty at the table when a player's plan depends on a rule: confirm what their character would know, including uncertainty, before they commit resources to it. For information magic in particular, [handling divination without letting one character solve every mystery](/answers/how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery) shows how partial, angled answers keep investigation playable.",
        "Rigid rules still have a place. Competitive play, shared-world campaigns and tables that enjoy tactical problem-solving may want firm capacity numbers and firm prohibitions stated in advance. Fiction and looser tables may hold the same boundaries as tendencies with named exceptions. Either way, write the boundary in the form the table will use it: a sentence a player can quote when planning, not a paragraph of cosmology they must interpret.",
      ],
    },
    {
      kind: "example",
      heading: "Worked example: the Drowned Register",
      paragraphs: [
        "A coastal campaign needs a way to question the dead without handing the party a perfect witness. The harbour town keeps a Drowned Register: a ledger of everyone lost in the harbour, maintained by bell-keepers who can ring a hand bell over tidal water and ask one of the registered drowned a question. Here is the same ability designed twice.",
      ],
      items: [
        {
          term: "The price-only version",
          text: "A bell-keeper may question any named dead person for as many questions as the party can phrase, at the cost of exhaustion and a fee. In play, the party brings every murder, wreck and disputed will to the register hall. Each scene becomes an interview with a reliable witness. The fee changes nothing once the party is wealthy, and the GM must either let the answers settle every dispute or start refusing questions the rules appear to allow.",
        },
        {
          term: "Scope and prerequisites",
          text: "The bell reaches only people recorded in the Register, which means only those lost in this harbour whose names were entered before the next dawn. The working needs tidal water, the harbour bell, and the dead person's entry read aloud by a keeper. A sailor lost at sea beyond the harbour mouth, a stranger nobody registered, or a victim moved from a river inland is simply out of reach. The party must therefore establish where someone died and whether anyone registered them before they can plan a questioning at all.",
        },
        {
          term: "Capacity and hard prohibition",
          text: "Each tide allows one question, answered in at most a short spoken sentence, and the same dead person cannot be questioned again until a full season has passed. Magic of this kind can never restore the drowned to life, name a culprit the victim never perceived, or report another person's unspoken thoughts. The party cannot work through a checklist. They must argue about the single question whose answer changes their next move, and they cannot use the bell to identify a killer the victim never recognised.",
        },
        {
          term: "Reliability",
          text: "The drowned answer from the moment of drowning, with that moment's knowledge and confusion, and they always believe what they say. A keeper warns every client of this in plain terms, and experienced investigators know to ask about what the dead saw, heard or were told, then check it against tide tables, cargo lists and living witnesses. A confident answer can still be wrong because the dying sailor misread a flag, mistook a cousin for a stranger, or repeated a lie he believed. The party gains a lead with a known weakness, not a verdict.",
        },
        {
          term: "The exception",
          text: "On the morning after the harbour's founding festival, the bell can be rung from the old sea gate and can reach one unregistered person lost within sight of the gate. Nobody living knows whether this works because the first keeper took pity on the unregistered, because the gate stone remembers them, or because the Register itself is incomplete. The exception is limited by place, date and a single use. It gives the party a reason to protect the festival from a faction that wants it cancelled, to bargain with the keepers for the one slot, and to save the exception for the victim who matters most.",
        },
        {
          term: "What the party actually does",
          text: "Investigating a wrecked grain ship, the party learns the captain drowned inside the harbour and was registered, but the harbourmaster's clerk altered the cargo list before dawn. With one question per tide and no second chance to question the captain this season, they choose between asking what cargo he believed he carried and what order he was given before sailing. They pick the order, learn he was told to wait for a lantern signal that never came, and now have mundane work to do: find who controlled the lantern, check the tide table against the clerk's story, and decide whether to spend the festival exception on the unregistered lantern keeper, whose body was recovered outside the gate. Every boundary produced a task, a disagreement or a journey. None of them was solved by paying more.",
        },
      ],
    },
    {
      kind: "checklist",
      heading: "Limitation design checklist",
      intro:
        "Work through these for each capability your setting will use often. Write the answers where players and characters can refer to them:",
      items: [
        "State the scope in one sentence a player can apply: what class of target, place, time or information can this magic reach, and what nearby thing can it not reach?",
        "List the prerequisites and mark which ones depend on place, timing, another person's help or an object an opponent could remove.",
        "Set capacity in terms your table can use: countable ceilings for firm play or named tendencies and exceptions for looser or folkloric magic; how many targets, how far, how long, how often, and what happens when the problem exceeds the limit?",
        "Name your hard prohibitions, keep them few, and write beside each one the kind of story it protects, such as death keeping its weight or courts still needing evidence.",
        "Describe how the magic fails or misleads, how a caster or client can judge that risk beforehand, and how they can usually tell afterwards what kind of result they received.",
        "Add at most one or two exceptions per major boundary, each with its own limit of place, date, lineage or use, and decide what characters know or only suspect about it.",
        "Write the price in a separate sentence, then check it is not doing a boundary's job: if paying more would still solve the protected problem, you need a limitation rather than a higher price.",
        "Test the set with one ordinary problem and one abuse case a clever player would try. Confirm each boundary forces a decision, a journey, a bargain or a check rather than only a fee or a wait. Follow the social consequences into law, work and worship with [How does magic change society in a fantasy world?](/answers/how-does-magic-change-society-in-a-fantasy-world) once the boundaries hold.",
      ],
    },
  ],
  relatedAnswers: [
    "how-do-you-find-loopholes-in-a-magic-system",
    "what-are-interesting-costs-of-using-magic",
    "how-do-you-create-a-magic-system",
    "how-do-you-balance-a-magic-system",
    "how-does-magic-change-society-in-a-fantasy-world",
    "how-common-should-magic-be-in-a-fantasy-world",
    "how-does-magic-create-social-classes-and-inequality",
    "how-should-magic-have-been-discovered-in-my-world",
    "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
    "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
    "how-to-keep-character-death-meaningful-with-resurrection",
    "how-do-you-create-an-original-magic-system",
    "how-do-you-make-a-magic-system-internally-consistent",
  ],
  codexConnection: {
    heading: "Recording magic's boundaries in Codex Cryptica",
    paragraphs: [
      "Record a capability's boundaries, prerequisites and named exceptions on linked tradition, location and faction entities in a local Codex Cryptica vault. Connections make it easier to see where a rule applies, who can meet its conditions and which groups guard its exceptions.",
    ],
    linkText: "Explore the worldbuilding tool",
    href: "/solutions/worldbuilding-tool",
  },
  relatedTools: [
    {
      title: "Artifact generator",
      description:
        "Develop a magical object's capabilities, limits and place in a setting.",
      href: "/generators/artifact-generator",
    },
    {
      title: "Magic item generator",
      description:
        "Explore a concrete magical effect and the boundaries that shape its use.",
      href: "/generators/magic-item",
    },
    {
      title: "Faction generator",
      description:
        "Create groups that practise, regulate or guard magical traditions.",
      href: "/generators/faction",
    },
  ],
  relatedForPages: [
    {
      title: "Fantasy worldbuilding",
      description:
        "Connect magic's rules with the people, places and institutions in a fantasy setting.",
      href: "/for/fantasy-worldbuilding",
    },
  ],
  relatedTopics: [
    {
      title: "Magic Systems Topic Hub",
      href: "/topics/magic-systems",
      description:
        "Follow magic guides across creation, evaluation and world consequences.",
    },
  ],
  discovery: metadata.discovery,
  seo: {
    title: "How do you design limitations for a magic system? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/how-do-you-design-limitations-for-a-magic-system.jpg",
    imageAlt:
      "A harbour bell-keeper in waxed canvas ringing a bronze bell beside a flooded stone register hall at dawn as townsfolk wait at a salt line on the quay",
  },
};
