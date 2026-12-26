import { describe, expect, it } from "vitest";
import {
  buildAdventurePrompt,
  buildAdventureRetryMessage,
  parseAdventureResponseDetailed,
} from "../public-adventure";
import { generateAdventureGraphTopology } from "./adventure-graph-generator";
import { onePassStructureBlock } from "./adventure-one-pass-structure";
import { parseAdventureScenarioDocument } from "./adventure-scenario-schema";
import { locationNodes, type Skeleton } from "./adventure-skeleton";

function seededRng(seed = 1): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

const NAMES = [
  "Lantern Gate",
  "Pitch Market",
  "Tide Vault",
  "Bell Yard",
  "Salt Dock",
  "Old Quarry",
  "Rook Stair",
  "Hollow Chapel",
];

const OPTIONS = { genre: "Fantasy", scale: "one-shot" } as const;

function build(seed: number) {
  return buildAdventurePrompt(OPTIONS, seededRng(seed));
}

/** Every way the party can walk: each road there and back (#6331). */
function travelled(s: Skeleton): Skeleton["links"] {
  return s.links.flatMap((l) => [l, l]);
}

/** A reply that follows the skeleton's slots, with the rest as a plain one-pass reply. */
function followingReply(
  s: Skeleton,
  patch: (r: Record<string, unknown>) => void = () => {},
): string {
  const places = locationNodes(s);
  const nameOf = (id: string) => NAMES[places.findIndex((n) => n.id === id)]!;
  const reply: Record<string, unknown> = {
    title: "The Ledger That Burns",
    summary: "A stolen record implicates half the council.",
    throughline:
      "A courier carrying proof of embezzlement was killed, so the party must reach the magistrate before the factions destroy it.",
    initialSituation:
      "A courier was found dead in the river with a ledger strapped to his chest. Two factions already know it exists.",
    primaryObjective:
      "Get the ledger to the magistrate before the morning session, past agents already in the building.",
    structure: {
      discoveries: s.conclusions.map((k) => ({
        conclusion: k.id,
        foundAt: [
          ...new Set(
            s.clues.filter((c) => c.supports === k.id).map((c) => nameOf(c.at)),
          ),
        ],
        opens:
          s.links
            .filter((l) =>
              s.clues.some((c) => c.supports === k.id && c.id === l.gatedBy),
            )
            .map((l) => nameOf(l.to))[0] ?? "",
      })),
    },
    keyLocations: places.map((n, i) => ({
      slot: n.id,
      name: NAMES[i],
      description: `${NAMES[i]} is watched by two factions.`,
      dilemma:
        i === 0 ? "Burn the room or keep the watchers off your trail." : "",
    })),
    npcs: [
      {
        name: "Odo Fennick",
        operatesAt: NAMES[0],
        role: "Council faction leader",
        goal: "Destroy the ledger before the morning session",
        secret: "He means to betray the second faction.",
        dilemma: "",
      },
    ],
    threats: ["Venn's hired couriers, four of them, hunting the package."],
    discoveries: ["The ledger has a section in a different hand."],
    complications: ["The magistrate's office locks at the evening bell."],
    rewards: ["A letter of gratitude that carries weight."],
    outcomes: ["The ledger reaches the magistrate and three members fall."],
    hooks: ["A mutual contact says a courier is dead."],
    escalationBeats: [
      {
        phase: "Act I",
        trigger: "Watchers spot the party",
        consequence: "Couriers hunt the package.",
      },
      {
        phase: "Act II",
        trigger: "A faction corners the clerk",
        consequence: "Her copies become a bargaining chip.",
      },
      {
        phase: "Act III",
        trigger: "The evening bell rings",
        consequence: "The office locks for the night.",
      },
    ],
    climaxSetPieces: [
      {
        title: "Standoff at the objective",
        location: nameOf(s.climax.at),
        situation: "Both factions converge.",
      },
    ],
  };
  patch(reply);
  return JSON.stringify(reply);
}

