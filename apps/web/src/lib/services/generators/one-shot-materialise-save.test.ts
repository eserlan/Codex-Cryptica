/** @vitest-environment node */

import { describe, expect, it, vi } from "vitest";
import { generateOneShotLocal } from "generator-engine";
import type { OneShotAdventure } from "generator-engine/one-shot-types";
import type { ExistingEntitySummary } from "@codex/adventure-engine/materialiser";
import {
  AdventureGraphMaterialiser,
  IncompleteMaterialisationRollbackError,
  type AdventureMaterialiserVaultGateway,
} from "#lib/services/adventure/adventure-graph-materialiser.js";
import { createEntity as createVaultEntity } from "#lib/stores/vault/entities.js";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import {
  attachContextualSourceEdge,
  bridgeLegacyMatchActionsToConfirmedReuse,
  buildOneShotMaterialisePlan,
  buildOneShotParentCandidates,
  materialiseOneShotToVault,
} from "./one-shot-materialise-save";

function seeded(seed = 31): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleOneShot(): OneShotAdventure {
  const out = generateOneShotLocal(
    {
      durationHours: 3,
      genre: "Classic Fantasy",
      emphasis: "Investigation / mystery",
      premise: "Lanterns fail along the tide wall.",
    },
    seeded(),
  );
  return {
    ...out.oneShot!,
    title: "The Tidewall Lanterns",
    briefing: {
      ...out.oneShot!.briefing,
      secret: "GM_ONLY_SECRET_TIDAL_GATE",
    },
  };
}

function toSummary(entity: LocalEntity): ExistingEntitySummary {
  return {
    id: entity.id,
    type: entity.type,
    title: entity.title,
    kind: entity.kind,
    aliases: entity.aliases,
    labels: entity.labels,
    parent: entity.parent,
    visibility: entity.visibility,
    connections: entity.connections,
    adventureSource: entity.adventureSource,
  };
}

function createMockVault(
  initialEntities: Record<string, LocalEntity> = {},
  initialVaultId: string | null = "vault-a",
) {
  const entities: Record<string, LocalEntity> = { ...initialEntities };
  let activeVaultId: string | null = initialVaultId;

  const createEntity = vi.fn(
    async (
      type: LocalEntity["type"],
      title: string,
      data: Partial<LocalEntity> = {},
    ) => {
      const created = createVaultEntity(title, type, data, entities);
      entities[created.id] = created;
      return created.id;
    },
  );
  const addConnection = vi.fn(
    async (
      sourceId: string,
      targetId: string,
      type: string,
      label?: string,
      strength = 1,
      options?: { hidden?: boolean },
    ) => {
      const src = entities[sourceId];
      if (!src) return false;
      src.connections = [
        ...(src.connections ?? []),
        {
          target: targetId,
          type,
          strength,
          ...(label !== undefined ? { label } : {}),
          ...(options?.hidden ? { hidden: true } : {}),
        },
      ];
      return true;
    },
  );
  const updateEntity = vi.fn(
    async (
      id: string,
      updates: { labels?: string[]; connections?: LocalEntity["connections"] },
    ) => {
      const target = entities[id];
      if (!target) return false;
      entities[id] = {
        ...target,
        ...(updates.labels !== undefined ? { labels: updates.labels } : {}),
        ...(updates.connections !== undefined
          ? { connections: updates.connections }
          : {}),
      };
      return true;
    },
  );
  const bulkDelete = vi.fn(async (ids: string[]) => {
    for (const id of ids) delete entities[id];
    return { failedIds: [], cancelledIds: [] };
  });

  const gateway: AdventureMaterialiserVaultGateway = {
    get activeVaultId() {
      return activeVaultId;
    },
    get entities() {
      return entities;
    },
    createEntity,
    addConnection,
    updateEntity,
    bulkDelete,
    flushPendingSaves: vi.fn(async () => {}),
  };

  return {
    gateway,
    entities,
    spies: { createEntity, addConnection, updateEntity, bulkDelete },
    setActiveVaultId: (id: string | null) => {
      activeVaultId = id;
    },
  };
}

