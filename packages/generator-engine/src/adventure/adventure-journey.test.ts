import { describe, expect, it } from "vitest";
import {
  beatJourneyProblems,
  journeys,
  journeysLine,
  turnRouteProblems,
} from "./adventure-journey";
import { findRouteClaimMismatches } from "./adventure-route-claims";
import { buildRandomSkeleton } from "./adventure-shapes";
import type { Skeleton } from "./adventure-skeleton";
import { checkSituation } from "./adventure-staged-checks";

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const place = (id: string, role: string) => ({
  id,
  kind: "location",
  role,
  purpose: id,
  act: 1,
});

const NAMES = new Map([
  ["market", "Gooseberry Market"],
  ["green", "Gooseberry Green"],
  ["dye", "Merrigold Dye-Works"],
  ["tower", "Orroth’s Tower"],
]);

/** The map of "The Dragon Beneath the Gooseberry Moon". */
const gooseberry = (extra: Partial<Skeleton> = {}): Skeleton =>
  ({
    shape: "race",
    nodes: [
      place("market", "entry"),
      place("green", "approach"),
      place("dye", "waypoint"),
      place("tower", "objective"),
    ],
    links: [
      { from: "market", to: "green", cost: 1 },
      { from: "green", to: "tower", cost: 1, twoWay: true },
      { from: "market", to: "dye", cost: 1.5 },
      { from: "dye", to: "tower", cost: 1, twoWay: true },
      { from: "market", to: "tower", cost: 2.5, twoWay: true },
    ],
    clock: { unit: "stages", length: 3 },
    conclusions: [],
    clues: [],
    midpoint: { trigger: { kind: "action", ref: "x" } },
    climax: { at: "tower", objectiveNeeds: "shelter" },
    ...extra,
  }) as unknown as Skeleton;

const beatsAt = (...ids: string[]) => ({
  escalationBeats: ids.map((id) => ({
    trigger: `At ${NAMES.get(id)}, something happens.`,
    consequence: "It gets worse.",
  })),
});

describe("journeys the party can make in time (#6301)", () => {
  it("never go through the climax to reach another place", () => {
    expect(journeys(gooseberry())).toEqual([
      ["market", "green", "tower"],
      ["market", "dye", "tower"],
    ]);
  });

  it("include the place where the objective is found", () => {
    expect(journeys(gooseberry({ findAt: "green" }))).toEqual([
      ["market", "green", "tower"],
    ]);
  });

  it("respect the clock, unless events move it", () => {
    const links = [
      { from: "market", to: "green", cost: 1 },
      { from: "green", to: "dye", cost: 1.5 },
      { from: "dye", to: "tower", cost: 1 },
      { from: "green", to: "tower", cost: 1 },
    ];
    const clock = { unit: "stages", length: 3 };
    expect(journeys(gooseberry({ links, clock }))).toEqual([
      ["market", "green", "tower"],
    ]);
    const events = { ...clock, moves: "events" as const };
    expect(journeys(gooseberry({ links, clock: events }))).toEqual([
      ["market", "green", "dye", "tower"],
    ]);
  });

  it("only use a locked link once its key has been found", () => {
    const s = gooseberry({
      links: [
        { from: "market", to: "tower", cost: 1, gatedBy: "c1" },
        { from: "market", to: "green", cost: 1, twoWay: true },
      ],
      clues: [
        { id: "c1", at: "green", supports: "k", foreshadowsMidpoint: false },
      ],
    });
    expect(journeys(s)).toEqual([["market", "green", "tower"]]);
  });

  it("exist for every map the generator builds", () => {
    for (const scale of ["one-shot", "short-arc", "campaign-arc"] as const) {
      for (let seed = 1; seed <= 60; seed++) {
        const s = buildRandomSkeleton(scale, seeded(seed * 7919));
        const found = journeys(s);
        expect(found.length).toBeGreaterThan(0);
        const names = new Map(s.nodes.map((n) => [n.id, `Place ${n.id}.`]));
        for (const j of found) {
          const beats = {
            escalationBeats: j.map((id) => ({ trigger: names.get(id) })),
          };
          expect(beatJourneyProblems(beats, s, names)).toEqual([]);
        }
      }
    }
  });

  it("are given to the act beats by name", () => {
    expect(journeysLine(gooseberry(), NAMES)).toContain(
      '"Gooseberry Market" → "Gooseberry Green" → "Orroth’s Tower"; or "Gooseberry Market" → "Merrigold Dye-Works" → "Orroth’s Tower"',
    );
    expect(journeysLine(gooseberry({ links: [] }), NAMES)).toBe("");
  });
});

describe("act beats out of travelling order (#6301)", () => {
  const problems = (d: object, s = gooseberry()) =>
    beatJourneyProblems(d as Record<string, unknown>, s, NAMES);

  it("lets the party walk back for a beat, when there is time (#6331)", () => {
    const back = beatsAt("green", "market", "tower");
    const long = { unit: "stages", length: 9 };
    expect(problems(back, gooseberry({ clock: long } as object))).toEqual([]);
    expect(problems(back)).toEqual([
      expect.stringMatching(/which takes 4 of only 3 stages/),
    ]);
  });

  it("flags the dragon taken from the green to a place too far to go back for", () => {
    expect(problems(beatsAt("market", "green", "dye", "tower"))).toEqual([
      expect.stringMatching(
        /"Gooseberry Green" → "Merrigold Dye-Works".*takes 4.5 of only 3 stages; set them along/,
      ),
    ]);
  });

  it("flags an order that takes too long", () => {
    const s = gooseberry({ clock: { unit: "stages", length: 2 } });
    expect(problems(beatsAt("market", "dye", "tower"), s)).toEqual([
      expect.stringContaining("takes 2.5 of only 2 stages"),
    ]);
  });

  it("accepts a journey the map allows, with repeats and stops left out", () => {
    for (const order of [
      ["market", "green", "green", "tower"],
      ["market", "dye", "tower"],
      ["market", "tower"],
      ["green"],
    ]) {
      expect(problems(beatsAt(...order))).toEqual([]);
    }
  });

  it("ignores beats that name no place, and missing or malformed beats", () => {
    for (const escalationBeats of [
      [{ trigger: "The bells ring." }],
      [null, 3, {}],
      undefined,
    ]) {
      expect(problems({ escalationBeats })).toEqual([]);
    }
  });
});

