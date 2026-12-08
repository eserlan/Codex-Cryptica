import { describe, expect, it, vi } from "vitest";
import type { Entity } from "schema";
import { buildGuestChatToolDependencies } from "./guest-chat-tools";
import { VaultViews } from "../stores/vault/vault-views";

function makeEntity(
  overrides: Partial<Entity> & { id: string; title: string },
): Entity {
  return {
    type: "location",
    content: "",
    connections: [],
    labels: [],
    aliases: [],
    ...overrides,
  } as Entity;
}

describe("buildGuestChatToolDependencies (strict guest visibility)", () => {
  const publicTown = makeEntity({
    id: "town-1",
    title: "Silverbrook",
    type: "location",
    visibility: "visible",
    content: "A bustling river market town known for silver filigree.",
    lore: "GM_SECRET_CULT_TOKEN: The mayor leads the Crimson Cult.",
    connections: [
      { target: "faction-1", type: "allied", label: "Protected by" },
      {
        target: "secret-1",
        type: "hides",
        label: "Secret cell",
        hidden: false,
      },
      {
        target: "town-2",
        type: "secret-tunnel",
        label: "Hidden tunnel",
        hidden: true,
      },
    ] as any,
  });

  const publicFaction = makeEntity({
    id: "faction-1",
    title: "River Wardens",
    type: "faction",
    visibility: "visible",
    content: "Patrols the river barges.",
    lore: "GM_SECRET_WARDEN_BRIBE: Takes bribes from smugglers.",
  });

  const publicTown2 = makeEntity({
    id: "town-2",
    title: "Oakhaven",
    type: "location",
    visibility: "visible",
    content: "A quiet timber village upstream.",
  });

  const hiddenEntity = makeEntity({
    id: "secret-1",
    title: "Crimson Cult Sanctum",
    type: "location",
    visibility: "hidden",
    content: "GM_SECRET_SANCTUM_CONTENT: Beneath the old mill.",
    lore: "GM_SECRET_SANCTUM_LORE: Ritual at midnight.",
  });

  const gmOnlyEntity = makeEntity({
    id: "secret-2",
    title: "Shadow Cabal",
    type: "faction",
    visibility: "gm-only" as any,
    content: "GM_SECRET_CABAL_CONTENT: Controls the council.",
    lore: "GM_SECRET_CABAL_LORE: Assassination plot.",
  });

  const hiddenLabelEntity = makeEntity({
    id: "secret-3",
    title: "Sunken Vault",
    type: "location",
    labels: ["hidden"],
    content: "GM_SECRET_VAULT_CONTENT: Contains the crown.",
  });

  const entities: Record<string, Entity> = {
    "town-1": publicTown,
    "faction-1": publicFaction,
    "town-2": publicTown2,
    "secret-1": hiddenEntity,
    "secret-2": gmOnlyEntity,
    "secret-3": hiddenLabelEntity,
  };

  function makeDeps(isGuest = false) {
    const generateToolTurn = vi.fn().mockResolvedValue({ text: "ok" });
    return {
      generateToolTurn,
      deps: buildGuestChatToolDependencies({
        vault: {
          activeVaultId: "vault-1",
          entities,
          allEntities: Object.values(entities),
          defaultVisibility: "visible",
          isGuest, // deliberately false by default to prove host cannot leak
        },
        textGeneration: { generateToolTurn },
      }),
    };
  }

  it("allows player-visible search_vault, get_entity, and get_connections", async () => {
    const { deps } = makeDeps(false);

    const search = await deps.executeVaultTool({
      name: "search_vault",
      args: { query: "Silverbrook" },
    });
    expect(search.ok).toBe(true);
    expect(search.entityIds).toEqual(["town-1"]);
    expect(JSON.stringify(search.response)).toContain("river market town");
    expect(JSON.stringify(search.response)).not.toContain(
      "GM_SECRET_CULT_TOKEN",
    );

    const entityRes = await deps.executeVaultTool({
      name: "get_entity",
      args: { id: "town-1" },
    });
    expect(entityRes.ok).toBe(true);
    expect(entityRes.entityIds).toEqual(["town-1"]);
    expect(JSON.stringify(entityRes.response)).toContain("river market town");
    expect(JSON.stringify(entityRes.response)).not.toContain(
      "GM_SECRET_CULT_TOKEN",
    );

    const connRes = await deps.executeVaultTool({
      name: "get_connections",
      args: { id: "town-1" },
    });
    expect(connRes.ok).toBe(true);
    expect(connRes.response).toEqual({
      id: "town-1",
      title: "Silverbrook",
      connections: [
        {
          id: "faction-1",
          title: "River Wardens",
          type: "faction",
          label: "Protected by",
        },
      ],
    });
  });

  it("NEVER leaks hidden, gm-only, or hidden-labelled entities or GM lore through any tool", async () => {
    const { deps } = makeDeps(false);

    // 1. search_vault cannot match or return hidden/gm-only entities or GM lore
    for (const secretQuery of [
      "Crimson Cult",
      "Shadow Cabal",
      "Sunken Vault",
      "GM_SECRET_CULT_TOKEN",
      "GM_SECRET_WARDEN_BRIBE",
    ]) {
      const res = await deps.executeVaultTool({
        name: "search_vault",
        args: { query: secretQuery },
      });
      expect(res.ok).toBe(true);
      expect(res.entityIds).toEqual([]);
      expect((res.response as { results: unknown[] }).results).toEqual([]);
    }

    // 2. get_entity rejects hidden / gm-only / hidden-labelled IDs with Not found
    for (const secretId of ["secret-1", "secret-2", "secret-3"]) {
      const res = await deps.executeVaultTool({
        name: "get_entity",
        args: { id: secretId },
      });
      expect(res.ok).toBe(false);
      expect(res.entityIds).toEqual([]);
      expect(res.response).toEqual({ error: "Not found" });
    }

    // 3. get_connections rejects hidden entities and filters hidden edges
    const hiddenConn = await deps.executeVaultTool({
      name: "get_connections",
      args: { id: "secret-1" },
    });
    expect(hiddenConn.ok).toBe(false);
    expect(hiddenConn.response).toEqual({ error: "Not found" });

    const townConn = await deps.executeVaultTool({
      name: "get_connections",
      args: { id: "town-1" },
    });
    const serialized = JSON.stringify(townConn.response);
    expect(serialized).not.toContain("secret-1");
    expect(serialized).not.toContain("Crimson Cult");
    expect(serialized).not.toContain("town-2");
    expect(serialized).not.toContain("Hidden tunnel");
  });

  it("forces guestMode: true on generateToolTurn", async () => {
    const { deps, generateToolTurn } = makeDeps(false);
    await deps.generateToolTurn?.({
      apiKey: "k",
      messages: [{ role: "user", content: "Hi" }],
      modelName: "gemini-3-flash-preview",
      guestMode: false,
    });
    expect(generateToolTurn).toHaveBeenCalledWith(
      expect.objectContaining({ guestMode: true }),
    );
  });

  it("aborts executeVaultTool cleanly when AbortSignal is already aborted", async () => {
    const { deps } = makeDeps(true);
    const controller = new AbortController();
    controller.abort();

    await expect(
      deps.executeVaultTool(
        { name: "search_vault", args: { query: "Silverbrook" } },
        { signal: controller.signal },
      ),
    ).rejects.toThrow("Vault tool execution aborted");
  });

  it("keeps each turn scoped to its starting vault and discards stale results", async () => {
    const vault: any = {
      activeVaultId: "vault-a",
      entities: { "town-1": publicTown },
      allEntities: [publicTown],
      defaultVisibility: "visible",
    };
    let resolveModelTurn!: (value: { functionCalls: [] }) => void;
    const deps = buildGuestChatToolDependencies({
      vault,
      textGeneration: {
        generateToolTurn: () =>
          new Promise((resolve) => {
            resolveModelTurn = resolve;
          }),
      },
    });
    const pendingTurn = deps.generateToolTurn!({
      apiKey: "test-key",
      messages: [{ role: "user", content: "Look this up" }],
      modelName: "test-model",
      guestMode: true,
    });
    vault.activeVaultId = "vault-b";
    vault.entities = {
      "other-town": makeEntity({
        id: "other-town",
        title: "Other vault secret",
        visibility: "visible",
        content: "Must not enter this turn.",
      }),
    };
    resolveModelTurn({ functionCalls: [] });

    await expect(pendingTurn).rejects.toMatchObject({ name: "AbortError" });
  });

  it("allows tool turns with VaultViews' synthesized guest entities map", async () => {
    const guestEntity = makeEntity({
      id: "guest-town",
      title: "Guest Town",
      visibility: "visible",
    });
    const localEntity = makeEntity({
      id: "local-town",
      title: "Local Town",
      visibility: "visible",
    });
    const host = {
      entities: { "local-town": localEntity },
      allEntities: [localEntity],
      graphEntities: [localEntity],
      graphStructureVersion: 1,
      titleAndAliasIndex: [],
      inboundConnections: {},
      labelIndex: [],
      labelCounts: {},
    };
    const views = new VaultViews({
      entityStore: () => host,
      mode: { isGuestMode: true },
      guest: {
        isInitialized: true,
        entities: [guestEntity],
        entitiesMap: { "guest-town": guestEntity },
        relationships: [],
        maps: [],
        canvases: [],
        publishId: "published-vault",
        vaultTitle: "Guest World",
      },
      maps: { maps: {}, allMaps: [] },
      canvases: { canvases: {} },
      registry: {
        activeVaultId: "host-vault",
        activeVaultRecord: { id: "host-vault" },
        vaultName: "Host World",
      },
    } as any);
    const generateToolTurn = vi.fn(async () => ({
      text: "A guest-safe answer",
    }));
    const deps = buildGuestChatToolDependencies({
      vault: views,
      textGeneration: { generateToolTurn },
    });

    expect(views.entities).not.toBe(views.entities);
    await expect(
      deps.generateToolTurn?.({
        apiKey: "test-key",
        messages: [{ role: "user", content: "Look this up" }],
        modelName: "test-model",
        guestMode: true,
      }),
    ).resolves.toEqual({ text: "A guest-safe answer" });
    expect(generateToolTurn).toHaveBeenCalledOnce();
  });

  it("bounds get_entity content and connection traversal for guest turns", async () => {
    const manyConnections = Array.from({ length: 150 }, (_, index) => ({
      target: `missing-${index}`,
      type: "related",
    }));
    const boundedConnections = new Proxy(manyConnections, {
      get(target, key, receiver) {
        if (key === "100") throw new Error("connection scan exceeded limit");
        return Reflect.get(target, key, receiver);
      },
    });
    const oversized = makeEntity({
      id: "large",
      title: "Large record",
      visibility: "visible",
      content: "x".repeat(20_000),
      connections: boundedConnections as any,
    });
    const deps = buildGuestChatToolDependencies({
      vault: {
        activeVaultId: "vault-1",
        entities: { large: oversized },
        allEntities: [oversized],
        defaultVisibility: "visible",
      },
      textGeneration: {},
    });

    const entityResult = await deps.executeVaultTool({
      name: "get_entity",
      args: { id: "large" },
    });
    expect(String(entityResult.response.content)).toHaveLength(8_000);

    const connectionsResult = await deps.executeVaultTool({
      name: "get_connections",
      args: { id: "large" },
    });
    expect(connectionsResult.response.connections).toEqual([]);
  });
});
