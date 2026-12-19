import { describe, expect, it } from "vitest";
import { buildLocalAdventurePlan } from "./adventure-local-builder";
import { resolveAdventureScaleProfile } from "./adventure-scale";
import { buildSkeleton } from "./adventure-shapes";
import { seeded } from "../business-test-helpers";
import {
  type Skeleton,
  SkeletonSchema,
  validateSkeleton,
} from "./adventure-skeleton";
import { repairSkeleton } from "./adventure-skeleton-repair";

const loop = (): Skeleton =>
  buildSkeleton("loop", "short-arc", seeded(1), { locations: 4 });

const codes = (
  s: Skeleton,
  scale: Parameters<typeof validateSkeleton>[1] = "short-arc",
) => validateSkeleton(s, scale).map((p) => p.code);

describe("validateSkeleton", () => {
  it("accepts a built skeleton", () => {
    expect(codes(loop())).toEqual([]);
  });

  it("rejects a climax that cannot be reached", () => {
    const s = loop();
    s.links = s.links.filter((l) => l.from !== "n4" && l.to !== "n4");
    expect(codes(s)).toContain("unreachable-climax");
  });

  it("rejects a climax with fewer than two independent ways in", () => {
    const s = loop();
    // The ring's direct link goes: a path has one way in.
    s.links = s.links.filter((l) => !(l.from === "n1" && l.to === "n4"));
    expect(codes(s)).toContain("few-routes");
  });

  it("rejects a key behind its own lock", () => {
    const s = buildSkeleton("hub-and-spokes", "short-arc", seeded(1), {
      locations: 4,
    });
    const key = s.clues[0]!;
    key.at = "n4";
    for (const l of s.links)
      if (l.from === "n4" || l.to === "n4") l.gatedBy = key.id;
    expect(codes(s)).toContain("key-behind-lock");
  });

  it("rejects a complete graph of four or more places", () => {
    const s = loop();
    s.links.push(
      { from: "n1", to: "n3", cost: 1 },
      { from: "n2", to: "n4", cost: 1 },
    );
    expect(codes(s)).toContain("complete-graph");
  });

  it("allows a triangle of three places", () => {
    const s = buildSkeleton("loop", "one-shot", seeded(1), { locations: 3 });
    expect(codes(s, "one-shot")).toEqual([]);
  });

  it("rejects a link without a cost", () => {
    const s = loop();
    delete s.links[0]!.cost;
    expect(codes(s)).toContain("uncosted-link");
  });

  it("rejects a conclusion with only one clue", () => {
    const s = loop();
    s.clues = s.clues.filter((c) => c.id !== "c2");
    expect(codes(s)).toContain("thin-conclusion");
  });

  it("rejects a conclusion whose clues are all at one place", () => {
    const s = loop();
    s.clues.find((c) => c.id === "c2")!.at = s.clues[0]!.at;
    expect(codes(s)).toContain("thin-conclusion");
  });

  it("rejects a midpoint triggered by arrival", () => {
    const s = loop();
    s.midpoint.trigger = { kind: "arrival", ref: "n2" };
    expect(codes(s)).toContain("arrival-midpoint");
  });

  it("rejects too few clues foreshadowing the midpoint", () => {
    const s = loop();
    for (const c of s.clues) c.foreshadowsMidpoint = false;
    expect(codes(s)).toContain("midpoint-foreshadow");
  });

  it("rejects a place count outside the scale's range", () => {
    expect(codes(loop(), "one-shot")).toContain("node-count");
  });

  it("rejects a climax that is not at the objective", () => {
    const s = loop();
    s.climax.at = "n2";
    expect(codes(s)).toContain("climax-not-objective");
  });

  it("rejects duplicate clue ids and a missing conclusion", () => {
    const dup = loop();
    dup.clues[1]!.id = dup.clues[0]!.id;
    expect(codes(dup)).toEqual(["structure"]);
    const none = loop();
    none.conclusions = [];
    none.clues = [];
    expect(codes(none)).toContain("structure");
  });

  it("rejects links and clues that name unknown places", () => {
    const s = loop();
    s.links.push({ from: "n1", to: "nope", cost: 1 });
    expect(codes(s)).toEqual(["structure"]);
  });

  it("rejects clues placed at a person instead of a place", () => {
    const s = loop();
    s.nodes.push({
      id: "p1",
      kind: "npc",
      role: "waypoint",
      purpose: "an informant",
      act: 1,
    });
    const k = s.conclusions[0]!.id;
    for (const c of s.clues.filter((c) => c.supports === k)) c.at = "p1";
    expect(codes(s)).toContain("structure");
  });

  it("rejects a node in an act the scale does not have", () => {
    const s = loop();
    s.nodes[1]!.act = 4;
    expect(codes(s)).toContain("act-out-of-scale");
    expect(codes(s, "campaign-arc")).not.toContain("act-out-of-scale");
  });

  it("rejects a shape that is not on the menu", () => {
    const s = { ...loop(), shape: "maze" };
    expect(SkeletonSchema.safeParse(s).success).toBe(false);
    expect(SkeletonSchema.safeParse(loop()).success).toBe(true);
  });

  it("rejects links that only run back towards the entry", () => {
    const s = buildSkeleton("race", "short-arc", seeded(1), { locations: 4 });
    s.links = s.links.map((l) => ({ ...l, from: l.to, to: l.from }));
    expect(codes(s)).toContain("unreachable-climax");
  });
});

