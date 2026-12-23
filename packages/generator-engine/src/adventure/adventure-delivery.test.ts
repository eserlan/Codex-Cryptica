import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import { deliveryOf } from "./adventure-delivery";
import { findBeatNode } from "./adventure-find-target";
import { buildAdventurePlan, validateAdventurePlan } from "./adventure-plan";
import {
  assetNames,
  castPeopleBlock,
  placeStoryPeople,
} from "./adventure-plan-cast";
import { ADVENTURE_SCALE_PROFILES } from "./adventure-scale";
import { entryNode, quickestPath } from "./adventure-skeleton-graph";
import { storyFactsBlock } from "./adventure-story-facts";
import { fitPlanToClock } from "./adventure-structure-fill";

/** "The Hearths That Took Their Brooms": the theft was the climax. */
const HEARTHS = {
  primaryObjective:
    "Steal the brass hearth-key from Yarrow Fenwick and bring it to the Drowned Eaves.",
  villain: "Yarrow Fenwick",
  keyPeople: [{ name: "Bera Wicket", part: "protect", meet: "start" }],
  delivery: { what: "Brass Hearth-Key", to: "Drowned Eaves" },
  assets: [
    { name: "Hearth-Salt Jar", place: "Curdlemarket", heldBy: "" },
    {
      name: "Brass Hearth-Key",
      place: "Ember Tower",
      heldBy: "Yarrow Fenwick",
    },
  ],
};
const ASSETS = HEARTHS.assets.map(({ place, heldBy }) => ({ place, heldBy }));

describe("deliveryOf", () => {
  it("reads what is taken, from where, and where it goes", () => {
    expect(deliveryOf(HEARTHS)).toEqual({
      what: "Brass Hearth-Key",
      to: "Drowned Eaves",
      from: "Ember Tower",
    });
  });

  it("reads a person to free, whom no asset lists", () => {
    expect(
      deliveryOf({
        primaryObjective: "Rescue Nemi and bring her to the Tidemark Forum.",
        delivery: { what: "Nemi", to: "Tidemark Forum" },
        assets: [],
      }),
    ).toEqual({ what: "Nemi", to: "Tidemark Forum" });
  });

  it.each([
    ["nothing is said", { delivery: undefined }],
    ["it is empty", { delivery: { what: "", to: "" } }],
    ["it is a placeholder", { delivery: { what: "none", to: "none" } }],
    ["it has no destination", { delivery: { what: "Brass Hearth-Key" } }],
    [
      "the destination is a person",
      { delivery: { what: "Brass Hearth-Key", to: "Yarrow Fenwick" } },
    ],
    [
      "it is already there",
      { delivery: { what: "Brass Hearth-Key", to: "Ember Tower" } },
    ],
    [
      "the party only carries it",
      { primaryObjective: "Deliver the hearth-key to the Drowned Eaves." },
    ],
    [
      "the party carries it and must secure something else",
      {
        primaryObjective:
          "Deliver the hearth-key to the Drowned Eaves and secure the spirits' consent.",
      },
    ],
    [
      "someone else would take it",
      {
        primaryObjective:
          "Stop the raiders before they take the hearth-key to the Drowned Eaves.",
      },
    ],
    [
      "the party holds it",
      {
        assets: [
          { name: "Brass Hearth-Key", place: "Inn", heldBy: "the party" },
        ],
      },
    ],
    [
      "it is in pieces",
      {
        assets: [
          { name: "Brass Hearth-Key piece", place: "Inn" },
          { name: "Brass Hearth-Key piece", place: "Mill" },
        ],
      },
    ],
    [
      "it must first be put together",
      { delivery: { what: "The mended charter", to: "Drowned Eaves" } },
    ],
  ])("gives nothing when %s", (_why, change) => {
    expect(deliveryOf({ ...HEARTHS, ...change })).toBeUndefined();
  });
});

describe("a plan with a delivery (#6284)", () => {
  const SCALES = ["one-shot", "short-arc", "campaign-arc"] as const;
  const plansFor = (situation: Record<string, unknown>) =>
    SCALES.flatMap((scale) =>
      Array.from({ length: 30 }, (_, i) => ({
        scale,
        plan: placeStoryPeople(
          buildAdventurePlan(scale, seeded(i + 1), { minPlaces: 3 }),
          situation,
          ADVENTURE_SCALE_PROFILES[scale].npcs.max,
        ),
      })),
    );

  it("takes the thing before the climax and delivers it there", () => {
    for (const { scale, plan } of plansFor(HEARTHS)) {
      const find = findBeatNode(plan.skeleton)!;
      const { places } = assetNames(plan, ASSETS);
      expect(find.id).not.toBe(entryNode(plan.skeleton)!.id);
      expect(places.get(find.id)).toBe("Ember Tower");
      expect(places.get(plan.skeleton.climax.at)).toBe("Drowned Eaves");
      expect([...places.values()]).toContain("Curdlemarket");
      expect(validateAdventurePlan(plan, scale)).toEqual([]);
    }
  });

  it("leaves time on the clock to take it and deliver it", () => {
    for (const { scale, plan } of plansFor(HEARTHS)) {
      const s = fitPlanToClock(
        plan.skeleton,
        { length: 6, unit: "measures" },
        ADVENTURE_SCALE_PROFILES[scale],
      )!;
      const there = quickestPath(s, entryNode(s)!.id, s.findAt!)!.cost;
      const onward = quickestPath(s, s.findAt!, s.climax.at)!.cost;
      expect(there + onward).toBeLessThanOrEqual(6);
    }
  });

  it("keeps someone who belongs at the start there, and the villain at the climax", () => {
    for (const { plan } of plansFor(HEARTHS)) {
      const home = (name: string) =>
        plan.npcs.find((p) => p.name === name)!.home;
      expect(home("Bera Wicket")).toBe(entryNode(plan.skeleton)!.id);
      expect(home("Yarrow Fenwick")).toBe(plan.skeleton.climax.at);
    }
  });

  it("meets a person who must be delivered where they are taken from", () => {
    const situation = {
      ...HEARTHS,
      primaryObjective: "Steal the oracle away and bring her to the Eaves.",
      keyPeople: [{ name: "Nemi Sol", part: "protect", meet: "start" }],
      delivery: { what: "Nemi Sol", to: "Drowned Eaves" },
      assets: [],
    };
    for (const { plan } of plansFor(situation)) {
      expect(plan.npcs.find((p) => p.name === "Nemi Sol")!.home).toBe(
        findBeatNode(plan.skeleton)!.id,
      );
    }
  });

  it("tells the later stages where it is taken and that the climax is the delivery", () => {
    const { plan } = plansFor(HEARTHS)[0]!;
    const { places, people } = assetNames(plan, ASSETS);
    expect(castPeopleBlock(plan)).toContain(
      `The party takes "Brass Hearth-Key" at place slot ${plan.skeleton.findAt}`,
    );
    expect(storyFactsBlock(plan, places, people)).toContain(
      'The party takes "Brass Hearth-Key" at "Ember Tower" and brings it to "Drowned Eaves".',
    );
  });

  it("changes nothing for a plot with no delivery", () => {
    const { delivery: _delivery, ...theft } = HEARTHS;
    for (const { plan } of plansFor(theft)) {
      expect(plan.delivery).toBeUndefined();
      expect(plan.skeleton.findAt).toBeUndefined();
      expect(castPeopleBlock(plan)).not.toContain("The party takes");
      expect(storyFactsBlock(plan, new Map(), new Map())).not.toContain(
        "The party takes",
      );
    }
  });
});
