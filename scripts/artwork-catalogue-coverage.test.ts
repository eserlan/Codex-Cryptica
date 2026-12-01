import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { parseCatalogue } from "../packages/adventure-artwork-engine/src/catalogue";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";
import {
  catalogueCoverage,
  catalogueInventoryMarkdown,
} from "./artwork-catalogue-coverage";

describe("artwork catalogue coverage", () => {
  it("reconciles the approved seed and reports intentional unknown dimensions", () => {
    const report = catalogueCoverage(seedArtwork);
    expect(report.total).toBe(
      seedArtwork.filter((asset) => !asset.withdrawn).length,
    );
    expect(report.byType).toEqual({
      location: 43,
      npc: 73,
      scene: 6,
      atmosphere: 16,
      monster: 0,
    });
    expect(report.byGenre["science-fiction"]!.npc).toBe(0);
    expect(report.npc.byGenre.fantasy!.total).toBe(53);
    expect(report.npc.byGenre.contemporary!.total).toBe(20);
  });

  it("exposes genuine demographic gaps instead of forcing binary labels", () => {
    const report = catalogueCoverage(seedArtwork);
    expect(
      report.npc.byGenre.fantasy!.presentation.unspecified,
    ).toBeGreaterThan(0);
    expect(report.npc.byGenre.fantasy!.age.unspecified).toBeGreaterThan(0);
    expect(
      report.npc.byGenre.contemporary!.presentation.female,
    ).toBeGreaterThan(0);
    expect(report.npc.byGenre.contemporary!.presentation.male).toBeGreaterThan(
      0,
    );
  });

  it("reports each portrait and variant role count", () => {
    const report = catalogueCoverage(seedArtwork);
    expect(report.npc.byGenre.fantasy!.roles.guard).toBeGreaterThan(1);
    expect(report.npc.portraits).toHaveLength(73);
    expect(
      report.npc.portraits.find(
        (a) => a.id === "npc-fantasy-dragonborn-paladin-01",
      )?.demographicCues,
    ).toEqual([]);
  });

  it("keeps the documented preview/display inventory consistent with the seed", () => {
    const doc = readFileSync(
      new URL("../docs/ADVENTURE_ARTWORK_CATALOG.md", import.meta.url),
      "utf8",
    );
    expect(doc).toContain(catalogueInventoryMarkdown());
  });

  it("uses the real catalogue validator, excludes withdrawn assets and accepts sparse metadata", () => {
    const original = parseCatalogue(seedArtwork).find((a) => a.type === "npc")!;
    const sparse = {
      ...original,
      primaryCues: ["worker"],
      demographicCues: [],
    };
    const report = catalogueCoverage([
      sparse,
      { ...sparse, id: "withdrawn", withdrawn: true },
    ]);
    expect(report.total).toBe(1);
    expect(report.npc.byGenre.fantasy!.age.unspecified).toBe(1);
    expect(report.npc.byGenre.fantasy!.presentation.unspecified).toBe(1);
    expect(() =>
      catalogueCoverage([{ ...sparse, demographicCues: ["invented"] }]),
    ).toThrow();
  });
});
