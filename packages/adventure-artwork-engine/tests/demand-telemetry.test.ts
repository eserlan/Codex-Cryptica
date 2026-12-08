import { describe, expect, it } from "vitest";
import { seedArtwork } from "../src/catalogue/seed";
import {
  readyArtworkCatalogue,
  isCatalogueVersion,
  publicDemandCues,
} from "../src/demand-telemetry";

describe("artwork demand metadata", () => {
  it("fingerprints the validated public catalogue independently of asset order", async () => {
    const assets = seedArtwork.slice(0, 2);
    const ready = await readyArtworkCatalogue(assets);
    expect(ready.status).toBe("ready");
    if (ready.status !== "ready") throw new Error("not ready");
    expect(isCatalogueVersion(ready.catalogueVersion)).toBe(true);
    expect(await readyArtworkCatalogue([...assets].reverse())).toEqual(ready);
    const modified = await readyArtworkCatalogue(
      assets.map((asset, i) =>
        i === 0 ? { ...asset, version: asset.version + 1 } : asset,
      ),
    );
    expect(modified).not.toEqual(ready);
    const empty = await readyArtworkCatalogue([]);
    expect(empty).toMatchObject({ status: "ready", publicAssetIds: new Set() });
  });

  it("allows only reviewed generic tags and demographic dimensions", () => {
    expect(
      publicDemandCues([
        "smith",
        "Mira",
        "smith",
        "private-record",
        "images/private.webp",
      ]),
    ).toEqual(["smith"]);
    expect(
      publicDemandCues(["adult", "female", "smith", "Mira"], true),
    ).toEqual(["adult", "female"]);
  });
});
