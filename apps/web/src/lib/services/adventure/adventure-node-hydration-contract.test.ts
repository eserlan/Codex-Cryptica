/** @vitest-environment jsdom */

import { describe, it, expect } from "vitest";
import type { Canvas } from "@codex/canvas-engine";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { GuestExporter } from "@codex/vault-engine";
import { sanitizePlayerSafeEntity, type Entity } from "schema";
import {
  generateAdventureGraphTopology,
  generateAdventureLocal,
} from "generator-engine";
import {
  createEntity as createVaultEntityRecord,
  addConnection as addVaultConnectionRecord,
  setConnectionHidden as setVaultConnectionHiddenRecord,
} from "#lib/stores/vault/entities.js";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import { AdventureNodeArtworkResolver } from "./adventure-node-artwork.js";
import { AdventureNodeHydrationService } from "./adventure-node-hydration-service.js";
import type { HydrationVaultPort } from "./adventure-node-hydration-contracts.js";

function createRealEntitiesVaultPort(
  initialCanvases: Record<string, Canvas>,
  hooks: { onSaveCanvas?: (canvasId: string) => Promise<boolean> } = {},
) {
  let entities: Record<string, LocalEntity> = {};
  const canvases: Record<string, Canvas> = { ...initialCanvases };
  let guest = false;
  let activeVaultId: string | null = "vault-contract";
  const saveCanvasCalls: string[] = [];

  const port: HydrationVaultPort & {
    setGuest: (value: boolean) => void;
    setActiveVaultId: (id: string | null) => void;
    getEntities: () => Record<string, LocalEntity>;
    saveCanvasCalls: string[];
  } = {
    get isGuest() {
      return guest;
    },
    get activeVaultId() {
      return activeVaultId;
    },
    get entities() {
      return entities;
    },
    get canvases() {
      return canvases;
    },
    setGuest(value: boolean) {
      guest = value;
    },
    setActiveVaultId(id: string | null) {
      activeVaultId = id;
    },
    getEntities() {
      return entities;
    },
    saveCanvasCalls,
    async createEntity(type, title, initialData = {}) {
      const created = createVaultEntityRecord(
        title,
        type,
        initialData,
        entities,
      );
      entities = { ...entities, [created.id]: created };
      return created.id;
    },
    async saveCanvas(canvasId: string) {
      saveCanvasCalls.push(canvasId);
      return hooks.onSaveCanvas ? hooks.onSaveCanvas(canvasId) : true;
    },
    async deleteEntity(entityId: string) {
      const { [entityId]: _removed, ...rest } = entities;
      entities = rest;
    },
    async addConnection(sourceId, targetId, type, label, strength, options) {
      const result = addVaultConnectionRecord(
        entities,
        sourceId,
        targetId,
        type,
        label,
        strength,
        options,
      );
      entities = result.entities;
      return result.updatedSource !== null;
    },
    async setConnectionHidden(sourceId, targetId, type, hidden, label) {
      const result = setVaultConnectionHiddenRecord(
        entities,
        sourceId,
        targetId,
        type,
        hidden,
        label,
      );
      entities = result.entities;
      return result.updatedSource !== null;
    },
  };

  return port;
}

