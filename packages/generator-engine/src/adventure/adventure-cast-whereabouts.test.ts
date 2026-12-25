import { describe, expect, it } from "vitest";
import { consistencyTask } from "../adventure-consistency";
import { misplacedPeopleProblems } from "./adventure-cast-whereabouts";
import type { Skeleton } from "./adventure-skeleton";
import {
  castStructureBlock,
  checkCastSlots,
} from "./adventure-structure-slots";

const GUILDHALL = "Guildhall of Nine Eaves";
const CAMP = "Redfern Burners’ Camp";

/** The camp of "The Goose at the Winter Bell" (#6329). */
const castWith = (description: string, extra: object = {}) => ({
  keyLocations: [
    { name: GUILDHALL, description: "Frost flowers across the windows." },
    { name: CAMP, description, ...extra },
  ],
  npcs: [
    { name: "Hesta", operatesAt: GUILDHALL },
    { name: "Rellan", operatesAt: CAMP },
    { name: "Marshal Ada Reyes", operatesAt: GUILDHALL },
  ],
});

describe("people shown away from their base (#6329)", () => {
  it("reports a person a description shows at another place", () => {
    expect(
      misplacedPeopleProblems(
        castWith(
          "Rellan grips a cudgel as Hesta tries to keep his supporters from marching.",
        ),
      ),
    ).toEqual([
      `keyLocations[1] shows "Hesta", who is based at "${GUILDHALL}"; leave them out of its "description"`,
    ]);
    expect(
      misplacedPeopleProblems(castWith("Reyes warms her hands here.")),
    ).toHaveLength(1);
  });

  it.each([
    ["people at their own base", "Rellan grips a cudgel."],
    ["their belongings", "Hesta’s banner hangs over Reyes' old tent."],
    ["a longer word", "Hestan furs hang from the branches."],
  ])("accepts %s", (_label, description) => {
    expect(misplacedPeopleProblems(castWith(description))).toEqual([]);
  });

  it("accepts a mention in leverage, a place's own name and an unplaced person", () => {
    expect(
      misplacedPeopleProblems(
        castWith("Charcoal pits glow.", { leverage: "Hesta knows a way." }),
      ),
    ).toEqual([]);
    expect(
      misplacedPeopleProblems({
        keyLocations: [
          { name: "Reyes Station", description: "Reyes Station is dark." },
        ],
        npcs: [{ name: "Ada Reyes", operatesAt: GUILDHALL }],
      }),
    ).toEqual([]);
    expect(
      misplacedPeopleProblems({
        keyLocations: [{ name: CAMP, description: "Hesta waits." }],
        npcs: [{ name: "Hesta", operatesAt: "" }],
      }),
    ).toEqual([]);
  });

  it("knows people by a first name, but not by a title or a shared name", () => {
    expect(
      misplacedPeopleProblems(castWith("Ada warms her hands.")),
    ).toHaveLength(0); // Three letters could be any word.
    const cast = (description: string) => ({
      keyLocations: [{ name: CAMP, description }],
      npcs: [
        { name: "Ines Varro", operatesAt: GUILDHALL },
        { name: "Mira Varro", operatesAt: CAMP },
        { name: "Marshal Sarn", operatesAt: GUILDHALL },
        { name: "Iron Riders", operatesAt: GUILDHALL, role: "rough riders" },
      ],
    });
    expect(misplacedPeopleProblems(cast("Ines has come ahead."))).toHaveLength(
      1,
    );
    expect(
      misplacedPeopleProblems(
        cast("Marshal banners fly. Varro is painted on a cart. Riders pass."),
      ),
    ).toEqual([]);
  });

  it("lets the entry show whoever the cold open does", () => {
    const cast = castWith("Hesta hurls a brazier.", { isEntry: true });
    expect(
      misplacedPeopleProblems(cast, "Hesta kicks the brazier over."),
    ).toEqual([]);
    expect(misplacedPeopleProblems(cast, "The room freezes.")).toHaveLength(1);
    const later = castWith("Hesta hurls a brazier.");
    expect(
      misplacedPeopleProblems(later, "Hesta kicks the brazier over."),
    ).toHaveLength(1);
  });

  it("asks the final check about people and signals too", () => {
    const task = consistencyTask({ situation: {}, cast: {}, consequences: {} });
    expect(task).toContain('while their "operatesAt" is another');
    expect(task).toContain("with no way for them to know when");
  });
});

describe("one site split into two distant places (#6329)", () => {
  const node = (id: string, role: string) => ({
    id,
    kind: "location",
    role,
    purpose: id,
    act: 1,
  });
  const skeleton = (cost: number, clock: object = {}) =>
    ({
      shape: "layered-descent",
      nodes: [node("n1", "entry"), node("n2", "objective")],
      links: [{ from: "n1", to: "n2", cost, twoWay: true }],
      clock: { unit: "days", length: 9, moves: "time", ...clock },
      conclusions: [],
      clues: [],
      midpoint: { trigger: { kind: "action", ref: "x" } },
      climax: { at: "n2", objectiveNeeds: "a phrase" },
    }) as unknown as Skeleton;
  const vault = (description: string) => ({
    keyLocations: [
      { slot: "n1", name: "Forest Shrine", description: "Split stone doors." },
      { slot: "n2", name: "Rootheart Vault", description },
    ],
  });
  const BENEATH = "Beneath the Forest Shrine, roots cage a heart of blue ice.";
  const nested = (s: Skeleton, description = BENEATH) =>
    checkCastSlots(vault(description), s).filter((p) =>
      p.includes("under or inside"),
    );

  it("reports a place under one that is days away", () => {
    expect(nested(skeleton(7))).toEqual([
      'keyLocations[1] is described as under or inside "Forest Shrine", but the map has them 7 days apart; make it a separate site away from "Forest Shrine"',
    ]);
  });

  it("accepts short trips, untimed maps and separate sites", () => {
    expect(nested(skeleton(0.5))).toEqual([]);
    expect(nested(skeleton(7, { unit: "hours" }))).toEqual([]);
    expect(nested(skeleton(7, { moves: "events" }))).toEqual([]);
    expect(
      nested(skeleton(7), "Roots cage a heart of ice under a far glacier."),
    ).toEqual([]);
  });

  it("tells the cast each link's time, unless events move the clock", () => {
    expect(castStructureBlock(skeleton(7))).toContain("- n1 ↔ n2, 7 days");
    // Without a deadline the plan's times are placeholders (#6345).
    for (const moves of ["events", undefined]) {
      const block = castStructureBlock(skeleton(7, { moves }));
      expect(block).not.toContain("7 days");
      expect(block).not.toContain("the clock is");
    }
  });
});
