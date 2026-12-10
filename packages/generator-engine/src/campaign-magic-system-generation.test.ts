import { describe, expect, it, vi } from "vitest";
import { CampaignGeneratorService } from "./campaign-generator-service";
import { getDefaultInstruction } from "./campaign-generator-registry";
import type { AIGeneratorGateway } from "./campaign-generator-types";

function makeService(gateway?: AIGeneratorGateway) {
  return new CampaignGeneratorService({
    aiGateway: gateway,
    aiPolicy: { isEnabled: Boolean(gateway), isAvailable: Boolean(gateway) },
    vaultGateway: {
      createEntity: vi.fn().mockResolvedValue({ id: "created-1" }),
      createRelationship: vi.fn().mockResolvedValue(undefined),
    },
  });
}

describe("campaign-magic-system-generation", () => {
  it("uses AI output and carries magicSystem document through mapOutputToDraft", async () => {
    const service = makeService({
      complete: vi.fn().mockResolvedValue(
        JSON.stringify({
          title: "Glass-Salt Cant",
          summary: "Salt-lens crafters bind heat into brittle harbour wards.",
          content: "## Overview & Sensory Signature\nSalt crystals whistle.",
          lore: "### At a Glance\nGM notes.",
          institution: {
            title: "Harbour Lens Guild",
            publicRole: "Stamps coastal prisms.",
            internalTension: "Apprentices dispute prism pricing.",
            secret:
              "Guild masters quietly sell flawed salt lenses to smugglers.",
            relationshipLabel: "regulated by",
          },
          resource: {
            title: "Brine-Grown Prisms",
            entityType: "item",
            description: "Cloudy hexagonal lenses.",
            scarcityOrAccess: "Seasonally harvested.",
            gmSecret: "Overwintered prisms crack after four storms.",
            relationshipLabel: "channels",
          },
          labels: ["coastal"],
        }),
      ),
    });

    const draft = await service.generateDraft({
      generatorId: "magic-system",
      options: { designApproach: "Hard (Explicit Rules & Limits)" },
      useAI: true,
      themeId: "fantasy",
    });

    expect(draft.title).toBe("Glass-Salt Cant");
    expect(draft.entityType).toBe("note");
    expect(draft.magicSystem?.institution.title).toBe("Harbour Lens Guild");
    expect(draft.magicSystem?.resource.title).toBe("Brine-Grown Prisms");
  });

  it("falls back to coherent local generation when AI returns invalid JSON or a banned title", async () => {
    const service = makeService({
      complete: vi.fn().mockResolvedValue("{ invalid json"),
    });

    const draft = await service.generateDraft({
      generatorId: "magic-system",
      options: { designApproach: "Soft (Mysterious, Atmospheric & Unbounded)" },
      useAI: true,
      themeId: "fantasy",
    });

    expect(draft.title.length).toBeGreaterThan(0);
    expect(draft.magicSystem?.rigidity).toBe("soft");
    expect(draft.magicSystem?.institution.title).toBeTruthy();

    const bannedService = makeService({
      complete: vi.fn().mockResolvedValue(
        JSON.stringify({
          title: "Alden Tradition",
          content: "Prose",
          lore: "GM notes",
        }),
      ),
    });
    const nonBannedDraft = await bannedService.generateDraft({
      generatorId: "magic-system",
      options: {},
      useAI: true,
      themeId: "fantasy",
      vaultContext: {
        categoryLabels: [],
        applyTemplate: false,
        neighbors: [],
        worldSample: [],
        existingTitles: ["Alden Tradition"],
        labelSuggestions: [],
        includedContext: [],
      },
    });
    expect(nonBannedDraft.title).not.toBe("Alden Tradition");
  });

  it("keeps the default brief out of the draft but keeps typed instructions", async () => {
    const generate = (instructions: string) =>
      makeService().generateDraft({
        generatorId: "magic-system",
        options: {},
        instructions,
        useAI: false,
        themeId: "fantasy",
      });

    const untouched = await generate(getDefaultInstruction("magic-system"));
    expect(untouched.content).not.toContain("Campaign Integration Note");

    const typed = await generate("The salt harbours are burning");
    expect(typed.content).toContain("The salt harbours are burning");
  });

  it("does not send the default brief to the model as campaign context", async () => {
    const complete = vi.fn().mockResolvedValue("{ invalid json");

    await makeService({ complete }).generateDraft({
      generatorId: "magic-system",
      options: {},
      instructions: getDefaultInstruction("magic-system"),
      useAI: true,
      themeId: "fantasy",
    });

    // Once, as the instruction every generator sends; not again as context.
    expect(complete).toHaveBeenCalled();
    expect(
      complete.mock.calls[0][0].split(getDefaultInstruction("magic-system")),
    ).toHaveLength(2);
  });
});
