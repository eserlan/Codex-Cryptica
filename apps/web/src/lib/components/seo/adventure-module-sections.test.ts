/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import {
  ADVENTURE_SPOILER_COPY,
  ADVENTURE_SPOILER_SLUGS,
  countSectionItems,
  getIsDesktopViewport,
  hideNpcSecretsFromMarkdown,
  isAdventureSpoilerSlug,
  isStructuredAdventureMarkdown,
  parseAdventureModuleSections,
  parseAdventureRailSections,
  splitGmBriefingForDisplay,
  stripRoutesFromObjectiveBody,
  subscribeDesktopViewport,
} from "./adventure-module-sections";

const FULL_6420_CONTENT = [
  "## Initial Situation",
  "**Cold Open:** Salt spray whips across Ash Pier as the warning bell tolls twice.",
  "",
  "## Primary Objective & Pressure",
  "Reach Tide Vault and seal the floodgate before midnight.",
  "",
  "| Clock | Value |",
  "| --- | --- |",
  "| Mode | time (hours) |",
  "| Length | 8 hours |",
  "",
  "| From | To | Dir | Cost | Status |",
  "| --- | --- | --- | --- | --- |",
  "| Ash Pier | Lantern Gate | <-> | 2h | open |",
  "| Lantern Gate | Tide Vault | -> | 2h | locked (Brass Tide-Key) |",
  "",
  "*Fastest route to Tide Vault: 4 hours (4 hours spare before the 8-hour deadline).*",
  "",
  "## Adventure Hooks",
  "- **Sinking Berth**: Your cutter is chained inside the lower harbour.",
  "- **Dying Runner**: A courier presses a wax seal into your palm.",
  "",
  "## GM Briefing",
  "**GM Note:** Harbourmaster Pell cut the signal chains before dawn.",
  "",
  "**Hidden Truth:** Pell sold the sea-wall cipher to erase his guild debt.",
  "",
  "**Villain Motive:** Keep the Admiralty from auditing the drowned ledger.",
  "",
  "**Midpoint Turn:** At hour four, the outer sluice collapses and cuts off overland retreat.",
  "",
  "## Key Locations",
  "- **Ash Pier**: Flooded timber wharf.",
  "  - **Connections:** Lantern Gate",
  "- **[Horizon — Act 2] Lantern Gate**: Sea-gate watchtower awaiting play expansion.",
  "  - **Hook:** Toll bell swings wildly.",
  "  - **Stakes:** Gate seals permanently.",
  "",
  "## Important NPCs & Factions",
  "- **Harbourmaster Pell**: Iron-voiced port official.",
  "  - **Drive & Faction:** Control salvage | Operates at Ash Pier | Opposes Dock Guild",
  "  - **Active Move:** Locks the north slipway.",
  "  - **Secret:** Forged the salvage charter himself.",
  "    Second line of secret details.",
  "  - **Leverage:** Owes sixty sovereigns to the Dock Guild.",
  "  - **Dilemma:** Burn the pier or face audit.",
  "- **Runner Sola**: Rain-soaked courier.",
  "  - **Leverage:** Knows the dry sewer culvert.",
  "",
  "## Threats & Antagonists",
  "- **Rising Spring Tide**: Floods lower cellars every two hours.",
  "- **Harbour Lock-Wardens**: Armed patrol enforcing quarantine.",
  "",
  "## Clues, Secrets & Discoveries",
  "| Discovery | Found At | Opens |",
  "| --- | --- | --- |",
  "| Brass Tide-Key | Ash Pier | Tide Vault |",
  "| Smuggler Tally | Lantern Gate | — |",
  "",
  "- **Brass Tide-Key**: Found at Ash Pier; unlocks Tide Vault.",
  "- **Smuggler Tally**: Found at Lantern Gate; proves Pell's debt.",
  "",
  "### Escalation & Act Beats",
  "- **Act I (Dusk Breach)**: Bells toll as lower wharves flood.",
  "- **Act II (Sluice Collapse)**: Outer sluice gives way.",
  "",
  "### Climax Crucible",
  "- **The Flooded Vault (Tide Vault)**: Three factions clash under arcing storm-wards.",
  "",
  "### Play Updates & Table Choices",
  "- **Lantern Gate**: Party bribed the watchman.",
  "",
  "### Complications & Escalating Pressures",
  "- **Welded Bulkheads**: Pell seals the dry culvert early.",
  "",
  "### Rewards & Stakes",
  "- **Harbour Charter**: Free berth rights for a year.",
  "- **Storm Prism**: Charged arcane focus.",
  "",
  "### Possible Outcomes",
  "- **Vault Sealed**: Docks survive and Pell faces trial.",
  "- **Seawall Lost**: Lower wards drown under the tide.",
].join("\n");