describe("one-pass prompt builds from a skeleton (#6099)", () => {
  it("gives the same skeleton and prompt for the same seed", () => {
    const a = build(11);
    const b = build(11);
    expect(a.skeleton).toEqual(b.skeleton);
    expect(a.userMessage).toBe(b.userMessage);
  });

  it("puts places, routes with costs, clues, midpoint and climax in the prompt", () => {
    const { skeleton: s, userMessage } = build(11);
    expect(userMessage).toContain("LOCKED STRUCTURE");
    expect(userMessage).toContain(`"${s.shape}"`);
    for (const l of s.links) {
      expect(userMessage).toContain(`- ${l.from} to ${l.to}: ${l.cost}`);
    }
    for (const c of s.clues)
      expect(userMessage).toContain(`${c.id} at ${c.at}`);
    expect(userMessage).toContain(`The climax happens at ${s.climax.at}`);
    expect(userMessage).toContain("The midpoint is set off by");
    expect(userMessage).toContain('"slot"');
  });

  it("keeps discovery place links in structure.discoveries without duplicating them in prose (#6426)", () => {
    const { skeleton: s } = build(11);
    const block = onePassStructureBlock(s);
    expect(block).toContain('"structure.discoveries"');
    expect(block).toContain("Say the same thing in every place it is found");
    expect(block).toContain("Discovery table");
    expect(block).not.toContain(
      'in the "discoveries" text name the places the clue is found at and the place it opens',
    );
  });
});

describe("one-pass reply against the skeleton (#6099)", () => {
  it("keeps the skeleton's links and costs when the reply follows it", () => {
    const { skeleton: s, resolved } = build(11);
    const result = parseAdventureResponseDetailed(
      followingReply(s),
      OPTIONS,
      seededRng(5),
      resolved,
      s,
    );
    expect(result.rejected).toBe(false);
    expect(
      result.problems.filter((p) => /slot|climax|discovery/.test(p)),
    ).toEqual([]);
    const graph = result.output.adventureGraph!;
    const travel = graph.edges.filter((e) => e.cost !== undefined);
    const walked = travelled(s);
    expect(travel).toHaveLength(walked.length);
    expect(travel.map((e) => e.cost).sort()).toEqual(
      walked.map((l) => l.cost).sort(),
    );
    expect(graph.shape?.id).toBe(s.shape);
  });

  it("asks for a retry, and still produces an adventure, when the structure is missing", () => {
    const { skeleton: s, resolved, userMessage } = build(11);
    const bare = followingReply(s, (r) => {
      delete r.structure;
      for (const l of r.keyLocations as Record<string, unknown>[])
        delete l.slot;
    });
    const result = parseAdventureResponseDetailed(
      bare,
      OPTIONS,
      seededRng(5),
      resolved,
      s,
    );
    // The existing repair path: the retry names the slots, and a result still comes back.
    expect(result.output.title).toBeTruthy();
    expect(result.output.content).toBeTruthy();
    expect(
      result.problems.some((p) => p.includes("has no keyLocations entry")),
    ).toBe(true);
    expect(buildAdventureRetryMessage(userMessage, result.problems)).toContain(
      "slot",
    );
    expect(result.output.adventureGraph?.shape).toBeUndefined();
  });

  it("reports a climax that moved and a clue at the wrong place", () => {
    const { skeleton: s, resolved } = build(11);
    const broken = followingReply(s, (r) => {
      (r.climaxSetPieces as Record<string, unknown>[])[0]!.location = NAMES[0];
      (
        r.structure as { discoveries: Record<string, unknown>[] }
      ).discoveries[0]!.foundAt = ["Nowhere At All"];
    });
    const result = parseAdventureResponseDetailed(
      broken,
      OPTIONS,
      seededRng(5),
      resolved,
      s,
    );
    expect(result.problems.join("\n")).toContain("the climax cannot move");
    expect(result.problems.join("\n")).toContain("must be found at exactly");
  });

  it("is unchanged for callers that pass no skeleton", () => {
    const { skeleton: s, resolved } = build(11);
    const result = parseAdventureResponseDetailed(
      followingReply(s),
      OPTIONS,
      seededRng(5),
      resolved,
    );
    expect(result.problems.some((p) => p.includes("slot"))).toBe(false);
  });
});

