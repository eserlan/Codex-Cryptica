import metadata from "./metadata/how-do-i-balance-rpg-combat-encounters-without-a-tpk";
import type { AnswerConfigInput } from "../schema";

export const howDoIBalanceRpgCombatEncountersWithoutATpk: AnswerConfigInput = {
  slug: "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  category: metadata.summary.category,
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "The rating on the box isn't the whole answer",
      paragraphs: [
        "Every system with an encounter-building formula (challenge rating, XP budgets, threat levels) is answering a narrower question than 'will this fight go well': roughly, how much raw statistical firepower is on each side. That's a real and useful number. It's also blind to several things that decide whether a fight actually feels balanced at the table.",
        "Use the system-specific formula where one exists; don't throw it out. What follows is the judgement layer that sits on top of it, for the things no formula captures on its own.",
      ],
    },
    {
      kind: "list",
      heading: "What the formula usually misses",
      items: [
        {
          term: "Action economy",
          text: "Four enemies acting once each often hits harder than one enemy with four times the stats: more actions means more chances to land the bad roll, and less chance for the party to shut down a single threat and be done.",
        },
        {
          term: "Party resources and current condition",
          text: "The same encounter is a different encounter depending on whether it's the party's first fight of the day or their fourth, at full resources or running on fumes.",
        },
        {
          term: "Signalling danger",
          text: "An unusually dangerous threat should read as unusual before it acts, not only after someone drops. A visibly different monster, an NPC's warning, an obviously wrong scene: give the players something to notice.",
        },
        {
          term: "Objectives beyond zero HP",
          text: "A fight with a goal (hold the door for three rounds, protect the prisoner, reach the altar) gives the party ways to succeed or fail that don't run through grinding every enemy down, and gives you room to end it before it becomes a slog either direction.",
        },
        {
          term: "Terrain and positioning",
          text: "Cover, elevation, hazards and chokepoints that create choices are doing their job. Terrain whose only function is extra unavoidable damage is just a harder fight wearing scenery.",
        },
        {
          term: "Retreat, surrender or alternate success",
          text: "If running away, negotiating or achieving the goal some other way is fictionally plausible, make sure it's actually available. A fight the party can't leave is a fight you'd better be certain they can win.",
        },
        {
          term: "Adjustable pressure",
          text: "Reinforcements that are delayed or conditional, morale that can break, an environmental threat that escalates: these let a fight run harder or softer depending on how it's actually going, instead of being fixed the moment initiative is rolled.",
        },
      ],
    },
    {
      kind: "prose",
      heading: "Adjust the situation, not the numbers behind the screen",
      paragraphs: [
        "When a fight is clearly going worse than intended, the honest lever is something already established in the fiction: reinforcements that were conditional don't show up, the enemy's morale breaks and they flee, the environmental hazard the party spotted earlier becomes relevant. These were true possibilities before the fight went sideways; using them isn't rescuing the party, it's the encounter behaving the way it was built to.",
        "Secretly changing a monster's HP or fudging a roll mid-fight is a different thing, and it has a cost even when nobody notices: it teaches you nothing about whether the encounter was actually balanced, and if it's discovered, it teaches the table that the dice don't matter. Build the pressure valves in ahead of time so you never need the secret version.",
      ],
    },
    {
      kind: "example",
      heading: "One encounter, several ways to soften without feeling fake",
      paragraphs: [
        "A raiding party ambushes the group on a bridge, built dangerous on purpose, with pressure valves designed in from the start rather than invented mid-fight.",
      ],
      items: [
        {
          term: "Objective, not annihilation",
          text: "The raiders want to drive the party off the bridge and take their cargo, not fight to the death.",
        },
        {
          term: "Conditional reinforcements",
          text: "A second raider group is one turn away, but only comes if the raiders' horn signal goes unanswered; the party can prevent it by reaching the horn-blower first.",
        },
        {
          term: "Telegraphed hazard",
          text: "The bridge is visibly damaged; anyone can see it before the fight starts, not discover it by falling through.",
        },
        {
          term: "Breakable morale",
          text: "The raiders scatter once their leader drops or a third of them are down, whichever comes first.",
        },
        {
          term: "An exit",
          text: "Retreat down the riverbank is open the entire fight: costly, but never blocked off.",
        },
      ],
    },
  ],
  systemsThatSupportThis: [
    {
      system: "Pathfinder 2e",
      rationale:
        "The XP Budget system assigns every creature a numeric cost and rates the whole fight Trivial, Low, Moderate, Severe, or Extreme against the party.",
      href: "https://2e.aonprd.com/Rules.aspx?ID=2715",
    },
    {
      system: "D&D 5e (2024 rules)",
      rationale:
        "The 2024 Dungeon Master's Guide uses a per-character XP budget and three difficulty bands (Low, Moderate, High) to size encounters.",
      href: "https://www.dndbeyond.com/posts/1901-creating-combat-encounters-using-the-new-dungeon",
    },
    {
      system: "13th Age",
      rationale:
        "Building Battles gives explicit monster-count and level targets per party tier, plus a mook-equivalence table for folding weaker or stronger monsters into the same budget.",
      href: "https://www.13thagesrd.com/running-the-game/",
    },
  ],
  codexConnection: {
    heading: "How Codex Cryptica handles this",
    paragraphs: [
      "The Encounter Generator can produce a starting point fast, and creature, NPC and faction entries carry the motives and details ('wants to capture, not kill' is exactly the kind of thing worth writing down once) that make the judgement calls above easier to make consistently across sessions.",
      "None of this is CR or XP-based mechanical balancing; Codex doesn't score an encounter's difficulty for a given system. What it's built for is holding the encounter's participants, terrain and consequences as connected campaign entities, so the context above (what does this enemy actually want, what happened last time the party met them) is a lookup rather than something you have to remember.",
    ],
    linkText: "Try the encounter generator",
    href: "/generators/encounter",
  },
  relatedTools: [
    {
      title: "RPG encounter generator",
      description:
        "A fast starting point for an encounter's participants and shape, before layering the judgement calls above on top.",
      href: "/generators/encounter",
    },
    {
      title: "Creature generator",
      description:
        "Gives an unusual threat a concrete identity worth telegraphing, rather than an unnamed stat block.",
      href: "/generators/creature",
    },
  ],
  relatedAnswers: [
    "what-makes-a-good-random-encounter",
    "how-much-prep-do-you-need-for-an-rpg-session",
    "how-do-you-handle-character-death-in-a-tabletop-rpg",
    "how-much-rule-of-cool-should-a-dm-allow",
    "how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
    "how-do-you-run-dnd-for-a-large-group-of-players",
    "how-do-i-make-combat-faster-without-making-it-less-exciting",
    "what-rpg-should-i-use-for-tactical-combat",
    "how-do-i-run-a-large-battle-when-the-player-characters-are-part-of-an-army",
    "how-do-i-upgrade-a-player-characters-weapon-without-replacing-it",
    "how-do-i-keep-players-engaged-during-other-players-turns-in-combat",
    "how-do-i-prepare-a-dnd-session",
    "how-do-i-combine-multiple-enemies-into-one-squad-in-an-rpg",
    "which-tabletop-rpgs-have-squad-and-mass-battle-rules",
    "how-do-i-track-monsters-initiative-and-hit-points-in-dnd-combat",
    "does-an-rpg-party-need-balanced-roles",
    "how-do-i-balance-one-powerful-enemy-against-many-weaker-enemies",
    "how-do-i-save-my-party-from-an-overpowered-encounter",
  ],
  discovery: metadata.discovery,

  seo: {
    title:
      "How do I balance RPG combat encounters without a TPK? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/how-do-i-balance-rpg-combat-encounters-without-a-tpk.jpg",
    imageAlt:
      "Adventurers planning a route across a stone bridge, with a map, signal horn and safe retreat path visible at dawn",
  },
};