describe("a journey with time for one delay (#6341)", () => {
  /** The map of "The Scarecrow at Mothglass Grove": the camp is a side trip. */
  const mothglass = (length = 4): Skeleton =>
    gooseberry({
      nodes: [
        place("mill", "entry"),
        place("wayhouse", "waypoint"),
        place("crossing", "approach"),
        place("camp", "waypoint"),
        place("grove", "objective"),
      ] as Skeleton["nodes"],
      links: [
        { from: "mill", to: "wayhouse", cost: 1, twoWay: true },
        { from: "mill", to: "crossing", cost: 1.5, twoWay: true },
        { from: "wayhouse", to: "grove", cost: 2, twoWay: true },
        { from: "crossing", to: "grove", cost: 1, twoWay: true },
        { from: "mill", to: "grove", cost: 3, twoWay: true },
        { from: "mill", to: "camp", cost: 0.5, twoWay: true },
      ],
      clock: { unit: "stages", length } as Skeleton["clock"],
      climax: { at: "grove", objectiveNeeds: "source" },
    });
  const names = new Map(
    ["mill", "wayhouse", "crossing", "camp", "grove"].map((id) => [
      id,
      `Old ${id}`,
    ]),
  );
  const beats = (...ids: string[]) => ({
    escalationBeats: ids.map((id) => ({
      trigger: `At Old ${id}, something happens.`,
    })),
  });

  it("does not offer or accept acts that spend the whole clock", () => {
    const s = mothglass();
    expect(journeys(s)).toContainEqual(["mill", "camp", "crossing", "grove"]);
    expect(journeys(s)).not.toContainEqual([
      "mill",
      "camp",
      "wayhouse",
      "grove",
    ]);
    expect(
      beatJourneyProblems(beats("mill", "camp", "wayhouse", "grove"), s, names),
    ).toEqual([
      expect.stringContaining(
        "takes 4 of only 4 stages and leaves no room for a delay",
      ),
    ]);
    expect(
      beatJourneyProblems(beats("mill", "camp", "crossing", "grove"), s, names),
    ).toEqual([]);
  });

  it("uses the whole clock when no journey leaves room", () => {
    const s = { ...mothglass(3), findAt: "wayhouse" } as Skeleton;
    expect(journeys(s)).toEqual([["mill", "wayhouse", "grove"]]);
    expect(
      beatJourneyProblems(beats("mill", "wayhouse", "grove"), s, names),
    ).toEqual([]);
  });
});

describe("journeys with more stops than acts", () => {
  it("still asks for one beat per act", () => {
    expect(journeysLine(gooseberry(), NAMES)).toContain(
      "one beat per act, even when there are more stops",
    );
  });
});

describe("the adventure from the issue (#6301)", () => {
  const midpointTurn =
    "If the party lights the old signal brazier beneath the Gooseberry Green, its flame reveals a hidden route through the town’s shuttered dye-works.";
  const consequences = {
    escalationBeats: [
      { trigger: "At Gooseberry Market, the watchfolk rope off the lanes." },
      { trigger: "The party lights the brazier beneath Gooseberry Green." },
      { trigger: "At Merrigold Dye-Works, the gusts lift the cloth." },
      { trigger: "The party brings Hushwing to Orroth’s Tower." },
    ],
  };

  it("is caught here, though no sentence names both places", () => {
    expect(
      findRouteClaimMismatches(
        { situation: { midpointTurn }, consequences },
        gooseberry(),
        NAMES,
      ),
    ).toEqual([]);
    expect(turnRouteProblems(midpointTurn)).toHaveLength(1);
    expect(beatJourneyProblems(consequences, gooseberry(), NAMES)).toEqual([
      expect.stringContaining('"Gooseberry Green" → "Merrigold Dye-Works"'),
    ]);
  });
});

describe("a turn that promises a route (#6301)", () => {
  it.each([
    "If the party lights the brazier, its flame reveals a hidden route through the dye-works.",
    "Breaking the seal opens the old tunnel beneath the court.",
    "The key unlocks a way into the vault.",
    "Her confession exposes the smugglers' passage.",
    "The falling tide uncovers a causeway bridge to the island.",
  ])("is flagged: %s", (turn) => {
    expect(turnRouteProblems(turn)).toHaveLength(1);
  });

  it.each([
    "",
    "The council sees the moth's shadow and orders the gates barred.",
    "The ledger reveals that the captain sold the route to the raiders.",
    "The party opens the letter, and the guard turns on the duke.",
    "Her testimony opens the way to peace.",
    "The ruse exposes the queen, who follows her own path.",
    "He shows the party the proof on the bridge.",
  ])("is not flagged: %s", (turn) => {
    expect(turnRouteProblems(turn)).toEqual([]);
  });

  it("is sent back when the situation is written", () => {
    const soft = (midpointTurn: string) =>
      checkSituation({ midpointTurn }, {}, []).soft.join("\n");
    expect(soft("The flame reveals a secret passage.")).toContain(
      "opens a way between places",
    );
    expect(soft("The flame shows the villain's face.")).not.toContain(
      "opens a way between places",
    );
  });
});
