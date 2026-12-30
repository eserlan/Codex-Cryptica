import { describe, expect, it } from "vitest";
import { findStoredAssets } from "./stored-assets";
import { MANIFEST, makeRuntime } from "./test-helpers";

const credentials = { backupId: "b-1", ownerCode: "code-1" };
const map = {
  assetId: "maps_fens.webp--0123456789abcdef",
  path: "maps/fens.webp",
  mimeType: "image/webp",
};
const other = { assetId: "a.png", path: "a.png", mimeType: "image/png" };
const backup = (bundle: unknown) => ({
  ok: true,
  status: 200,
  body: { manifest: MANIFEST, bundle },
});

describe("files the backup already holds", () => {
  it("returns the wanted files under the ids the backup uses", async () => {
    const { runtime } = makeRuntime([backup({ assetManifest: [other, map] })]);
    expect(
      await findStoredAssets(runtime, credentials, [map.path, "gone.png"]),
    ).toEqual({ ok: true, value: [map] });
  });

  it("asks nothing when no file is wanted", async () => {
    const { runtime, calls } = makeRuntime();
    expect(await findStoredAssets(runtime, credentials, [])).toEqual({
      ok: true,
      value: [],
    });
    expect(calls).toEqual([]);
  });

  it("finds nothing in a backup without a file list or a first save", async () => {
    const { runtime } = makeRuntime([
      backup({ entities: [] }),
      { ok: false, status: 404, body: null },
    ]);
    for (let i = 0; i < 2; i++) {
      expect(await findStoredAssets(runtime, credentials, ["a.png"])).toEqual({
        ok: true,
        value: [],
      });
    }
  });

  it("reports any other failure, so a save does not go on without the list", async () => {
    const { runtime } = makeRuntime([
      { ok: false, status: 500, body: { error: { message: "Down" } } },
    ]);
    expect(
      await findStoredAssets(runtime, credentials, ["a.png"]),
    ).toMatchObject({ ok: false, error: "Down", status: 500 });
  });
});