describe("adventure-module-sections", () => {
  describe("slug allowlist and honest copy", () => {
    it("allows only adventure-generator and adventure-idea-generator", () => {
      expect(ADVENTURE_SPOILER_SLUGS).toEqual(
        new Set(["adventure-generator", "adventure-idea-generator"]),
      );
      expect(isAdventureSpoilerSlug("adventure-generator")).toBe(true);
      expect(isAdventureSpoilerSlug("adventure-idea-generator")).toBe(true);
      expect(isAdventureSpoilerSlug("one-shot-adventure-generator")).toBe(
        false,
      );
      expect(isAdventureSpoilerSlug("npc-generator")).toBe(false);
      expect(isAdventureSpoilerSlug(undefined)).toBe(false);
      expect(isAdventureSpoilerSlug(null)).toBe(false);
    });

    it("provides exact honest visual-only copy", () => {
      expect(ADVENTURE_SPOILER_COPY.toggleHide).toBe("Hide GM Spoilers");
      expect(ADVENTURE_SPOILER_COPY.toggleShow).toBe("Show GM Spoilers");
      expect(ADVENTURE_SPOILER_COPY.toggleHelp).toContain("Visual only");
      expect(ADVENTURE_SPOILER_COPY.toggleHelp).toContain(
        "GM Briefing and NPC secrets",
      );
      expect(ADVENTURE_SPOILER_COPY.shareReveal).toBe(
        "Reveal GM material (Spoilers)",
      );
      expect(ADVENTURE_SPOILER_COPY.shareHide).toBe("Hide GM material again");
      expect(ADVENTURE_SPOILER_COPY.shareNote).toContain("Visual only");
      expect(ADVENTURE_SPOILER_COPY.shareNote).toContain(
        "full module text is sent to this browser",
      );
    });
  });

  describe("isStructuredAdventureMarkdown", () => {
    it("detects #6420 structured adventure markdown", () => {
      expect(isStructuredAdventureMarkdown(FULL_6420_CONTENT)).toBe(true);
    });

    it("detects #6420 adventure even when GM Briefing is omitted if Adventure Hooks is top-loaded", () => {
      const noBriefing = [
        "## Initial Situation",
        "**Cold Open:** Rain hammers the roof.",
        "",
        "## Primary Objective & Pressure",
        "Rescue the hostage before dawn.",
        "",
        "## Adventure Hooks",
        "- **Missing Brother:** A plea at the tavern.",
      ].join("\n");
      expect(isStructuredAdventureMarkdown(noBriefing)).toBe(true);
    });

    it("rejects legacy ADVENTURE_DRAFT with ### Adventure Hooks and ### Hidden Truth", () => {
      const legacy = [
        "## Initial Situation",
        "**Cold Open:** Lanterns shatter.",
        "",
        "## Primary Objective & Pressure",
        "Seal the storm-anchor.",
        "",
        "## Key Locations",
        "- **Sunken Promenade**: Flooded arcades.",
        "",
        "### Hidden Truth & Midpoint Turn",
        "Harbourmaster Vael hired Marrow.",
        "",
        "### Adventure Hooks",
        "- **Sinking Pier**: Vessel trapped.",
      ].join("\n");
      expect(isStructuredAdventureMarkdown(legacy)).toBe(false);
    });

    it("rejects one-shot-adventure-generator markdown", () => {
      const oneShot = [
        "## The Premise",
        "A missing will at the harbour.",
        "",
        "## GM Briefing",
        "**What Happened:** Daxthas stole the will.",
        "",
        "## Scenes",
        "### 1. Act I: Diner (30 min, essential)",
        "",
        "## NPCs",
        "### Daxthas",
        "",
        "## Endings",
        "- **The Truth Out**",
      ].join("\n");
      expect(isStructuredAdventureMarkdown(oneShot)).toBe(false);
    });

    it("ignores headings inside fenced code blocks", () => {
      const fenced = [
        "```markdown",
        "## Initial Situation",
        "## Primary Objective & Pressure",
        "## GM Briefing",
        "```",
        "",
        "## Notes",
        "Just an example.",
      ].join("\n");
      expect(isStructuredAdventureMarkdown(fenced)).toBe(false);
    });

    it("handles empty or malformed input cleanly", () => {
      expect(isStructuredAdventureMarkdown("")).toBe(false);
      expect(isStructuredAdventureMarkdown("   \n  ")).toBe(false);
      expect(isStructuredAdventureMarkdown("```\n## Initial Situation")).toBe(
        false,
      );
    });
  });

  describe("parseAdventureModuleSections", () => {
    it("parses setup, gmBriefing, always-open, and collapsible sections with counts", () => {
      const parsed = parseAdventureModuleSections(FULL_6420_CONTENT);
      expect(parsed.setupSections.map((s) => s.key)).toEqual([
        "initial-situation",
        "primary-objective",
        "adventure-hooks",
      ]);
      expect(parsed.gmBriefing).not.toBeNull();
      expect(parsed.gmBriefing?.heading).toBe("GM Briefing");
      expect(parsed.gmBriefing?.markdown).toContain("**Hidden Truth:**");

      const bodyKeys = parsed.bodySections.map((s) => ({
        key: s.key,
        collapsible: s.collapsible,
        itemCount: s.itemCount,
      }));
      expect(bodyKeys).toEqual([
        { key: "key-locations", collapsible: false, itemCount: null },
        { key: "important-npcs", collapsible: false, itemCount: null },
        { key: "threats", collapsible: true, itemCount: 2 },
        { key: "clues-discoveries", collapsible: true, itemCount: 2 },
        { key: "escalation-beats", collapsible: true, itemCount: 2 },
        { key: "climax-crucible", collapsible: true, itemCount: 1 },
        { key: "play-updates", collapsible: true, itemCount: 1 },
        { key: "complications", collapsible: true, itemCount: 1 },
        { key: "rewards", collapsible: true, itemCount: 2 },
        { key: "outcomes", collapsible: true, itemCount: 2 },
      ]);
    });

    it("omits gmBriefing when ## GM Briefing has an empty body", () => {
      const emptyBriefing = [
        "## Initial Situation",
        "Rain falls.",
        "## Primary Objective & Pressure",
        "Survive.",
        "## Adventure Hooks",
        "- **Hook:** Urgent plea.",
        "## GM Briefing",
        "",
        "## Key Locations",
        "- **Dock**: Wet boards.",
      ].join("\n");
      const parsed = parseAdventureModuleSections(emptyBriefing);
      expect(parsed.gmBriefing).toBeNull();
      expect(parsed.bodySections.map((s) => s.key)).toEqual(["key-locations"]);
    });

    it("places Adventure Hooks in setup even if it appears after GM Briefing", () => {
      const reordered = [
        "## Initial Situation",
        "Cold open.",
        "## Primary Objective & Pressure",
        "Win.",
        "## GM Briefing",
        "**Hidden Truth:** Secret.",
        "## Adventure Hooks",
        "- **Hook 1:** Join now.",
      ].join("\n");
      const parsed = parseAdventureModuleSections(reordered);
      expect(parsed.setupSections.map((s) => s.key)).toEqual([
        "initial-situation",
        "primary-objective",
        "adventure-hooks",
      ]);
      expect(parsed.bodySections).toHaveLength(0);
    });
  });

  describe("parseAdventureRailSections", () => {
    it("marks collapsible rail sections and leaves unrecognized sections non-collapsible", () => {
      const lore = [
        "### Play Updates & Table Choices",
        "- **Act 2**: Saved the watchman.",
        "",
        "### Complications & Escalating Pressures",
        "- **Flood**: Water rises.",
        "- **Fog**: Visibility drops.",
        "",
        "### Rewards & Stakes",
        "- **Gold**: 200 gp.",
        "",
        "### Possible Outcomes",
        "- **Victory**: Town saved.",
        "",
        "### Unrecognized Table Note",
        "Keep this open.",
      ].join("\n");

      const sections = parseAdventureRailSections(lore);
      expect(
        sections.map((s) => ({
          heading: s.heading,
          collapsible: s.collapsible,
          itemCount: s.itemCount,
        })),
      ).toEqual([
        {
          heading: "Play Updates & Table Choices",
          collapsible: true,
          itemCount: 1,
        },
        {
          heading: "Complications & Escalating Pressures",
          collapsible: true,
          itemCount: 2,
        },
        { heading: "Rewards & Stakes", collapsible: true, itemCount: 1 },
        { heading: "Possible Outcomes", collapsible: true, itemCount: 1 },
        {
          heading: "Unrecognized Table Note",
          collapsible: false,
          itemCount: null,
        },
      ]);
    });
  });

  describe("splitGmBriefingForDisplay", () => {
    it("extracts GM Note, Hidden Truth, Villain Motive, and Midpoint Turn", () => {
      const fields = splitGmBriefingForDisplay(
        [
          "**GM Note:** Pell cut the chains.",
          "",
          "**Hidden Truth:** Pell sold the cipher.",
          "",
          "**Villain Motive:** Avoid audit.",
          "",
          "**Midpoint Turn:** Sluice collapses.",
        ].join("\n"),
      );
      expect(fields).toEqual({
        gmNote: "Pell cut the chains.",
        hiddenTruth: "Pell sold the cipher.",
        villainMotive: "Avoid audit.",
        midpointTurn: "Sluice collapses.",
      });
    });

    it("falls back unlabeled prose into hiddenTruth and returns empty for blank body", () => {
      expect(splitGmBriefingForDisplay("   ")).toEqual({});
      expect(splitGmBriefingForDisplay("The mayor is the traitor.")).toEqual({
        hiddenTruth: "The mayor is the traitor.",
      });
    });
  });

  describe("hideNpcSecretsFromMarkdown", () => {
    it("removes - **Secret:** and continuation lines while preserving - **Leverage:**", () => {
      const input = [
        "- **Harbourmaster Pell**: Port official.",
        "  - **Drive & Faction:** Keep peace",
        "  - **Secret:** Forged the salvage charter.",
        "    Also bribed the customs clerk.",
        "  - **Leverage:** Owes sixty sovereigns.",
        "  - **Dilemma:** Burn pier or face audit.",
      ].join("\n");

      const hidden = hideNpcSecretsFromMarkdown(input);
      expect(hidden).not.toContain("Secret");
      expect(hidden).not.toContain("Forged the salvage charter");
      expect(hidden).not.toContain("bribed the customs clerk");
      expect(hidden).toContain("**Leverage:** Owes sixty sovereigns.");
      expect(hidden).toContain("**Dilemma:** Burn pier or face audit.");
    });

    it("rewrites legacy Secret & Leverage bullets to Leverage only, or drops if no Leverage half", () => {
      const input = [
        "- **Captain Marrow**: Tide-runner.",
        "  - **Secret & Leverage:** Holds the Tide-Key. | Leverage: Needs naval clearance.",
        "- **Agent Nix**: Quiet spy.",
        "  - **Secret & Leverage:** Works for the duke.",
        "  - **Leverage:** Protects her sibling.",
      ].join("\n");

      const hidden = hideNpcSecretsFromMarkdown(input);
      expect(hidden).not.toContain("Holds the Tide-Key");
      expect(hidden).toContain("  - **Leverage:** Needs naval clearance.");
      expect(hidden).not.toContain("Works for the duke");
      expect(hidden).toContain("  - **Leverage:** Protects her sibling.");
    });
  });

  describe("stripRoutesFromObjectiveBody", () => {
    it("strips Routes pipe table and Fastest route footer while retaining objective and Clock table", () => {
      const body = [
        "Reach Tide Vault before midnight.",
        "",
        "| Clock | Value |",
        "| --- | --- |",
        "| Mode | time (hours) |",
        "| Length | 8 hours |",
        "",
        "| From | To | Dir | Cost | Status |",
        "| --- | --- | --- | --- | --- |",
        "| Ash Pier | Lantern Gate | <-> | 2h | open |",
        "",
        "*Fastest route to Tide Vault: 4 hours (4 hours spare before the 8-hour deadline).*",
      ].join("\n");

      const stripped = stripRoutesFromObjectiveBody(body);
      expect(stripped).toContain("Reach Tide Vault before midnight.");
      expect(stripped).toContain("| Clock | Value |");
      expect(stripped).toContain("| Length | 8 hours |");
      expect(stripped).not.toContain("| From | To | Dir");
      expect(stripped).not.toContain("Ash Pier");
      expect(stripped).not.toContain("Fastest route");
    });

    it("strips legacy **Routes:** prose paragraph while preserving **Clock:**", () => {
      const body = [
        "Deliver the seal.",
        "",
        "**Clock:** 6 segments until dawn.",
        "",
        "**Routes:** Ash Pier -> Lantern Gate (2h) -> Tide Vault (2h).",
        "Quickest path takes 4h.",
      ].join("\n");

      const stripped = stripRoutesFromObjectiveBody(body);
      expect(stripped).toContain("Deliver the seal.");
      expect(stripped).toContain("**Clock:** 6 segments until dawn.");
      expect(stripped).not.toContain("**Routes:**");
      expect(stripped).not.toContain("Quickest path");
    });
  });

  describe("countSectionItems", () => {
    it("counts top-level bullets and ignores indented sub-bullets", () => {
      const body = [
        "- **Item 1**: Top level.",
        "  - **Sub:** Indented.",
        "  - **Sub 2:** Indented.",
        "- **Item 2**: Second top level.",
      ].join("\n");
      expect(countSectionItems({ key: "threats", body })).toBe(2);
    });

    it("avoids double-counting Clues when both Discovery table and bullets exist", () => {
      const body = [
        "| Discovery | Found At | Opens |",
        "| --- | --- | --- |",
        "| Key | Pier | Vault |",
        "| Ledger | Gate | — |",
        "",
        "- **Key**: Found at Pier.",
        "- **Ledger**: Found at Gate.",
      ].join("\n");
      expect(countSectionItems({ key: "clues-discoveries", body })).toBe(2);
    });

    it("counts Discovery table rows when Clues has no prose bullets", () => {
      const body = [
        "| Discovery | Found At | Opens |",
        "| --- | --- | --- |",
        "| Key | Pier | Vault |",
        "| Ledger | Gate | — |",
        "| Seal | Vault | — |",
      ].join("\n");
      expect(countSectionItems({ key: "clues-discoveries", body })).toBe(3);
    });

    it("returns null for prose-only sections", () => {
      expect(
        countSectionItems({
          key: "outcomes",
          body: "The harbour stands or falls based on the party's choice.",
        }),
      ).toBeNull();
    });
  });

  describe("viewport helpers", () => {
    it("defaults to desktop-open during SSR when window is undefined", () => {
      vi.stubGlobal("window", undefined);
      try {
        expect(getIsDesktopViewport()).toBe(true);
        const cb = vi.fn();
        const unsub = subscribeDesktopViewport(cb);
        expect(cb).toHaveBeenCalledWith(true);
        unsub();
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("defaults to desktop-open when window.matchMedia is missing", () => {
      const orig = window.matchMedia;
      // @ts-expect-error testing missing matchMedia
      window.matchMedia = undefined;
      try {
        expect(getIsDesktopViewport()).toBe(true);
        const cb = vi.fn();
        const unsub = subscribeDesktopViewport(cb);
        expect(cb).toHaveBeenCalledWith(true);
        unsub();
      } finally {
        window.matchMedia = orig;
      }
    });

    it("subscribes to matchMedia changes and supports legacy addListener fallback", () => {
      const orig = window.matchMedia;
      let listener: (() => void) | null = null;
      let matches = true; // < 1024px (mobile)
      window.matchMedia = vi.fn().mockImplementation(() => ({
        get matches() {
          return matches;
        },
        addListener: (fn: () => void) => {
          listener = fn;
        },
        removeListener: vi.fn(),
      }));

      try {
        expect(getIsDesktopViewport()).toBe(false);
        const cb = vi.fn();
        const unsub = subscribeDesktopViewport(cb);
        expect(cb).toHaveBeenLastCalledWith(false);
        matches = false; // >= 1024px (desktop)
        listener?.();
        expect(cb).toHaveBeenLastCalledWith(true);
        unsub();
      } finally {
        window.matchMedia = orig;
      }
    });
  });
});
