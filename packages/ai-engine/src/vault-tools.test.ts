import { describe, expect, it, vi } from "vitest";
import type { Entity, VaultMinimal } from "schema";
import { VAULT_TOOL_DECLARATIONS, executeVaultToolCall } from "./vault-tools";

function makeEntity(overrides: Partial<Entity>): Entity {
  return {
    id: "ent-1",
    title: "Király Tamas VII",
    type: "character",
    content: "The reigning king of Pagen.",
    lore: "GM SECRET: Secretly allied with the Shadow Court.",
    aliases: ["King Tamas"],
    connections: [],
    visibility: "visible",
    labels: [],
    status: "active",
    ...overrides,
  } as Entity;
}

function makeVault(
  entities: Entity[],
  opts: { isGuest?: boolean; defaultVisibility?: "visible" | "hidden" } = {},
): VaultMinimal {
  const map: Record<string, Entity> = {};
  for (const e of entities) map[e.id] = e;
  return {
    entities: map,
    allEntities: entities,
    isGuest: opts.isGuest ?? false,
    defaultVisibility: opts.defaultVisibility ?? "visible",
  } as VaultMinimal;
}

describe("vault-tools", () => {
  it("declares the 3 read-only vault tools", () => {
    expect(VAULT_TOOL_DECLARATIONS.map((d) => d.name)).toEqual([
      "search_vault",
      "get_entity",
      "get_connections",
    ]);
  });

  it("search_vault returns matching visible entities and respects limit", async () => {
    const king = makeEntity({ id: "king-tamas", title: "Király Tamas VII" });
    const pagen = makeEntity({
      id: "kingdom-pagen",
      title: "Kingdom of Pagen",
      type: "location",
      content: "Northern realm.",
    });
    const vault = makeVault([king, pagen]);
    const searchService = {
      search: vi.fn().mockResolvedValue([
        { id: "king-tamas", title: "Király Tamas VII" },
        { id: "kingdom-pagen", title: "Kingdom of Pagen" },
      ]),
    };

    const result = await executeVaultToolCall(
      { name: "search_vault", args: { query: "Pagen", limit: 1 } },
      { vault, searchService },
    );

    expect(result.ok).toBe(true);
    expect(result.entityIds).toEqual(["king-tamas"]);
    expect(result.response).toEqual({
      results: [
        {
          id: "king-tamas",
          title: "Király Tamas VII",
          type: "character",
          excerpt: "The reigning king of Pagen.",
        },
      ],
    });
  });

  it("searches the active guest bundle when the host index has no guest records", async () => {
    const guestRecord = makeEntity({
      id: "guest-only",
      title: "Pagen Archive",
      content: "The old Pagen records.",
    });
    const vault = makeVault([guestRecord], { isGuest: true });
    const searchService = { search: vi.fn().mockResolvedValue([]) };

    const result = await executeVaultToolCall(
      { name: "search_vault", args: { query: "Pagen" } },
      { vault, searchService },
    );

    expect(result.entityIds).toEqual(["guest-only"]);
    expect(searchService.search).not.toHaveBeenCalled();
  });

  it("get_entity returns visible lore and strips GM-only lore in guest mode", async () => {
    const king = makeEntity({ id: "king-tamas" });
    const guestVault = makeVault([king], { isGuest: true });

    const result = await executeVaultToolCall(
      { name: "get_entity", args: { id: "king-tamas" } },
      { vault: guestVault },
    );

    expect(result.ok).toBe(true);
    expect(result.entityIds).toEqual(["king-tamas"]);
    expect(String(result.response.content)).toContain(
      "The reigning king of Pagen.",
    );
    expect(String(result.response.content)).not.toContain("GM SECRET");
  });

  it("hydrates a lazy entity before returning its full visible lore", async () => {
    const preview = makeEntity({
      id: "lazy-entity",
      content: "Short preview",
      contentLoaded: false,
      lore: undefined,
    } as Partial<Entity>);
    const vault = makeVault([preview]);
    const loadEntityContent = vi.fn().mockResolvedValue({
      content: "Full body beyond the cache preview.",
      lore: "A detailed lore field.",
    });

    const result = await executeVaultToolCall(
      { name: "get_entity", args: { id: "lazy-entity" } },
      { vault, loadEntityContent },
    );

    expect(loadEntityContent).toHaveBeenCalledWith("lazy-entity", undefined);
    expect(String(result.response.content)).toContain(
      "Full body beyond the cache preview.",
    );
    expect(String(result.response.content)).toContain("A detailed lore field.");
  });

  it("returns not found when a lazy entity cannot be hydrated", async () => {
    const preview = makeEntity({
      id: "unavailable-entity",
      contentLoaded: false,
    } as Partial<Entity>);
    const vault = makeVault([preview]);

    const result = await executeVaultToolCall(
      { name: "get_entity", args: { id: "unavailable-entity" } },
      { vault, loadEntityContent: vi.fn().mockResolvedValue(undefined) },
    );

    expect(result).toMatchObject({
      ok: false,
      name: "get_entity",
      entityIds: [],
      response: { error: "Not found" },
    });
  });

  it("filters out hidden entities in guest mode across search, get_entity, and get_connections", async () => {
    const publicEntity = makeEntity({
      id: "pub-1",
      title: "Public Ally",
      content: "Public records mention the Regent.",
      visibility: "visible",
      connections: [
        {
          target: "secret-1",
          type: "related",
          strength: 1,
          label: "secretly serves",
        },
        { target: "pub-2", type: "related", strength: 1, label: "allied with" },
      ],
    });
    const publicTarget = makeEntity({
      id: "pub-2",
      title: "Duke Varga",
      visibility: "visible",
    });
    const hiddenEntity = makeEntity({
      id: "secret-1",
      title: "Shadow Regent",
      visibility: "hidden",
      labels: ["hidden"],
    });
    const guestVault = makeVault([publicEntity, publicTarget, hiddenEntity], {
      isGuest: true,
    });
    const searchService = {
      search: vi.fn().mockResolvedValue([
        { id: "secret-1", title: "Shadow Regent" },
        { id: "pub-1", title: "Public Ally" },
      ]),
    };

    const searchRes = await executeVaultToolCall(
      { name: "search_vault", args: { query: "Regent" } },
      { vault: guestVault, searchService },
    );
    expect(searchRes.ok).toBe(true);
    expect(searchRes.entityIds).toEqual(["pub-1"]);
    expect(searchService.search).not.toHaveBeenCalled();

    const getRes = await executeVaultToolCall(
      { name: "get_entity", args: { id: "secret-1" } },
      { vault: guestVault },
    );
    expect(getRes.ok).toBe(false);
    expect(getRes.response).toEqual({ error: "Not found" });

    const connRes = await executeVaultToolCall(
      { name: "get_connections", args: { id: "pub-1" } },
      { vault: guestVault },
    );
    expect(connRes.ok).toBe(true);
    expect(connRes.response).toEqual({
      id: "pub-1",
      title: "Public Ally",
      connections: [
        {
          id: "pub-2",
          title: "Duke Varga",
          type: "character",
          label: "allied with",
        },
      ],
    });
  });

  it("includes visible inbound connections on get_connections and filters hidden ones in guest mode", async () => {
    const hub = makeEntity({
      id: "hub-city",
      title: "Port Cinder",
      type: "location",
      connections: [],
      visibility: "visible",
    });
    const visibleFaction = makeEntity({
      id: "fac-pub",
      title: "Lantern Guild",
      type: "faction",
      visibility: "visible",
    });
    const secretCult = makeEntity({
      id: "fac-secret",
      title: "Ashen Hand",
      type: "faction",
      visibility: "hidden",
      labels: ["hidden"],
    });
    const hiddenLinkFaction = makeEntity({
      id: "fac-hidden-link",
      title: "Harbour Authority",
      type: "faction",
      visibility: "visible",
    });

    const vault = makeVault(
      [hub, visibleFaction, secretCult, hiddenLinkFaction],
      {
        isGuest: true,
      },
    );
    vault.inboundConnections = {
      "hub-city": [
        {
          sourceId: "fac-pub",
          connection: {
            target: "hub-city",
            type: "related",
            label: "based in",
          },
        },
        {
          sourceId: "fac-secret",
          connection: {
            target: "hub-city",
            type: "related",
            label: "infiltrates",
          },
        },
        {
          sourceId: "fac-hidden-link",
          connection: {
            target: "hub-city",
            type: "related",
            label: "secretly funds",
            hidden: true,
          },
        },
      ],
    };

    const guestConnRes = await executeVaultToolCall(
      { name: "get_connections", args: { id: "hub-city" } },
      { vault },
    );

    expect(guestConnRes.ok).toBe(true);
    expect(guestConnRes.entityIds).toEqual(["hub-city", "fac-pub"]);
    expect(guestConnRes.response).toEqual({
      id: "hub-city",
      title: "Port Cinder",
      connections: [
        {
          id: "fac-pub",
          title: "Lantern Guild",
          type: "faction",
          label: "based in",
        },
      ],
    });
  });

  it("returns structured error for unknown tools and invalid arguments", async () => {
    const vault = makeVault([]);

    const unknown = await executeVaultToolCall(
      { name: "delete_entity", args: { id: "ent-1" } },
      { vault },
    );
    expect(unknown.ok).toBe(false);
    expect(unknown.response).toEqual({ error: "Unknown tool: delete_entity" });

    const invalidArgs = await executeVaultToolCall(
      { name: "search_vault", args: { query: "" } },
      { vault },
    );
    expect(invalidArgs.ok).toBe(false);
    expect(String(invalidArgs.response.error)).toContain(
      "Invalid arguments for search_vault",
    );

    const extraField = await executeVaultToolCall(
      { name: "get_entity", args: { id: "ent-1", mutate: true } },
      { vault },
    );
    expect(extraField.ok).toBe(false);
    expect(String(extraField.response.error)).toContain(
      "Invalid arguments for get_entity",
    );
  });
});
