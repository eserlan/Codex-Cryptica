import { describe, expect, it } from "vitest";
import { assembleAdventure } from "../adventure-staged";
import {
  discoveryBodyWithPlaces,
  readDiscoveryClauses,
} from "./adventure-discovery-line";
import { coerceScenarioConsequence } from "./adventure-scenario-markdown";
import { renderAdventureScenarioToOutput } from "./adventure-scenario-renderer";
import type { AdventureScenarioDocument } from "./adventure-scenario-types";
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

  it("ends each clause with one full stop when a value brings its own", () => {
    const line = discoveryBodyWithPlaces(
      "A preview.",
      ["Kettle Gate."],
      "Send the sample to prove the meals are at fault.",
    );
    expect(line).toBe(
      "A preview. Found at: Kettle Gate. Opens: Send the sample to prove the meals are at fault.",
    );
    expect(
      discoveryBodyWithPlaces(
        line,
        ["Kettle Gate."],
        "Send the sample to prove the meals are at fault.",
      ),
    ).toBe(line);
    // A value that is only punctuation is no value.
    expect(discoveryBodyWithPlaces("A preview.", ["."], "")).toBe("A preview.");
  });

  it("uses semicolons when a place name contains a comma and round-trips cleanly (#6121)", () => {
    const line = discoveryBodyWithPlaces(
      "A forged seal.",
      ["Kettle Gate, Lower Ward", "Old Mill"],
      "Shrine, Upper Vault",
    );
    expect(line).toBe(
      'A forged seal. Found at: Kettle Gate, Lower Ward; Old Mill. Opens: "Shrine, Upper Vault".',
    );
    expect(readDiscoveryClauses(line)).toEqual({
      body: "A forged seal.",
      foundAt: ["Kettle Gate, Lower Ward", "Old Mill"],
      opens: ["Shrine, Upper Vault"],
    });
    // Existing comma-free lists remain comma-separated and readable.
    expect(
      readDiscoveryClauses(
        "A forged seal. Found at: Kettle Gate, Old Mill. Opens: St. Orlen's Shrine.",
      ),
    ).toEqual({
      body: "A forged seal.",
      foundAt: ["Kettle Gate", "Old Mill"],
      opens: ["St. Orlen's Shrine"],
    });
  });

  it("keeps semicolons and quotes inside place names during round-trip", () => {
    const names = ['Vault, North; East "Annex"', "Old Mill"];
    const line = discoveryBodyWithPlaces("A forged seal.", names, "");
    expect(line).toBe(
      'A forged seal. Found at: "Vault, North; East ""Annex"""; Old Mill.',
    );
    expect(readDiscoveryClauses(line).foundAt).toEqual(names);
  });
});

describe("structured places are authoritative", () => {
  it("replaces stale clauses and gives the same line when rendered twice", () => {
    const stale = "A seal. Found at: Old Mill. Opens: Harbour.";
    const once = discoveryBodyWithPlaces(stale, ["Kettle Gate"], "Shrine");
    expect(once).toBe("A seal. Found at: Kettle Gate. Opens: Shrine.");
    expect(discoveryBodyWithPlaces(once, ["Kettle Gate"], "Shrine")).toBe(once);
  });

  it("keeps a clause when no structured value replaces it, and prose that merely says opens", () => {
    expect(
      discoveryBodyWithPlaces(
        "It opens the vault. Found at: Old Mill.",
        [],
        "",
      ),
    ).toBe("It opens the vault. Found at: Old Mill.");
    expect(
      discoveryBodyWithPlaces(
        "It opens the vault.",
        ["St. Orlen's Shrine"],
        "",
      ),
    ).toBe("It opens the vault. Found at: St. Orlen's Shrine.");
  });
});

describe("the scenario renderer", () => {
  const doc = (detailState: "detailed" | "horizon") =>
    ({
      title: "T",
      genre: "Classic Fantasy",
      archetype: "event",
      summary: "S",
      lockedTruth: {
        coldOpen: "",
        initialSituation: "I",
        primaryObjective: "O",
        hiddenTruth: "",
        midpointTurn: "",
      },
      locations: [],
      npcs: [],
      threats: [],
      discoveries: [
        {
          id: "d1",
          title: "Ledger",
          text: "A ledger.",
          detailState,
          act: 2,
          foundAt: ["Kettle Gate"],
          opens: "Shrine",
        },
      ],
      escalationBeats: [],
      climaxSetPieces: [],
      complications: [],
      rewards: [],
      outcomes: [],
      hooks: [],
      playUpdates: [],
      graph: { nodes: [], edges: [] },
    }) as unknown as AdventureScenarioDocument;

  it("shows places on detailed and horizon clues", () => {
    for (const state of ["detailed", "horizon"] as const) {
      const out = renderAdventureScenarioToOutput(doc(state));
      expect(out.content).toContain("| Discovery | Found at | Opens |");
      expect(out.content).toContain("| Ledger | Kettle Gate | Shrine |");
    }
  });
});

describe("reading a clue line back", () => {
  const cast = [
    node("Kettle Gate", "location"),
    node("St. Orlen's Shrine", "location"),
    node("Old Mill", "location"),
    node("Sella Orm", "npc"),
  ];
  const locs = cast.filter((n) => n.kind === "location");
  const read = (line: string) =>
    coerceScenarioConsequence(line, 0, "Clue", cast, locs);

  it("uses the labelled places, not names or 'opens' earlier in the prose", () => {
    const parsed = read(
      "- **Ledger**: Sella Orm says the seal opens the Old Mill door. Found at: Kettle Gate. Opens: St. Orlen's Shrine.",
    );
    expect(parsed.foundAt).toEqual(["Kettle Gate"]);
    expect(parsed.opens).toBe("St. Orlen's Shrine");
    expect(parsed.text).toBe(
      "Sella Orm says the seal opens the Old Mill door.",
    );
  });

  it("keeps a dotted place name whole", () => {
    const parsed = read(
      "- **Ledger**: A ledger. Found at: St. Orlen's Shrine, Kettle Gate.",
    );
    expect(parsed.foundAt).toEqual(["St. Orlen's Shrine", "Kettle Gate"]);
  });

  it("round-trips what the renderer writes", () => {
    const line = discoveryBodyWithPlaces(
      "A ledger.",
      ["St. Orlen's Shrine"],
      "Old Mill",
    );
    const parsed = read(`- **Ledger**: ${line}`);
    expect(parsed.foundAt).toEqual(["St. Orlen's Shrine"]);
    expect(parsed.opens).toBe("Old Mill");
  });

  it("falls back to guessing from prose when no label is present", () => {
    const parsed = read(
      "- **Ledger**: A ledger from Kettle Gate opens the Old Mill.",
    );
    expect(parsed.foundAt).toEqual(["Kettle Gate"]);
    expect(parsed.opens).toBe("Old Mill");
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
