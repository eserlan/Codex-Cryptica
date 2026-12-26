import { describe, expect, it } from "vitest";
import { compileAdventureJsonV1Sync } from "./compile";
import { extractScenarioFromMarkdown } from "./extract-from-markdown";

// The shape generator-engine's renderer writes (#6081): a read-aloud cold
// open, then the GM's note in its own labelled paragraph.
const situation = (body: string) => ({
  title: "Vault of the Glass Choir",
  content: `## Initial Situation\n\n${body}\n\n## Primary Objective & Pressure\n\nSilence the organ.`,
});

describe("extractScenarioFromMarkdown situation", () => {
  it("splits the read-aloud cold open from the GM note", () => {
    const doc = extractScenarioFromMarkdown(
      situation(
        "**Cold Open:** Frost cracks across the nave.\n\n**GM Note:** Cantor Vael flooded it to hide the fork.",
      ),
    );
    expect(doc?.lockedTruth.coldOpen).toBe("Frost cracks across the nave.");
    expect(doc?.lockedTruth.initialSituation).toBe(
      "Cantor Vael flooded it to hide the fork.",
    );
  });

  it("falls back to the cold open when there is no GM note", () => {
    const doc = extractScenarioFromMarkdown(
      situation("**Cold Open:** Frost cracks across the nave."),
    );
    expect(doc?.lockedTruth.initialSituation).toBe(
      "Frost cracks across the nave.",
    );
  });

  it("parses top-loaded ## Adventure Hooks, ## GM Briefing, and Discovery tables while stripping tables from primaryObjective", () => {
    const doc = extractScenarioFromMarkdown({
      title: "Vault of the Glass Choir",
      summary: "An ancient conservatory sinks beneath frozen marshland.",
      content: [
        "## Initial Situation",
        "**Cold Open:** Frost cracks across the drowned nave as chimes sound below.",
        "",
        "## Primary Objective & Pressure",
        "Silence the resonant choir organ before the ice shelf collapses.",
        "",
        "| Clock | Value |",
        "|---|---|",
        "| Mode | Time |",
        "| Length | 3 stages |",
        "",
        "| From | To | Dir | Cost | Status |",
        "|---|---|---|---|---|",
        "| Frozen Cloister | Choir Organ Hall | → | 1 stage | Locked |",
        "",
        "## Adventure Hooks",
        "- **Solstice Toll**: Choir bells ring underwater every winter solstice.",
        "",
        "## GM Briefing",
        "**GM Note:** Cantor Vael flooded the lower gallery last night.",
        "",
        "**Hidden Truth:** The choir organ cages a dormant leviathan.",
        "",
        "**Villain Motive:** CANARY_MOTIVE_VEIL wants the thaw to drown his debt.",
        "",
        "**Midpoint Turn:** Orla's blasting charges crack the ice dam.",
        "",
        "## Key Locations",
        "- **Frozen Cloister**: Ice-rimed arches overlooking the nave.",
        "  - **Connections:** Choir Organ Hall",
        "- **Choir Organ Hall**: Bronze pipes rise through frozen mist.",
        "  - **Way In:** Locked; needs the tuning sheet",
        "",
        "## Important NPCs & Factions",
        "- **Cantor Vael**: Blind archivist.",
        "  - **Secret:** Vael hid the tuning fork.",
        "  - **Leverage:** Needs escorts through the ice.",
        "",
        "## Clues, Secrets & Discoveries",
        "| Discovery | Found at | Opens |",
        "|---|---|---|",
        "| Cracked Tuning Sheet | Frozen Cloister, Choir Bellhouse | Choir Organ Hall |",
        "",
        "- **Cracked Tuning Sheet**: Cold iron silences the bronze resonators.",
      ].join("\n"),
      lore: [
        "### Possible Outcomes",
        "- **Organ Silenced**: The ice holds.",
      ].join("\n"),
    });

    expect(doc).not.toBeNull();
    expect(doc!.lockedTruth.coldOpen).toBe(
      "Frost cracks across the drowned nave as chimes sound below.",
    );
    expect(doc!.lockedTruth.initialSituation).toBe(
      "Cantor Vael flooded the lower gallery last night.",
    );
    expect(doc!.lockedTruth.primaryObjective).toBe(
      "Silence the resonant choir organ before the ice shelf collapses.",
    );
    expect(doc!.lockedTruth.primaryObjective).not.toContain("| Clock |");
    expect(doc!.lockedTruth.hiddenTruth).toBe(
      "The choir organ cages a dormant leviathan.",
    );
    expect(doc!.lockedTruth.villainMotive).toBe(
      "CANARY_MOTIVE_VEIL wants the thaw to drown his debt.",
    );
    expect(doc!.lockedTruth.midpointTurn).toBe(
      "Orla's blasting charges crack the ice dam.",
    );
    expect(doc!.hooks).toEqual([
      "**Solstice Toll**: Choir bells ring underwater every winter solstice.",
    ]);
    expect(doc!.npcs[0]?.secret).toBe("Vael hid the tuning fork.");
    expect(doc!.npcs[0]?.leverage).toBe("Needs escorts through the ice.");
    expect(doc!.discoveries).toHaveLength(1);
    expect(doc!.discoveries[0]).toMatchObject({
      title: "Cracked Tuning Sheet",
      text: "Cold iron silences the bronze resonators.",
      foundAt: ["Frozen Cloister", "Choir Bellhouse"],
      opens: "Choir Organ Hall",
    });

    // Secrecy sanitizer strips villainMotive from player-visible compiled records.
    const compiled = compileAdventureJsonV1Sync({
      scenario: {
        ...doc!,
        locations: [
          ...doc!.locations,
          {
            ...doc!.locations[0]!,
            id: "loc-leak",
            name: "Debt Gallery",
            description:
              "CANARY_MOTIVE_VEIL wants the thaw to drown his debt. Public view.",
          },
        ],
      },
    });
    expect(compiled.ok).toBe(true);
    if (compiled.ok) {
      const publicLoc = compiled.package.locations.find(
        (l) => l.name === "Debt Gallery",
      );
      expect(publicLoc?.summary).not.toContain("CANARY_MOTIVE_VEIL");
      expect(compiled.package.scenes[0]?.summary).not.toContain(
        "Cantor Vael flooded",
      );
      expect(compiled.package.scenes[0]?.fieldVisibility?.body).toBe("gm-only");
      expect(compiled.package.scenes[0]?.body).toContain("Cantor Vael flooded");
    }
  });

  it("extracts escalation beats from contentSections when lore is absent", () => {
    const doc = extractScenarioFromMarkdown({
      title: "The Drowned Quay",
      summary: "Floodwaters rise beneath the harbour.",
      content: [
        "## Initial Situation",
        "**Cold Open:** Salt spray lashes Ash Pier.",
        "",
        "## Primary Objective & Pressure",
        "Seal the floodgate before midnight.",
        "",
        "## Key Locations",
        "- **Ash Pier**: Old timber dock.",
        "",
        "### Escalation & Act Beats",
        "- **Act I**: The harbour bell tolls as the outer gate jams.",
        "- **Act II**: Water floods the smuggling tunnels.",
      ].join("\n"),
    });

    expect(doc).not.toBeNull();
    expect(doc!.escalationBeats).toHaveLength(2);
    expect(doc!.escalationBeats[0]?.phase).toBe("Act I");
    expect(doc!.escalationBeats[0]?.trigger).toContain("harbour bell tolls");
    expect(doc!.escalationBeats[1]?.phase).toBe("Act II");
    expect(doc!.escalationBeats[1]?.trigger).toContain("smuggling tunnels");
  });
});
