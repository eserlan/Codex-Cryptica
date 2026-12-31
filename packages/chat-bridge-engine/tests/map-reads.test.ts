import { describe, expect, it } from "bun:test";
import type { Map as VaultMap } from "schema";
import { answerCommand } from "../src/answer";
import { toSharedMap, type NoteSource, type SharedMap } from "../src/index";

const vaultMap = (over: Partial<VaultMap> & { id: string }): VaultMap => ({
  name: "Mill",
  assetPath: `maps/${over.id}.webp`,
  dimensions: { width: 2000, height: 1000 },
  pins: [],
  ...over,
});

const mill = vaultMap({
  id: "map-mill",
  parentEntityId: "mill",
  grid: { type: "square", size: 50, offsetX: 5, offsetY: 0 },
  fogOfWar: { maskPath: "maps/secret-mask.png" },
  pins: [
    {
      id: "pin-secret",
      mapId: "map-mill",
      entityId: "cellar",
      coordinates: { x: 12, y: 34 },
      visuals: {},
    } as VaultMap["pins"][number],
  ],
  hexCrawl: {
    enabled: true,
    hexes: { "0,0": { note: "GM-NOTE" } },
  } as unknown as VaultMap["hexCrawl"],
});
const cellar = vaultMap({
  id: "map-cellar",
  name: "Cellar",
  parentEntityId: "cellar",
  playerVisible: true,
});

const shared = (maps: VaultMap[]) =>
  maps.map((m) => toSharedMap(m, () => false));

function source(
  listMaps: NoteSource["listMaps"] | null,
  vaultId = () => "v1",
): NoteSource {
  return {
    activeVaultId: vaultId,
    findNotes: async () => [],
    readNote: async (id) =>
      ["mill", "cellar", "inn"].includes(id)
        ? {
            id,
            title: id,
            type: "location",
            aliases: [],
            labels: [],
            content: "",
            lore: "",
            hidden: false,
          }
        : null,
    connectionsOf: () => [],
    ...(listMaps ? { listMaps } : {}),
  };
}

const grant = { vaultId: "v1", expiresAt: 10_000 };
const ask = async (
  name: string,
  args: unknown,
  from: NoteSource = source(async () => shared([mill, cellar])),
  now = 1,
) => {
  const text = await answerCommand(
    { name, value: JSON.stringify(args) },
    grant,
    from,
    () => now,
  );
  return text === null ? null : JSON.parse(text);
};

describe("list_entity_maps", () => {
  it("finds the linked map with its ID, size, visibility and revision", async () => {
    const reply = await ask("list_entity_maps", { entityId: "mill" });
    expect(reply).toMatchObject({
      status: "ok",
      entityId: "mill",
      total: 1,
      truncated: false,
      maps: [
        {
          mapId: "map-mill",
          name: "Mill",
          kind: "entity",
          background: "image",
          dimensions: { width: 2000, height: 1000 },
          hiddenFromPlayers: true,
          opensWithViewMap: true,
        },
      ],
    });
    expect(reply.maps[0].revision).toMatch(/^[0-9a-f]{64}$/);
  });

  it("tells no linked map, a missing entry, unloaded maps and a closed app apart", async () => {
    expect(await ask("list_entity_maps", { entityId: "inn" })).toMatchObject({
      status: "ok",
      total: 0,
      maps: [],
    });
    expect(await ask("list_entity_maps", { entityId: "nobody" })).toBeNull();
    expect(
      await ask(
        "list_entity_maps",
        { entityId: "mill" },
        source(async () => null),
      ),
    ).toMatchObject({ errorCode: "maps_unavailable" });
    expect(
      await ask("list_entity_maps", { entityId: "mill" }, source(null)),
    ).toMatchObject({
      errorCode: "tab_offline",
      reason: "foreground_required",
    });
    expect(
      await ask("list_entity_maps", { entityId: "nobody" }, source(null)),
    ).toMatchObject({
      errorCode: "tab_offline",
      reason: "foreground_required",
    });
    expect(
      await ask(
        "list_entity_maps",
        { entityId: "nobody" },
        source(async () => null),
      ),
    ).toMatchObject({ errorCode: "maps_unavailable" });
  });

  it("refuses after the share ends, for another vault, and when the vault changes meanwhile", async () => {
    const maps = async () => shared([mill]);
    expect(
      await ask("list_entity_maps", { entityId: "mill" }, source(maps), 10_000),
    ).toBeNull();
    expect(
      await ask(
        "list_entity_maps",
        { entityId: "mill" },
        source(maps, () => "v2"),
      ),
    ).toBeNull();
    let active = "v1";
    const switching = source(
      async () => {
        active = "v2";
        return shared([mill]);
      },
      () => active,
    );
    expect(
      await ask("list_entity_maps", { entityId: "mill" }, switching),
    ).toBeNull();
  });

  it("refuses unknown arguments", async () => {
    expect(
      await ask("list_entity_maps", { entityId: "mill", x: 1 }),
    ).toBeNull();
    expect(await ask("list_entity_maps", {})).toBeNull();
  });
});

describe("map secrecy and revisions", () => {
  it("never sends file paths, grid, fog, markers or hex notes", async () => {
    const reply = await ask("list_entity_maps", { entityId: "mill" });
    expect(Object.keys(reply.maps[0]).sort()).toEqual([
      "background",
      "dimensions",
      "hiddenFromPlayers",
      "kind",
      "mapId",
      "name",
      "opensWithViewMap",
      "revision",
    ]);
    const text = JSON.stringify(reply);
    for (const secret of ["maps/", "mask", "pin-secret", "GM-NOTE"])
      expect(text).not.toContain(secret);
  });

  it("changes the revision with the image, and not with a marker, grid or first opening", async () => {
    const revisionOf = async (map: VaultMap) =>
      (
        await ask(
          "list_entity_maps",
          { entityId: "mill" },
          source(async () => shared([map])),
        )
      ).maps[0].revision;
    const before = await revisionOf(mill);
    expect(await revisionOf({ ...mill, pins: [], grid: undefined })).toBe(
      before,
    );
    expect(
      await revisionOf({ ...mill, dimensions: { width: 0, height: 0 } }),
    ).toBe(before);
    expect(await revisionOf({ ...mill, assetPath: "maps/new.webp" })).not.toBe(
      before,
    );
  });
});

it("hides a player-visible map whose entry is hidden", () => {
  const map: SharedMap = toSharedMap(cellar, () => true);
  expect(map.hiddenFromPlayers).toBe(true);
});

it("ties the revision to the vault when a client can reach several", async () => {
  const text = await answerCommand(
    {
      name: "list_entity_maps",
      value: JSON.stringify({ entityId: "mill" }),
      envelope: {
        contractVersion: 2,
        requestId: "r1",
        connectionId: "c1",
        clientId: "client",
        grantId: "g1",
        vaultId: "v1",
        scope: "read",
        grantVersion: 1,
        admittedAt: 0,
        expiresAt: 9_000,
      },
    },
    grant,
    source(async () => shared([mill])),
    () => 1,
  );
  const reply = JSON.parse(text!);
  expect(reply.vaultId).toBe("v1");
  expect(reply.maps[0].revision).toStartWith("v2:");
});