describe("one-pass output to canvas document (#6099)", () => {
  it("keeps the skeleton's links, costs and shape on the canvas document", () => {
    const { skeleton: s, resolved } = build(11);
    const { output } = parseAdventureResponseDetailed(
      followingReply(s),
      OPTIONS,
      seededRng(5),
      resolved,
      s,
    );
    const doc = generateAdventureGraphTopology(output, { now: () => 1 });
    expect(doc.metadata?.shape?.id).toBe(s.shape);
    expect(doc.metadata?.shape?.label).toBeTruthy();
    const travel = doc.edges.filter((e) => /^\d+ \w+/.test(e.label ?? ""));
    const walked = travelled(s);
    expect(travel).toHaveLength(walked.length);
    const unit = s.clock.unit.replace(/s$/, "");
    for (const e of travel) expect(e.label).toContain(unit);
    const locked = walked.filter((l) => l.gatedBy).length;
    expect(travel.filter((e) => e.label?.endsWith("· locked"))).toHaveLength(
      locked,
    );
  });

  it("keeps the shape when a saved scenario document is read back", () => {
    const { skeleton: s, resolved } = build(11);
    const { output } = parseAdventureResponseDetailed(
      followingReply(s),
      OPTIONS,
      seededRng(5),
      resolved,
      s,
    );
    const saved = JSON.parse(JSON.stringify(output.adventureScenario));
    expect(parseAdventureScenarioDocument(saved)?.graph.shape?.id).toBe(
      s.shape,
    );
  });

  it("builds a document with no shape and no travel labels for an older adventure", () => {
    const { skeleton: s, resolved } = build(11);
    const { output } = parseAdventureResponseDetailed(
      followingReply(s, (r) => {
        delete r.structure;
        for (const l of r.keyLocations as Record<string, unknown>[])
          delete l.slot;
      }),
      OPTIONS,
      seededRng(5),
      resolved,
    );
    const doc = generateAdventureGraphTopology(output, { now: () => 1 });
    expect(doc.metadata?.shape).toBeUndefined();
    expect(doc.edges.some((e) => /^\d+ \w+/.test(e.label ?? ""))).toBe(false);
  });
});

describe("one-pass climax approaches (#6212)", () => {
  const threeApproach: Skeleton = {
    shape: "hub-and-spokes",
    nodes: [
      { id: "n1", kind: "location", role: "entry", purpose: "Start", act: 1 },
      {
        id: "n2",
        kind: "location",
        role: "waypoint",
        purpose: "Causeway",
        act: 2,
      },
      {
        id: "n4",
        kind: "location",
        role: "approach",
        purpose: "Stair",
        act: 2,
      },
      { id: "n3", kind: "location", role: "objective", purpose: "End", act: 3 },
    ],
    links: [
      { from: "n1", to: "n2", cost: 1, twoWay: true },
      { from: "n2", to: "n3", cost: 1, gatedBy: "c2" },
      { from: "n1", to: "n3", cost: 3 },
      { from: "n1", to: "n4", cost: 2 },
      { from: "n3", to: "n4", cost: 2, twoWay: true },
    ],
    clock: { unit: "hours", length: 6 },
    conclusions: [{ id: "k1", statement: "Who cut the ledger" }],
    clues: [
      { id: "c1", at: "n1", supports: "k1", foreshadowsMidpoint: false },
      { id: "c2", at: "n2", supports: "k1", foreshadowsMidpoint: true },
    ],
    midpoint: { trigger: { kind: "conclusion", ref: "k1" } },
    climax: { at: "n3", objectiveNeeds: "the sealed ledger" },
  };

  it("lists all three approaches and the fastest route in onePassStructureBlock", () => {
    const block = onePassStructureBlock(threeApproach);
    expect(block).toContain(
      "Places linking into n3: n2 (fastest route), n1, n4. Do not describe arrival as coming from only some of these; you may leave arrival out because the Routes table covers it.",
    );
  });

  it("flags partial approach mentions via parseAdventureResponseDetailed while accepting all or none", () => {
    const { resolved } = build(11);
    const partial = parseAdventureResponseDetailed(
      followingReply(threeApproach, (r) => {
        (r.climaxSetPieces as Record<string, unknown>[])[0]!.situation =
          "Both factions charge in from Pitch Market.";
      }),
      OPTIONS,
      seededRng(5),
      resolved,
      threeApproach,
    );
    expect(partial.rejected).toBe(false);
    expect(
      partial.problems.some((p) =>
        p.includes(
          "climaxSetPieces[0] names some approaches (Pitch Market) but omits Lantern Gate, Tide Vault",
        ),
      ),
    ).toBe(true);

    const allMentioned = parseAdventureResponseDetailed(
      followingReply(threeApproach, (r) => {
        (r.climaxSetPieces as Record<string, unknown>[])[0]!.situation =
          "Factions converge from Pitch Market, Lantern Gate, and Tide Vault.";
      }),
      OPTIONS,
      seededRng(5),
      resolved,
      threeApproach,
    );
    expect(
      allMentioned.problems.some((p) => p.includes("names some approaches")),
    ).toBe(false);

    const noneMentioned = parseAdventureResponseDetailed(
      followingReply(threeApproach),
      OPTIONS,
      seededRng(5),
      resolved,
      threeApproach,
    );
    expect(
      noneMentioned.problems.some((p) => p.includes("names some approaches")),
    ).toBe(false);
  });
});
