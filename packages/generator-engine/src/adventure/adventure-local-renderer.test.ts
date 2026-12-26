import { describe, expect, it } from "vitest";
import {
  renderAdventureOutput,
  stripAdventureEmdashes,
} from "./adventure-local-renderer";

describe("stripAdventureEmdashes", () => {
  it("turns an aside between two dashes into commas", () => {
    expect(
      stripAdventureEmdashes(
        "Meals can make hunger — and the people who resist her plans — easier to manage.",
      ),
    ).toBe(
      "Meals can make hunger, and the people who resist her plans, easier to manage.",
    );
    expect(stripAdventureEmdashes("The gate—old, but sound—holds.")).toBe(
      "The gate, old, but sound, holds.",
    );
  });

  it("keeps an aside whole when it holds a stop that ends no sentence", () => {
    expect(
      stripAdventureEmdashes("The warning — if it rings! — will wake them."),
    ).toBe("The warning, if it rings!, will wake them.");
    expect(
      stripAdventureEmdashes("The bell — is it cracked? — still rings."),
    ).toBe("The bell, is it cracked?, still rings.");
    expect(
      stripAdventureEmdashes("The relic — St. Orlen's hand — is missing."),
    ).toBe("The relic, St. Orlen's hand, is missing.");
  });

  it("never pairs dashes across sentences or lines", () => {
    expect(stripAdventureEmdashes("Run — now! Hide — there.")).toBe(
      "Run: now! Hide: there.",
    );
    expect(stripAdventureEmdashes("Mill — a ruin\nGate — shut")).toBe(
      "Mill: a ruin\nGate: shut",
    );
  });

  it("keeps a colon for a single dash, also one in each of two sentences", () => {
    expect(stripAdventureEmdashes("One way out — the sluice.")).toBe(
      "One way out: the sluice.",
    );
    expect(
      stripAdventureEmdashes("One way out — the sluice. One guard — asleep."),
    ).toBe("One way out: the sluice. One guard: asleep.");
  });

  it("keeps a colon after a label", () => {
    expect(stripAdventureEmdashes("**Mill** — a ruin — haunted")).toBe(
      "**Mill**: a ruin: haunted",
    );
    expect(
      stripAdventureEmdashes("Mill — the wheel — now still — creaks."),
    ).toBe("Mill: the wheel, now still, creaks.");
  });

  it("does not leave a stray comma when a dash has nothing beside it", () => {
    expect(stripAdventureEmdashes("Wait — no — ")).toBe("Wait: no:");
    expect(stripAdventureEmdashes("No dashes here.")).toBe("No dashes here.");
  });
});

