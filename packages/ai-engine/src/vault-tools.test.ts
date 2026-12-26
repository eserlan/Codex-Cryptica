import { describe, expect, it, vi } from "vitest";
import type { Entity, VaultMinimal } from "schema";
import { makeEntity, makeVault } from "./vault-tools.test-fixtures";
import {
  VAULT_TOOL_DECLARATIONS,
  createVaultToolHandleRegistry,
  executeVaultToolCall,
  hasSearchablePlayerSafeEntities,
} from "./vault-tools";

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

  it("incrementally indexes, yields between batches, resumes truncated searches, and avoids whole-vault work on get_entity", async () => {
    const yieldBatch = vi.fn(async () => {});
    const rawEntities: Entity[] = Array.from({ length: 150 }, (_, idx) =>
      makeEntity({
        id: `doc-${idx}`,
        title: `Archive Wing ${idx}`,
        content:
          idx === 140
            ? "Contains the hidden crystal key."
            : `Standard ledger entry ${idx}. ${"padding ".repeat(600)} tail-beyond-${idx}`,
        lore: undefined,
      }),
    );
    const vault = makeVault(rawEntities);

    const call1 = await executeVaultToolCall(
      { name: "search_vault", args: { query: "crystal key" } },
      {
        vault,
        secrecyPolicy: "player-visible",
        maxSearchEntitiesToExamine: 65,
        maxSearchEntitiesToTokenize: 65,
        yieldBatch,
      },
    );
    expect(call1.ok).toBe(true);
    expect(yieldBatch).toHaveBeenCalledTimes(1);
    expect(call1.response.truncated).toBe(true);
    expect(call1.response.indexedCount).toBe(65);
    expect(call1.response.totalCount).toBe(150);
    expect(call1.response.results).toEqual([]);

    // Second call continues incrementally from cursor=65 -> 130
    const call2 = await executeVaultToolCall(
      { name: "search_vault", args: { query: "crystal key" } },
      {
        vault,
        secrecyPolicy: "player-visible",
        maxSearchEntitiesToExamine: 65,
        maxSearchEntitiesToTokenize: 65,
        yieldBatch,
      },
    );
    expect(call2.response.truncated).toBe(true);
    expect(call2.response.indexedCount).toBe(130);

    // Third call finishes indexing 130..150 and matches slot 140
    const call3 = await executeVaultToolCall(
      { name: "search_vault", args: { query: "crystal key" } },
      {
        vault,
        secrecyPolicy: "player-visible",
        maxSearchEntitiesToExamine: 65,
        maxSearchEntitiesToTokenize: 65,
        yieldBatch,
      },
    );
    expect(call3.response.truncated).toBeUndefined();
    expect(call3.entityIds).toEqual(["doc-140"]);

    // Content past per-entity index bound (4,000 chars) never enters the index
    const beyondCap = await executeVaultToolCall(
      { name: "search_vault", args: { query: "tail-beyond-1" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    expect(beyondCap.entityIds).toEqual([]);

    // In-place update incrementally refreshes the modified slot without re-indexing unrelated docs
    const untouchedContent = rawEntities[1]!.content;
    const untouchedSpy = vi
      .spyOn(rawEntities[1]!, "content", "get")
      .mockReturnValue(untouchedContent);
    rawEntities[140]!.content = "Updated chamber holds a bronze astrolabe.";
    const refreshed = await executeVaultToolCall(
      { name: "search_vault", args: { query: "bronze astrolabe" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    expect(refreshed.entityIds).toEqual(["doc-140"]);
    // Only the O(1) stamp check read doc-1's content once (not re-sanitized or re-tokenized).
    expect(untouchedSpy).toHaveBeenCalledTimes(1);
    untouchedSpy.mockRestore();

    // Direct get_entity lookup inspects ONLY the requested entity, never touching unrelated vault records
    const toxicVault = makeVault([
      makeEntity({
        id: "target-only",
        content: "Safe direct record.",
        lore: undefined,
      }),
      Object.defineProperty(
        makeEntity({ id: "untouched-doc", lore: undefined }),
        "content",
        {
          get() {
            throw new Error("get_entity must not scan unrelated vault records");
          },
        },
      ),
    ]);
    const single = await executeVaultToolCall(
      { name: "get_entity", args: { id: "target-only" } },
      { vault: toxicVault, secrecyPolicy: "player-visible" },
    );
    expect(single.ok).toBe(true);
    expect(single.response.content).toBe("Safe direct record.");
  });

  it("redacts long links (>1024 chars), image links, and reference-style links in get_entity and search excerpts", async () => {
    const longLabel = `Secret Conspirator ${"q".repeat(1_600)}`;
    const draft = makeEntity({
      id: "draft-agent",
      title: "Draft Agent",
      status: "draft",
      content: "Private note.",
      lore: undefined,
    });
    const hub = makeEntity({
      id: "pub-hub",
      title: "Exchange Hall",
      lore: undefined,
      content: [
        "Visible hall.",
        "Image: ![Hidden Sketch](draft-agent).",
        `Long inline: [${longLabel}](draft-agent).`,
        "Reference usage: [Code Name][secretRef].",
        "x".repeat(3_500),
        "[secretRef]: draft-agent",
      ].join("\n"),
    });
    const vault = makeVault([draft, hub]);

    const refSearch = await executeVaultToolCall(
      { name: "search_vault", args: { query: "Code Name" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    expect(refSearch.response.results).toEqual([]);

    const longSearch = await executeVaultToolCall(
      { name: "search_vault", args: { query: "Conspirator" } },
      { vault, secrecyPolicy: "player-visible" },
    );
    expect(longSearch.response.results).toEqual([]);

    const getRes = await executeVaultToolCall(
      { name: "get_entity", args: { id: "pub-hub" } },
      { vault, secrecyPolicy: "player-visible", maxEntityContentChars: 8_000 },
    );
    const body = String(getRes.response.content);
    expect(body).not.toContain("draft-agent");
    expect(body).not.toContain("Hidden Sketch");
    expect(body).not.toContain("Secret Conspirator");
    expect(body).not.toContain("Code Name");
    expect(body).toContain("[Redacted]");
  });

  it("enforces temporalPolicy across search, get_entity, connections, and withhold free-form event prose", async () => {
    const pastEvent = makeEntity({
      id: "evt-600",
      title: "Harbour Founding",
      type: "event",
      content:
        "Settled in 600; in 650 King Malgor burns the western pier. Watch [Future War](evt-650).",
      lore: undefined,
    });
    const futureEvent = makeEntity({
      id: "evt-650",
      title: "Great Siege of 650",
      type: "event",
      content: "In 650 the southern wall falls.",
      lore: undefined,
    });
    const establishedNpc = makeEntity({
      id: "npc-610",
      title: "Captain Thorne",
      type: "character",
      content: "Harbour master. Later dies in the 650 siege.",
      lore: undefined,
      connections: [
        { target: "evt-600", type: "related", strength: 1, label: "witnessed" },
        { target: "evt-650", type: "related", strength: 1, label: "doomed in" },
        {
          target: "note-uncertain",
          type: "related",
          strength: 1,
          label: "keeps",
        },
      ],
    });
    const uncertainNote = makeEntity({
      id: "note-uncertain",
      title: "Undated Ledger",
      type: "note",
      content: "Unverified ledger text.",
      lore: undefined,
    });
    const vault = makeVault([
      pastEvent,
      futureEvent,
      establishedNpc,
      uncertainNote,
    ]);

    const periods: Record<
      string,
      "historical" | "established" | "future" | "uncertain"
    > = {
      "evt-600": "historical",
      "evt-650": "future",
      "npc-610": "established",
      "note-uncertain": "uncertain",
    };
    const temporalPolicy = {
      cacheKey: "year-618",
      classifyEntity: (e: Entity) => periods[e.id] ?? "uncertain",
      formatEntityDate: (e: Entity) =>
        e.id === "evt-600" ? "Year 600" : undefined,
    };

    const futureSearch = await executeVaultToolCall(
      { name: "search_vault", args: { query: "southern wall" } },
      { vault, secrecyPolicy: "player-visible", temporalPolicy },
    );
    expect(futureSearch.response.results).toEqual([]);

    // Future facts written inside an earlier event's unstructured body must not leak.
    const eventProseSpoilerSearch = await executeVaultToolCall(
      { name: "search_vault", args: { query: "Malgor" } },
      { vault, secrecyPolicy: "player-visible", temporalPolicy },
    );
    expect(eventProseSpoilerSearch.response.results).toEqual([]);

    const historicalDateSearch = await executeVaultToolCall(
      { name: "search_vault", args: { query: "Year 600" } },
      { vault, secrecyPolicy: "player-visible", temporalPolicy },
    );
    expect(historicalDateSearch.entityIds).toEqual(["evt-600"]);

    const futureGet = await executeVaultToolCall(
      { name: "get_entity", args: { id: "evt-650" } },
      { vault, secrecyPolicy: "player-visible", temporalPolicy },
    );
    expect(futureGet).toMatchObject({
      ok: false,
      response: { error: "Not found" },
    });

    const pastGet = await executeVaultToolCall(
      { name: "get_entity", args: { id: "evt-600" } },
      { vault, secrecyPolicy: "player-visible", temporalPolicy },
    );
    expect(String(pastGet.response.content)).toBe(
      "[Period applicability: historical] Harbour Founding (event, Year 600).",
    );
    expect(String(pastGet.response.content)).not.toContain("Malgor");

    const bioSearch = await executeVaultToolCall(
      { name: "search_vault", args: { query: "siege" } },
      { vault, secrecyPolicy: "player-visible", temporalPolicy },
    );
    expect(bioSearch.response.results).toEqual([]);

    const npcGet = await executeVaultToolCall(
      { name: "get_entity", args: { id: "npc-610" } },
      { vault, secrecyPolicy: "player-visible", temporalPolicy },
    );
    expect(String(npcGet.response.content)).toBe(
      "[Period applicability: established] Captain Thorne (character).",
    );

    const npcConns = await executeVaultToolCall(
      { name: "get_connections", args: { id: "npc-610" } },
      { vault, secrecyPolicy: "player-visible", temporalPolicy },
    );
    expect(npcConns.response.connections).toEqual([
      {
        id: "evt-600",
        title: "Harbour Founding",
        type: "event",
        label: "witnessed",
      },
    ]);
  });

  it("strictly bounds per-call unchanged slot checks, rotates refresh cursor, and supports O(1) mutation deltas without Object.values copies", async () => {
    const spies: Array<ReturnType<typeof vi.spyOn>> = [];
    const entities = Array.from({ length: 120 }, (_, idx) => {
      const entity = makeEntity({
        id: `ent-${idx}`,
        title: `Entry ${idx}`,
        content: `Static chronicle ${idx}.`,
        lore: undefined,
      });
      spies.push(
        vi
          .spyOn(entity, "content", "get")
          .mockImplementation(() => `Static chronicle ${idx}.`),
      );
      return entity;
    });
    // Use entities-proxy without extra enumerations when allEntities is present.
    const entitiesMap: Record<string, Entity> = {};
    for (const entity of entities) entitiesMap[entity.id] = entity;
    const valuesSpy = vi.spyOn(Object, "values");
    const vault = {
      entities: entitiesMap,
      allEntities: entities,
      isGuest: false,
      defaultVisibility: "visible" as const,
      selectedEntityId: null,
      inboundConnections: {},
    } as VaultMinimal;

    try {
      // Complete initial indexing over 2 calls with examine budget 60.
      await executeVaultToolCall(
        { name: "search_vault", args: { query: "Static" } },
        {
          vault,
          secrecyPolicy: "player-visible",
          maxSearchEntitiesToExamine: 60,
          maxSearchEntitiesToTokenize: 60,
        },
      );
      await executeVaultToolCall(
        { name: "search_vault", args: { query: "Static" } },
        {
          vault,
          secrecyPolicy: "player-visible",
          maxSearchEntitiesToExamine: 60,
          maxSearchEntitiesToTokenize: 60,
        },
      );
      expect(valuesSpy).not.toHaveBeenCalled();

      // Clear getter spies; on completed index with budget=30, a single untracked search
      // must check AT MOST 30 slots total (never all 120), rotating cursor across calls.
      for (const s of spies) s.mockClear();
      await executeVaultToolCall(
        { name: "search_vault", args: { query: "Entry" } },
        {
          vault,
          secrecyPolicy: "player-visible",
          maxSearchEntitiesToExamine: 30,
        },
      );
      const readsPerCall = spies.reduce(
        (sum, s) => sum + (s.mock.calls.length > 0 ? 1 : 0),
        0,
      );
      expect(readsPerCall).toBeLessThanOrEqual(30);

      // Next call checks the next rotated window (reaching slots beyond 30).
      for (const s of spies) s.mockClear();
      await executeVaultToolCall(
        { name: "search_vault", args: { query: "Entry" } },
        {
          vault,
          secrecyPolicy: "player-visible",
          maxSearchEntitiesToExamine: 30,
        },
      );
      const lateReads = spies
        .slice(30, 90)
        .filter((s) => s.mock.calls.length > 0).length;
      expect(lateReads).toBeGreaterThan(0);

      // With mutation delta tracking: unchanged revision performs ZERO slot checks;
      // single dirty ID checks ONLY that slot.
      let rev = 1;
      const dirty = new Set<string>();
      const resolveDirtyEntities = (sinceRevision?: string | number) => {
        if (sinceRevision === undefined) return { revision: rev, reset: true };
        if (sinceRevision === rev) return { revision: rev, unchanged: true };
        return { revision: rev, dirtyIds: new Set(dirty) };
      };
      // First establish revision baseline (1 bounded sync pass sets lastRevision = 1).
      await executeVaultToolCall(
        { name: "search_vault", args: { query: "Entry" } },
        { vault, secrecyPolicy: "player-visible", resolveDirtyEntities },
      );
      for (const s of spies) s.mockClear();

      // Repeated search with same revision -> 0 reads across all 120 entities!
      await executeVaultToolCall(
        { name: "search_vault", args: { query: "NoSuchTokenAnywhere" } },
        { vault, secrecyPolicy: "player-visible", resolveDirtyEntities },
      );
      expect(spies.some((s) => s.mock.calls.length > 0)).toBe(false);

      // Even a matching search reads only the bounded returned result excerpts (<= 5), never scanning all 120!
      await executeVaultToolCall(
        { name: "search_vault", args: { query: "Entry" } },
        { vault, secrecyPolicy: "player-visible", resolveDirtyEntities },
      );
      expect(
        spies.filter((s) => s.mock.calls.length > 0).length,
      ).toBeLessThanOrEqual(5);
      for (const s of spies) s.mockClear();

      // Single-entity mutation at slot 115 -> only slot 115 is read!
      spies[115]!.mockImplementation(() => "Updated platinum astrolabe note.");
      rev = 2;
      dirty.add("ent-115");
      const updated = await executeVaultToolCall(
        { name: "search_vault", args: { query: "platinum astrolabe" } },
        { vault, secrecyPolicy: "player-visible", resolveDirtyEntities },
      );
      expect(updated.entityIds).toEqual(["ent-115"]);
      expect(spies[115]!.mock.calls.length).toBeGreaterThan(0);
      expect(spies[1]!.mock.calls.length).toBe(0);

      // Prototype key lookup fails cleanly without returning Object.prototype methods.
      const protoRes = await executeVaultToolCall(
        { name: "get_entity", args: { id: "toString" } },
        { vault, secrecyPolicy: "player-visible" },
      );
      expect(protoRes).toMatchObject({
        ok: false,
        response: { error: "Not found" },
      });
    } finally {
      valuesSpy.mockRestore();
      for (const s of spies) s.mockRestore();
    }
  });

  describe("hasSearchablePlayerSafeEntities", () => {
    it("returns false for empty, draft, report, gm-only, hidden, and Fog-of-War hidden vaults", () => {
      expect(hasSearchablePlayerSafeEntities(undefined)).toBe(false);
      expect(hasSearchablePlayerSafeEntities([])).toBe(false);

      const nonSearchable = [
        makeEntity({ id: "d1", status: "draft" }),
        makeEntity({ id: "r1", kind: "report" as any }),
        makeEntity({ id: "g1", visibility: "gm-only" as any }),
        makeEntity({ id: "h1", visibility: "hidden" }),
        makeEntity({ id: "lh1", labels: [" Hidden "] }),
        makeEntity({ id: "th1", labels: [], tags: ["HIDDEN"] } as any),
      ];
      expect(hasSearchablePlayerSafeEntities(nonSearchable)).toBe(false);

      const visibleByDefault = makeEntity({ id: "v1", visibility: "visible" });
      expect(
        hasSearchablePlayerSafeEntities([visibleByDefault], {
          defaultVisibility: "hidden",
        }),
      ).toBe(false);
    });

    it("returns true for revealed, authorized, or live-promoted player-safe entities", () => {
      const hiddenDefaultEntity = makeEntity({
        id: "v1",
        visibility: "visible",
      });
      expect(
        hasSearchablePlayerSafeEntities([hiddenDefaultEntity], {
          defaultVisibility: "hidden",
          authorizedEntityIds: new Set(["v1"]),
        }),
      ).toBe(true);

      const revealedEntity = makeEntity({
        id: "v2",
        visibility: "visible",
        labels: ["revealed"],
      });
      expect(
        hasSearchablePlayerSafeEntities([revealedEntity], {
          defaultVisibility: "hidden",
        }),
      ).toBe(true);

      // Uses liveEntities fallback to reflect updated live visibility over stale allEntities snapshot.
      const staleSnapshot = makeEntity({ id: "v3", visibility: "hidden" });
      const liveUpdated = makeEntity({ id: "v3", visibility: "visible" });
      expect(
        hasSearchablePlayerSafeEntities([staleSnapshot], {
          liveEntities: { v3: liveUpdated },
        }),
      ).toBe(true);

      const liveDemoted = makeEntity({
        id: "v4",
        visibility: "gm-only" as any,
      });
      expect(
        hasSearchablePlayerSafeEntities([makeEntity({ id: "v4" })], {
          liveEntities: { v4: liveDemoted },
        }),
      ).toBe(false);
    });

    it("enforces temporal applicability when temporalPolicy is supplied", () => {
      const future = makeEntity({ id: "evt-future" });
      const uncertain = makeEntity({ id: "evt-uncertain" });
      const contradictory = makeEntity({ id: "evt-contra" });
      const established = makeEntity({ id: "evt-est" });
      const historical = makeEntity({ id: "evt-hist" });

      const classify = (entity: Entity) => {
        if (entity.id === "evt-future") return "future" as const;
        if (entity.id === "evt-uncertain") return "uncertain" as const;
        if (entity.id === "evt-contra") return "contradictory" as const;
        if (entity.id === "evt-hist") return "historical" as const;
        return "established" as const;
      };

      expect(
        hasSearchablePlayerSafeEntities([future, uncertain, contradictory], {
          temporalPolicy: { cacheKey: "k", classifyEntity: classify },
        }),
      ).toBe(false);

      expect(
        hasSearchablePlayerSafeEntities([future, established], {
          temporalPolicy: { cacheKey: "k", classifyEntity: classify },
        }),
      ).toBe(true);

      expect(
        hasSearchablePlayerSafeEntities([uncertain, historical], {
          temporalPolicy: { cacheKey: "k", classifyEntity: classify },
        }),
      ).toBe(true);
    });
  });
});