describe("midpoint foreshadowing", () => {
  it("needs the clues to support different conclusions", () => {
    const s = loop();
    for (const c of s.clues) c.foreshadowsMidpoint = false;
    const k1 = s.clues.filter((c) => c.supports === "k1");
    k1[0]!.foreshadowsMidpoint = true;
    k1[1]!.foreshadowsMidpoint = true;
    expect(codes(s)).toContain("midpoint-foreshadow");
  });

  it("repairs by marking a clue for another conclusion", () => {
    const s = loop();
    for (const c of s.clues) c.foreshadowsMidpoint = false;
    const k1 = s.clues.filter((c) => c.supports === "k1");
    k1[0]!.foreshadowsMidpoint = true;
    k1[1]!.foreshadowsMidpoint = true;
    const result = repairSkeleton(s, "short-arc");
    expect(result.ok).toBe(true);
    const marked = result.skeleton.clues.filter((c) => c.foreshadowsMidpoint);
    expect(new Set(marked.map((c) => c.supports)).size).toBeGreaterThan(1);
  });
});

describe("Campaign Arc clue depth", () => {
  const campaign = () =>
    buildSkeleton("clue-web", "campaign-arc", seeded(1), { locations: 5 });

  it("builds three clues at three places for each conclusion", () => {
    const s = campaign();
    for (const k of s.conclusions) {
      const clues = s.clues.filter((c) => c.supports === k.id);
      expect(new Set(clues.map((c) => c.at)).size).toBe(3);
    }
    expect(codes(s, "campaign-arc")).toEqual([]);
  });

  it("rejects a conclusion with only two clues at campaign scale", () => {
    const s = campaign();
    s.clues = s.clues.filter((c) => c.id !== "c3");
    expect(codes(s, "campaign-arc")).toContain("thin-conclusion");
    expect(codes(s, "short-arc")).not.toContain("thin-conclusion");
  });

  it("repairs a thin conclusion up to three clues", () => {
    const s = campaign();
    s.clues = s.clues.filter((c) => c.id !== "c3");
    const result = repairSkeleton(s, "campaign-arc");
    expect(result.ok).toBe(true);
    expect(
      result.skeleton.clues.filter((c) => c.supports === "k1"),
    ).toHaveLength(3);
  });
});

