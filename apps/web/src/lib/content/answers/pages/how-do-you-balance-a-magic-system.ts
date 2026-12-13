import metadata from "./metadata/how-do-you-balance-a-magic-system";
import type { AnswerConfigInput } from "../schema";

export const howDoYouBalanceAMagicSystem: AnswerConfigInput = {
  slug: "how-do-you-balance-a-magic-system",
  category: metadata.summary.category,
  labels: metadata.summary.labels,
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "Balance means a different thing in a novel and in a game",
      paragraphs: [
        "In a novel, there is no opponent checking your arithmetic. Narrative balance means magic does not remove the difficulty the story is about. If a protagonist can read any mind, teleport past any wall and heal any wound, then secrets, journeys and injuries stop producing choices. The fix is rarely to shrink its magnitude. Narrow the question it answers, or give it a condition the plot can press on: it needs a name spoken aloud, it works once on each person, or it leaves a trace the antagonist can follow. The reader should be able to see a problem where magic helps and a problem where it makes matters worse.",
        "In a tabletop roleplaying game (TTRPG), other people are waiting for a turn. Game balance means no option dominates the choices around it and no character is left watching while one ability handles travel, scouting, negotiation and combat. A spell can be strong and still be balanced if it is narrow, if choosing it means giving up another useful option, and if opponents or circumstances can answer it. A modest spell can be unbalanced if it is always available, costs nothing to try and quietly does another character's job better than they do it.",
        "Keep the two tests separate when you revise. A scene that feels fair at the table can still flatten a novel chapter if the game version relies on dice failure to create tension. A limit that reads well in prose, such as a caster slowly losing memories, may be a poor game rule if it asks a player to track a vague decline or punishes them for using their main feature. Decide which medium you are balancing for first, then borrow from the other only where the mechanism still works.",
      ],
    },
    {
      kind: "list",
      heading: "Five checks that find the actual imbalance",
      intro:
        "Run each important ability through these checks in order. Note the first check it fails; that failure usually points to the smallest useful change:",
      items: [
        {
          term: "Niche",
          text: "Name what this magic is for and what it should not do. Healing that also reveals lies, opens locks and wins arguments has no niche; it has a territory. Write one sentence for the job, then list two nearby jobs it must leave to other abilities, skills or characters. If you cannot name the jobs it leaves alone, narrow the effect before you touch its strength.",
        },
        {
          term: "Opportunity cost",
          text: "Ask what the user gives up by choosing this option. In a game that may be a prepared spell not taken, a limited use spent now instead of later, or a turn spent casting instead of moving or helping. In fiction it may be time, secrecy or a resource needed for the next problem. A cost paid only in background description does not balance a choice the character would make every time.",
        },
        {
          term: "Spotlight",
          text: "Watch who gets to act and who gets to decide. An ability is a spotlight problem when one player answers questions the group used to discuss, or when a viewpoint character solves scenes that belong to someone else's arc. Count decisions, not damage. If the scout, the healer and the talker all wait while the caster picks the solution, rebalance the scope or the conditions, even if the numbers look modest.",
        },
        {
          term: "Counterplay",
          text: "Give other people a move. Counterplay means an opponent, a witness or the environment can detect, interrupt, resist, mislead or exploit the magic after seeing it used. It does not require a hard counter that switches the ability off. A guard who has seen an illusion once can test shadows, call for a second witness or light more lamps. Fiction needs the same opening: an antagonist who learns the rule can start working around it.",
        },
        {
          term: "Escalation",
          text: "Ask whether repeated or wider use makes the option dominant or crowds out other characters. A charm that settles one argument may be fine; the same charm used by every magistrate changes courts, contracts and trust. At the table, ask whether the third use in a session still leaves others something to decide; in a novel, whether the tenth use still leaves the antagonist a move. For the full stacking, repetition and scale stress test, see [how to find loopholes in a magic system](/answers/how-do-you-find-loopholes-in-a-magic-system).",
        },
      ],
    },
    {
      kind: "table",
      heading: "The same system, judged by two different standards",
      headers: ["Question", "In a novel", "In a TTRPG"],
      rows: [
        [
          "What breaks first?",
          "Tension and consequence: problems end before a choice costs anything",
          "Choice and spotlight: one option or one character answers most problems",
        ],
        [
          "What does balanced look like?",
          "Magic changes the terms of a problem and often creates the next one",
          "Different options win in different situations, and players can see why",
        ],
        [
          "Useful levers",
          "Conditions, knowledge gaps, traces, social consequences, irreversible costs",
          "Scope, preparation, limited uses, action time, concentration or exposure, clear counters",
        ],
        [
          "Weak lever",
          "Making the effect smaller while it still solves the same problem every time",
          "Adding a rare failure or a long rest tax that players route around and then forget",
        ],
        [
          "Test",
          "Outline three scenes: first use, adapted opponent, use under pressure at the climax",
          "Play or talk through three encounters where another character or an adapted opponent should matter",
        ],
      ],
    },
    {
      kind: "prose",
      heading: "Avoid tuning by numbers alone",
      paragraphs: [
        "There is no damage figure, spell level or uses-per-day value that balances an ability outside its system, its adventure and its table. The same healing effect plays differently in a game where wounds linger for weeks and in one where a night of rest removes them. Before changing a number, name the comparison you are making: compared with which other option, in which situation, and at what cost? If you cannot answer, run the niche and opportunity cost checks again. Numbers are a good way to adjust a known gap, such as an option that wins the same contest by a wide margin every time. They are a poor way to fix a scope problem. Halving the range of a mind-reading effect still leaves it settling every interrogation.",
        "Change one lever at a time and keep the original problem visible. Narrow the effect, add a condition, make the cost compete with another valued option, give opponents a response, or cap how the effect scales. Then test the same scene again. If the ability is now never chosen, you have not balanced it; you have replaced a dominant option with a dead one. The aim is a choice a reasonable player or character sometimes takes and sometimes leaves, for reasons they can explain before they know the dice result.",
      ],
    },
    {
      kind: "example",
      heading: "Worked example: ash-reading in a novel and at the table",
      paragraphs: [
        "Take one invented ability and balance it both ways. Ash-reading lets a practitioner touch the cold ash of a burned letter, hearth or pyre and learn the last strong emotion felt by the person who lit the fire. The first draft said it worked on any ash, gave a clear name and motive, and could be repeated until the reader was satisfied. That draft fails the niche check: it settles investigations, exposes liars and replaces interviews.",
      ],
      items: [
        {
          term: "Pass 1: narrow the question it answers",
          text: "Change scope only. Ash-reading now answers what was felt, not who or why: one felt emotion with an image attached, never a name or a sentence. The practitioner touches ash from a burned tax ledger and feels triumph mixed with shame, plus the smell of lamp oil. That points toward someone who profited and knew the fire was wrong; it does not say whether it was the clerk, the clerk's patron or a rival who planted the ledger. Retest the ledger scene and the next check fails: the practitioner can keep questioning the same ash until one feeling or image satisfies them, so repeated readings still settle the investigation.",
        },
        {
          term: "Pass 2: one reading from each pile",
          text: "Change one more lever: each distinct pile can be read once; touching it disturbs the ash, so it cannot be questioned again. Retest the ledger scene: the practitioner gets the triumph, shame and lamp-oil clue, then must follow it through interviews and observation rather than asking the ledger ash for more. The antagonist adapts by burning a decoy pile and keeping important orders unwritten. The cost that matters in prose is escalation: each reading teaches the city's clerks to fear ash, so hearths get swept into the river and ordinary evidence starts to disappear.",
        },
        {
          term: "The TTRPG version",
          text: "Give the same ability a table job beside the investigator and the scout. In this example configuration, preparing ash-reading instead of another utility effect grants one reading for the day, spent as soon as it is attempted whether it succeeds or not; it reveals one emotion and one sensory detail, never a name or wording. The Game Master (GM) states that allowance before play. Retest the ledger scene: the clue of triumph, shame and lamp oil can guide the investigator's interview, while the scout watches the yard for a decoy fire. The caster could read the ledger ash now, but saves the day's sole reading for the pyre, which they expect to carry more consequential clues. Casting now would leave no reading for it. The player has a useful option and a reason to hold it, while the investigator and scout still make decisions. An opponent who has seen the trick can sweep a hearth, mix ash from two fires or leave a strongly felt decoy. The ability leads the investigation; it does not replace the party.",
        },
        {
          term: "What changed and what did not",
          text: "The novel and table versions share one effect; what differs is the cost that carries the balance: evidence and secrecy on the page, a prepared reading at the table. Scope (emotion and image, not identity) fixed the niche. One reading per ash pile stopped repeated questioning of that sample in the novel; the table example's one reading per day, spent on any attempt, makes preparation an expendable allowance. Counterplay (decoys and disturbed ash) came from opponents who had seen the trick. No numerical prescription was needed, and this table configuration would need retesting in a system without prepared casting.",
        },
      ],
    },
    {
      kind: "checklist",
      heading: "Balance check before you publish or play the system",
      intro:
        "Apply this to each ability that players or viewpoint characters will reach for often. Stop at the first clear failure and fix that lever before moving on:",
      items: [
        "Niche: one sentence for its job, and two nearby jobs it leaves alone.",
        "Opportunity cost: what the user gives up at the moment of use.",
        "Spotlight: one scene where another character should own the decision.",
        "Counterplay: one observed response from an opponent or institution.",
        "Escalation: whether the third use in a session or the tenth in a novel crowds anyone out.",
        "Compare the ability with its nearest alternative in a named situation, then adjust scope, conditions, cost or counterplay before adjusting any number.",
        "Play or outline the same test scene again and check that the ability is still sometimes worth choosing for a reason the user can state in advance.",
      ],
    },
  ],
  codexConnection: {
    heading:
      "Keep magic limits beside the people who answer them in Codex Cryptica",
    paragraphs: [
      "Record each tradition's niche, costs and known counters on its entity page, then link the characters, guilds and places that can exploit or resist it. When an ability starts to settle every scene, put the tradition's stated niche beside the rivals and institutions that know about it, so you can see which one has reason to adapt first.",
    ],
    linkText: "Explore the worldbuilding tool",
    href: "/solutions/worldbuilding-tool",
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
    "how-do-characters-learn-and-improve-their-magic",
    "how-common-should-magic-be-in-a-fantasy-world",
    "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
    "does-an-rpg-party-need-balanced-roles",
    "how-do-i-give-specialist-characters-spotlight",
    "how-does-magic-change-society-in-a-fantasy-world",
    "how-do-you-find-loopholes-in-a-magic-system",
    "how-do-you-design-limitations-for-a-magic-system",
    "what-are-interesting-costs-of-using-magic",
    "how-do-you-make-a-magic-system-internally-consistent",
  ],
  discovery: metadata.discovery,
  seo: {
    title: "How do you balance a magic system? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/how-do-you-balance-a-magic-system.jpg",
    imageAlt:
      "A candlelit fantasy scriptorium where a mage weighs ash in a brass balance beside guarded ledgers and watching clerks",
  },
};
