import { describe, expect, it } from "vitest";
import { assembleAdventure } from "../adventure-staged";
import { discoveryBodyWithPlaces } from "./adventure-discovery-line";
import { coerceScenarioConsequence } from "./adventure-scenario-markdown";
import type { AdventureScenarioNode } from "./adventure-scenario-graph";

const node = (title: string, kind: "location" | "npc") =>
  ({ id: title, title, kind }) as unknown as AdventureScenarioNode;

describe("discoveryBodyWithPlaces", () => {
  it("adds the places and what the clue opens", () => {
    expect(
      discoveryBodyWithPlaces(
        "A forged seal.",
        ["Kettle Gate", "Old Mill"],
        "Saint Orlen's Shrine",
      ),
    ).toBe(
      "A forged seal. Found at: Kettle Gate, Old Mill. Opens: Saint Orlen's Shrine.",
    );
  });

  it("leaves out empty parts and never repeats them", () => {
    expect(discoveryBodyWithPlaces("A seal.", [], "")).toBe("A seal.");
    expect(discoveryBodyWithPlaces("A seal.", ["Kettle Gate"], "")).toBe(
      "A seal. Found at: Kettle Gate.",
    );
    const once = discoveryBodyWithPlaces("A seal.", ["Kettle Gate"], "Mill");
    expect(discoveryBodyWithPlaces(once, ["Kettle Gate"], "Mill")).toBe(once);
  });
});

describe("clue places on the assembled page", () => {
  it("renders foundAt and opens in the discovery line", () => {
    const doc = assembleAdventure(
      {},
      {},
      {
        discoveries: [
          {
            title: "The Forged Verse",
            text: "The prophecy was forged.",
            foundAt: ["Kettle Gate", "Sella Orm"],
            opens: "Saint Orlen's Shrine",
          },
          { title: "Bare", text: "No places." },
        ],
      },
    );
    expect(doc.discoveries).toEqual([
      "**The Forged Verse**: The prophecy was forged. Found at: Kettle Gate, Sella Orm. Opens: Saint Orlen's Shrine.",
      "**Bare**: No places.",
    ]);
  });

  it("still reads back as foundAt and opens when the page is parsed", () => {
    const [line] = assembleAdventure(
      {},
      {},
      {
        discoveries: [
          {
            title: "The Forged Verse",
            text: "The prophecy was forged.",
            foundAt: ["Kettle Gate", "Sella Orm"],
            opens: "Saint Orlen's Shrine",
          },
        ],
      },
    ).discoveries as string[];
    const cast = [
      node("Kettle Gate", "location"),
      node("Saint Orlen's Shrine", "location"),
      node("Sella Orm", "npc"),
    ];
    const parsed = coerceScenarioConsequence(
      `- ${line}`,
      0,
      "Clue",
      cast,
      cast.filter((n) => n.kind === "location"),
    );
    expect(parsed.foundAt).toEqual(["Kettle Gate", "Sella Orm"]);
    expect(parsed.opens).toBe("Saint Orlen's Shrine");
  });
});