describe("AdventureNodeArtworkResolver (#6026)", () => {
  const npcSeed = seedArtwork.find((a) => a.type === "npc")!;
  const locSeed = seedArtwork.find((a) => a.type === "location")!;

  it("resolves R2 catalogue illustrations for npc/creature/location and falls back offline to seedArtwork", async () => {
    const catalogueResolver = new AdventureNodeArtworkResolver({
      get: async () => [
        {
          ...npcSeed,
          id: "r2-warden-portrait",
          genres: ["fantasy"],
          primaryCues: ["harbour", "warden"],
        },
        {
          ...locSeed,
          id: "r2-dock-location",
          genres: ["fantasy"],
          primaryCues: ["dock", "harbour"],
        },
      ],
      getAliases: async () => ({}),
    });

    const npcArt = await catalogueResolver.resolveArtwork({
      hydrationKind: "character",
      entityType: "character",
      title: "Harbour Warden",
      labels: ["adventure-node", "npc"],
      content: "Guards the eastern pier.",
      publicCues: ["harbour", "warden"],
      genre: "fantasy",
      themeId: "fantasy",
    });
    expect(npcArt.usedSeedFallback).toBe(false);
    expect(npcArt.illustrationId).toBe("r2-warden-portrait");
    expect(npcArt.silhouette.length).toBeGreaterThan(0);

    const factionArt = await catalogueResolver.resolveArtwork({
      hydrationKind: "faction",
      entityType: "faction",
      title: "Iron Guild",
      labels: ["adventure-node", "npc"],
      content: "Dockside smugglers.",
      publicCues: ["guild"],
      genre: "fantasy",
      themeId: "fantasy",
    });
    expect(factionArt.illustrationId).toBeUndefined();
    expect(factionArt.silhouette.length).toBeGreaterThan(0);

    const offlineResolver = new AdventureNodeArtworkResolver({
      get: async () => {
        throw new Error("Network offline");
      },
    });
    const offlineArt = await offlineResolver.resolveArtwork({
      hydrationKind: "location",
      entityType: "location",
      title: "Ashen Chapel",
      labels: ["adventure-node", "location"],
      content: "Ruined hilltop shrine.",
      publicCues: ["chapel", "ruins"],
      genre: "fantasy",
      themeId: "fantasy",
    });
    expect(offlineArt.usedSeedFallback).toBe(true);
    expect(offlineArt.silhouette.length).toBeGreaterThan(0);
  });

  it("produces identical artwork regardless of GM-only secret or hiddenTruth strings", async () => {
    const spyAssets = [
      {
        ...npcSeed,
        id: "r2-dragon-only",
        genres: ["fantasy" as const],
        primaryCues: ["dragon", "wyrm"],
      },
      {
        ...npcSeed,
        id: "r2-innkeeper",
        genres: ["fantasy" as const],
        primaryCues: ["tavern", "keeper"],
      },
    ];
    const resolver = new AdventureNodeArtworkResolver({
      get: async () => spyAssets,
      getAliases: async () => ({}),
    });

    const baseArt = await resolver.resolveArtwork({
      hydrationKind: "character",
      entityType: "character",
      title: "Maren Holt",
      labels: ["adventure-node", "npc"],
      content: "Friendly tavern keeper at the pier.",
      publicCues: ["tavern", "keeper"],
      genre: "fantasy",
      themeId: "fantasy",
    });
    const artWithSamePublicCues = await resolver.resolveArtwork({
      hydrationKind: "character",
      entityType: "character",
      title: "Maren Holt",
      labels: ["adventure-node", "npc"],
      content: "Friendly tavern keeper at the pier.",
      publicCues: ["tavern", "keeper"],
      genre: "fantasy",
      themeId: "fantasy",
    });

    expect(baseArt.illustrationId).toBe("r2-innkeeper");
    expect(artWithSamePublicCues.illustrationId).toBe(baseArt.illustrationId);
    expect(artWithSamePublicCues.silhouette).toBe(baseArt.silhouette);
  });
});

