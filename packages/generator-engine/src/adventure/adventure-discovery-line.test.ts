import { describe, expect, it } from "vitest";
import { assembleAdventure } from "../adventure-staged";
import { readDiscoveryClauses } from "./adventure-discovery-line";
import { coerceScenarioConsequence } from "./adventure-scenario-markdown";
import { renderAdventureScenarioToOutput } from "./adventure-scenario-renderer";
import type { AdventureScenarioDocument } from "./adventure-scenario-types";
import type { AdventureScenarioNode } from "./adventure-scenario-graph";

const node = (title: string, kind: "location" | "npc") =>
  ({ id: title, title, kind }) as unknown as AdventureScenarioNode;

describe("readDiscoveryClauses", () => {
  it("keeps semicolons, commas, and quotes inside place names during parsing (#6121)", () => {
    expect(
      readDiscoveryClauses(
        'A forged seal. Found at: Kettle Gate, Lower Ward; Old Mill. Opens: "Shrine, Upper Vault".',
      ),
    ).toEqual({
      body: "A forged seal.",
      foundAt: ["Kettle Gate, Lower Ward", "Old Mill"],
      opens: ["Shrine, Upper Vault"],
    });

    expect(
      readDiscoveryClauses(
        "A forged seal. Found at: Kettle Gate, Old Mill. Opens: St. Orlen's Shrine.",
      ),
    ).toEqual({
      body: "A forged seal.",
      foundAt: ["Kettle Gate", "Old Mill"],
      opens: ["St. Orlen's Shrine"],
    });

    expect(
      readDiscoveryClauses(
        'A forged seal. Found at: "Vault, North; East ""Annex"""; Old Mill.',
      ).foundAt,
    ).toEqual(['Vault, North; East "Annex"', "Old Mill"]);
  });

  it("returns undefined foundAt/opens when clauses are absent and preserves prose mentioning opens", () => {
    expect(readDiscoveryClauses("It opens the vault.")).toEqual({
      body: "It opens the vault.",
    });
    expect(
      readDiscoveryClauses("It opens the vault. Found at: St. Orlen's Shrine."),
    ).toEqual({
      body: "It opens the vault.",
      foundAt: ["St. Orlen's Shrine"],
    });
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

  it("parses labelled clauses from legacy formatted clue lines", () => {
    const parsed = read(
      "- **Ledger**: A ledger. Found at: St. Orlen's Shrine. Opens: Old Mill.",
    );
    expect(parsed.foundAt).toEqual(["St. Orlen's Shrine"]);
    expect(parsed.opens).toBe("Old Mill");
    expect(parsed.text).toBe("A ledger.");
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
  it("leaves assembled discovery text free of trailing Found at / Opens clauses (#6426)", () => {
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
      "**The Forged Verse**: The prophecy was forged.",
      "**Bare**: No places.",
    ]);
  });

  it("parses clean assembled discovery text without throwing", () => {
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
    expect(parsed.title).toBe("The Forged Verse");
    expect(parsed.text).toBe("The prophecy was forged.");
    expect(parsed.foundAt).toEqual([]);
    expect(parsed.opens).toBe("");
  });
});
