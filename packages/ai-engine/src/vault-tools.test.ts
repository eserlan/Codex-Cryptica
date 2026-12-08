import { describe, expect, it, vi } from "vitest";
import type { Entity, VaultMinimal } from "schema";
import * as contextSearch from "./context-retrieval-search";
import {
  VAULT_TOOL_DECLARATIONS,
  createVaultToolHandleRegistry,
  executeVaultToolCall,
} from "./vault-tools";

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

  it("caps get_entity and get_connections work budgets, exposes truncated, and aborts during connection scans", async () => {
    const oversized = makeEntity({
      id: "big-entity",
      content: "A".repeat(200),
      lore: "S".repeat(200),
      aliases: Array.from({ length: 20 }, (_, i) => `Alias ${i}`),
      connections: Array.from({ length: 10 }, (_, i) => ({
        target: `out-${i}`,
        type: "related",
        strength: 1,
      })),
    });
    const targets = Array.from({ length: 30 }, (_, i) =>
      makeEntity({ id: `out-${i}`, title: `Target ${i}` }),
    );
    const inboundTargets = Array.from({ length: 25 }, (_, i) =>
      makeEntity({ id: `in-${i}`, title: `Inbound ${i}` }),
    );
    const vault = makeVault([oversized, ...targets, ...inboundTargets]);
    vault.inboundConnections = {
      "big-entity": inboundTargets.map((t) => ({
        sourceId: t.id,
        connection: { target: "big-entity", type: "related", label: "linked" },
      })),
    };

    const entityRes = await executeVaultToolCall(
      { name: "get_entity", args: { id: "big-entity" } },
      { vault, maxEntityContentChars: 50 },
    );
    expect(entityRes.ok).toBe(true);
    expect((entityRes.response.aliases as string[]).length).toBe(16);
    expect(String(entityRes.response.content).length).toBeLessThanOrEqual(50);
    expect(entityRes.privateLore).toBe("S".repeat(50));

    const cappedExamine = await executeVaultToolCall(
      { name: "get_connections", args: { id: "big-entity" } },
      { vault, maxConnectionsToExamine: 3 },
    );
    expect(cappedExamine.ok).toBe(true);
    expect((cappedExamine.response.connections as unknown[]).length).toBe(3);
    expect(cappedExamine.response.truncated).toBe(true);

    const maxResultRes = await executeVaultToolCall(
      { name: "get_connections", args: { id: "big-entity" } },
      { vault },
    );
    expect(maxResultRes.ok).toBe(true);
    expect((maxResultRes.response.connections as unknown[]).length).toBe(24);
    expect(maxResultRes.response.truncated).toBe(true);

    const aborted = new AbortController();
    aborted.abort();
    await expect(
      executeVaultToolCall(
        { name: "get_connections", args: { id: "big-entity" } },
        { vault, signal: aborted.signal },
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("projects structured gmOnlyTexts only for GM-only lore, hidden entities, and hidden connections", async () => {
    const visibleNpc = makeEntity({
      id: "vis-npc",
      title: "Garrick the Blacksmith",
      content: "Forges iron tools at the south gate.",
      lore: "Secretly forged the rebel keys.",
      connections: [
        {
          target: "vis-ally",
          type: "related",
          strength: 1,
          label: "trades with",
        },
        {
          target: "vis-ally-2",
          type: "related",
          strength: 1,
          label: "secretly blackmails",
          hidden: true,
        },
        {
          target: "hid-npc",
          type: "related",
          strength: 1,
          label: "reports to",
        },
      ],
    });
    const visibleLoreOnly = makeEntity({
      id: "vis-lore-only",
      title: "Old Watchtower",
      content: "",
      lore: "Contains a hidden trapdoor under the hearth.",
    });
    const visibleAlly = makeEntity({
      id: "vis-ally",
      title: "Master Miller",
      content: "Runs the watermill.",
      lore: undefined,
    });
    const visibleAllyTwo = makeEntity({
      id: "vis-ally-2",
      title: "Bailiff Corin",
      content: "Oversees the market square.",
      lore: undefined,
    });
    const hiddenNpc = makeEntity({
      id: "hid-npc",
      title: "The Velvet Broker",
      content: "Meets contacts beneath the viaduct.",
      lore: "Controls the smugglers.",
      visibility: "hidden",
      labels: ["hidden"],
    });
    const vault = makeVault([
      visibleNpc,
      visibleLoreOnly,
      visibleAlly,
      visibleAllyTwo,
      hiddenNpc,
    ]);

    const searchVisible = await executeVaultToolCall(
      { name: "search_vault", args: { query: "Blacksmith" } },
      { vault },
    );
    expect(searchVisible.gmOnlyTexts).toBeUndefined();

    const searchFallback = await executeVaultToolCall(
      { name: "search_vault", args: { query: "Watchtower" } },
      { vault },
    );
    expect(searchFallback.gmOnlyTexts).toEqual([
      "Contains a hidden trapdoor under the hearth.",
    ]);

    const searchHidden = await executeVaultToolCall(
      { name: "search_vault", args: { query: "Velvet" } },
      { vault },
    );
    expect(searchHidden.gmOnlyTexts).toEqual([
      "The Velvet Broker",
      "Meets contacts beneath the viaduct.",
    ]);

    const getVisible = await executeVaultToolCall(
      { name: "get_entity", args: { id: "vis-npc" } },
      { vault },
    );
    expect(getVisible.gmOnlyTexts).toEqual(["Secretly forged the rebel keys."]);

    const getHidden = await executeVaultToolCall(
      { name: "get_entity", args: { id: "hid-npc" } },
      { vault },
    );
    expect(getHidden.gmOnlyTexts).toEqual([
      "Controls the smugglers.",
      "The Velvet Broker",
      "King Tamas",
      "Meets contacts beneath the viaduct.",
    ]);

    const getConns = await executeVaultToolCall(
      { name: "get_connections", args: { id: "vis-npc" } },
      { vault },
    );
    expect(getConns.gmOnlyTexts).toEqual([
      "secretly blackmails",
      "The Velvet Broker",
      "reports to",
    ]);
  });

  it("bounds oversized ids, titles, types, aliases, and connection labels across all tools", async () => {
    const hugeId = `ent-${"i".repeat(1_000)}`;
    const hugeTargetId = `tgt-${"t".repeat(1_000)}`;
    const hugeTitle = "T".repeat(1_000);
    const hugeType = "Y".repeat(300);
    const hugeAlias = "A".repeat(500);
    const hugeLabel = "L".repeat(500);
    const main = makeEntity({
      id: hugeId,
      title: hugeTitle,
      type: hugeType as any,
      aliases: [hugeAlias],
      content: "Short visible body.",
      lore: undefined,
      connections: [
        {
          target: hugeTargetId,
          type: "related",
          strength: 1,
          label: hugeLabel,
        },
      ],
    });
    const peer = makeEntity({
      id: hugeTargetId,
      title: hugeTitle,
      type: hugeType as any,
      lore: undefined,
    });
    const vault = makeVault([main, peer]);

    const searchRes = await executeVaultToolCall(
      { name: "search_vault", args: { query: "Short" } },
      { vault },
    );
    const searchItem = (
      searchRes.response.results as Array<Record<string, string>>
    )[0]!;
    expect(searchItem.id.length).toBeLessThanOrEqual(256);
    expect(searchItem.title.length).toBeLessThanOrEqual(240);
    expect(searchItem.type.length).toBeLessThanOrEqual(80);

    const entityRes = await executeVaultToolCall(
      { name: "get_entity", args: { id: hugeId } },
      { vault },
    );
    expect(String(entityRes.response.id).length).toBeLessThanOrEqual(256);
    expect(String(entityRes.response.title).length).toBeLessThanOrEqual(240);
    expect(String(entityRes.response.type).length).toBeLessThanOrEqual(80);
    expect(
      (entityRes.response.aliases as string[])[0]!.length,
    ).toBeLessThanOrEqual(120);

    const connRes = await executeVaultToolCall(
      { name: "get_connections", args: { id: hugeId } },
      { vault },
    );
    expect(String(connRes.response.id).length).toBeLessThanOrEqual(256);
    expect(String(connRes.response.title).length).toBeLessThanOrEqual(240);
    const edge = (
      connRes.response.connections as Array<Record<string, string>>
    )[0]!;
    expect(edge.id.length).toBeLessThanOrEqual(256);
    expect(edge.title.length).toBeLessThanOrEqual(240);
    expect(edge.type.length).toBeLessThanOrEqual(80);
    expect(edge.label.length).toBeLessThanOrEqual(160);
  });

  it("preserves lossless multi-hop lookups for >256-char entity IDs via bounded handles", async () => {
    const longId = `ent-${"x".repeat(320)}`;
    const longPeerId = `peer-${"y".repeat(320)}`;
    const loadEntityContent = vi.fn(async () => ({
      content: "Hydrated archive record.",
      lore: "GM secret inside long ID archive.",
    }));
    const source = makeEntity({
      id: longId,
      title: "Long Vault Archive",
      type: "location",
      content: "Main archive wing.",
      lore: undefined,
      connections: [
        {
          target: longPeerId,
          type: "related",
          strength: 1,
          label: "links to",
        },
      ],
    });
    const peer = {
      ...makeEntity({
        id: longPeerId,
        title: "Distant Annex",
        type: "location",
        content: "Stub preview.",
        lore: undefined,
      }),
      contentLoaded: false,
    };
    const vault = makeVault([source, peer]);
    const idHandles = createVaultToolHandleRegistry();

    const searchRes = await executeVaultToolCall(
      { name: "search_vault", args: { query: "Long Vault" } },
      { vault, secrecyPolicy: "player-visible", idHandles },
    );
    expect(searchRes.ok).toBe(true);
    const returnedId = (searchRes.response.results as Array<{ id: string }>)[0]!
      .id;
    expect(returnedId.length).toBeLessThanOrEqual(256);
    expect(returnedId).not.toBe(longId);

    const connRes = await executeVaultToolCall(
      { name: "get_connections", args: { id: returnedId } },
      { vault, secrecyPolicy: "player-visible", idHandles },
    );
    expect(connRes.ok).toBe(true);
    const peerHandle = (
      connRes.response.connections as Array<{ id: string }>
    )[0]!.id;
    expect(peerHandle.length).toBeLessThanOrEqual(256);
    expect(peerHandle).not.toBe(longPeerId);

    const peerRes = await executeVaultToolCall(
      { name: "get_entity", args: { id: peerHandle } },
      {
        vault,
        secrecyPolicy: "player-visible",
        idHandles,
        loadEntityContent,
      },
    );
    expect(loadEntityContent).toHaveBeenCalledWith(longPeerId, undefined);
    expect(peerRes.ok).toBe(true);
    expect(peerRes.response.id).toBe(peerHandle);
    expect(peerRes.response.title).toBe("Distant Annex");
    expect(peerRes.response.content).toBe("Hydrated archive record.");
    expect(peerRes.privateLore).toBeUndefined();
    expect(peerRes.gmOnlyTexts).toBeUndefined();
  });

  it("enforces player-visible secrecy projection across all fields while allowing explicitly authorized reveals", async () => {
    const visible = makeEntity({
      id: "vis-quay",
      title: "Granite Quay",
      type: "location",
      aliases: [],
      content: "Lantern posts line the stone pier.",
      lore: "GM-SECRET-QUAY: Smugglers offload crates at third bell.",
      connections: [
        {
          target: "hid-cellar",
          type: "related",
          strength: 1,
          hidden: true,
          label: "secret tunnel",
        },
        {
          target: "vis-tavern",
          type: "related",
          strength: 1,
          label: "across from",
        },
      ],
    });
    const visibleTavern = makeEntity({
      id: "vis-tavern",
      title: "Harbour Tavern",
      type: "location",
      content: "Warm hearth and sour ale.",
      lore: "GM-SECRET-TAVERN: Cellar key hangs behind the cask.",
    });
    const hiddenCellar = makeEntity({
      id: "hid-cellar",
      title: "Shadow Cellar",
      type: "SecretBase" as any,
      content: "Where the black ledger is hidden.",
      lore: "Owner cipher: Q.",
      visibility: "hidden",
      labels: ["hidden"],
    });
    const gmOnlyEntity = makeEntity({
      id: "gm-only-cult",
      title: "Cipher Order",
      type: "SecretFaction" as any,
      content: "Cult meeting beneath the breakwater.",
      lore: "Agent X7 leads them.",
      visibility: "gm-only" as any,
    });
    const vault = makeVault([
      visible,
      visibleTavern,
      hiddenCellar,
      gmOnlyEntity,
    ]);

    // Hidden entities and lore never surface in search_vault
    const searchHidden = await executeVaultToolCall(
      { name: "search_vault", args: { query: "Cellar" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    expect(searchHidden.ok).toBe(true);
    expect(searchHidden.response.results).toEqual([]);
    expect(searchHidden.entityIds).toEqual([]);

    const searchGmOnly = await executeVaultToolCall(
      { name: "search_vault", args: { query: "Cipher" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    expect(searchGmOnly.response.results).toEqual([]);

    const searchLore = await executeVaultToolCall(
      { name: "search_vault", args: { query: "third bell" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    expect(searchLore.response.results).toEqual([]);

    // Host SearchService that indexes lore as matchType "content" must be bypassed in both host player-visible and guest mode.
    const pollutedSearchService = {
      search: vi.fn().mockResolvedValue([
        { id: "vis-quay", score: 1, matchType: "content" },
        { id: "hid-cellar", score: 0.9, matchType: "content" },
      ]),
    };
    const hostLoreProbe = await executeVaultToolCall(
      { name: "search_vault", args: { query: "third bell" } },
      {
        vault,
        searchService: pollutedSearchService,
        secrecyPolicy: "player-visible",
      },
    );
    expect(pollutedSearchService.search).not.toHaveBeenCalled();
    expect(hostLoreProbe.response.results).toEqual([]);
    expect(hostLoreProbe.entityIds).toEqual([]);

    const guestVault = makeVault(
      [visible, visibleTavern, hiddenCellar, gmOnlyEntity],
      { isGuest: true },
    );
    const guestLoreProbe = await executeVaultToolCall(
      { name: "search_vault", args: { query: "third bell" } },
      { vault: guestVault, searchService: pollutedSearchService },
    );
    expect(pollutedSearchService.search).not.toHaveBeenCalled();
    expect(guestLoreProbe.response.results).toEqual([]);
    expect(guestLoreProbe.entityIds).toEqual([]);

    const hostVisibleSearch = await executeVaultToolCall(
      { name: "search_vault", args: { query: "stone pier" } },
      {
        vault,
        searchService: pollutedSearchService,
        secrecyPolicy: "player-visible",
      },
    );
    expect(hostVisibleSearch.entityIds).toEqual(["vis-quay"]);
    expect(
      (hostVisibleSearch.response.results as Array<{ excerpt: string }>)[0]
        ?.excerpt,
    ).toBe("Lantern posts line the stone pier.");

    // Visible entity strips lore and privateLore / gmOnlyTexts
    const getVisible = await executeVaultToolCall(
      { name: "get_entity", args: { id: "vis-quay" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    expect(getVisible.ok).toBe(true);
    expect(getVisible.privateLore).toBeUndefined();
    expect(getVisible.gmOnlyTexts).toBeUndefined();
    expect(getVisible.response).toEqual({
      id: "vis-quay",
      title: "Granite Quay",
      type: "location",
      aliases: [],
      content: "Lantern posts line the stone pier.",
    });

    // Hidden entities fail closed on get_entity and get_connections (never exposing ID or type)
    const getHidden = await executeVaultToolCall(
      { name: "get_entity", args: { id: "hid-cellar" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    expect(getHidden).toEqual({
      ok: false,
      name: "get_entity",
      entityIds: [],
      response: { error: "Not found" },
    });

    const getGmOnlyConn = await executeVaultToolCall(
      { name: "get_connections", args: { id: "gm-only-cult" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    expect(getGmOnlyConn).toEqual({
      ok: false,
      name: "get_connections",
      entityIds: [],
      response: { error: "Not found" },
    });

    // Visible root connections omit hidden edges and hidden targets
    const getVisibleConns = await executeVaultToolCall(
      { name: "get_connections", args: { id: "vis-quay" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    expect(getVisibleConns.gmOnlyTexts).toBeUndefined();
    expect(getVisibleConns.response.connections).toEqual([
      {
        id: "vis-tavern",
        title: "Harbour Tavern",
        type: "location",
        label: "across from",
      },
    ]);

    // Explicit authorizedEntityIds reveals only the authorized entity's non-lore fields
    const authorizedRes = await executeVaultToolCall(
      { name: "get_entity", args: { id: "hid-cellar" } },
      {
        vault,
        secrecyPolicy: "player-visible",
        authorizedEntityIds: new Set(["hid-cellar"]),
      },
    );
    expect(authorizedRes.ok).toBe(true);
    expect(authorizedRes.privateLore).toBeUndefined();
    expect(authorizedRes.response.content).toBe(
      "Where the black ledger is hidden.",
    );
    expect(String(authorizedRes.response.content)).not.toContain("cipher");
  });
});

describe("vault-tools canonical player-safe projection & caching", () => {
  it("excludes draft and report records from search, get_entity, and get_connections in player-visible mode", async () => {
    const draftEntity = makeEntity({
      id: "draft-ambush",
      title: "Unfinished Harbour Ambush",
      status: "draft",
      visibility: "visible",
      content: "Secret ambush plan with wyvern oil.",
      lore: undefined,
    });
    const reportEntity = makeEntity({
      id: "report-session",
      title: "DM Session Report 12",
      kind: "report",
      status: "active",
      visibility: "visible",
      content: "Private behind-the-scenes pacing notes.",
      lore: undefined,
    });
    const publicHub = makeEntity({
      id: "pub-hub",
      title: "Old Customs House",
      visibility: "visible",
      content: "Monitors harbour freight.",
      lore: undefined,
      connections: [
        {
          target: "draft-ambush",
          type: "related",
          strength: 1,
          label: "stage",
        },
        {
          target: "report-session",
          type: "related",
          strength: 1,
          label: "notes",
        },
        { target: "pub-dock", type: "related", strength: 1, label: "borders" },
      ],
    });
    const publicDock = makeEntity({
      id: "pub-dock",
      title: "East Pier",
      visibility: "visible",
      content: "Cargo cranes.",
      lore: undefined,
    });
    const vault = makeVault([draftEntity, reportEntity, publicHub, publicDock]);

    const draftSearch = await executeVaultToolCall(
      { name: "search_vault", args: { query: "wyvern oil" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    expect(draftSearch.response.results).toEqual([]);

    const reportSearch = await executeVaultToolCall(
      { name: "search_vault", args: { query: "pacing notes" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    expect(reportSearch.response.results).toEqual([]);

    for (const restrictedId of ["draft-ambush", "report-session"]) {
      const entityRes = await executeVaultToolCall(
        { name: "get_entity", args: { id: restrictedId } },
        {
          vault,
          secrecyPolicy: "player-visible",
          authorizedEntityIds: new Set([restrictedId]),
        },
      );
      expect(entityRes).toMatchObject({
        ok: false,
        response: { error: "Not found" },
      });
    }

    const connRes = await executeVaultToolCall(
      { name: "get_connections", args: { id: "pub-hub" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    expect(connRes.response.connections).toEqual([
      {
        id: "pub-dock",
        title: "East Pier",
        type: "character",
        label: "borders",
      },
    ]);
  });

  it("redacts dangling entity links and biome reference links in both search excerpts and get_entity content", async () => {
    const privateUrl = "https://private-notes.example/secret-source";
    const draft = makeEntity({
      id: "draft-spy",
      title: "Quartermaster Ghost",
      status: "draft",
      content: "Unpublished agent.",
      lore: undefined,
    });
    const biome = makeEntity({
      id: "pub-marsh",
      title: "Salted Fen",
      type: "location",
      kind: "biome",
      lore: undefined,
      content: `Tides wash through reeds; watch [Quartermaster Ghost](draft-spy).\n\n## Reference links\n\n- [Prep doc](${privateUrl})`,
      biome: {
        own: { terrain: "Salt marsh" },
        referenceLinks: [{ url: privateUrl, label: "Prep doc" }],
      } as any,
    });
    const vault = makeVault([draft, biome]);

    const redactedLinkProbe = await executeVaultToolCall(
      { name: "search_vault", args: { query: "Quartermaster" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    expect(redactedLinkProbe.response.results).toEqual([]);

    const refUrlProbe = await executeVaultToolCall(
      { name: "search_vault", args: { query: "private-notes" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    expect(refUrlProbe.response.results).toEqual([]);

    const searchVisible = await executeVaultToolCall(
      { name: "search_vault", args: { query: "reeds" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    const excerpt = (
      searchVisible.response.results as Array<{ excerpt: string }>
    )[0]?.excerpt;
    expect(excerpt).toContain("[Redacted]");
    expect(excerpt).not.toContain("draft-spy");
    expect(excerpt).not.toContain("Quartermaster");
    expect(excerpt).not.toContain(privateUrl);

    const getRes = await executeVaultToolCall(
      { name: "get_entity", args: { id: "pub-marsh" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    const body = String(getRes.response.content);
    expect(body).toContain("Tides wash through reeds; watch [Redacted].");
    expect(body).not.toContain("draft-spy");
    expect(body).not.toContain("Quartermaster");
    expect(body).not.toContain(privateUrl);
    expect(body).not.toContain("## Reference links");
  });

  it("reuses the projected vault snapshot across repeated searches, bounds content before tokenization, and invalidates on updates", async () => {
    const searchSpy = vi.spyOn(contextSearch, "searchVault");
    try {
      const padding = "stone masonry arches ".repeat(500);
      const huge = makeEntity({
        id: "huge-citadel",
        title: "Vault Citadel",
        content: `Visible courtyard. ${padding} tail-marker-beyond-cap`,
        lore: undefined,
      });
      const vault = makeVault([huge]);

      const first = await executeVaultToolCall(
        { name: "search_vault", args: { query: "courtyard" } },
        {
          vault,
          secrecyPolicy: "player-visible",
          maxEntityContentChars: 8_000,
        },
      );
      expect(first.entityIds).toEqual(["huge-citadel"]);

      const beyondCap = await executeVaultToolCall(
        { name: "search_vault", args: { query: "tail-marker-beyond-cap" } },
        {
          vault,
          secrecyPolicy: "player-visible",
          maxEntityContentChars: 8_000,
        },
      );
      expect(beyondCap.entityIds).toEqual([]);

      expect(searchSpy).toHaveBeenCalledTimes(2);
      const projectedVault1 = searchSpy.mock.calls[0]![1];
      const projectedVault2 = searchSpy.mock.calls[1]![1];
      expect(projectedVault2).toBe(projectedVault1);
      expect(
        projectedVault1.allEntities?.[0]?.content?.length,
      ).toBeLessThanOrEqual(8_000);

      // Mutating the underlying entity invalidates the cached projection snapshot.
      huge.content = "Updated courtyard plaza with crystal fountain.";
      const refreshed = await executeVaultToolCall(
        { name: "search_vault", args: { query: "crystal fountain" } },
        {
          vault,
          secrecyPolicy: "player-visible",
          maxEntityContentChars: 8_000,
        },
      );
      expect(refreshed.entityIds).toEqual(["huge-citadel"]);
      expect(searchSpy.mock.calls[2]![1]).not.toBe(projectedVault1);
    } finally {
      searchSpy.mockRestore();
    }
  });
});
