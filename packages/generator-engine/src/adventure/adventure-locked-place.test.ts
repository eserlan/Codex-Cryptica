import { describe, expect, it } from "vitest";
import { buildScenarioGraphFromStages } from "./adventure-scenario-graph";
import { SKELETON_SHAPE_IDS, buildSkeleton } from "./adventure-shapes";
import { type Skeleton, locationNodes } from "./adventure-skeleton";
import {
  entryNode,
  reachableFrom,
  skeletonAdjacency,
  travelLinks,
} from "./adventure-skeleton-graph";
import {
  applyStructureToCast,
  consequencesStructureBlock,
  structureOf,
} from "./adventure-structure-slots";

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const NAMES = new Map([
  ["n1", "Repurchase Kiosk"],
  ["n2", "Wirework Tunnels"],
  ["n3", "Immersion Hall"],
  ["n4", "Playback Pavilion"],
]);

/** The heist of #6438: the front way is locked, and the Hall's road leads in from behind. */
const heist = (hallToTunnels: Skeleton["links"]): Skeleton => ({
  shape: "heist",
  nodes: [
    { id: "n1", kind: "location", role: "entry", purpose: "Entry", act: 1 },
    { id: "n2", kind: "location", role: "approach", purpose: "Vault", act: 2 },
    { id: "n3", kind: "location", role: "approach", purpose: "Hall", act: 2 },
    { id: "n4", kind: "location", role: "objective", purpose: "End", act: 3 },
  ],
  links: [
    { from: "n1", to: "n2", cost: 1, gatedBy: "c1" },
    { from: "n1", to: "n3", cost: 1 },
    { from: "n2", to: "n4", cost: 1 },
    { from: "n3", to: "n4", cost: 1 },
    ...hallToTunnels,
  ],
  clock: { unit: "losses", length: 3, moves: "events", steps: 3 },
  conclusions: [{ id: "k1", statement: "The access phrase is known." }],
  clues: [
    { id: "c1", at: "n3", supports: "k1", foreshadowsMidpoint: false },
    { id: "c2", at: "n2", supports: "k1", foreshadowsMidpoint: true },
  ],
  midpoint: { trigger: { kind: "clue", ref: "c2" } },
  climax: { at: "n4", objectiveNeeds: "the anchor" },
});

// Drawn away from the locked place, but the party can walk it both ways.
const WITH_BACK_ROAD = heist([{ from: "n2", to: "n3", cost: 1 }]);
const WITHOUT_BACK_ROAD = heist([]);

const castOf = (s: Skeleton) =>
  applyStructureToCast(
    {
      keyLocations: [...NAMES].map(([slot, name]) => ({
        slot,
        name,
        description: `${name}.`,
      })),
    },
    s,
  );
const gateOf = (s: Skeleton, slot: string) =>
  (castOf(s).keyLocations as { slot: string; gatedBy: string }[]).find(
    (l) => l.slot === slot,
  )!.gatedBy;

describe("a place is locked only when no open road leads in (#6438)", () => {
  it("does not call a place locked when an open road leads into it", () => {
    expect(gateOf(WITH_BACK_ROAD, "n2")).toBe("");
    expect(consequencesStructureBlock(WITH_BACK_ROAD, NAMES)).toContain(
      'It opens the locked route "Repurchase Kiosk ↔ Wirework Tunnels"',
    );
  });

  it("keeps a place locked when only the finale has an open road into it", () => {
    expect(gateOf(WITHOUT_BACK_ROAD, "n2")).toBe("a clue found elsewhere");
    expect(consequencesStructureBlock(WITHOUT_BACK_ROAD, NAMES)).toContain(
      'It opens "Wirework Tunnels", which is locked until the party learns this.',
    );
  });

  it("still draws the direct road as locked, and its clue opens no wrong place", () => {
    const graph = buildScenarioGraphFromStages(
      { title: "T", primaryObjective: "Steal the anchor." } as never,
      castOf(WITH_BACK_ROAD) as never,
      {
        discoveries: [
          {
            title: "The Phrase",
            text: "The access phrase.",
            foundAt: ["Immersion Hall"],
            opens: "Repurchase Kiosk ↔ Wirework Tunnels",
          },
        ],
      } as never,
      undefined,
      structureOf(WITH_BACK_ROAD, NAMES),
    );
    const id = (title: string) =>
      graph.nodes.find((n) => n.title === title)!.id;
    const road = graph.edges.find(
      (e) =>
        e.from === id("Repurchase Kiosk") && e.to === id("Wirework Tunnels"),
    );
    expect(road?.label).toMatch(/locked/);
    const opened = graph.edges.filter(
      (e) => e.from === id("The Phrase") && e.label === "opens",
    );
    expect(opened.map((e) => e.to)).toEqual([id("Wirework Tunnels")]);
  });

  it("holds for every shape and size", () => {
    for (const shape of SKELETON_SHAPE_IDS) {
      for (const scale of ["one-shot", "short-arc", "campaign-arc"] as const) {
        for (let seed = 1; seed <= 25; seed++) {
          const s = buildSkeleton(shape, scale, seeded(seed * 7919));
          const cast = applyStructureToCast(
            {
              keyLocations: locationNodes(s).map((n) => ({
                slot: n.id,
                name: `Place ${n.id}`,
              })),
            },
            s,
          );
          const open = reachableFrom(
            skeletonAdjacency(
              { ...s, links: travelLinks(s) },
              (l) => !l.gatedBy,
            ),
            entryNode(s)!.id,
            s.climax.at,
          );
          const wrong = (
            cast.keyLocations as { slot: string; gatedBy: string }[]
          ).filter((l) => l.gatedBy && open.has(l.slot));
          expect(wrong, `${shape} ${scale} ${seed}`).toEqual([]);
        }
      }
    }
  });
});