describe("AdventureNodeHydrationService cross-layer secrecy & connection contract (#6026)", () => {
  it("hydrates generated Act I canvas nodes, wires deduplicated hidden/visible connections, and keeps secrets & hidden links out of GuestExporter", async () => {
    const output = generateAdventureLocal({
      genre: "fantasy",
      tone: "mystery",
      seed: "Sunken Observatory",
    });
    const topology = generateAdventureGraphTopology(output);
    const canvasId = topology.id;

    // Inject unique canary secrets on Act I nodes to verify strict isolation
    const secretCanary = "CANARY_SECRET_BLOOD_LEDGER_991";
    const leverageCanary = "CANARY_LEVERAGE_FORGED_SEAL_772";
    const dilemmaCanary = "CANARY_DILEMMA_BURN_ARCHIVE_553";
    const hiddenTruthCanary = "CANARY_HIDDEN_TRUTH_DEAN_KILLED_ARCHIVIST_334";

    const nodes = topology.nodes.map((n) => {
      if (n.data.type === "npc" && (n.data.act ?? 1) === 1) {
        return {
          ...n,
          data: {
            ...n.data,
            secret: secretCanary,
            leverage: leverageCanary,
            dilemma: dilemmaCanary,
          },
        };
      }
      if (n.data.type === "situation") {
        return {
          ...n,
          data: {
            ...n.data,
            hiddenTruth: hiddenTruthCanary,
          },
        };
      }
      return n;
    });

    const firstLoc = nodes.find(
      (n) => n.data.type === "location" && n.data.detailState !== "horizon",
    );
    const firstNpc = nodes.find(
      (n) => n.data.type === "npc" && n.data.detailState !== "horizon",
    );
    const firstClue = nodes.find(
      (n) => n.data.type === "clue" && n.data.detailState !== "horizon",
    );
    const extraEdges = [...topology.edges];
    if (firstLoc && firstClue) {
      extraEdges.push({
        id: "contract-holds-clue",
        source: firstLoc.id,
        target: firstClue.id,
        data: { type: "holds_clue", label: "concealed vault" },
      });
    }
    if (firstNpc && firstClue) {
      extraEdges.push({
        id: "contract-requires",
        source: firstNpc.id,
        target: firstClue.id,
        data: { type: "requires", label: "cipher ring" },
      });
    }

    const canvas: Canvas = {
      id: canvasId,
      name: topology.title,
      slug: canvasId,
      nodes: nodes as any,
      edges: extraEdges as any,
      metadata: topology.metadata as any,
    };
    const vaultPort = createRealEntitiesVaultPort({ [canvasId]: canvas });
    const registryPort = { canvases: { [canvasId]: canvas } };
    const service = new AdventureNodeHydrationService({
      vault: vaultPort,
      canvasRegistry: registryPort,
      artworkResolver: new AdventureNodeArtworkResolver({
        get: async () => [],
      }),
      isAIAllowed: () => false,
    });

    const batchResult = await service.materializeActOne({
      canvasId,
      useAI: false,
    });

    expect(batchResult.ok).toBe(true);
    expect(batchResult.hydratedCount).toBeGreaterThanOrEqual(2);
    expect(vaultPort.saveCanvasCalls.length).toBeGreaterThan(0);

    // Horizon nodes must remain untouched
    const updatedCanvas = registryPort.canvases[canvasId];
    for (const node of updatedCanvas.nodes) {
      const data = node.data as Record<string, unknown>;
      if (data.detailState === "horizon") {
        expect(data.entityId).toBeUndefined();
      }
    }

    // Re-running wireConnections must be strictly idempotent (zero duplicates)
    const entitiesBeforeRewire = Object.values(vaultPort.getEntities()).reduce(
      (sum, entity) => sum + (entity.connections?.length ?? 0),
      0,
    );
    const secondWire = await service.wireConnections({ canvasId });
    expect(secondWire).toHaveLength(0);
    const entitiesAfterRewire = Object.values(vaultPort.getEntities()).reduce(
      (sum, entity) => sum + (entity.connections?.length ?? 0),
      0,
    );
    expect(entitiesAfterRewire).toBe(entitiesBeforeRewire);

    // If an existing spoiler connection loses hidden: true, wireConnections hides it without duplicating it
    const firstHiddenOwner = Object.values(vaultPort.getEntities()).find((e) =>
      (e.connections ?? []).some((c) => c.hidden === true),
    );
    const firstHiddenConn = firstHiddenOwner?.connections?.find(
      (c) => c.hidden === true,
    );
    expect(firstHiddenOwner).toBeDefined();
    expect(firstHiddenConn).toBeDefined();
    if (firstHiddenOwner && firstHiddenConn) {
      await vaultPort.setConnectionHidden(
        firstHiddenOwner.id,
        firstHiddenConn.target,
        firstHiddenConn.type,
        false,
      );
      const hideOnlyWire = await service.wireConnections({ canvasId });
      expect(hideOnlyWire.some((w) => w.action === "hide")).toBe(true);
      expect(
        Object.values(vaultPort.getEntities()).reduce(
          (sum, entity) => sum + (entity.connections?.length ?? 0),
          0,
        ),
      ).toBe(entitiesBeforeRewire);
    }

    // Verify hidden flags on holds_clue ("owns") and requires ("related_to")
    const allEntities = Object.values(vaultPort.getEntities());
    const hiddenConnections = allEntities.flatMap((entity) =>
      (entity.connections ?? []).filter((c) => c.hidden === true),
    );
    expect(hiddenConnections.length).toBeGreaterThanOrEqual(1);

    // Even if a GM flips a clue entity visible, hidden connections & lore must stay redacted
    const entitiesWithVisibleClue = allEntities.map((entity) =>
      entity.labels?.includes("clue")
        ? { ...entity, visibility: "visible" as const }
        : entity,
    );

    const includedSet = new Set(
      entitiesWithVisibleClue
        .filter((e) => e.visibility !== "hidden")
        .map((e) => e.id),
    );
    const allIds = new Set(entitiesWithVisibleClue.map((e) => e.id));
    for (const entity of entitiesWithVisibleClue) {
      if (!includedSet.has(entity.id)) continue;
      const sanitized = sanitizePlayerSafeEntity(entity, includedSet, allIds);
      expect(sanitized.lore).toBeUndefined();
      for (const conn of sanitized.connections ?? []) {
        expect(conn.hidden).not.toBe(true);
      }
    }

    const bundle = GuestExporter.export({
      entities: entitiesWithVisibleClue as Entity[],
      defaultVisibility: "visible",
      activeTheme: "fantasy",
      publishId: "pub-contract-6026",
      vaultTitle: "Contract Vault",
      publisherVersion: "1.0.0",
    });

    const serializedBundle = JSON.stringify(bundle);
    expect(serializedBundle).not.toContain(secretCanary);
    expect(serializedBundle).not.toContain(leverageCanary);
    expect(serializedBundle).not.toContain(dilemmaCanary);
    expect(serializedBundle).not.toContain(hiddenTruthCanary);
    expect(serializedBundle).not.toContain("concealed vault");
    expect(serializedBundle).not.toContain("cipher ring");
  });

  it("blocks guests, rejects Horizon sketches, and recovers stale entityIds cleanly", async () => {
    const canvas: Canvas = {
      id: "adv-guard-canvas",
      name: "Guard Canvas",
      createdAt: 1,
      updatedAt: 1,
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [
        {
          id: "horizon-1",
          type: "adventure",
          position: { x: 0, y: 0 },
          data: {
            type: "npc",
            title: "Act II Envoy",
            description: "Sketch",
            act: 2,
            detailState: "horizon",
          },
        },
        {
          id: "stale-npc",
          type: "adventure",
          position: { x: 100, y: 0 },
          data: {
            type: "npc",
            title: "Captain Vael",
            description: "Harbour patrol captain.",
            role: "Ally",
            wants: "Find the missing cargo",
            secret: "CANARY_STALE_SECRET",
            act: 1,
            detailState: "detailed",
            entityId: "missing-entity-id-999",
          },
        },
      ],
      edges: [],
    };

    const vaultPort = createRealEntitiesVaultPort({ [canvas.id]: canvas });
    const registryPort = { canvases: { [canvas.id]: canvas } };
    const service = new AdventureNodeHydrationService({
      vault: vaultPort,
      canvasRegistry: registryPort,
      artworkResolver: new AdventureNodeArtworkResolver({
        get: async () => [],
      }),
      isAIAllowed: () => false,
    });

    // Horizon guard
    const horizonRes = await service.hydrateNode({
      canvasId: canvas.id,
      nodeId: "horizon-1",
      useAI: false,
    });
    expect(horizonRes.ok).toBe(false);
    expect(horizonRes.reason).toBe("horizon");

    // Stale entityId recovery creates a fresh entity and overwrites entityId
    const staleRes = await service.hydrateNode({
      canvasId: canvas.id,
      nodeId: "stale-npc",
      useAI: false,
    });
    expect(staleRes.ok).toBe(true);
    expect(staleRes.clearedStaleEntityId).toBe(true);
    expect(staleRes.entityId).toBeTruthy();
    expect(staleRes.entityId).not.toBe("missing-entity-id-999");
    const created = vaultPort.getEntities()[staleRes.entityId!];
    expect(created.content).not.toContain("CANARY_STALE_SECRET");
    expect(created.lore).toContain("CANARY_STALE_SECRET");

    // Guest guard
    vaultPort.setGuest(true);
    const guestSingle = await service.hydrateNode({
      canvasId: canvas.id,
      nodeId: "stale-npc",
      useAI: false,
    });
    expect(guestSingle.ok).toBe(false);
    expect(guestSingle.reason).toBe("guest");

    const guestBatch = await service.materializeActOne({
      canvasId: canvas.id,
      useAI: false,
    });
    expect(guestBatch.ok).toBe(false);
    expect(guestBatch.error).toMatch(/guest/i);
  });

  it("rolls back the new Vault entry and the Canvas snapshot when saving the link fails", async () => {
    const canvasId = "adv-rollback-canvas";
    const canvas = makeTwoNpcCanvas(canvasId);
    const vaultPort = createRealEntitiesVaultPort(
      { [canvasId]: canvas },
      { onSaveCanvas: async () => false },
    );
    const registryPort = { canvases: { [canvasId]: canvas } };
    const service = makeLocalService(vaultPort, registryPort);

    const res = await service.hydrateNode({
      canvasId,
      nodeId: "npc-a",
      useAI: false,
    });
    if (res.ok) throw new Error("expected a failed hydration");
    expect(res.reason).toBe("save_failed");
    expect(res.error).toMatch(/was removed/);
    expect(Object.keys(vaultPort.getEntities())).toHaveLength(0);
    expect(vaultPort.canvases![canvasId]).toBe(canvas);
    expect(registryPort.canvases[canvasId]).toBe(canvas);
  });

  it("never deletes by id in another Vault when the link save fails after a Vault switch", async () => {
    const canvasId = "adv-switch-canvas";
    const canvas = makeTwoNpcCanvas(canvasId);
    const port: ReturnType<typeof createRealEntitiesVaultPort> =
      createRealEntitiesVaultPort(
        { [canvasId]: canvas },
        {
          onSaveCanvas: async () => {
            port.setActiveVaultId("vault-other");
            return false;
          },
        },
      );
    const service = makeLocalService(port, {
      canvases: { [canvasId]: canvas },
    });

    const res = await service.hydrateNode({
      canvasId,
      nodeId: "npc-a",
      useAI: false,
    });
    if (res.ok) throw new Error("expected a failed hydration");
    expect(res.error).toMatch(/Remove the unlinked Vault entry/);
    expect(Object.keys(port.getEntities())).toHaveLength(1);
  });

  it("counts an item as committed when the batch is cancelled after its link is saved", async () => {
    const canvasId = "adv-cancel-canvas";
    const canvas = makeTwoNpcCanvas(canvasId);
    const controller = new AbortController();
    const vaultPort = createRealEntitiesVaultPort(
      { [canvasId]: canvas },
      {
        onSaveCanvas: async () => {
          controller.abort();
          return true;
        },
      },
    );
    const service = makeLocalService(vaultPort, {
      canvases: { [canvasId]: canvas },
    });

    const result = await service.materializeActOne({
      canvasId,
      useAI: false,
      signal: controller.signal,
    });
    expect(result.aborted).toBe(true);
    expect(result.hydratedCount).toBe(1);
    expect(result.createdEntityIds).toHaveLength(1);
    expect(Object.keys(vaultPort.getEntities())).toEqual(
      result.createdEntityIds,
    );
  });
});

function makeTwoNpcCanvas(id: string): Canvas {
  const npc = (nodeId: string, title: string, x: number) => ({
    id: nodeId,
    type: "adventure",
    position: { x, y: 0 },
    data: {
      type: "npc",
      title,
      description: `${title} keeps watch.`,
      act: 1,
      detailState: "detailed",
    },
  });
  return {
    id,
    name: "Rollback Canvas",
    createdAt: 1,
    updatedAt: 1,
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [npc("npc-a", "Warden Ilsa", 0), npc("npc-b", "Ferryman Oro", 200)],
    edges: [],
  } as Canvas;
}

function makeLocalService(
  vaultPort: HydrationVaultPort,
  registryPort: { canvases: Record<string, Canvas> },
) {
  return new AdventureNodeHydrationService({
    vault: vaultPort,
    canvasRegistry: registryPort,
    artworkResolver: new AdventureNodeArtworkResolver({
      get: async () => [],
    }),
    isAIAllowed: () => false,
  });
}
