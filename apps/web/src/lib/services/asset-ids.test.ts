import { describe, expect, it } from "vitest";
import { hasValidAssetId } from "../../../../workers/oracle-proxy/src/publish-asset-policy";
import {
  assetIdCandidates,
  assetIdForPath,
  assetIdsToKeep,
  createAssetIds,
} from "./asset-ids";

const idsOf = (paths: string[]) => paths.map(createAssetIds(paths));

describe("assetIdForPath", () => {
  it("produces a stable, filesystem-safe id", () => {
    expect(assetIdForPath("./assets/my map.png")).toBe("assets_my_map.png");
    expect(assetIdForPath("/assets/a.png")).toBe(
      assetIdForPath("assets/a.png"),
    );
  });

  it("never emits a path separator", () => {
    // The worker rejects asset ids containing "/".
    expect(assetIdForPath("a/b/c.png")).not.toContain("/");
  });
});

describe("createAssetIds (#6602)", () => {
  it("leaves every id as it was when nothing clashes", () => {
    const paths = [
      "images/a_b.webp",
      "images/my map.png",
      "images/a/b/c.png",
      "./maps/x.png",
      "Ünïcode/é.png",
    ];
    expect(idsOf(paths)).toEqual(paths.map(assetIdForPath));
  });

  it.each([
    ["a folder", ["images/a_b.webp", "images/a/b.webp"]],
    ["a space", ["images/my_map.png", "images/my map.png"]],
    ["no folder", ["images/a.png", "images_a.png"]],
    ["two unusual names", ["images/a b.png", "images/a(b.png"]],
    ["non-Latin names", ["images/東京.png", "images/大阪.png"]],
    ["three files", ["images/a_b.png", "images/a b.png", "images/a/b.png"]],
    [
      "very long names",
      [`images/${"é".repeat(230)}`, `images/${"è".repeat(230)}`],
    ],
  ])("separates files that clash through %s", (_name, paths) => {
    const ids = idsOf(paths);
    expect(new Set(ids).size).toBe(paths.length);
    expect([...paths].reverse().map(createAssetIds(paths))).toEqual(
      [...ids].reverse(),
    );
    for (const id of ids) {
      // The publishing worker's own rule.
      expect(hasValidAssetId(id), id).toBe(true);
      // This ending marks a map file's content hash and is cut off elsewhere.
      expect(id).not.toMatch(/--[0-9a-f]{16}$/);
    }
  });

  it("cannot be tricked by a file named like a made id", () => {
    const clash = ["images/my_map.png", "images/my map.png"];
    const made = idsOf(clash)[1]!;
    const paths = [...clash, made.replace("images_", "images/"), made];
    const ids = idsOf(paths);
    expect(ids.slice(0, 2)).toEqual(idsOf(clash));
    expect(new Set(ids).size).toBe(paths.length);
    // Another device finds each file by the same id.
    paths.forEach((path, i) => expect(assetIdCandidates(path)[0]).toBe(ids[i]));
  });

  it("keeps the plain id for an ordinary name in a clash", () => {
    const paths = ["images/my_map.png", "images/my map.png"];
    expect(idsOf(paths)[0]).toBe("images_my_map.png");
  });

  it("does not treat two spellings of one path as a clash", () => {
    expect(idsOf(["./images/a b.png", "images/a b.png"])).toEqual([
      "images_a_b.png",
      "images_a_b.png",
    ]);
  });
});

describe("assetIdsToKeep", () => {
  const clash = ["images/a b.png", "images/a(b.png"];
  const [firstId, secondId] = idsOf(clash);

  it("lists one id per file when nothing clashes", () => {
    expect(assetIdsToKeep(["images/a b.png"], new Set())).toEqual([
      "images_a_b.png",
    ]);
  });

  it("keeps the copy an older version stored while a clash is not yet sent", () => {
    expect(assetIdsToKeep(clash, new Set(["images_a_b.png"])).sort()).toEqual(
      ["images_a_b.png", firstId, secondId].sort(),
    );
  });

  it("keeps a file's own copy after the file it clashed with is gone", () => {
    expect(assetIdsToKeep([clash[0]!], new Set([firstId!]))).toContain(firstId);
  });
});

describe("assetIdCandidates", () => {
  it("looks for an ordinary name once, and an unusual one by its own id first", () => {
    expect(assetIdCandidates("images/a_b.png")).toEqual(["images_a_b.png"]);
    const paths = ["images/a_b.png", "images/a b.png"];
    expect(assetIdCandidates("images/a b.png")).toEqual([
      createAssetIds(paths)("images/a b.png"),
      "images_a_b.png",
    ]);
  });
});
