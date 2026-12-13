import { describe, expect, it, vi } from "vitest";
import { generatorDemand } from "@codex/adventure-artwork-engine";
import { readyArtworkCatalogue } from "@codex/adventure-artwork-engine/demand";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import type {
  GeneratedDraft,
  GeneratorRunRequest,
} from "generator-engine/campaign-generator-types";
import {
  captureCampaignGeneration,
  reportCampaignArtworkDemand,
} from "./campaign-artwork-report";

function makeRequest(
  generatorId: GeneratorRunRequest["generatorId"],
  overrides: Partial<GeneratorRunRequest> = {},
): GeneratorRunRequest {
  return {
    generatorId,
    options: {},
    useAI: true,
    themeId: "fantasy",
    ...overrides,
  };
}

function makeDraft(
  sourceGeneratorId: GeneratorRunRequest["generatorId"],
  overrides: Partial<GeneratedDraft> = {},
): GeneratedDraft {
  return {
    title: "Captain Vesper",
    entityType: "character",
    summary: "A scarred watch commander.",
    lore: "### Who\nVesper watches the gate.",
    labels: [],
    sourceGeneratorId,
    templateApplied: false,
    ...overrides,
  };
}

describe("captureCampaignGeneration", () => {
  it("returns undefined for non-visual campaign generators", () => {
    expect(captureCampaignGeneration(makeRequest("rumour"))).toBeUndefined();
    expect(captureCampaignGeneration(makeRequest("quest"))).toBeUndefined();
    expect(
      captureCampaignGeneration(makeRequest("magic-item")),
    ).toBeUndefined();
  });

  it("captures all seven supported in-app generators with origin public-generator and signalKind generated", async () => {
    const ready = await readyArtworkCatalogue(seedArtwork);
    const cases: Array<{
      req: GeneratorRunRequest;
      draft: GeneratedDraft;
      expectedTypes: string[];
    }> = [
      {
        req: makeRequest("npc", {
          options: { race: "Human", role: "Guard" },
        }),
        draft: makeDraft("npc", {
          visualCues: ["female", "plague doctor", "scarred"],
        }),
        expectedTypes: ["npc"],
      },
      {
        req: makeRequest("settlement", {
          options: { type: "Town" },
        }),
        draft: makeDraft("settlement", {
          entityType: "location",
          visualCues: ["walled", "misty"],
        }),
        expectedTypes: ["location"],
      },
      {
        req: makeRequest("creature", {
          options: {
            genre: "Classic Fantasy",
            category: "Natural Beast",
            size: "Large",
          },
        }),
        draft: makeDraft("creature", {
          entityType: "creature",
          visualCues: ["wolf", "forest", "ash-covered"],
        }),
        expectedTypes: ["monster"],
      },
      {
        req: makeRequest("dungeon", {
          options: {
            purpose: "Temple & Shrine",
            currentState: "Abandoned Ruins",
          },
        }),
        draft: makeDraft("dungeon", {
          entityType: "location",
          content: "## History\nBuilt by monks.",
          lore: "",
          visualCues: ["flooded", "catacomb"],
        }),
        expectedTypes: ["location"],
      },
      {
        req: makeRequest("ship", {
          options: { genre: "Sci-Fi", role: "Freighter" },
        }),
        draft: makeDraft("ship", {
          entityType: "location",
          visualCues: ["orbital", "scarred"],
        }),
        expectedTypes: ["location"],
      },
      {
        req: makeRequest("villain", {
          options: { genre: "Horror", archetype: "Cult Leader" },
        }),
        draft: makeDraft("villain", {
          visualCues: ["male", "cultist", "hooded"],
        }),
        expectedTypes: ["npc"],
      },
      {
        req: makeRequest("business", {
          options: { genre: "Classic Fantasy" },
        }),
        draft: makeDraft("business", {
          entityType: "location",
          content: "## Identity\nA harbour tavern.",
          lore: "",
          business: {
            identity: { name: "The Salt Keg", type: "tavern" },
            leadership: { role: "innkeeper" },
          } as NonNullable<GeneratedDraft["business"]>,
        }),
        expectedTypes: ["location", "npc"],
      },
    ];

    for (const { req, draft, expectedTypes } of cases) {
      const project = captureCampaignGeneration(req)!;
      expect(project, req.generatorId).toBeDefined();
      const batch = project(draft)!;
      expect(batch, req.generatorId).toBeDefined();
      const rows = generatorDemand(ready, batch.genre, batch.subjects);
      expect(
        rows.map((r) => r.type),
        req.generatorId,
      ).toEqual(expect.arrayContaining(expectedTypes));
      for (const row of rows) {
        expect(row.origin).toBe("public-generator");
        expect(row.signalKind).toBe("generated");
      }
    }
  });

  it("blocks custom select values, text options, instructions, and vault entity names from demand and candidates", async () => {
    const ready = await readyArtworkCatalogue(seedArtwork);
    const req = makeRequest("npc", {
      themeId: "workspace",
      instructions:
        "An investigator wearing a brass mask at night near Blackwood",
      options: {
        race: "Shadowborn Custom",
        role: "Private Investigator",
        customTag: "crimson-cloak",
      },
      relationshipLabel: "ally of",
      nameSuggestion: "Kaelen Thorne",
      vaultContext: {
        themeId: "workspace",
        themeName: "Shadowreach",
        categoryLabels: [],
        applyTemplate: false,
        sourceEntity: {
          id: "src-1",
          title: "Oakhaven Guildhall",
          type: "location",
          contentExcerpt: "A guildhall in the fog.",
        },
        neighbors: [
          {
            id: "nbr-1",
            title: "Vespera Nightshade",
            type: "character",
            contentExcerpt: "Keeper of keys.",
          },
        ],
        worldSample: [
          {
            id: "w-1",
            title: "Ironspire Citadel",
            type: "location",
            contentExcerpt: "An ancient fortress.",
          },
        ],
        existingTitles: ["Ravenscroft"],
        bannedNames: ["Ashford"],
        labelSuggestions: ["lantern-bearer"],
        includedContext: ["source", "neighbors", "world", "titles", "labels"],
      },
    });
    const project = captureCampaignGeneration(req)!;
    const batch = project(
      makeDraft("npc", {
        title: "Mira Solis",
        lore: "### Who\nShe met Thorne near Silverkeep.",
        labels: ["Shadowborn Custom", "Oakhaven Guildhall"],
        visualCues: [
          "female",
          "scholar",
          "night",
          "fog",
          "plague doctor",
          "brass mask",
          "blackwood",
          "oakhaven",
          "silverkeep",
          "crimson-cloak",
          "ravenscroft",
        ],
      }),
    )!;

    // Only "plague-doctor" survives candidate extraction; every vault, instruction,
    // custom option, and mid-sentence capitalised prose token is stripped.
    expect(batch.candidates).toEqual(["plague-doctor"]);
    // Echoed reviewed words from user instructions or vault text ("night", "fog") are
    // stripped from subject fields too, never reaching knownCues.
    expect(batch.subjects[0]!.fields).not.toContain("Shadowborn Custom");
    expect(batch.subjects[0]!.fields).not.toContain("night");
    expect(batch.subjects[0]!.fields).not.toContain("fog");
    const rows = generatorDemand(ready, batch.genre, batch.subjects);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      genre: "neutral",
      requestedGenre: "neutral",
      origin: "public-generator",
      signalKind: "generated",
    });
    expect(rows[0]!.knownCues).not.toContain("night");
    expect(rows[0]!.knownCues).not.toContain("fog");
    expect(JSON.stringify(rows)).not.toMatch(
      /Shadowborn|Oakhaven|Vespera|Ironspire|Ravenscroft|Blackwood|Silverkeep|Mira|\bnight\b|\bfog\b/i,
    );
  });

  it("omits incomplete drafts lacking a title or body", () => {
    const project = captureCampaignGeneration(makeRequest("npc"))!;
    expect(project(makeDraft("npc", { title: "  " }))).toBeUndefined();
    expect(
      project(makeDraft("npc", { lore: "  ", content: "" })),
    ).toBeUndefined();
  });

  it("snapshots request options before mutation", () => {
    const req = makeRequest("npc", {
      themeId: "scifi",
      options: { race: "Human", role: "Free Trader" },
    });
    const project = captureCampaignGeneration(req)!;
    req.themeId = "fantasy";
    req.options.role = "Blacksmith";
    const batch = project(makeDraft("npc"))!;
    expect(batch.genre).toBe("scifi");
    expect(batch.subjects[0]!.fields).toContain("Free Trader");
    expect(batch.subjects[0]!.fields).not.toContain("Blacksmith");
  });

  it("delegates reporting through reportCampaignArtworkDemand with AbortSignal", async () => {
    const report = vi.fn(async () => {});
    const batch = captureCampaignGeneration(
      makeRequest("npc", { options: { race: "Human", role: "Guard" } }),
    )!(makeDraft("npc", { visualCues: ["scarred"] }))!;
    const run = {};
    const controller = new AbortController();
    await reportCampaignArtworkDemand(run, batch, controller.signal, {
      report,
    });
    expect(report).toHaveBeenCalledWith(run, batch, controller.signal);
  });
});
