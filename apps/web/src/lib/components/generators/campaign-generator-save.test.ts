import { describe, expect, it, vi } from "vitest";
import { generateBusinessLocal } from "generator-engine/business-local";
import { generateMagicSystemLocal } from "generator-engine/public-magic-system";
import { generateOneShotLocal } from "generator-engine/public-one-shot";
import type { GeneratedDraft } from "generator-engine/campaign-generator-types";
import {
  CampaignGeneratorSaver,
  type CampaignSaveContext,
} from "./campaign-generator-save";

const draft: GeneratedDraft = {
  title: "Harbour",
  summary: "A harbour",
  content: "Chronicle",
  lore: "Secret",
  labels: ["place"],
  entityType: "location",
  sourceGeneratorId: "settlement",
  templateApplied: false,
};

function setup() {
  const deps = {
    vault: {
      activeVaultId: "vault-1" as string | null,
      entities: {
        target: { title: "  Nearby  " },
        source: { title: "Source" },
        saved: { title: "Harbour" },
      },
      selectedEntityId: null as string | null,
      createEntity: vi.fn(async () => "created"),
      addConnection: vi.fn(async () => {}),
      bulkDelete: vi.fn(async () => ({ failedIds: [], cancelledIds: [] })),
    },
    layoutUIStore: { mainViewMode: "graph", isMobile: false },
    revisionService: { pendingDraft: null as unknown },
    saveBusinessToVault: vi.fn(async () => ({ businessId: "business" })),
    saveMagicSystemToVault: vi.fn(async () => ({
      systemId: "magic-system-id",
      institutionId: "inst-id",
      resourceId: "res-id",
    })),
    saveOneShotToVault: vi.fn(async () => ({
      noteId: "one-shot-note-id",
      createdNpcIds: {},
      createdLocationIds: {},
      linkedEntityIds: ["source"],
    })),
    materialiseOneShotToVault: vi.fn(async () => ({
      rootEntityId: "one-shot-note-id",
      rootTitle: "Renamed One-Shot",
      adventureLabel: "adventure:renamed-one-shot",
      packageId: "one-shot-pkg-1",
      packageHash: "hash-1",
      createdCount: 5,
      reusedCount: 0,
      edgesCreated: 4,
      edgesSkipped: 0,
      hiddenCount: 3,
      warnings: [],
      reusedEntityIds: [],
      createdEntityIds: ["one-shot-note-id"],
    })),
    savePointCrawlToVault: vi.fn(async () => ({ overviewNoteId: "overview" })),
    openSavedEntityInEditor: vi.fn(),
    publishGeneratedSaved: vi.fn(),
    systemClock: { now: () => 123 },
    blobToFile: vi.fn(() => new File([], "map.png")),
    entityMapLinkingService: { linkImageToEntity: vi.fn(async () => {}) },
    themeStore: { worldThemeId: "workspace" },
    autoAttachGeneratedPortrait: vi.fn(async () => ({
      attached: false,
      reason: "unsupported-generator",
    })),
  };
  const service = {
    saveDraft: vi.fn(async () => ({
      entityId: "saved",
      relationshipCreated: true,
    })),
  };
  const saver = new CampaignGeneratorSaver(
    deps as unknown as ConstructorParameters<typeof CampaignGeneratorSaver>[0],
  );
  const context: CampaignSaveContext = {
    workflow: {
      launchMode: "contextual",
      sourceEntityId: "source",
      prefillDate: { year: 1, month: 2, day: 3 },
    },
    businessExistingTitles: new Map(),
  };
  return { deps, saver, context, service };
}