describe("renderAdventureOutput top-loaded layout & tables (#6420)", () => {
  const baseInput = {
    title: "The Sluice Bell",
    summary: "Flooded locks threaten the lower quay.",
    genre: "Fantasy",
    archetype: "Mystery",
    coldOpen: "Water surges over the cobblestone jetty.",
    initialSituation: "The lockmaster bribed the watch.",
    primaryObjective: "Open the floodgates before dawn.",
    hiddenTruth: "The lockmaster works for the smugglers.",
    villainMotive: "He needs gold to clear his sister's debt.",
    midpointTurn: "The inner chain snaps.",
    keyLocations: [
      {
        name: "Ash Pier",
        description: "A fog-bound quay.",
        hazard: "Slick timbers.",
        connectsTo: ["Tide Vault"],
      },
      {
        name: "Tide Vault",
        description: "Flooded sluice chamber.",
        hazard: "Rising surge.",
        gatedBy: "Brass Key",
        connectsTo: [],
      },
    ],
    npcs: [
      {
        name: "Warden Pell",
        role: "Harbour officer",
        agenda: "Keep the harbour closed",
        tactic: "Patrols the pier with armed clerks",
        operatesAt: "Ash Pier",
        opposes: "Sera Holt",
        secret: "Took a bribe from the smugglers.",
        leverage: "Fears an audit by the guild.",
        dilemma: "Arrest Pell or use his pass.",
      },
    ],
    threats: ["- **Harbour Watch**: Armed pickets sweep the docks."],
    discoveries: ["- **Brass Key**: Hidden inside a cracked lantern."],
    discoveryRows: [
      { title: "Brass Key", foundAt: ["Ash Pier"], opens: "Tide Vault" },
    ],
    complications: ["- **Spring Tide**: Surge doubles at midnight."],
    rewards: ["- **Harbour Charter**: Free berth for a year."],
    outcomes: ["- **Gates Opened**: The lower quay drains safely."],
    hooks: ["- **Urgent Bell**: The guildmaster offers double coin."],
  };

  it("renders top-loaded sections, split NPC Secret/Leverage, and Discovery table without trailing clauses", () => {
    const out = renderAdventureOutput({
      ...baseInput,
      clockSpec: {
        mode: "time",
        unit: "hours",
        length: 6,
        startsAt: "Ash Pier",
        climaxAt: "Tide Vault",
        fastestRouteCost: 2,
        spareBudget: 4,
        delayCost: 1,
        hasTravelTimes: true,
      },
      routeSummary: {
        hasTravelTimes: true,
        unit: "hours",
        entryPlace: "Ash Pier",
        climaxPlace: "Tide Vault",
        fastestRouteCost: 2,
        assumesLocksOpen: true,
        entries: [
          {
            from: "Ash Pier",
            to: "Tide Vault",
            twoWay: true,
            cost: 2,
            unit: "hours",
            status: "locked",
          },
        ],
      },
    });

    const idxInit = out.content.indexOf("## Initial Situation");
    const idxObj = out.content.indexOf("## Primary Objective & Pressure");
    const idxHooks = out.content.indexOf("## Adventure Hooks");
    const idxBrief = out.content.indexOf("## GM Briefing");
    const idxLocs = out.content.indexOf("## Key Locations");
    const idxNpcs = out.content.indexOf("## Important NPCs & Factions");
    const idxThreats = out.content.indexOf("## Threats & Antagonists");
    const idxClues = out.content.indexOf("## Clues, Secrets & Discoveries");

    expect(idxInit).toBe(0);
    expect(idxObj).toBeGreaterThan(idxInit);
    expect(idxHooks).toBeGreaterThan(idxObj);
    expect(idxBrief).toBeGreaterThan(idxHooks);
    expect(idxLocs).toBeGreaterThan(idxBrief);
    expect(idxNpcs).toBeGreaterThan(idxLocs);
    expect(idxThreats).toBeGreaterThan(idxNpcs);
    expect(idxClues).toBeGreaterThan(idxThreats);

    // Initial Situation is Cold Open only (no GM Note mixed in).
    const initSlice = out.content.slice(idxInit, idxObj);
    expect(initSlice).toContain("**Cold Open:**");
    expect(initSlice).not.toContain("**GM Note:**");

    // GM Briefing holds GM Note, Hidden Truth, Villain Motive, Midpoint Turn.
    const briefSlice = out.content.slice(idxBrief, idxLocs);
    expect(briefSlice).toContain(
      "**GM Note:** The lockmaster bribed the watch.",
    );
    expect(briefSlice).toContain(
      "**Hidden Truth:** The lockmaster works for the smugglers.",
    );
    expect(briefSlice).toContain(
      "**Villain Motive:** He needs gold to clear his sister's debt.",
    );
    expect(briefSlice).toContain("**Midpoint Turn:** The inner chain snaps.");

    // Clock & Routes tables appear under Primary Objective & Pressure.
    const objSlice = out.content.slice(idxObj, idxHooks);
    expect(objSlice).toContain("| Clock | Value |");
    expect(objSlice).toContain("| From | To | Dir | Cost | Status |");

    // NPC cards split Secret and Leverage.
    expect(out.content).not.toContain("**Secret & Leverage:**");
    expect(out.content).toContain(
      "  - **Secret:** Took a bribe from the smugglers.",
    );
    expect(out.content).toContain(
      "  - **Leverage:** Fears an audit by the guild.",
    );

    // Discovery table appears without duplicate trailing Found at / Opens prose.
    const clueSlice = out.content.slice(idxClues);
    expect(clueSlice).toContain("| Discovery | Found at | Opens |");
    expect(clueSlice).toContain("| Brass Key | Ash Pier | Tide Vault |");
    expect(clueSlice).not.toContain("Found at:");
    expect(clueSlice).not.toContain("Opens:");

    // Lore no longer duplicates Hidden Truth or Adventure Hooks.
    expect(out.lore).not.toContain("### Hidden Truth & Midpoint Turn");
    expect(out.lore).not.toContain("### Adventure Hooks");
  });

  it("omits Clock table, travel costs, GM Note (when identical to Cold Open), and Villain Motive (when empty)", () => {
    const out = renderAdventureOutput({
      ...baseInput,
      initialSituation: baseInput.coldOpen,
      villainMotive: "   ",
      routeSummary: {
        hasTravelTimes: false,
        entryPlace: "Ash Pier",
        climaxPlace: "Tide Vault",
        quickestApproachFrom: "Ash Pier",
        entries: [
          {
            from: "Ash Pier",
            to: "Tide Vault",
            twoWay: false,
            status: "open",
          },
        ],
      },
    });

    expect(out.content).not.toContain("| Clock | Value |");
    expect(out.content).toContain("| From | To | Dir | Status |");
    expect(out.content).not.toContain("| Cost |");
    expect(out.content).not.toContain("**GM Note:**");
    expect(out.content).not.toContain("**Villain Motive:**");
  });
});
