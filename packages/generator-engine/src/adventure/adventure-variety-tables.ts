/**
 * Genre-independent material for what sets an adventure apart (#6227): what a
 * tone does to the plot, and the kinds of clock an adventure can run on.
 */

import { ADVENTURE_GENRE_TABLES } from "./genres";

/** What a tone changes in the plot, beyond the voice it is written in. */
export interface ToneEffect {
  stakes: string;
  opposition: string;
  ending: string;
}

/** Tone labels are free text, so each effect is found by the words in one. */
const TONE_EFFECTS: readonly (readonly [RegExp, ToneEffect])[] = [
  [
    /whims|comed|comic|pulp|swashbuckl|four-color|rowdy/i,
    {
      stakes:
        "something people love, such as a home, a celebration, a reputation or a friendship; a disaster here is embarrassing or heartbreaking before it is deadly",
      opposition:
        "someone sincere, vain or badly mistaken, who can be charmed, outwitted or talked round",
      ending:
        "at least one ending leaves everyone, the opponent included, better off",
    },
  ],
  [
    /wonder|curio|awe|discover|explor|dreamlike|cosmic & epic/i,
    {
      stakes:
        "something unrepeatable that could be lost, or misunderstood for good",
      opposition:
        "something not yet understood, or people who fear it for good reason, rather than an enemy",
      ending:
        "the best ending comes from understanding, and changes what people thought was possible",
    },
  ],
  [
    /paranoi|suspici|surveil|conspir|evidence|double-cross/i,
    {
      stakes:
        "whom the party can trust, and what happens to those who trusted them",
      opposition:
        "someone the party has reason to like or rely on, whose lies protect something real",
      ending: "every ending leaves one person's loyalty in doubt",
    },
  ],
  [
    /politic|intrigue|court|guild|institution/i,
    {
      stakes: "who gets to decide how people here live",
      opposition:
        "at least two sides with a fair case, neither of which can simply be beaten",
      ending:
        "every ending is a settlement that somebody important has to swallow",
    },
  ],
  [
    /horror|horrif|dread|unsettl|gothic|claustrophob|isolat|disorient/i,
    {
      stakes: "a person's mind, body or place among the living, one at a time",
      opposition:
        "something close to home that cannot be fought head on until it is understood",
      ending: "survival is possible, but something comes home with the party",
    },
  ],
  [
    /grim|bleak|brutal|hopeless|fatal|desperat|unforgiv|surviv|dark|corrupt|scarc/i,
    {
      stakes: "who is saved when not everyone can be",
      opposition:
        "someone doing harm for a reason the party might share in their place",
      ending:
        "no ending is free; the best one is the loss the party can live with",
    },
  ],
  [
    /noir|cynic|grey|gritty|compromis|ambig|cutting|dangerous/i,
    {
      stakes: "one decent thing in a place that no longer expects any",
      opposition: "someone who was once right, and the people it now suits",
      ending: "winning and doing right are different endings",
    },
  ],
  [
    /character|personal|human|tragic|roman|sympath|elegi|lyric|warm|quiet|hope/i,
    {
      stakes: "a bond between particular people, and what they owe each other",
      opposition:
        "someone who is hurt and cannot let go, not someone who wants more",
      ending:
        "at least one ending is a reconciliation that costs somebody their pride",
    },
  ],
  [
    /hero|epic|noble|action|triumph/i,
    {
      stakes:
        "many people who cannot defend themselves, and who are worth meeting",
      opposition:
        "an openly dangerous power with followers who could still change sides",
      ending:
        "the best ending takes a brave risk and is seen by everyone it saves",
    },
  ],
  [
    /tense|pressure|stakes|fast|thrill|relentless|military|tactical|escalat/i,
    {
      stakes: "one thing that must not go wrong, and is about to",
      opposition:
        "someone competent who adapts, and is only ever a step ahead or behind",
      ending: "every ending turns on one hard choice made without enough time",
    },
  ],
];

export const toneEffect = (tone: string): ToneEffect | undefined =>
  TONE_EFFECTS.find(([words]) => words.test(tone))?.[1];

/** Clocks that fit any setting: each is something the party can see for itself. */
const ANY_CLOCKS = [
  "how far a danger has spread, place by place",
  "how many people have left, vanished or fallen ill",
  "how much of a vital supply is left",
  "how close the pursuers are",
  "how many of the opponent's preparations are finished",
  "how many people have changed sides",
  "how much of a structure has given way",
  "the days or hours until a gathering, a departure or a trial",
  "how badly one person's condition has worsened",
  "how many of the opponent's guests, allies or troops have arrived",
];
const LOW_TECH_CLOCKS = [
  "how far the weather or the season has closed in",
  "how much daylight or darkness is left",
];
const HIGH_TECH_CLOCKS = [
  "which systems have failed or been taken over so far",
  "how much power, air or bandwidth is left",
];

const HIGH_TECH = new Set(
  [
    "Sci-Fi / Space Opera",
    "Cyberpunk / Corporate",
    "Modern Conspiracy",
    "Lancer",
    "Space Opera Resistance",
    "Optimistic Exploration Sci-Fi",
    "Space Western",
    "Superhero / Comic Book",
  ].map((label) => ADVENTURE_GENRE_TABLES[label]),
);

/** The kinds of clock that suit a genre, given its tables. */
export const clocksFor = (
  tables: (typeof ADVENTURE_GENRE_TABLES)[string],
): string[] => [
  ...ANY_CLOCKS,
  ...(HIGH_TECH.has(tables) ? HIGH_TECH_CLOCKS : LOW_TECH_CLOCKS),
];
