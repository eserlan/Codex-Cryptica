import { describe, expect, it } from "vitest";
import { settleOpposition } from "./adventure-opposition";

const cast = (...opposes: string[]) =>
  opposes.map((o, i) => ({
    slot: `p${i + 1}`,
    name: ["Kharveth", "Cava", "Ceryn", "Nima"][i]!,
    opposes: o,
  }));
/** Everyone's faction stands against Kharveth, whose own stands against Cava. */
const leads = new Map([
  ["p1", "Cava"],
  ["p2", "Kharveth"],
  ["p3", "Kharveth"],
  ["p4", "Kharveth"],
]);
const settled = (npcs: ReturnType<typeof cast>, min = 3, written = npcs) =>
  settleOpposition(npcs, written, leads, min).map((e) => e.opposes);

describe("settleOpposition (#6319)", () => {
  it("keeps the conflicts the story names, and blanks", () => {
    expect(settled(cast("", "Ceryn", "Nima", ""))).toEqual([
      "",
      "Ceryn",
      "Nima",
      "",
    ]);
  });

  it("follows a person code has renamed, and accepts a slot id", () => {
    const written = cast("", "Old Ceryn", "p4", "");
    written[2]!.name = "Old Ceryn";
    expect(settled(cast("", "Old Ceryn", "p4", ""), 3, written)).toEqual([
      "",
      "Ceryn",
      "Nima",
      "",
    ]);
  });

  it("drops an unknown person and a conflict with oneself", () => {
    expect(settled(cast("Cava", "the garrison", "Ceryn", ""), 2)).toEqual([
      "Cava",
      "",
      "",
      "",
    ]);
  });

  it("falls back to the factions only as far as the scale needs", () => {
    expect(settled(cast("", "", "", ""), 3)).toEqual([
      "Cava",
      "",
      "Kharveth",
      "",
    ]);
    expect(settled(cast("", "", "", ""), 2)).toEqual(["Cava", "", "", ""]);
    // Two separate pairs are not a web of three.
    expect(settled(cast("Cava", "", "Nima", ""), 3)).toEqual([
      "Cava",
      "",
      "Nima",
      "Kharveth",
    ]);
  });

  it("leaves an entry outside the plan alone", () => {
    const stray = [{ slot: "p99", name: "Stray", opposes: "X" }];
    expect(settleOpposition(stray, stray, leads, 3)).toEqual(stray);
  });
});