describe("repairSkeleton", () => {
  function repaired(
    s: Skeleton,
    scale: Parameters<typeof validateSkeleton>[1] = "short-arc",
  ) {
    const before = JSON.stringify(s);
    const result = repairSkeleton(s, scale);
    expect(JSON.stringify(s)).toBe(before);
    return result;
  }

  it("leaves a valid skeleton alone", () => {
    const result = repaired(loop());
    expect(result).toMatchObject({ ok: true, changes: [], problems: [] });
  });

  it("moves a node out of an act the scale does not have", () => {
    const s = loop();
    s.nodes[1]!.act = 4;
    const result = repaired(s);
    expect(result.ok).toBe(true);
    expect(result.skeleton.nodes[1]!.act).toBe(3);
    expect(result.changes).toEqual([
      `Moved ${s.nodes[1]!.id} from act 4 to act 3.`,
    ]);
  });

  it("adds a missing cost from the clock unit", () => {
    const s = buildSkeleton("race", "short-arc", seeded(1), { locations: 4 });
    // A link off the shortest route, so the clock still fits.
    delete s.links[1]!.cost;
    const result = repaired(s);
    expect(result.ok).toBe(true);
    expect(result.skeleton.links[1]!.cost).toBeGreaterThan(0);
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0]).toContain("hours");
  });

  it("adds a second independent way into the climax", () => {
    const s = buildSkeleton("layered-descent", "short-arc", seeded(1), {
      locations: 4,
    });
    s.links = s.links.filter((l) => !(l.from === "n1" && l.to === "n3"));
    expect(codes(s)).toContain("few-routes");
    const result = repaired(s);
    expect(result.ok).toBe(true);
    expect(codes(result.skeleton)).toEqual([]);
    expect(result.skeleton.links).toHaveLength(s.links.length + 1);
    expect(result.changes[0]).toContain("second way into the climax");
  });

  it("removes a link to break up a complete graph", () => {
    const s = buildSkeleton("clue-web", "short-arc", seeded(1), {
      locations: 4,
    });
    // The costliest link goes first, so the web's own links stay.
    s.links.push({ from: "n1", to: "n4", cost: 99 });
    const result = repaired(s);
    expect(result.ok).toBe(true);
    expect(result.skeleton.links).toHaveLength(s.links.length - 1);
    expect(result.changes[0]).toContain("Removed the link");
  });

  it("adds a clue to a conclusion with one", () => {
    const s = loop();
    s.clues = s.clues.filter((c) => c.id !== "c2");
    const result = repaired(s);
    expect(result.ok).toBe(true);
    expect(result.skeleton.clues).toHaveLength(s.clues.length + 1);
    expect(result.changes[0]).toContain("Added clue");
  });

  it("moves a clue when a conclusion's clues share one place", () => {
    const s = loop();
    s.clues.find((c) => c.id === "c2")!.at = s.clues[0]!.at;
    const result = repaired(s);
    expect(result.ok).toBe(true);
    expect(result.skeleton.clues).toHaveLength(s.clues.length);
    expect(result.changes[0]).toContain("Moved clue");
  });

  it("makes an arrival midpoint fire on a discovery", () => {
    const s = loop();
    s.midpoint.trigger = { kind: "arrival", ref: "n2" };
    const result = repaired(s);
    expect(result.ok).toBe(true);
    expect(result.skeleton.midpoint.trigger.kind).toBe("clue");
  });

  it("moves a key out from behind its own lock", () => {
    const s = buildSkeleton("hub-and-spokes", "short-arc", seeded(1), {
      locations: 4,
    });
    const key = s.clues[0]!;
    key.at = "n4";
    for (const l of s.links)
      if (l.from === "n4" || l.to === "n4") l.gatedBy = key.id;
    const result = repaired(s);
    expect(result.ok).toBe(true);
    expect(codes(result.skeleton)).toEqual([]);
    expect(result.changes.join(" ")).toContain("not behind its own lock");
  });

  it("fixes several faults at once and reports each", () => {
    const s = loop();
    delete s.links[1]!.cost;
    s.midpoint.trigger = { kind: "arrival", ref: "n2" };
    s.clues = s.clues.filter((c) => c.id !== "c2");
    const result = repaired(s);
    expect(result.ok).toBe(true);
    expect(result.changes.length).toBeGreaterThanOrEqual(3);
    expect(codes(result.skeleton)).toEqual([]);
  });

  it("refuses an unreachable climax and returns the input untouched", () => {
    const s = loop();
    s.links = s.links.filter((l) => l.from !== "n4" && l.to !== "n4");
    const result = repaired(s);
    expect(result.ok).toBe(false);
    expect(result.problems.map((p) => p.code)).toContain("unreachable-climax");
    expect(result.changes).toEqual([]);
    expect(result.skeleton).toEqual(s);
  });

  it("refuses a place count outside the scale's range", () => {
    const result = repaired(loop(), "one-shot");
    expect(result.ok).toBe(false);
    expect(result.problems.map((p) => p.code)).toContain("node-count");
  });

  it("refuses when no link can give the climax a second way in", () => {
    const s = buildSkeleton("loop", "one-shot", seeded(1), { locations: 3 });
    // Only an entry and an objective: nothing else can offer a second route.
    s.nodes = [s.nodes[0]!, { ...s.nodes[2]!, id: "n2" }];
    s.links = [{ from: "n1", to: "n2", cost: 1 }];
    s.climax.at = "n2";
    for (const c of s.clues) c.at = "n1";
    const result = repaired(s, "one-shot");
    expect(result.ok).toBe(false);
    expect(result.problems.map((p) => p.code)).toContain("few-routes");
  });
});

describe("local builder uses a sampled shape", () => {
  const options = (scale: string) => ({
    genre: "Fantasy",
    archetype: "Mystery",
    scale,
    tone: "Dark",
  });

  it("follows the skeleton's links and stays valid at every scale", () => {
    for (const scale of ["One-Shot", "Short Arc", "Campaign Arc"]) {
      const plan = buildLocalAdventurePlan(options(scale), seeded(11));
      expect(
        validateSkeleton(plan.skeleton, resolveAdventureScaleProfile(scale)),
      ).toEqual([]);
      const names = plan.keyLocations.map((l) => l.name);
      expect(names).toHaveLength(plan.skeleton.nodes.length);
      const linked = plan.keyLocations.flatMap((l, i) =>
        (l.connectsTo ?? []).map((to) => `${i}>${names.indexOf(to)}`),
      );
      const expected = plan.skeleton.links.map((l) => {
        const [a, b] = [l.from, l.to].map((id) =>
          plan.skeleton.nodes.findIndex((n) => n.id === id),
        );
        return `${a}>${b}`;
      });
      expect(linked.sort()).toEqual(expected.sort());
    }
  });

  it("builds the same plan from the same seed and different shapes from different seeds", () => {
    const a = buildLocalAdventurePlan(options("Short Arc"), seeded(5));
    const b = buildLocalAdventurePlan(options("Short Arc"), seeded(5));
    expect(b.skeleton).toEqual(a.skeleton);
    const shapes = new Set(
      Array.from(
        { length: 30 },
        (_, i) =>
          buildLocalAdventurePlan(options("Short Arc"), seeded(i + 1)).skeleton
            .shape,
      ),
    );
    expect(shapes.size).toBeGreaterThanOrEqual(4);
  });
});