describe("one-shot-materialise-save", () => {
  it("materialises a full one-shot graph with root adventure kind, labels, children, provenance, and zero LLM calls", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const adventure = sampleOneShot();
      const v = createMockVault();

      const outcome = await materialiseOneShotToVault(adventure, {
        vault: v.gateway,
        choices: {
          packageId: "one-shot-pkg-1",
          noteTitle: "The Lantern Reckoning",
          requestVaultId: "vault-a",
        },
      });

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(outcome.rootTitle).toBe("The Lantern Reckoning");
      expect(outcome.adventureLabel).toBe("adventure:the-lantern-reckoning");
      expect(outcome.packageId).toBe("one-shot-pkg-1");
      expect(outcome.packageHash).toMatch(/^[a-f0-9]{64}$/);
      expect(outcome.createdCount).toBeGreaterThan(4);
      expect(outcome.reusedCount).toBe(0);
      expect(outcome.edgesCreated).toBeGreaterThan(0);

      const root = v.entities[outcome.rootEntityId]!;
      expect(root.type).toBe("note");
      expect(root.kind).toBe("adventure");
      expect(root.labels).toContain("one-shot");
      expect(root.labels).toContain("adventure:the-lantern-reckoning");
      expect(root.visibility).toBe("hidden");
      expect(root.adventureSource?.packageId).toBe("one-shot-pkg-1");
      expect(root.adventureSource?.sourceFormat).toBe("one-shot/v1");
      expect(root.adventureSource?.sourceRole).toBe("root");

      const all = Object.values(v.entities);
      const briefing = all.find((e) => e.kind === "gm-briefing");
      const endings = all.find((e) => e.kind === "ending");
      const scenes = all.filter((e) => e.kind === "scene");
      expect(briefing?.parent).toBe(root.id);
      expect(briefing?.lore).toMatch(/GM\\?_ONLY\\?_SECRET\\?_TIDAL\\?_GATE/);
      expect(endings?.parent).toBe(root.id);
      expect(scenes).toHaveLength(adventure.scenes.length);
      for (const scene of scenes) {
        expect(scene.parent).toBe(root.id);
      }
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("reuses entities idempotently on retry with pinned packageId (even after edits) and separates distinct one-shots sharing a title", async () => {
    const adventure = sampleOneShot();
    const v = createMockVault();

    const first = await materialiseOneShotToVault(adventure, {
      vault: v.gateway,
      choices: { packageId: "one-shot-session-1" },
    });
    const initialTotal = Object.keys(v.entities).length;

    // Simulate retrying after a partial failure left the root and scenes in the vault
    const removedIds = Object.values(v.entities)
      .filter((e) => e.kind === "gm-briefing" || e.kind === "ending")
      .map((e) => e.id);
    for (const id of removedIds) delete v.entities[id];

    const retry = await materialiseOneShotToVault(adventure, {
      vault: v.gateway,
      choices: { packageId: "one-shot-session-1" },
    });
    expect(retry.rootEntityId).toBe(first.rootEntityId);
    expect(retry.adventureLabel).toBe("adventure:the-tidewall-lanterns");
    expect(retry.createdCount).toBe(removedIds.length);
    expect(retry.reusedCount).toBe(initialTotal - removedIds.length);
    expect(Object.keys(v.entities)).toHaveLength(initialTotal);

    const distinctSecond = await materialiseOneShotToVault(adventure, {
      vault: v.gateway,
      choices: { packageId: "one-shot-session-2" },
    });
    expect(distinctSecond.rootEntityId).not.toBe(first.rootEntityId);
    expect(distinctSecond.adventureLabel).toBe(
      "adventure:the-tidewall-lanterns-2",
    );
    expect(distinctSecond.createdCount).toBe(initialTotal);

    // Even after editing a field before retry, pinned packageId still reuses the same root without duplicating
    const editedRetry = await materialiseOneShotToVault(
      {
        ...adventure,
        briefing: {
          ...adventure.briefing,
          hook: "Edited hook before retry.",
        },
      },
      {
        vault: v.gateway,
        choices: { packageId: "one-shot-session-1" },
      },
    );
    expect(editedRetry.rootEntityId).toBe(first.rootEntityId);
  });

  it("supports parentId defaulting, explicit override, vault root override, and INVALID_PARENT guard", async () => {
    const adventure = sampleOneShot();
    const parentLoc = createVaultEntity(
      "Grey Quay",
      "location",
      { id: "loc-grey-quay" },
      {},
    );
    const altFolder = createVaultEntity(
      "Harbour Arc",
      "note",
      { id: "note-arc" },
      {},
    );

    const contextualDefault = await buildOneShotMaterialisePlan(adventure, {
      existingEntities: [toSummary(parentLoc), toSummary(altFolder)],
      source: { entityId: parentLoc.id, entityType: "location" },
      choices: { packageId: "p-1" },
    });
    expect(contextualDefault.ok).toBe(true);
    if (!contextualDefault.ok) return;
    const defaultRoot = contextualDefault.plan.nodes.find(
      (n) => n.nodeKey === contextualDefault.plan.rootNodeKey,
    );
    expect(defaultRoot?.parentEntityId).toBe(parentLoc.id);

    const explicitRootNull = await buildOneShotMaterialisePlan(adventure, {
      existingEntities: [toSummary(parentLoc)],
      source: { entityId: parentLoc.id, entityType: "location" },
      choices: { packageId: "p-2", parentId: null },
    });
    expect(explicitRootNull.ok).toBe(true);
    if (!explicitRootNull.ok) return;
    const rootAtRoot = explicitRootNull.plan.nodes.find(
      (n) => n.nodeKey === explicitRootNull.plan.rootNodeKey,
    );
    expect(rootAtRoot?.parentEntityId).toBeUndefined();

    const invalidPlan = await buildOneShotMaterialisePlan(adventure, {
      existingEntities: [toSummary(parentLoc)],
      choices: { packageId: "p-3", parentId: "deleted-parent" },
    });
    expect(invalidPlan.ok).toBe(false);
    if (!invalidPlan.ok) {
      expect(invalidPlan.errors[0]?.code).toBe("INVALID_PARENT");
    }

    const v = createMockVault({ [parentLoc.id]: parentLoc });
    await expect(
      materialiseOneShotToVault(adventure, {
        vault: v.gateway,
        choices: { packageId: "p-3", parentId: "deleted-parent" },
      }),
    ).rejects.toThrow(/parent/i);
    expect(v.spies.createEntity).not.toHaveBeenCalled();
  });

  it("builds spoiler-safe parent candidates sorted by title", () => {
    const visibleLoc = createVaultEntity(
      "Zebra Pier",
      "location",
      { id: "loc-z", visibility: "visible" },
      {},
    );
    const alphaNote = createVaultEntity(
      "Alpha District",
      "note",
      { id: "note-a", visibility: "visible" },
      {},
    );
    const hiddenEntity = createVaultEntity(
      "Cult Sanctum",
      "location",
      { id: "loc-h", visibility: "hidden", labels: ["hidden"] },
      {},
    );
    const labelledHidden = createVaultEntity(
      "Secret Cellar",
      "location",
      { id: "loc-lh", visibility: "visible", labels: ["hidden"] },
      {},
    );
    const raw = {
      [visibleLoc.id]: visibleLoc,
      [alphaNote.id]: alphaNote,
      [hiddenEntity.id]: hiddenEntity,
      [labelledHidden.id]: labelledHidden,
    };

    expect(
      buildOneShotParentCandidates(raw, { spoilerShielded: true }).map(
        (c) => c.title,
      ),
    ).toEqual(["Alpha District", "Zebra Pier"]);
    expect(
      buildOneShotParentCandidates(raw, { spoilerShielded: false }).map(
        (c) => c.title,
      ),
    ).toEqual([
      "Alpha District",
      "Cult Sanctum",
      "Secret Cellar",
      "Zebra Pier",
    ]);
  });

  it("attaches atomic contextual source edge, deduplicates, warns on missing source, and rolls back on edge failure", async () => {
    const adventure = sampleOneShot();
    const sourceLoc = createVaultEntity(
      "Grey Quay",
      "location",
      { id: "loc-quay", visibility: "visible" },
      {},
    );
    const v = createMockVault({ [sourceLoc.id]: sourceLoc });

    const outcome = await materialiseOneShotToVault(adventure, {
      vault: v.gateway,
      source: { entityId: sourceLoc.id, entityType: "location" },
      choices: {
        packageId: "p-ctx-1",
        sourceTicked: true,
        sourceLabel: "set in",
      },
    });
    const root = v.entities[outcome.rootEntityId]!;
    expect(root.parent).toBe(sourceLoc.id);
    expect(root.connections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          target: sourceLoc.id,
          type: "located_in",
          label: "set in",
          hidden: true,
        }),
      ]),
    );

    // Missing source entity omits edge with warning instead of failing save
    const missingSourcePlan = await buildOneShotMaterialisePlan(adventure, {
      existingEntities: [],
      source: { entityId: "deleted-source", entityType: "location" },
      choices: { packageId: "p-ctx-missing", sourceTicked: true },
    });
    expect(missingSourcePlan.ok).toBe(true);
    if (!missingSourcePlan.ok) return;
    expect(
      missingSourcePlan.plan.edges.some(
        (e) => e.targetEntityId === "deleted-source",
      ),
    ).toBe(false);
    expect(missingSourcePlan.plan.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "REUSED_ENTITY_EDGE_SKIPPED",
          entityId: "deleted-source",
        }),
      ]),
    );

    // Deduplicates identical root -> source edge
    const deduped = attachContextualSourceEdge(
      missingSourcePlan.plan,
      { entityId: sourceLoc.id, entityType: "location" },
      [toSummary(sourceLoc)],
      { sourceTicked: true, sourceLabel: "set in" },
    );
    const onceCount = deduped.edges.length;
    const twice = attachContextualSourceEdge(
      deduped,
      { entityId: sourceLoc.id, entityType: "location" },
      [toSummary(sourceLoc)],
      { sourceTicked: true, sourceLabel: "set in" },
    );
    expect(twice.edges).toHaveLength(onceCount);

    // Rollback on failure cleans up all created entities including root
    const vFail = createMockVault({ [sourceLoc.id]: sourceLoc });
    vFail.spies.addConnection.mockResolvedValue(false);
    await expect(
      materialiseOneShotToVault(adventure, {
        vault: vFail.gateway,
        source: { entityId: sourceLoc.id, entityType: "location" },
        choices: { packageId: "p-ctx-fail", sourceTicked: true },
      }),
    ).rejects.toThrow();
    expect(Object.keys(vFail.entities)).toEqual([sourceLoc.id]);
  });

  it("supports explicit confirmedReuse and bridges legacy matchActions without merging ambiguous duplicates", async () => {
    const adventure = sampleOneShot();
    const npc0 = adventure.npcs[0]!;
    const loc0 = adventure.scenes[0]!.location;
    const existingNpc = createVaultEntity(
      npc0.name,
      "character",
      { id: "existing-npc-0", labels: ["ally"], content: "Kept NPC bio" },
      {},
    );
    const existingLoc = createVaultEntity(
      loc0,
      "location",
      { id: "existing-loc-0", content: "Kept loc bio" },
      {},
    );
    const dupA = createVaultEntity(
      adventure.npcs[1]!.name,
      "character",
      { id: "dup-a" },
      {},
    );
    const dupB = createVaultEntity(
      adventure.npcs[1]!.name,
      "character",
      { id: "dup-b" },
      {},
    );

    const summaries = [
      toSummary(existingNpc),
      toSummary(existingLoc),
      toSummary(dupA),
      toSummary(dupB),
    ];

    // Unconfirmed ambiguous matches stay "create"
    const unconfirmed = await buildOneShotMaterialisePlan(adventure, {
      existingEntities: summaries,
      choices: { packageId: "p-ambig" },
    });
    expect(unconfirmed.ok).toBe(true);
    if (!unconfirmed.ok) return;
    expect(unconfirmed.plan.reusedEntities).toHaveLength(0);
    expect(unconfirmed.plan.ambiguities.length).toBeGreaterThanOrEqual(2);

    // Bridge maps explicit "link" on ambiguous-title, skips ambiguous-duplicate and "create"
    const bridged = bridgeLegacyMatchActionsToConfirmedReuse(
      {
        [npc0.id]: "link",
        [`loc:${loc0.toLowerCase()}`]: "link",
        [adventure.npcs[1]!.id]: "link",
      },
      unconfirmed.plan.matchDecisions,
    );
    expect(bridged[npc0.id]).toBe(existingNpc.id);
    expect(Object.values(bridged)).toContain(existingLoc.id);
    expect(bridged[adventure.npcs[1]!.id]).toBeUndefined();

    const viaLegacy = await buildOneShotMaterialisePlan(adventure, {
      existingEntities: summaries,
      choices: {
        packageId: "p-ambig",
        matchActions: {
          [npc0.id]: "link",
          [`loc:${loc0.toLowerCase()}`]: "link",
        },
      },
    });
    expect(viaLegacy.ok).toBe(true);
    if (!viaLegacy.ok) return;
    expect(viaLegacy.plan.reusedEntities.map((r) => r.entityId)).toEqual(
      expect.arrayContaining([existingNpc.id, existingLoc.id]),
    );

    // Explicit confirmedReuse overrides legacy matchActions
    const v = createMockVault({
      [existingNpc.id]: existingNpc,
      [existingLoc.id]: existingLoc,
    });
    const outcome = await materialiseOneShotToVault(adventure, {
      vault: v.gateway,
      choices: {
        packageId: "p-confirmed",
        confirmedReuse: { [npc0.id]: existingNpc.id },
        matchActions: { [`loc:${loc0.toLowerCase()}`]: "link" },
      },
    });
    expect(outcome.reusedEntityIds).toEqual([existingNpc.id]);
    expect(outcome.addedLabels).toEqual([
      { entityId: existingNpc.id, labels: [outcome.adventureLabel] },
    ]);
    expect(v.entities[existingNpc.id]?.content).toBe("Kept NPC bio");
    expect(v.entities[existingNpc.id]?.labels).toContain(
      outcome.adventureLabel,
    );
  });

  it("keeps gm-briefing and endings hidden even when gmOnly is false", async () => {
    const adventure = sampleOneShot();
    const v = createMockVault();

    const outcome = await materialiseOneShotToVault(adventure, {
      vault: v.gateway,
      choices: { packageId: "p-vis", gmOnly: false },
    });

    const root = v.entities[outcome.rootEntityId]!;
    expect(root.visibility).toBe("visible");
    const briefing = Object.values(v.entities).find(
      (e) => e.kind === "gm-briefing",
    )!;
    const endings = Object.values(v.entities).find((e) => e.kind === "ending")!;
    expect(briefing.visibility).toBe("hidden");
    expect(briefing.labels).toContain("hidden");
    expect(endings.visibility).toBe("hidden");
    expect(endings.labels).toContain("hidden");
  });

  it("rejects validation errors, dynamic import failures, aborts, mid-save vault switches, and IncompleteMaterialisationRollbackError", async () => {
    const adventure = sampleOneShot();
    const invalidAdventure: OneShotAdventure = {
      ...adventure,
      endings: [adventure.endings[0]!],
    };
    const v = createMockVault();

    const invalidPlan = await buildOneShotMaterialisePlan(invalidAdventure, {
      existingEntities: [],
    });
    expect(invalidPlan.ok).toBe(false);
    await expect(
      materialiseOneShotToVault(invalidAdventure, { vault: v.gateway }),
    ).rejects.toThrow();
    expect(v.spies.createEntity).not.toHaveBeenCalled();

    // Dynamic import failure
    await expect(
      materialiseOneShotToVault(adventure, {
        vault: v.gateway,
        deps: {
          loadMaterialiser: async () => {
            throw new Error("Offline chunk missing");
          },
        },
      }),
    ).rejects.toThrow("Offline chunk missing");
    expect(v.spies.createEntity).not.toHaveBeenCalled();

    // Pre-aborted signal
    const preAborted = new AbortController();
    preAborted.abort(new DOMException("Cancelled", "AbortError"));
    await expect(
      materialiseOneShotToVault(adventure, {
        vault: v.gateway,
        choices: { signal: preAborted.signal },
      }),
    ).rejects.toThrow(/Cancelled|Aborted/);
    expect(v.spies.createEntity).not.toHaveBeenCalled();

    // Mid-save abort triggers rollback
    const midAbort = new AbortController();
    v.spies.createEntity.mockImplementationOnce(async (type, title, data) => {
      const created = createVaultEntity(title, type, data, v.entities);
      v.entities[created.id] = created;
      midAbort.abort();
      return created.id;
    });
    await expect(
      materialiseOneShotToVault(adventure, {
        vault: v.gateway,
        choices: { packageId: "p-abort", signal: midAbort.signal },
      }),
    ).rejects.toThrow();
    expect(Object.keys(v.entities)).toHaveLength(0);

    // Pre-save vault switch never reads vault.entities
    const entitiesSpy = vi.fn(() => ({}));
    const switchedVault = {
      ...v.gateway,
      activeVaultId: "vault-b",
      get entities() {
        return entitiesSpy();
      },
    };
    await expect(
      materialiseOneShotToVault(adventure, {
        vault: switchedVault,
        choices: { requestVaultId: "vault-a" },
      }),
    ).rejects.toThrow(/World changed/);
    expect(entitiesSpy).not.toHaveBeenCalled();

    // Incomplete rollback error surfaces clearly
    const vRollbackFail = createMockVault();
    vRollbackFail.spies.addConnection.mockResolvedValue(false);
    vRollbackFail.spies.bulkDelete.mockResolvedValue({
      failedIds: ["stuck-id"],
      cancelledIds: [],
    });
    await expect(
      materialiseOneShotToVault(adventure, {
        vault: vRollbackFail.gateway,
        deps: { materialiser: new AdventureGraphMaterialiser() },
        choices: { packageId: "p-rb-fail" },
      }),
    ).rejects.toBeInstanceOf(IncompleteMaterialisationRollbackError);
  });
});
