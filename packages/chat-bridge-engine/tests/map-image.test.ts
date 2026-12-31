import { describe, expect, it, mock } from "bun:test";
import { parseSetEntityMapImage } from "schema";
import {
  ImageMutations,
  type CommitMapImage,
  type SharedMap,
} from "../src/index";
import { mapRevision } from "../src/map-reads";

const map: SharedMap = {
  id: "map-1",
  name: "Mill",
  entityId: "mill",
  isWorldMap: false,
  hasImage: true,
  imagePath: "maps/a.webp",
  width: 0,
  height: 0,
  hiddenFromPlayers: true,
} as unknown as SharedMap;
const edit = { entityId: "mill", imageId: "img_1", requestId: "r1" };

function setup(commitMapImage?: CommitMapImage) {
  const mutations = new ImageMutations({
    store: {} as never,
    source: { activeVaultId: () => "v1" } as never,
    grant: { vaultId: "v1", expiresAt: Date.now() + 60_000 } as never,
    sessionKey: "k",
    commitEntityImage: { commitMapImage } as never,
  });
  return async (args: unknown, current = () => true) =>
    JSON.parse(
      (await mutations.dispatch(
        "set_entity_map_image",
        JSON.stringify(args),
        current,
      ))!,
    );
}

describe("parseSetEntityMapImage", () => {
  it("accepts a first image and a replacement", () => {
    expect(parseSetEntityMapImage(edit)).toEqual(edit);
    const replace = { ...edit, mapId: "map-1", expectedRevision: "rev" };
    expect(parseSetEntityMapImage(replace)).toEqual(replace);
  });

  it.each([
    { ...edit, mapId: "map-1" },
    { ...edit, expectedRevision: "rev" },
    { ...edit, imageId: "../secret" },
    { ...edit, grid: "hex" },
    { entityId: "mill", imageId: "img_1" },
    null,
  ])("refuses %j", (args) => {
    expect(parseSetEntityMapImage(args)).toBeNull();
  });
});

describe("set_entity_map_image", () => {
  it("saves once when the same request is repeated", async () => {
    const commit = mock(async () => ({
      ok: true as const,
      map,
      replaced: false,
    }));
    const ask = setup(commit);
    const first = await ask(edit);
    expect(first).toEqual({
      outcome: "saved",
      entityId: "mill",
      mapId: "map-1",
      replaced: false,
      hiddenFromPlayers: true,
      revision: await mapRevision(map),
    });
    expect(await ask(edit)).toEqual(first);
    expect(await ask({ ...edit, imageId: "img_2" })).toMatchObject({
      outcome: "conflict",
    });
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("lets a refused request be tried again", async () => {
    const commit = mock(async () => ({
      ok: false as const,
      outcome: "unavailable" as const,
      code: "maps_unavailable" as const,
      message: "Not yet.",
    }));
    const ask = setup(commit);
    expect(await ask(edit)).toEqual({
      outcome: "unavailable",
      code: "maps_unavailable",
      message: "Not yet.",
    });
    await ask(edit);
    expect(commit).toHaveBeenCalledTimes(2);
  });

  it("does not claim that nothing changed when the save breaks off", async () => {
    const ask = setup(async () => {
      throw new Error("lost");
    });
    const reply = await ask(edit);
    expect(reply.outcome).toBe("unknown");
    expect(reply.message).toContain("list_entity_maps");
  });

  it("changes nothing without a live share, valid input or a writer", async () => {
    const commit = mock();
    const ask = setup(commit as never);
    expect((await ask(edit, () => false)).outcome).toBe("unavailable");
    expect((await ask({ entityId: "mill" })).outcome).toBe("invalid");
    expect(commit).not.toHaveBeenCalled();
    expect((await setup()(edit)).outcome).toBe("unavailable");
  });
});