describe("campaign generator saving", () => {
  it("creates a skeleton, skips self/source/unmatched connections and stages the generated content", async () => {
    const { deps, saver, context, service } = setup();
    deps.vault.addConnection.mockRejectedValueOnce(
      new Error("already connected"),
    );
    await saver.save(
      {
        ...draft,
        connections: [
          { targetTitle: "NEARBY", relationship: "" },
          { targetTitle: "Source", relationship: "knows" },
          { targetTitle: "Harbour", relationship: "knows" },
          { targetTitle: "Unknown", relationship: "knows" },
          { targetTitle: "Nearby", relationship: "visits" },
        ],
      },
      true,
      context,
      service,
    );
    expect(service.saveDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({
          summary: "",
          content: undefined,
          lore: "",
          sourceEntityId: "source",
          relationshipLabel: "related",
        }),
        createRelationship: true,
        start_date: context.workflow.prefillDate,
      }),
    );
    expect(deps.vault.addConnection.mock.calls).toEqual([
      ["saved", "target", "related"],
      ["saved", "target", "visits"],
    ]);
    expect(deps.revisionService.pendingDraft).toEqual(
      expect.objectContaining({
        entityId: "saved",
        chronicle: "A harbour",
        lore: "Secret",
        timestamp: 123,
        deleteOnDiscard: true,
        generatorSessionCommit: true,
      }),
    );
    expect(deps.openSavedEntityInEditor).toHaveBeenCalledWith(
      "saved",
      "Harbour",
      expect.objectContaining({ isFocusMode: false }),
    );
    expect(deps.publishGeneratedSaved).toHaveBeenCalledOnce();
  });

  it("propagates persistence failure without recording a save or opening the editor", async () => {
    const { deps, saver, context, service } = setup();
    service.saveDraft.mockRejectedValueOnce(new Error("disk full"));
    await expect(saver.save(draft, false, context, service)).rejects.toThrow(
      "disk full",
    );
    expect(deps.publishGeneratedSaved).not.toHaveBeenCalled();
    expect(deps.openSavedEntityInEditor).not.toHaveBeenCalled();
    expect(deps.revisionService.pendingDraft).toBeNull();
  });

  it("links the star system diagram in preference to the constellation and opens in focus mode", async () => {
    const { deps, saver, context, service } = setup();
    const blob = new Blob(["png"]);
    context.exportStarSystem = vi.fn(async () => blob);
    context.exportConstellation = vi.fn(async () => blob);
    deps.layoutUIStore.mainViewMode = "focus";
    await saver.save(
      {
        ...draft,
        bodies: [{}] as GeneratedDraft["bodies"],
        pattern: { stars: [{}] } as GeneratedDraft["pattern"],
      },
      false,
      context,
      service,
    );
    expect(context.exportStarSystem).toHaveBeenCalledOnce();
    expect(context.exportConstellation).not.toHaveBeenCalled();
    expect(deps.entityMapLinkingService.linkImageToEntity).toHaveBeenCalledWith(
      expect.any(File),
      "Harbour Map",
      "saved",
    );
    expect(deps.openSavedEntityInEditor).toHaveBeenCalledWith(
      "saved",
      "Harbour",
      expect.objectContaining({ isFocusMode: true }),
    );
  });

  it("keeps the save when a constellation export or journal publication fails", async () => {
    const { deps, saver, context, service } = setup();
    const logger = vi.spyOn(console, "error").mockImplementation(() => {});
    context.exportConstellation = vi.fn(async () => {
      throw new Error("rasterisation failed");
    });
    deps.publishGeneratedSaved.mockImplementation(() => {
      throw new Error("journal unavailable");
    });
    await saver.save(
      { ...draft, pattern: { stars: [{}] } as GeneratedDraft["pattern"] },
      false,
      context,
      service,
    );
    expect(
      deps.entityMapLinkingService.linkImageToEntity,
    ).not.toHaveBeenCalled();
    expect(deps.openSavedEntityInEditor).toHaveBeenCalledOnce();
    logger.mockRestore();
  });

  it("passes business choices to the transactional save and honours graph navigation", async () => {
    const { deps, saver, context, service } = setup();
    context.options = {
      businessChoices: { tickedPersonIds: [] },
      openInGraph: true,
    };
    await saver.save(
      { ...draft, business: generateBusinessLocal({}) },
      false,
      context,
      service,
    );
    expect(deps.saveBusinessToVault).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(Object),
      context.options.businessChoices,
    );
    expect(deps.vault.selectedEntityId).toBe("business");
    expect(deps.layoutUIStore.mainViewMode).toBe("visualization");
    expect(service.saveDraft).not.toHaveBeenCalled();
    expect(deps.revisionService.pendingDraft).toBeNull();
  });

  it("passes selected point-crawl nodes and source relationship, skipping an empty diagram export", async () => {
    const { deps, saver, context, service } = setup();
    context.options = { selectedNodeIds: ["one"] };
    context.exportPointCrawl = vi.fn(async () => null);
    await saver.save(
      { ...draft, pointCrawl: {} as NonNullable<GeneratedDraft["pointCrawl"]> },
      true,
      context,
      service,
    );
    expect(deps.savePointCrawlToVault).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(Object),
      expect.objectContaining({
        selectedNodeIds: ["one"],
        sourceEntityId: "source",
        createSourceRelationship: true,
      }),
    );
    expect(deps.vault.selectedEntityId).toBe("overview");
    expect(
      deps.entityMapLinkingService.linkImageToEntity,
    ).not.toHaveBeenCalled();
    expect(deps.openSavedEntityInEditor).toHaveBeenCalledWith(
      "overview",
      "Harbour",
      expect.any(Object),
    );
    expect(service.saveDraft).not.toHaveBeenCalled();
  });

  it("does not select an entity or publish success when a point-crawl save fails", async () => {
    const { deps, saver, context, service } = setup();
    deps.savePointCrawlToVault.mockRejectedValueOnce(new Error("write failed"));
    await expect(
      saver.save(
        {
          ...draft,
          pointCrawl: {} as NonNullable<GeneratedDraft["pointCrawl"]>,
        },
        false,
        context,
        service,
      ),
    ).rejects.toThrow("write failed");
    expect(deps.vault.selectedEntityId).toBeNull();
    expect(deps.publishGeneratedSaved).not.toHaveBeenCalled();
  });

  it("saves magic-system drafts through saveMagicSystemToVault with reviewed title edits", async () => {
    const { deps, saver, context, service } = setup();
    const out = generateMagicSystemLocal({
      genre: "Classic Fantasy",
      designApproach: "Hard (Explicit Rules & Limits)",
    });
    context.options = {
      magicSystemChoices: {
        saveInstitution: true,
        saveResource: true,
        renames: {},
        sourceTicked: true,
        sourceLabel: "practised in",
      },
    };
    await saver.save(
      {
        ...draft,
        type: "note",
        entityType: "note",
        title: "Renamed Tradition",
        labels: ["custom-magic-tag"],
        magicSystem: out.magicSystem,
      } as unknown as GeneratedDraft,
      false,
      context,
      service,
    );
    expect(deps.saveMagicSystemToVault).toHaveBeenCalledWith(
      expect.objectContaining({
        system: expect.objectContaining({
          title: "Renamed Tradition",
          labels: expect.arrayContaining(["magic-system", "custom-magic-tag"]),
        }),
        source: expect.objectContaining({ entityId: "source" }),
      }),
      expect.any(Object),
      context.options.magicSystemChoices,
    );
    expect(deps.vault.selectedEntityId).toBe("magic-system-id");
    expect(deps.openSavedEntityInEditor).toHaveBeenCalledWith(
      "magic-system-id",
      "Renamed Tradition",
      expect.any(Object),
    );
    expect(service.saveDraft).not.toHaveBeenCalled();
  });

  it("invokes autoAttachGeneratedPortrait on standard save and never fails if portrait matching rejects", async () => {
    const { deps, saver, context, service } = setup();
    const npcDraft: GeneratedDraft = {
      title: "Kaelen",
      summary: "An elf merchant",
      content: "Body",
      lore: "Secret",
      labels: ["merchant"],
      entityType: "character",
      sourceGeneratorId: "npc",
      templateApplied: false,
    };

    await saver.save(
      npcDraft,
      false,
      {
        ...context,
        themeId: "fantasy",
        generatorOptions: { race: "Elf", role: "Merchant" },
      },
      service,
    );

    expect(deps.autoAttachGeneratedPortrait).toHaveBeenCalledWith({
      entityId: "saved",
      title: "Kaelen",
      entityType: "character",
      labels: ["merchant"],
      sourceGeneratorId: "npc",
      themeId: "fantasy",
      options: { race: "Elf", role: "Merchant" },
    });

    deps.autoAttachGeneratedPortrait.mockRejectedValueOnce(new Error("boom"));
    await expect(
      saver.save(npcDraft, false, context, service),
    ).resolves.toBeUndefined();
    expect(deps.openSavedEntityInEditor).toHaveBeenCalledTimes(2);
  });

  it("routes default saveOneShot through saveOneShotToVault and honours unchecked items, skip actions, and renames", async () => {
    const { deps, saver, context, service } = setup();
    const { saveOneShotToVault: realLegacySave } = await vi.importActual<
      typeof import("#lib/services/generators/one-shot-vault-save.js")
    >("#lib/services/generators/one-shot-vault-save.js");
    deps.saveOneShotToVault.mockImplementation(realLegacySave as never);

    const out = generateOneShotLocal({ durationHours: 3 });
    const skippedNpc = out.oneShot!.npcs[0]!;
    const tickedNpc = out.oneShot!.npcs[1]!;
    const uncheckedNpc = out.oneShot!.npcs[2];
    const uncheckedLoc = out.oneShot!.scenes[0]!.location;
    const uncheckedLocId = `loc:${uncheckedLoc.trim().toLowerCase()}`;

    (deps.vault.entities as Record<string, unknown>)["matched-npc-id"] = {
      id: "matched-npc-id",
      title: skippedNpc.name,
      type: "character",
    };

    const createdTitles: Array<{ type: string; title: string; kind?: string }> =
      [];
    let seq = 0;
    deps.vault.createEntity.mockImplementation(
      async (type: string, title: string, data?: { kind?: string }) => {
        seq += 1;
        createdTitles.push({ type, title, kind: data?.kind });
        return `created-${seq}`;
      },
    );

    context.requestVaultId = "vault-1";
    context.options = {
      oneShotChoices: {
        noteTitle: "Renamed Legacy One-Shot",
        gmOnly: true,
        sourceTicked: true,
        createTicks: {
          [tickedNpc.id]: true,
          ...(uncheckedNpc ? { [uncheckedNpc.id]: false } : {}),
          [uncheckedLocId]: false,
        },
        matchActions: {
          [skippedNpc.id]: "skip",
        },
        renames: {
          [tickedNpc.id]: "Renamed Legacy Companion",
        },
      },
    };

    const outcome = await saver.save(
      {
        ...draft,
        title: out.title,
        entityType: "note",
        sourceGeneratorId: "one-shot",
        oneShot: out.oneShot,
      },
      true,
      context,
      service,
    );

    expect(outcome).toBeUndefined();
    expect(deps.materialiseOneShotToVault).not.toHaveBeenCalled();
    expect(deps.saveOneShotToVault).toHaveBeenCalledOnce();
    expect(createdTitles).toEqual([
      {
        type: "note",
        title: "Renamed Legacy One-Shot",
        kind: "one-shot",
      },
      {
        type: "character",
        title: "Renamed Legacy Companion",
        kind: undefined,
      },
    ]);
    if (uncheckedNpc) {
      expect(createdTitles.map((c) => c.title)).not.toContain(
        uncheckedNpc.name,
      );
    }
    expect(createdTitles.map((c) => c.title)).not.toContain(uncheckedLoc);
    expect(deps.vault.addConnection).toHaveBeenCalledWith(
      "created-1",
      "source",
      "related",
      undefined,
    );
    expect(deps.vault.addConnection).toHaveBeenCalledWith(
      "created-1",
      "created-2",
      "features",
      undefined,
    );
    expect(
      deps.vault.addConnection.mock.calls.some(
        ([, target]) => target === "matched-npc-id",
      ),
    ).toBe(false);
    expect(deps.vault.selectedEntityId).toBe("created-1");
    expect(deps.openSavedEntityInEditor).toHaveBeenCalledWith(
      "created-1",
      "Renamed Legacy One-Shot",
      expect.any(Object),
    );
  });

  it("saves one-shot drafts through materialiseOneShotToVault when useGraphMaterialiser is true", async () => {
    const { deps, saver, context, service } = setup();
    const out = generateOneShotLocal({ durationHours: 3 });
    context.requestVaultId = "vault-1";
    context.oneShotPackageId = "one-shot-pinned-1";
    context.useGraphMaterialiser = true;
    context.options = {
      oneShotChoices: {
        noteTitle: "Renamed One-Shot",
        gmOnly: true,
        sourceTicked: true,
      },
    };
    const outcome = await saver.save(
      {
        ...draft,
        title: out.title,
        entityType: "note",
        sourceGeneratorId: "one-shot",
        oneShot: out.oneShot,
      },
      true,
      context,
      service,
    );

    expect(outcome).toMatchObject({
      rootEntityId: "one-shot-note-id",
      rootTitle: "Renamed One-Shot",
      adventureLabel: "adventure:renamed-one-shot",
    });
    expect(deps.saveOneShotToVault).not.toHaveBeenCalled();
    expect(deps.materialiseOneShotToVault).toHaveBeenCalledWith(
      out.oneShot,
      expect.objectContaining({
        source: expect.objectContaining({ entityId: "source" }),
        choices: expect.objectContaining({
          noteTitle: "Renamed One-Shot",
          packageId: "one-shot-pinned-1",
          requestVaultId: "vault-1",
          sourceTicked: true,
        }),
      }),
    );
    expect(deps.vault.selectedEntityId).toBe("one-shot-note-id");
    expect(deps.openSavedEntityInEditor).toHaveBeenCalledWith(
      "one-shot-note-id",
      "Renamed One-Shot",
      expect.any(Object),
    );
    expect(service.saveDraft).not.toHaveBeenCalled();

    deps.openSavedEntityInEditor.mockClear();
    deps.vault.selectedEntityId = null;
    await saver.save(
      {
        ...draft,
        title: out.title,
        entityType: "note",
        sourceGeneratorId: "one-shot",
        oneShot: out.oneShot,
      },
      true,
      { ...context, deferNavigation: true },
      service,
    );
    expect(deps.openSavedEntityInEditor).not.toHaveBeenCalled();
    expect(deps.vault.selectedEntityId).toBeNull();
  });

  it("refuses to save a one-shot when the active vault changed since generation (useGraphMaterialiser: true)", async () => {
    const { deps, saver, context, service } = setup();
    const { materialiseOneShotToVault: realMaterialise } =
      await vi.importActual<
        typeof import("#lib/services/generators/one-shot-materialise-save.js")
      >("#lib/services/generators/one-shot-materialise-save.js");
    deps.materialiseOneShotToVault.mockImplementation(realMaterialise as never);
    deps.vault.activeVaultId = "vault-2";
    context.requestVaultId = "vault-1";
    context.useGraphMaterialiser = true;
    const out = generateOneShotLocal({ durationHours: 3 });

    await expect(
      saver.save(
        {
          ...draft,
          title: out.title,
          entityType: "note",
          sourceGeneratorId: "one-shot",
          oneShot: out.oneShot,
        },
        false,
        context,
        service,
      ),
    ).rejects.toThrow(/World changed/);
    expect(deps.vault.createEntity).not.toHaveBeenCalled();
    expect(deps.publishGeneratedSaved).not.toHaveBeenCalled();
  });

  it("never reads vault.entities when active vault switched before saveOneShot (Finding 6)", async () => {
    const { deps, saver, context, service } = setup();
    const entitiesSpy = vi.fn(() => ({
      "vault-b-npc": { title: "Vault B Secret NPC", type: "character" },
    }));
    Object.defineProperty(deps.vault, "entities", {
      get: entitiesSpy,
      configurable: true,
    });
    deps.vault.activeVaultId = "vault-2";
    context.requestVaultId = "vault-1";
    const out = generateOneShotLocal({ durationHours: 3 });

    await expect(
      saver.save(
        {
          ...draft,
          title: out.title,
          entityType: "note",
          sourceGeneratorId: "one-shot",
          oneShot: out.oneShot,
        },
        false,
        context,
        service,
      ),
    ).rejects.toThrow(/World changed/);

    await expect(
      saver.save(
        {
          ...draft,
          title: out.title,
          entityType: "note",
          sourceGeneratorId: "one-shot",
          oneShot: out.oneShot,
        },
        false,
        { ...context, useGraphMaterialiser: true },
        service,
      ),
    ).rejects.toThrow(/World changed/);

    expect(entitiesSpy).not.toHaveBeenCalled();
    expect(deps.saveOneShotToVault).not.toHaveBeenCalled();
    expect(deps.materialiseOneShotToVault).not.toHaveBeenCalled();
  });

  it("cleans up created entities in requestVaultId handle when active vault switches mid-save without deleting from Vault B (useGraphMaterialiser: true)", async () => {
    const { deps, saver, context, service } = setup();
    const { materialiseOneShotToVault: realMaterialise } =
      await vi.importActual<
        typeof import("#lib/services/generators/one-shot-materialise-save.js")
      >("#lib/services/generators/one-shot-materialise-save.js");
    deps.materialiseOneShotToVault.mockImplementation(realMaterialise as never);

    const removeEntryA = vi.fn(async () => {});
    const removeEntryB = vi.fn(async () => {});
    const vaultAHandle = {
      name: "vault-1",
      removeEntry: removeEntryA,
    } as unknown as FileSystemDirectoryHandle;
    const vaultBHandle = {
      name: "vault-2",
      removeEntry: removeEntryB,
    } as unknown as FileSystemDirectoryHandle;
    const getSpecificVaultHandle = vi.fn(async (vaultId: string) =>
      vaultId === "vault-1" ? vaultAHandle : vaultBHandle,
    );
    (deps.vault as Record<string, unknown>).getSpecificVaultHandle =
      getSpecificVaultHandle;

    deps.vault.createEntity.mockImplementationOnce(async () => {
      deps.vault.activeVaultId = "vault-2";
      return "note-created-in-v1";
    });
    context.requestVaultId = "vault-1";
    context.useGraphMaterialiser = true;
    const out = generateOneShotLocal({ durationHours: 3 });

    await expect(
      saver.save(
        {
          ...draft,
          title: out.title,
          entityType: "note",
          sourceGeneratorId: "one-shot",
          oneShot: out.oneShot,
        },
        false,
        context,
        service,
      ),
    ).rejects.toThrow(/Active vault changed|World changed/);

    expect(getSpecificVaultHandle).toHaveBeenCalledWith("vault-1");
    expect(removeEntryA).toHaveBeenCalledWith("note-created-in-v1.md", {
      recursive: true,
    });
    expect(removeEntryB).not.toHaveBeenCalled();
    expect(deps.vault.bulkDelete).not.toHaveBeenCalled();
  });
});
