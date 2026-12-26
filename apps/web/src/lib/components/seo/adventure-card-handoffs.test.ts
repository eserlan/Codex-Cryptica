import { describe, expect, it } from "vitest";
import {
  ADVENTURE_HANDOFF_PARAM_KEYS,
  MAX_ADVENTURE_HANDOFF_CONTEXT,
  buildAdventureHandoffPath,
  buildAdventureLocationHandoffContext,
  buildAdventureNpcHandoffContext,
  enrichLocationCards,
  enrichNpcCards,
  extractAdventureHandoffSource,
  parseAdventureHandoffParams,
  parseAdventureLocationCards,
  parseAdventureNpcCards,
  resolveEncounterTone,
  resolveHandoffTheme,
  type AdventureHandoffSource,
} from "./adventure-card-handoffs";

const BASE_SOURCE: AdventureHandoffSource = {
  title: "The Sunken Floodgate",
  summary: "A coastal lock fails as rival salvage crews converge.",
  genre: "scifi",
  tone: "Tense & High Stakes",
  coldOpen: "Salt spray lashes Ash Pier as the warning bell tolls twice.",
  primaryObjective: "Reach Tide Vault and seal the floodgate before midnight.",
};

describe("adventure-card-handoffs", () => {
  describe("parseAdventureLocationCards", () => {
    it("parses 4-beat, legacy, and Horizon location cards while preserving rawMarkdown", () => {
      const body = [
        "- **Ash Pier**: Flooded timber wharf.",
        "  - **Set-Piece / Hazard:** Slick oil fires drift across the pilings.",
        "  - **Way In:** Locked; needs Brass Tide-Key",
        "  - **Connections:** Lantern Gate, Tide Vault",
        "  - **Leverage:** Dockhands strike unless paid.",
        "  - **Dilemma:** Burn the pier or flood the cellars.",
        "- **[Horizon — Act 2] Lantern Gate**: Sea-gate watchtower awaiting play expansion.",
        "  - **Hook:** Toll bell swings wildly.",
        "  - **Stakes:** Gate seals permanently.",
        "  - **Gate:** Watchman cipher.",
        "  - **Faction:** Dock Guild",
        "- **Old Boathouse**: Sagging river shed.",
        "  - **Role:** Smuggler staging post.",
        "  - **Relation:** Watchers avoid it after dark.",
      ].join("\n");

      const cards = parseAdventureLocationCards(body);
      expect(cards).toHaveLength(3);

      expect(cards[0]).toMatchObject({
        name: "Ash Pier",
        description: "Flooded timber wharf.",
        hazard: "Slick oil fires drift across the pilings.",
        wayIn: "Locked; needs Brass Tide-Key",
        connections: "Lantern Gate, Tide Vault",
        leverage: "Dockhands strike unless paid.",
        dilemma: "Burn the pier or flood the cellars.",
      });
      expect(cards[0]!.rawMarkdown).toContain(
        "- **Ash Pier**: Flooded timber wharf.",
      );
      expect(cards[0]!.rawMarkdown).toContain(
        "  - **Way In:** Locked; needs Brass Tide-Key",
      );

      expect(cards[1]).toMatchObject({
        name: "Lantern Gate",
        isHorizon: true,
        act: 2,
        description: "Sea-gate watchtower awaiting play expansion.",
        hook: "Toll bell swings wildly.",
        stakes: "Gate seals permanently.",
        gate: "Watchman cipher.",
        factionOwner: "Dock Guild",
      });

      expect(cards[2]).toMatchObject({
        name: "Old Boathouse",
        description: "Sagging river shed.",
        role: "Smuggler staging post.",
        relation: "Watchers avoid it after dark.",
      });
    });

    it("ignores bullets inside fenced code blocks and handles unclosed fences", () => {
      const body = [
        "- **Signal Tower**: Rusted relay mast.",
        "  ```md",
        "  - **Fake Card**: Should not split.",
        "  ```",
        "- **Relay Bunker**: Sealed concrete vault.",
        "  ```txt",
        "  unclosed fence line",
      ].join("\n");

      const cards = parseAdventureLocationCards(body);
      expect(cards).toHaveLength(2);
      expect(cards[0]!.name).toBe("Signal Tower");
      expect(cards[0]!.rawMarkdown).toContain("- **Fake Card**");
      expect(cards[1]!.name).toBe("Relay Bunker");
    });

    it("returns empty array for empty or prose-only sections", () => {
      expect(parseAdventureLocationCards("")).toEqual([]);
      expect(
        parseAdventureLocationCards(
          "A sprawling harbour district battered by storm surges.",
        ),
      ).toEqual([]);
    });
  });

  describe("parseAdventureNpcCards", () => {
    it("parses 4-beat, legacy Secret & Leverage, multi-line secrets, and Horizon NPC cards", () => {
      const body = [
        "- **Harbourmaster Pell**: Iron-voiced port official.",
        "  - **Drive & Faction:** Control salvage | Operates at Ash Pier | Opposes Dock Guild",
        "  - **Active Move:** Locks the north slipway.",
        "  - **Secret:** Forged the salvage charter himself.",
        "    Second line of secret details.",
        "  - **Leverage:** Owes sixty sovereigns to the Dock Guild.",
        "  - **Dilemma:** Burn the pier or face audit.",
        "- **Captain Marrow**: Tide-runner.",
        "  - **Secret & Leverage:** Holds the stolen Tide-Key. | Leverage: Needs naval clearance.",
        "- **[Horizon — Act 3] Guild Factor**: Shadow broker.",
        "  - **Hook:** Demands an audience.",
        "  - **Stakes:** Dock embargo.",
        "  - **Faction:** Dock Guild",
      ].join("\n");

      const cards = parseAdventureNpcCards(body);
      expect(cards).toHaveLength(3);

      expect(cards[0]).toMatchObject({
        name: "Harbourmaster Pell",
        role: "Iron-voiced port official.",
        agenda: "Control salvage",
        operatesAt: "Ash Pier",
        opposes: "Dock Guild",
        tactic: "Locks the north slipway.",
        secret:
          "Forged the salvage charter himself. Second line of secret details.",
        leverage: "Owes sixty sovereigns to the Dock Guild.",
        dilemma: "Burn the pier or face audit.",
      });

      expect(cards[1]).toMatchObject({
        name: "Captain Marrow",
        role: "Tide-runner.",
        secret: "Holds the stolen Tide-Key.",
        leverage: "Needs naval clearance.",
      });

      expect(cards[2]).toMatchObject({
        name: "Guild Factor",
        isHorizon: true,
        act: 3,
        role: "Shadow broker.",
        hook: "Demands an audience.",
        stakes: "Dock embargo.",
        factionOwner: "Dock Guild",
      });
    });

    it("treats legacy Secret & Leverage without a Leverage split as entirely secret", () => {
      const body = [
        "- **Agent Vex**: Dockyard informant.",
        "  - **Secret & Leverage:** Works for the Admiralty.",
      ].join("\n");

      const cards = parseAdventureNpcCards(body);
      expect(cards[0]!.secret).toBe("Works for the Admiralty.");
      expect(cards[0]!.leverage).toBeUndefined();
    });
  });

  describe("scenario enrichment", () => {
    it("enriches location and NPC cards case-insensitively while respecting hideGmSpoilers", () => {
      const locCards = enrichLocationCards(
        parseAdventureLocationCards("- **Ash Pier**: Flooded wharf."),
        [
          {
            name: "ash pier",
            hazard: "Falling crane booms",
            gatedBy: "Harbour Seal",
            connectsTo: ["Lantern Gate", "Tide Vault"],
          },
        ],
      );
      expect(locCards[0]).toMatchObject({
        hazard: "Falling crane booms",
        wayIn: "Locked; needs Harbour Seal",
        connections: "Lantern Gate, Tide Vault",
      });

      const npcMarkdown = "- **Harbourmaster Pell**: Port commander.";
      const npcHints = [
        {
          name: "harbourmaster pell",
          agenda: "Hide guild shortfall",
          tactic: "Bribes customs inspectors",
          operatesAt: "Ash Pier",
          opposes: "Captain Marrow",
          secret: "NPC_SECRET_CANARY",
          leverage: "Needs naval clearance",
        },
      ];

      const hiddenNpcs = enrichNpcCards(
        parseAdventureNpcCards(npcMarkdown),
        npcHints,
        { hideGmSpoilers: true },
      );
      expect(hiddenNpcs[0]!.agenda).toBe("Hide guild shortfall");
      expect(hiddenNpcs[0]!.secret).toBeUndefined();

      const visibleNpcs = enrichNpcCards(
        parseAdventureNpcCards(npcMarkdown),
        npcHints,
        { hideGmSpoilers: false },
      );
      expect(visibleNpcs[0]!.secret).toBe("NPC_SECRET_CANARY");
    });
  });

  describe("theme and tone mappers", () => {
    it("normalizes canonical theme labels and IDs and returns empty string for unknown", () => {
      expect(resolveHandoffTheme("fantasy")).toBe("Classic Fantasy");
      expect(resolveHandoffTheme("scifi_light")).toBe("Sci-Fi / Space Opera");
      expect(resolveHandoffTheme("cosmic_horror")).toBe("Cosmic Horror");
      expect(resolveHandoffTheme("apocalyptic")).toBe("Post-Apocalyptic");
      expect(resolveHandoffTheme("Sci-Fi / Space Opera")).toBe(
        "Sci-Fi / Space Opera",
      );
      expect(resolveHandoffTheme("classic-fantasy")).toBe("Classic Fantasy");
      expect(resolveHandoffTheme("Unknown Genre XYZ")).toBe("");
      expect(resolveHandoffTheme("")).toBe("");
      expect(resolveHandoffTheme(undefined)).toBe("");
    });

    it("maps adventure tones to encounterConfig.tones and returns empty string when unmapped", () => {
      expect(resolveEncounterTone("Tense & High Stakes")).toBe("Tense");
      expect(resolveEncounterTone("Dark & Morally Ambiguous")).toBe(
        "Mysterious",
      );
      expect(resolveEncounterTone("Paranoid & Isolated")).toBe("Mysterious");
      expect(resolveEncounterTone("Bleak & Survivalist")).toBe("Desperate");
      expect(resolveEncounterTone("Whimsical & Folkloric")).toBe("Strange");
      expect(resolveEncounterTone("Political & Intrigue-Heavy")).toBe("Tense");
      expect(resolveEncounterTone("Hostile & Relentless")).toBe("Hostile");
      expect(resolveEncounterTone("Humorous & Light")).toBe("Humorous");
      expect(resolveEncounterTone("Totally Unmapped Tone")).toBe("");
      expect(resolveEncounterTone("")).toBe("");
    });
  });

  describe("context builders, spoiler safety, and truncation", () => {
    it("includes NPC secret when hideGmSpoilers is false and strips it completely when true", () => {
      const npc = parseAdventureNpcCards(
        [
          "- **Captain Marrow**: Tide-runner.",
          "  - **Drive & Faction:** Secure the lock | Operates at Ash Pier | Opposes Pell",
          "  - **Secret & Leverage:** SECRET_CANARY_TOKEN | Leverage: Needs naval clearance.",
        ].join("\n"),
      )[0]!;

      const visibleContext = buildAdventureNpcHandoffContext(npc, BASE_SOURCE, {
        hideGmSpoilers: false,
      });
      expect(visibleContext).toContain("[Adventure NPC]");
      expect(visibleContext).toContain("Captain Marrow");
      expect(visibleContext).toContain("Needs naval clearance.");
      expect(visibleContext).toContain("SECRET_CANARY_TOKEN");

      const shieldedContext = buildAdventureNpcHandoffContext(
        npc,
        BASE_SOURCE,
        { hideGmSpoilers: true },
      );
      expect(shieldedContext).toContain("Captain Marrow");
      expect(shieldedContext).toContain("Needs naval clearance.");
      expect(shieldedContext).not.toContain("SECRET_CANARY_TOKEN");
    });

    it("never copies adventure-level GM twists into any handoff payload", () => {
      const poisonedSource = {
        ...BASE_SOURCE,
        hiddenTruth: "FORBIDDEN_HIDDEN_TRUTH",
        villainMotive: "FORBIDDEN_VILLAIN_MOTIVE",
        midpointTurn: "FORBIDDEN_MIDPOINT_TURN",
        gmNote: "FORBIDDEN_GM_NOTE",
        initialSituation: "FORBIDDEN_INITIAL_SITUATION",
      } as AdventureHandoffSource;

      const extracted = extractAdventureHandoffSource(
        {
          title: "Poisoned Test",
          summary: "Player summary.",
          adventureScenario: {
            genre: "Classic Fantasy",
            tone: "Tense & High Stakes",
            lockedTruth: {
              coldOpen: "Player cold open.",
              primaryObjective: "Player objective.",
              hiddenTruth: "FORBIDDEN_HIDDEN_TRUTH",
              villainMotive: "FORBIDDEN_VILLAIN_MOTIVE",
              midpointTurn: "FORBIDDEN_MIDPOINT_TURN",
              initialSituation: "FORBIDDEN_GM_NOTE",
            } as NonNullable<
              Parameters<typeof extractAdventureHandoffSource>[0]
            >["adventureScenario"] extends infer S
              ? S extends { lockedTruth?: infer LT }
                ? LT
                : never
              : never,
          },
        },
        "Classic Fantasy",
      )!;

      const npc = parseAdventureNpcCards(
        "- **Pell**: Dock chief.\n  - **Secret:** NPC_OWN_SECRET",
      )[0]!;
      const loc = parseAdventureLocationCards(
        "- **Ash Pier**: Flooded wharf.\n  - **Set-Piece / Hazard:** Fire.",
      )[0]!;

      const npcCtx = buildAdventureNpcHandoffContext(npc, extracted, {
        hideGmSpoilers: false,
      });
      const encCtx = buildAdventureLocationHandoffContext(
        loc,
        poisonedSource,
        "encounter",
      );
      const dunCtx = buildAdventureLocationHandoffContext(
        loc,
        poisonedSource,
        "dungeon-generator",
      );

      for (const ctx of [npcCtx, encCtx, dunCtx]) {
        expect(ctx).not.toContain("FORBIDDEN_HIDDEN_TRUTH");
        expect(ctx).not.toContain("FORBIDDEN_VILLAIN_MOTIVE");
        expect(ctx).not.toContain("FORBIDDEN_MIDPOINT_TURN");
        expect(ctx).not.toContain("FORBIDDEN_GM_NOTE");
        expect(ctx).not.toContain("FORBIDDEN_INITIAL_SITUATION");
      }
      expect(npcCtx).toContain("NPC_OWN_SECRET");
      expect(encCtx).not.toContain("NPC_OWN_SECRET");
      expect(dunCtx).not.toContain("NPC_OWN_SECRET");
    });

    it("bounds context strings to <= 1800 characters while prioritizing card fields over premise", () => {
      const longSummary = "S".repeat(2500);
      const longObjective = "O".repeat(1200);
      const npc = parseAdventureNpcCards(
        [
          "- **Harbourmaster Pell**: Port commander.",
          "  - **Drive & Faction:** Control salvage | Operates at Ash Pier",
          "  - **Secret:** KEEP_THIS_SECRET",
        ].join("\n"),
      )[0]!;

      const boundedNpc = buildAdventureNpcHandoffContext(
        npc,
        {
          ...BASE_SOURCE,
          summary: longSummary,
          primaryObjective: longObjective,
        },
        { hideGmSpoilers: false },
      );

      expect(boundedNpc.length).toBeLessThanOrEqual(
        MAX_ADVENTURE_HANDOFF_CONTEXT,
      );
      expect(boundedNpc).toContain("[Adventure NPC]");
      expect(boundedNpc).toContain("Harbourmaster Pell");
      expect(boundedNpc).toContain("KEEP_THIS_SECRET");

      const hugeLocation = parseAdventureLocationCards(
        `- **Vault**: ${"V".repeat(2400)}`,
      )[0]!;
      const boundedLoc = buildAdventureLocationHandoffContext(
        hugeLocation,
        BASE_SOURCE,
        "encounter",
      );
      expect(boundedLoc.length).toBeLessThanOrEqual(
        MAX_ADVENTURE_HANDOFF_CONTEXT,
      );
      expect(boundedLoc.endsWith("…")).toBe(true);
    });
  });

  describe("URL path building and param round-tripping", () => {
    it("builds and parses NPC, Encounter, and Dungeon handoff URLs cleanly", () => {
      const npc = parseAdventureNpcCards(
        "- **Pell**: Port official.\n  - **Secret:** HIDDEN_SECRET",
      )[0]!;
      const loc = parseAdventureLocationCards(
        "- **Ash Pier**: Flooded wharf.\n  - **Way In:** Locked; needs Brass Key",
      )[0]!;

      const npcPath = buildAdventureHandoffPath({
        target: "npc",
        card: npc,
        source: BASE_SOURCE,
        hideGmSpoilers: true,
      });
      expect(npcPath.startsWith("generators/npc?")).toBe(true);
      const npcUrl = new URL(`https://example.com/${npcPath}`);
      expect(npcUrl.searchParams.get("npcContext")).not.toContain(
        "HIDDEN_SECRET",
      );

      const parsedNpc = parseAdventureHandoffParams("npc", npcUrl.searchParams);
      expect(parsedNpc.isAdventureHandoff).toBe(true);
      expect(parsedNpc.handoffTheme).toBe("Sci-Fi / Space Opera");
      expect(parsedNpc.npcContext).toContain("Pell");
      expect(parsedNpc.paramKeysToClean).toContain("npcContext");
      expect(parsedNpc.paramKeysToClean).toContain("handoffSource");

      const encPath = buildAdventureHandoffPath({
        target: "encounter",
        card: loc,
        source: BASE_SOURCE,
      });
      const encUrl = new URL(`https://example.com/${encPath}`);
      const parsedEnc = parseAdventureHandoffParams(
        "encounter",
        encUrl.searchParams,
      );
      expect(parsedEnc.encounterContext).toContain("Ash Pier");
      expect(parsedEnc.handoffTheme).toBe("Sci-Fi / Space Opera");
      expect(parsedEnc.handoffTone).toBe("Tense");
      expect(parsedEnc.paramKeysToClean).toContain("encounterContext");

      const dunPath = buildAdventureHandoffPath({
        target: "dungeon-generator",
        card: loc,
        source: { ...BASE_SOURCE, tone: "Unmapped Tone" },
      });
      const dunUrl = new URL(`https://example.com/${dunPath}`);
      expect(dunUrl.searchParams.has("handoffTone")).toBe(false);
      const parsedDun = parseAdventureHandoffParams(
        "dungeon-generator",
        dunUrl.searchParams,
      );
      expect(parsedDun.dungeonContext).toContain("Ash Pier");
      expect(parsedDun.handoffTheme).toBe("Sci-Fi / Space Opera");
      expect(parsedDun.handoffTone).toBe("");
    });

    it("does not mark npcContext for cleanup when handoffSource is absent (openMemberAsCharacter)", () => {
      const rosterParams = new URLSearchParams({
        npcContext: "[Faction Roster Member]\nFrom roster: Guild",
      });
      const parsed = parseAdventureHandoffParams("npc", rosterParams);
      expect(parsed.isAdventureHandoff).toBe(false);
      expect(parsed.npcContext).toContain("[Faction Roster Member]");
      expect(parsed.paramKeysToClean).toEqual([]);
      expect(ADVENTURE_HANDOFF_PARAM_KEYS).toContain("handoffSource");
    });
  });
});
