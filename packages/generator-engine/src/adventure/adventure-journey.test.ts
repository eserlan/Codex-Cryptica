import { describe, expect, it } from "vitest";
import {
  journeys,
  midpointAct,
  midpointPlaces,
  planActPlaces,
  turnRouteProblems,
} from "./adventure-journey";
import { findRouteClaimMismatches } from "./adventure-route-claims";
import { buildRandomSkeleton } from "./adventure-shapes";
import { actPlaceNames, actPlaceProblems } from "./adventure-act-places";
import { type Skeleton, entryNode } from "./adventure-skeleton";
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
    clock: { unit: "stages", length: 3, moves: "time" },
    conclusions: [],
    clues: [],
    midpoint: { trigger: { kind: "action", ref: "x" } },
    climax: { at: "tower", objectiveNeeds: "shelter" },
    ...extra,
  }) as unknown as Skeleton;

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
    const clock = { unit: "stages", length: 3, moves: "time" as const };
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
      }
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
      clock: { unit: "stages", length, moves: "time" } as Skeleton["clock"],
      climax: { at: "grove", objectiveNeeds: "source" },
    });
  it("leaves out a journey that spends the whole clock", () => {
    const s = mothglass();
    expect(journeys(s)).toContainEqual(["mill", "camp", "crossing", "grove"]);
    expect(journeys(s)).not.toContainEqual([
      "mill",
      "camp",
      "wayhouse",
      "grove",
    ]);
    expect(planActPlaces(s, 4)).toEqual(["mill", "camp", "crossing", "grove"]);
  });

  it("uses the whole clock when no journey leaves room", () => {
    const s = { ...mothglass(3), findAt: "wayhouse" } as Skeleton;
    expect(journeys(s)).toEqual([["mill", "wayhouse", "grove"]]);
  });
});

describe("the place of each act (#6343)", () => {
  it("shares a place when the journey has fewer stops than acts", () => {
    expect(planActPlaces(gooseberry(), 4)).toEqual([
      "market",
      "green",
      "green",
      "tower",
    ]);
  });

  it("keeps the place where the objective is found", () => {
    expect(planActPlaces(gooseberry({ findAt: "dye" }), 3)).toEqual([
      "market",
      "dye",
      "tower",
    ]);
  });

  it("keeps a key when it leaves other stops out", () => {
    const s = gooseberry({
      links: [
        { from: "market", to: "dye", cost: 0.5, twoWay: true },
        { from: "market", to: "green", cost: 0.5, twoWay: true },
        { from: "market", to: "tower", cost: 1, gatedBy: "c1" },
      ],
      clues: [
        { id: "c1", at: "green", supports: "k", foreshadowsMidpoint: false },
      ],
      clock: { unit: "stages", length: 9, moves: "time" },
    });
    expect(planActPlaces(s, 3)).toEqual(["market", "green", "tower"]);
  });

  it("is left open when the map has no journey", () => {
    expect(planActPlaces(gooseberry({ links: [] }), 4)).toBeUndefined();
  });

  it("fits every map the generator builds, with no act but the last at the climax", () => {
    for (const [scale, acts] of [
      ["one-shot", 3],
      ["short-arc", 3],
      ["campaign-arc", 4],
    ] as const) {
      for (let seed = 1; seed <= 60; seed++) {
        const s = buildRandomSkeleton(scale, seeded(seed * 7919));
        const places = planActPlaces(s, acts)!;
        expect(places).toHaveLength(acts);
        expect(places[0]).toBe(entryNode(s)!.id);
        expect(places.indexOf(s.climax.at)).toBe(acts - 1);
      }
    }
  });
});

describe("the place of the midpoint turn (#6351)", () => {
  const clue = (at: string, supports = "k") => ({
    id: `c-${at}`,
    at,
    supports,
    foreshadowsMidpoint: true,
  });

  it("can be any place on the way, never the opening or the climax", () => {
    expect(midpointPlaces(gooseberry(), 3).sort()).toEqual(["dye", "green"]);
  });

  it("comes after the clues that lead to it", () => {
    expect(midpointPlaces(gooseberry({ clues: [clue("dye")] }), 3)).toEqual([
      "dye",
    ]);
  });

  it("falls back to every place on the way when no place follows the clues", () => {
    const s = gooseberry({ clues: [clue("tower")] });
    expect(midpointPlaces(s, 3).sort()).toEqual(["dye", "green"]);
  });

  it("takes the acts through the chosen place", () => {
    const s = gooseberry({ midpointAt: "dye" });
    expect(planActPlaces(s, 3)).toEqual(["market", "dye", "tower"]);
    expect(midpointAct(s, 3)).toEqual({ act: 2, at: "dye" });
  });

  it("claims no act when the place is not on any journey", () => {
    const s = gooseberry({ midpointAt: "nowhere" });
    expect(planActPlaces(s, 3)).toEqual(["market", "green", "tower"]);
    expect(midpointAct(s, 3)).toBeUndefined();
    expect(midpointAct(gooseberry(), 3)).toBeUndefined();
    expect(midpointPlaces(gooseberry({ links: [] }), 3)).toEqual([]);
  });

  it("exists on every map the generator builds, and is a middle act there", () => {
    for (const [scale, acts] of [
      ["one-shot", 3],
      ["short-arc", 3],
      ["campaign-arc", 4],
    ] as const) {
      for (let seed = 1; seed <= 40; seed++) {
        const s = buildRandomSkeleton(scale, seeded(seed * 7919));
        const hosts = midpointPlaces(s, acts);
        expect(hosts.length).toBeGreaterThan(0);
        for (const midpointAt of hosts) {
          const turn = midpointAct({ ...s, midpointAt }, acts)!;
          expect(turn.at).toBe(midpointAt);
          expect(turn.act).toBeGreaterThan(1);
          expect(turn.act).toBeLessThan(acts);
        }
      }
    }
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
    const places = actPlaceNames(gooseberry(), NAMES, 4);
    expect(actPlaceProblems(consequences, places, NAMES)).toEqual([
      expect.stringContaining(
        'set at "Merrigold Dye-Works", but that act happens at "Gooseberry Green"',
      ),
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
