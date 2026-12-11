import type {
  OneShotChallenge,
  OneShotScene,
} from "generator-engine/one-shot-types";

const leadFailure =
  "The party still gets the lead, but it costs them: time, a favour, or Daxthas learns they are coming.";

function createCombatChallenge(description: string): OneShotChallenge {
  return {
    type: "combat",
    description,
    success:
      "The party wins when the opposition breaks, flees or is pinned down. Most foes give up when half of them are down or their leader falls.",
    otherApproaches: [
      "Talking: an offer of safe passage ends the fight if the party has already shown it can win.",
      "Stealth or tricks: getting past without a fight counts as success, but leaves the enemy behind them.",
    ],
    opposition:
      "Daxthas's people: one per player plus a leader. They fight in pairs, fall back to cover when hurt, and the leader runs at half strength. Halfway through, conditions change: reinforcements arrive, a fire spreads or the floor gives way.",
    failForward: leadFailure,
  };
}

function createSceneOutcomes(): string[] {
  return [
    "Clean success: the party gets what it came for and the story moves on.",
    "Partial success: they progress, but a cost or new complication follows.",
    "Failure forward: the lead arrives anyway, in a worse position.",
  ];
}

export const oneShotDraftScenes: OneShotScene[] = [
  {
    id: "scene-1",
    title: "Act I: a small-town diner after hours",
    kind: "opening",
    essential: true,
    minutes: 30,
    location: "a small-town diner after hours",
    npcIds: ["npc-1", "npc-3"],
    clueIds: ["clue-1", "clue-2", "clue-3"],
    next: ["scene-2", "scene-3"],
    shorten:
      "Run it as one decisive beat in about 15 minutes: one question, one choice, then move on.",
    situation:
      "Thorrin recognises the party from the news and begs them to look at a case the police closed.",
    purpose: "Hit the first target",
    approaches: [
      "Create a distraction and hit from another side",
      "Use the terrain to even the odds",
      "Strike where the enemy is stretched thin",
    ],
    challenge: createCombatChallenge(
      "A tough fight against Daxthas's people. Victory should cost something other than hit points.",
    ),
    outcomes: createSceneOutcomes(),
    routes: [
      {
        to: "scene-2",
        risk: "The direct way keeps to the main paths, where Daxthas's watchers are most likely to see the party.",
        find: "Reaches the county records office with the trail still warm.",
      },
      {
        to: "scene-3",
        risk: "The detour takes the party off the trail while Daxthas's plan keeps moving.",
        find: "Something useful at the harbour warehouse: a shortcut, an ally or a clue the main road lacks.",
      },
    ],
    whereabouts: [
      {
        who: "npc-1",
        kind: "npc",
        state: "free",
        where: "a small-town diner after hours",
      },
      {
        who: "npc-3",
        kind: "npc",
        state: "free",
        where: "a small-town diner after hours",
      },
      {
        who: "the original will",
        kind: "object",
        state: "here",
        where: "a small-town diner after hours",
      },
    ],
  },
  {
    id: "scene-2",
    title: "Act II: the county records office",
    kind: "middle",
    essential: false,
    minutes: 30,
    location: "the county records office",
    npcIds: ["npc-3", "npc-2"],
    clueIds: ["clue-1", "clue-3"],
    next: ["scene-3"],
    shorten:
      "Run it as one decisive beat in about 15 minutes: one question, one choice, then move on.",
    situation:
      "Daxthas sends a lawyer, a donation and a polite warning, in that order.",
    purpose: "Escalate the fight",
    approaches: [
      "Pick off the leaders and let the rest break",
      "Use the terrain to even the odds",
      "Strike where the enemy is stretched thin",
    ],
    challenge: {
      type: "hazard",
      description:
        "A chase or collapsing set piece where each choice has a price.",
      success:
        "The party succeeds when everyone is through or out of danger; a good plan means only one person has to risk it.",
      otherApproaches: [
        "Waiting it out: the hazard passes, but the clock advances.",
        "Magic or gear: protects one person fully, or everyone partly.",
      ],
      opposition:
        "The place itself. It gets worse every round the party lingers, and halfway through the safe route closes, forcing a riskier one. Daxthas's people take any chance to make it worse.",
      failForward: leadFailure,
    },
    outcomes: createSceneOutcomes(),
    skip: "Skip it entirely. Anything the party would have learned here is also found in Act I: a small-town diner after hours.",
    whereabouts: [
      {
        who: "npc-2",
        kind: "npc",
        state: "hiding",
        where: "the county records office",
      },
      {
        who: "npc-3",
        kind: "npc",
        state: "free",
        where: "the county records office",
      },
    ],
  },
  {
    id: "scene-3",
    title: "Act II: the harbour warehouse",
    kind: "middle",
    essential: true,
    minutes: 35,
    location: "the harbour warehouse",
    npcIds: ["npc-3", "npc-2"],
    clueIds: ["clue-2"],
    next: ["scene-4"],
    shorten:
      "Run it as one decisive beat in about 20 minutes: one question, one choice, then move on.",
    situation:
      "A well-meaning local calls the authorities, and time just got shorter.",
    purpose: "Turn the tide",
    approaches: [
      "Strike where the enemy is stretched thin",
      "Create a distraction and hit from another side",
      "Pick off the leaders and let the rest break",
    ],
    challenge: createCombatChallenge(
      "An ambush at the harbour warehouse. The party must protect someone or something while they fight.",
    ),
    outcomes: createSceneOutcomes(),
    whereabouts: [
      {
        who: "npc-2",
        kind: "npc",
        state: "hiding",
        where: "the harbour warehouse",
      },
      {
        who: "npc-3",
        kind: "npc",
        state: "free",
        where: "the harbour warehouse",
      },
    ],
  },
  {
    id: "scene-4",
    title: "Act III: the country club",
    kind: "climax",
    essential: true,
    minutes: 65,
    location: "the country club",
    npcIds: ["npc-2", "npc-1"],
    clueIds: [],
    next: [],
    shorten:
      "Run it as one decisive beat in about 35 minutes: one question, one choice, then move on.",
    situation:
      "The party reaches the country club, where Daxthas is at the benefit dinner, with the original will and a good excuse.",
    purpose: "Resolve the central conflict",
    approaches: [
      "Use the terrain to even the odds",
      "Charge in and take control",
      "Pick off the leaders and let the rest break",
    ],
    challenge: {
      type: "hazard",
      description:
        "Stop Daxthas in a running fight across a place that is coming apart, with the original will at stake.",
      success:
        "The party wins by doing the steps in How the Finale Works, or by any other way through listed there.",
      otherApproaches: [
        "Waiting it out: the hazard passes, but the clock advances.",
        "Magic or gear: protects one person fully, or everyone partly.",
      ],
      opposition:
        "Daxthas and their closest guards. Daxthas fights from behind others and uses the place against the party; when cornered, they offer a deal. Midway through, the original will or the place itself becomes unstable and someone has to deal with it.",
      failForward:
        "The party does not lose; Daxthas gets part of what they want, and the party chooses which loss to accept before the ending.",
    },
    outcomes: createSceneOutcomes(),
    whereabouts: [
      {
        who: "npc-1",
        kind: "npc",
        state: "free",
        where: "the country club",
      },
      {
        who: "npc-2",
        kind: "npc",
        state: "hostile",
        where: "the country club",
      },
      {
        who: "the original will",
        kind: "object",
        state: "here",
        where: "the country club",
        how: "Daxthas's people carry it there.",
      },
    ],
  },
];
