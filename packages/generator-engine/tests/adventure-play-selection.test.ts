import { describe, expect, it } from "vitest";
import {
  AdventureSelectionError,
  selectAdventureForPlay,
  type SelectedAdventureForPlay,
} from "../src/adventure-play-selection";
import { generateAdventureLocal } from "../src/public-adventure";

function seededRng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

describe("selectAdventureForPlay", () => {
  it("parses a system-neutral fantasy adventure generated locally into a strictly separated player/GM record", () => {
    const draft = generateAdventureLocal(
      { themeId: "fantasy", genre: "Classic Fantasy" },
      seededRng(42),
    );

    const selected: SelectedAdventureForPlay = selectAdventureForPlay(
      draft,
      "source-rec-1",
      "manual-scenario-1",
    );

    expect(selected.origin.kind).toBe("manual");
    expect(selected.origin.manualId).toBe("manual-scenario-1");
    expect(selected.origin.sourceRecordId).toBe("source-rec-1");

    // Player-safe fields
    expect(selected.playerVisible.title).toBe(draft.title);
    expect(selected.playerVisible.openingSituation.length).toBeGreaterThan(0);
    expect(selected.playerVisible.openingSituation.length).toBeLessThanOrEqual(
      600,
    );
    expect(selected.playerVisible.primaryObjective.length).toBeGreaterThan(0);
    expect(selected.playerVisible.primaryObjective.length).toBeLessThanOrEqual(
      600,
    );
    expect(
      selected.playerVisible.startingLocations.length,
    ).toBeGreaterThanOrEqual(1);

    // GM-only fields
    expect(selected.gmOnly.truth.length).toBeGreaterThan(0);
    expect(selected.gmOnly.truth.length).toBeLessThanOrEqual(600);
    expect(selected.gmOnly.ifInvestigated.length).toBeGreaterThan(0);
    expect(selected.gmOnly.ifInvestigated.length).toBeLessThanOrEqual(600);
    expect(selected.gmOnly.npcsAndFactions.length).toBeGreaterThanOrEqual(1);

    // Strict Secrecy: secrets, threats, and complications must NEVER appear in playerVisible
    expect(selected.playerVisible.openingSituation).not.toContain(
      "Threats & Antagonists",
    );
    expect(selected.playerVisible.openingSituation).not.toContain(
      "Clues, Secrets & Discoveries",
    );
    expect(selected.playerVisible.openingSituation).not.toContain(
      "Complications",
    );
    expect(selected.playerVisible.primaryObjective).not.toContain(
      "Threats & Antagonists",
    );
    expect(selected.playerVisible.primaryObjective).not.toContain(
      "Clues, Secrets & Discoveries",
    );
    expect(selected.playerVisible.primaryObjective).not.toContain(
      "Complications",
    );
  });

  it("parses a sci-fi/horror adventure fixture without secret leakage", () => {
    const draft = generateAdventureLocal(
      { themeId: "horror", genre: "Cosmic Horror" },
      seededRng(77),
    );

    const selected = selectAdventureForPlay(draft);

    expect(selected.origin.kind).toBe("manual");
    expect(typeof selected.origin.manualId).toBe("string");
    expect(selected.origin.manualId.length).toBeGreaterThan(0);
    expect(selected.playerVisible.title).toBe(draft.title);
    expect(selected.playerVisible.startingLocations.length).toBeGreaterThan(0);
    expect(selected.gmOnly.npcsAndFactions.length).toBeGreaterThan(0);

    // Player-visible content matches the initial situation and objective
    expect(draft.content).toContain(selected.playerVisible.openingSituation);
    expect(draft.content).toContain(selected.playerVisible.primaryObjective);

    // Truth and investigated notes remain secluded in gmOnly
    expect(selected.gmOnly.truth).not.toEqual(
      selected.playerVisible.openingSituation,
    );
    expect(selected.gmOnly.truth.length).toBeLessThanOrEqual(600);
    expect(selected.gmOnly.ifInvestigated.length).toBeLessThanOrEqual(600);
  });

  it("bounds long text fields to <= 600 characters for scenario schema compatibility", () => {
    const longProse = "A".repeat(800);
    const draft = {
      title: "The Endless Spire",
      content: [
        "## Initial Situation",
        longProse,
        "## Primary Objective & Pressure",
        longProse,
        "## Key Locations",
        "- The High Spire",
        "- The Sunken Catacombs",
        "## Important NPCs & Factions",
        "- Archmage Vane",
        "## Threats & Antagonists",
        longProse,
        "## Clues, Secrets & Discoveries",
        longProse,
      ].join("\n\n"),
      lore: [
        "### Complications & Escalating Pressures",
        longProse,
        "### Rewards & Stakes",
        longProse,
        "### Possible Outcomes",
        longProse,
        "### Adventure Hooks",
        "- A message arrives by raven",
      ].join("\n\n"),
    };

    const selected = selectAdventureForPlay(draft, undefined, "custom-id");

    expect(selected.playerVisible.openingSituation.length).toBeLessThanOrEqual(
      600,
    );
    expect(selected.playerVisible.primaryObjective.length).toBeLessThanOrEqual(
      600,
    );
    expect(selected.gmOnly.truth.length).toBeLessThanOrEqual(600);
    expect(selected.gmOnly.ifInvestigated.length).toBeLessThanOrEqual(600);
    expect(selected.playerVisible.startingLocations).toEqual([
      "The High Spire",
      "The Sunken Catacombs",
    ]);
    expect(selected.gmOnly.npcsAndFactions).toEqual(["Archmage Vane"]);
  });

  it("ends a shortened opening and objective on a whole sentence", () => {
    const draft = generateAdventureLocal(
      { themeId: "fantasy", genre: "Classic Fantasy" },
      seededRng(42),
    );
    const long = "The bell tolls over the drowned square. ".repeat(30).trim();
    const { playerVisible } = selectAdventureForPlay({
      ...draft,
      content: `## Initial Situation\n${long}\n\n## Primary Objective\n${long}\n\n## Threats & Antagonists\n- **Tide**: It rises.`,
    });
    for (const value of [
      playerVisible.openingSituation,
      playerVisible.primaryObjective,
    ]) {
      expect(value.length).toBeLessThanOrEqual(600);
      expect(value.endsWith("square.")).toBe(true);
    }
  });

  const withSituation = (situation: string) => {
    const draft = generateAdventureLocal(
      { themeId: "fantasy", genre: "Classic Fantasy" },
      seededRng(42),
    );
    return {
      ...draft,
      content: `## Initial Situation\n${situation}\n\n## Primary Objective\nHold the quay.\n\n## Threats & Antagonists\n- **Tide**: It rises.\n\n### Hidden Truth & Midpoint Turn\nThe ferryman lied.`,
      lore: "### Possible Outcomes\n- **Held**: The quay stands.",
    };
  };

  it("keeps the GM note out of everything the player sees", () => {
    const selected = selectAdventureForPlay(
      withSituation(
        "**Cold Open:** The bell tolls.\n\n**GM Note:** The harbourmaster rang it to hide a murder.",
      ),
    );
    expect(selected.playerVisible.openingSituation).toBe(
      "**Cold Open:** The bell tolls.",
    );
    expect(JSON.stringify(selected.playerVisible)).not.toMatch(
      /GM Note|harbourmaster/,
    );
    expect(selected.gmOnly.truth).toContain(
      "GM Note: The harbourmaster rang it to hide a murder.",
    );
  });

  it("refuses an opening that is only a GM note", () => {
    expect(() =>
      selectAdventureForPlay(withSituation("**GM Note:** It was murder.")),
    ).toThrow(AdventureSelectionError);
  });

  it("bounds a long adventure title to the scenario text limit", () => {
    const draft = generateAdventureLocal(
      { themeId: "fantasy", genre: "Classic Fantasy" },
      seededRng(42),
    );
    const selected = selectAdventureForPlay({
      ...draft,
      title: "A".repeat(601),
    });

    expect(selected.playerVisible.title).toHaveLength(600);
    expect(selected.playerVisible.title.endsWith("…")).toBe(true);
  });

  it("throws invalid-adventure-draft when title, content or lore are missing", () => {
    expect(() =>
      selectAdventureForPlay({ title: "", content: "abc", lore: "def" }),
    ).toThrow(AdventureSelectionError);

    expect(() =>
      selectAdventureForPlay({
        title: "Test",
        content: undefined as unknown as string,
        lore: "def",
      }),
    ).toThrow(AdventureSelectionError);

    try {
      selectAdventureForPlay({ title: "  ", content: "x", lore: "y" });
    } catch (e) {
      expect(e).toBeInstanceOf(AdventureSelectionError);
      expect((e as AdventureSelectionError).reason).toBe(
        "invalid-adventure-draft",
      );
    }
  });

  it("throws missing-player-section when Initial Situation or Primary Objective are absent", () => {
    const draftWithoutObjective = {
      title: "Broken Road",
      content: [
        "## Initial Situation",
        "The bridge is broken.",
        "## Key Locations",
        "- Old Crossing",
        "## Threats & Antagonists",
        "- River bandits",
        "## Clues, Secrets & Discoveries",
        "- A lost map",
      ].join("\n\n"),
      lore: [
        "### Complications & Escalating Pressures",
        "- High water",
        "### Possible Outcomes",
        "- Bridge repaired",
      ].join("\n\n"),
    };

    try {
      selectAdventureForPlay(draftWithoutObjective);
      expect.unreachable("Should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(AdventureSelectionError);
      expect((e as AdventureSelectionError).reason).toBe(
        "missing-player-section",
      );
    }
  });

  it("throws missing-gm-section when Threats or Outcomes are missing", () => {
    const draftWithoutGM = {
      title: "Broken Road",
      content: [
        "## Initial Situation",
        "The bridge is broken.",
        "## Primary Objective & Pressure",
        "Cross before nightfall.",
        "## Key Locations",
        "- Old Crossing",
      ].join("\n\n"),
      lore: ["### Complications & Escalating Pressures", "- High water"].join(
        "\n\n",
      ),
    };

    try {
      selectAdventureForPlay(draftWithoutGM);
      expect.unreachable("Should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(AdventureSelectionError);
      expect((e as AdventureSelectionError).reason).toBe("missing-gm-section");
    }
  });
  it("uses the injected idGenerator when manualId is absent", () => {
    const draft = generateAdventureLocal(
      { themeId: "fantasy", genre: "Classic Fantasy" },
      seededRng(42),
    );

    let calls = 0;
    const mockedIdGenerator = {
      uuid: () => {
        calls++;
        return "mocked-uuid-42";
      },
    };

    const selected = selectAdventureForPlay(
      draft,
      undefined,
      undefined,
      mockedIdGenerator,
    );

    expect(calls).toBe(1);
    expect(selected.origin.manualId).toBe("mocked-uuid-42");
  });

  it("extracts only top-level location bullets so indented GM sub-bullets never leak to players", () => {
    const draft = {
      title: "The Spire of Glass",
      content: [
        "## Initial Situation",
        "**Cold Open:** Sirens wail as the sky-dock fractures.",
        "## Primary Objective & Pressure",
        "Reach the Spire Core before the tether snaps at midnight.",
        "## Key Locations",
        "- **Sky-Dock Seven**: A swaying iron pier above the clouds.\n  - **Set-Piece / Hazard:** Crosswinds sweep the catwalk.\n  - **Connections:** Leads to Spire Core.\n  - **Leverage:** Bribe the winch master for the emergency cable.\n  - **Dilemma:** Save the trapped crew or cut the line to slow pursuit.",
        "- **Spire Core**: A humming glass chamber at the tower apex.\n  - **Set-Piece / Hazard:** Arcing lightning coils.\n  - **Connections:** Reached from Sky-Dock Seven.\n  - **Leverage:** Overload the stabilizing prism.\n  - **Dilemma:** Shatter the prism or let the city lose power.",
        "## Important NPCs & Factions",
        "- **Captain Vex**: Harbour warden\n  - **Secret & Leverage:** Sold the access codes.",
        "## Threats & Antagonists",
        "- **Sky-Corsairs**: Boarding skiffs closing fast.",
      ].join("\n\n"),
      lore: [
        "### Hidden Truth & Midpoint Turn",
        "The warden sabotaged the tether himself to cover a missing shipment.",
        "### Climax Crucible",
        "At the Spire Core, the tether snaps mid-negotiation unless anchored.",
        "### Complications & Escalating Pressures",
        "- Fog rolls across the lower decks.",
        "### Possible Outcomes",
        "- The Spire holds and the warden is exposed.",
      ].join("\n\n"),
    };

    const selected = selectAdventureForPlay(draft, undefined, "clean-id");

    expect(selected.playerVisible.startingLocations).toEqual([
      "**Sky-Dock Seven**: A swaying iron pier above the clouds.",
      "**Spire Core**: A humming glass chamber at the tower apex.",
    ]);
    const joinedLocations = selected.playerVisible.startingLocations.join("\n");
    expect(joinedLocations).not.toContain("Leverage:");
    expect(joinedLocations).not.toContain("Dilemma:");
    expect(joinedLocations).not.toContain("Set-Piece / Hazard:");
    expect(joinedLocations).not.toContain("Connections:");
    expect(selected.gmOnly.truth).toContain("Hidden Truth & Midpoint Turn");
    expect(selected.gmOnly.truth).toContain("sabotaged the tether himself");
    expect(selected.gmOnly.ifInvestigated).toContain("Climax Crucible");
  });

  it("returns an empty startingLocations list when Key Locations contains only indented GM sub-bullets", () => {
    const draft = {
      title: "Indented Only",
      content: [
        "## Initial Situation",
        "Rain lashes the dock.",
        "## Primary Objective & Pressure",
        "Escape before the tide rises.",
        "## Key Locations",
        "  - **Set-Piece / Hazard:** Electrified floodwater.\n  - **Leverage:** Bribe the night clerk.\n  - **Dilemma:** Leave the witness behind.",
        "## Threats & Antagonists",
        "- Harbour patrol.",
      ].join("\n\n"),
      lore: ["### Possible Outcomes", "- Safe passage out of the bay."].join(
        "\n\n",
      ),
    };

    const selected = selectAdventureForPlay(draft, undefined, "indented-only");
    expect(selected.playerVisible.startingLocations).toEqual([]);
  });

  it("never leaks Horizon Act II-IV stakes, gates, or hiddenTruth into playerVisible.startingLocations", () => {
    const draft = generateAdventureLocal(
      {
        themeId: "fantasy",
        genre: "Classic Fantasy",
        scale: "Campaign Arc (4-6 Sessions)",
        prepMode: "horizon",
      },
      seededRng(88),
    );
    const doc = draft.adventureScenario!;
    expect(doc.prepMode).toBe("horizon");

    const selected = selectAdventureForPlay(draft, undefined, "horizon-safe");
    const joinedLocations = selected.playerVisible.startingLocations.join("\n");

    expect(joinedLocations).not.toContain(doc.lockedTruth.hiddenTruth);
    expect(joinedLocations).not.toContain("**Stakes:**");
    expect(joinedLocations).not.toContain("**Gate:**");
    for (const loc of doc.locations.filter(
      (l) => l.detailState === "horizon",
    )) {
      if (loc.horizon?.stakes) {
        expect(joinedLocations).not.toContain(loc.horizon.stakes);
      }
      if (loc.horizon?.gate) {
        expect(joinedLocations).not.toContain(loc.horizon.gate);
      }
    }
  });

  it("supports top-loaded ## GM Briefing, strips Clock/Routes tables before objective clamp, and keeps villainMotive GM-only (#6420)", () => {
    const MOTIVE_CANARY = "VILLAIN-MOTIVE-DEBT-CANARY";
    const HIDDEN_CANARY = "HIDDEN-TRUTH-BELL-CANARY";
    const GM_NOTE_CANARY = "GM-NOTE-HARBOUR-CANARY";
    const objectiveProse =
      "Reach the Tide Vault and quench the sea-forge before the final bell breaks. ".repeat(
        6,
      );
    const draft = {
      title: "The Sea-Forge Bells",
      content: [
        "## Initial Situation",
        "**Cold Open:** Brine sprays across the slick stone pier as the warning bell tolls once.",
        "## Primary Objective & Pressure",
        [
          objectiveProse.trim(),
          "",
          "| Clock | Value |",
          "|---|---|",
          "| Mode | Time |",
          "| Length | 3 stages |",
          "| Fastest route | 1.5 stages |",
          "| Spare budget | 1.5 stages |",
          "",
          "| From | To | Dir | Cost | Status |",
          "|---|---|---|---|---|",
          "| Ash Pier | Lantern Gate | ↔ | 0.75 stages | Open |",
          "| Lantern Gate | Tide Vault | → | 0.75 stages | Locked |",
        ].join("\n"),
        "## Adventure Hooks",
        "- **Missing Boat**: Your cousin's skiff was dragged toward the pier.",
        "## GM Briefing",
        [
          `**GM Note:** ${GM_NOTE_CANARY}`,
          "",
          `**Hidden Truth:** ${HIDDEN_CANARY}`,
          "",
          `**Villain Motive:** ${MOTIVE_CANARY}`,
          "",
          "**Midpoint Turn:** The tide gate jams halfway.",
        ].join("\n"),
        "## Key Locations",
        "- **Ash Pier**: Wet timbers creak.\n  - **Set-Piece / Hazard:** Slick planks.",
        "## Important NPCs & Factions",
        "- **Warden Kess**: Gatekeeper\n  - **Secret:** Hides the spare key.\n  - **Leverage:** Needs passage inland.",
        "## Threats & Antagonists",
        "- **Drowned Choir**: Lurking beneath the piers.",
        "## Clues, Secrets & Discoveries",
        "| Discovery | Found at | Opens |\n|---|---|---|\n| Bronze Tag | Ash Pier | Tide Vault |",
      ].join("\n\n"),
      lore: "### Possible Outcomes\n- **Forge Quenched**: The tide recedes.",
    };

    const selected = selectAdventureForPlay(draft, undefined, "top-loaded-1");
    expect(selected.playerVisible.openingSituation).toContain("**Cold Open:**");
    expect(selected.playerVisible.primaryObjective.length).toBeLessThanOrEqual(
      600,
    );
    expect(selected.playerVisible.primaryObjective).not.toContain("|");
    expect(selected.playerVisible.primaryObjective).not.toContain(
      "Spare budget",
    );

    const playerJson = JSON.stringify(selected.playerVisible);
    expect(playerJson).not.toContain(MOTIVE_CANARY);
    expect(playerJson).not.toContain(HIDDEN_CANARY);
    expect(playerJson).not.toContain(GM_NOTE_CANARY);

    expect(selected.gmOnly.truth).toContain(HIDDEN_CANARY);
    expect(selected.gmOnly.truth).toContain(MOTIVE_CANARY);
    expect(selected.gmOnly.truth).toContain(GM_NOTE_CANARY);
  });
});
