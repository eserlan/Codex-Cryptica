import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SILHOUETTES,
  SILHOUETTE_MAP,
  SILHOUETTE_ASSET_BASE,
  SILHOUETTE_ASSET_VERSION,
  SilhouetteDefinitionSchema,
  clearSilhouetteCache,
  getSilhouetteUrl,
  loadSilhouetteDataUri,
  loadSilhouetteImageUrl,
  loadSilhouetteSvg,
  svgToDataUri,
  tintSilhouetteSvg,
} from "./silhouettes";

describe("Silhouette Registry & Schema", () => {
  it("validates all registered silhouettes against SilhouetteDefinitionSchema", () => {
    expect(SILHOUETTES.length).toBeGreaterThanOrEqual(20);

    for (const silhouette of SILHOUETTES) {
      const result = SilhouetteDefinitionSchema.safeParse(silhouette);
      expect(result.success, `Invalid silhouette: ${silhouette.id}`).toBe(true);
      expect(silhouette.r2Path).toMatch(/^silhouettes\/[a-z0-9-_/]+\.svg$/);
      // The artwork is fetched from R2, never inlined: a definition carrying
      // markup would put megabytes back into every bundle that imports schema.
      expect(silhouette).not.toHaveProperty("svgContent");
    }
  });

  it("ensures all silhouette IDs are unique", () => {
    const ids = SILHOUETTES.map((s) => s.id);
    const uniqueIds = new Set(ids);
    expect(uniqueIds.size).toBe(ids.length);
  });

  it("indexes all silhouettes in SILHOUETTE_MAP", () => {
    expect(SILHOUETTE_MAP.size).toBe(SILHOUETTES.length);
    for (const s of SILHOUETTES) {
      expect(SILHOUETTE_MAP.get(s.id)).toBe(s);
    }
  });

  it("includes practical fantasy and sci-fi items and note motifs", () => {
    const ids = new Set(SILHOUETTES.map((silhouette) => silhouette.id));

    for (const id of [
      "fantasy-item-heraldic-shield",
      "fantasy-item-alchemist-potion",
      "fantasy-item-royal-crown",
      "fantasy-item-ancient-key",
      "fantasy-location-kingdom",
      "fantasy-location-province",
      "fantasy-location-sailing-ship",
      "fantasy-note-sealed-letter",
      "fantasy-note-treasure-map",
      "fantasy-note-quest-notice",
      "scifi-item-plasma-cell",
      "scifi-item-datapad",
      "scifi-item-explorer-helmet",
      "scifi-item-alien-relic",
      "scifi-note-star-chart",
      "scifi-note-encrypted-transmission",
      "scifi-note-mission-dossier",
      "scifi-character-alien-diplomat",
      "scifi-character-frontier-marshal",
      "scifi-character-salvage-diver",
      "scifi-location-desert-colony",
      "scifi-location-alien-ruins",
      "scifi-location-terraforming-facility",
      "scifi-faction-stellar-republic",
      "scifi-faction-mining-consortium",
      "scifi-faction-alien-hive",
      "scifi-event-hyperspace-arrival",
      "scifi-event-solar-storm",
      "scifi-event-first-contact",
    ]) {
      expect(ids.has(id), `Missing ${id}`).toBe(true);
    }
  });
});

describe("Silhouette artwork loading", () => {
  const definition = { r2Path: "silhouettes/item/fantasy/relic-blade.svg" };
  const markup =
    '<svg width="512" height="512" viewBox="0 0 512 512"><path fill="currentColor" d="M0 0h1v1H0z"/></svg>';
  const ok = () =>
    vi.fn(async () => new Response(markup, { status: 200 })) as any;

  beforeEach(() => {
    clearSilhouetteCache();
  });

  it("addresses artwork by its R2 key, stamped with the cache generation", () => {
    // The stamp is what keeps a cached, CORS-less copy of the bare URL from
    // blanking the glyph — see SILHOUETTE_ASSET_VERSION.
    expect(getSilhouetteUrl(definition)).toBe(
      `${SILHOUETTE_ASSET_BASE}silhouettes/item/fantasy/relic-blade.svg?v=${SILHOUETTE_ASSET_VERSION}`,
    );
  });

  it("offers the bare address for sharing", () => {
    expect(getSilhouetteUrl(definition, undefined, { bare: true })).toBe(
      `${SILHOUETTE_ASSET_BASE}silhouettes/item/fantasy/relic-blade.svg`,
    );
  });

  it("tints through currentColor, which an SVG loaded as an image cannot inherit", () => {
    expect(tintSilhouetteSvg(markup, "#5e3018")).toContain('fill="#5e3018"');
    expect(tintSilhouetteSvg(markup, "#5e3018")).not.toContain("currentColor");
  });

  it("fetches artwork once and shares it with every later caller", async () => {
    const fetchImpl = ok();

    const [first, second] = await Promise.all([
      loadSilhouetteSvg(definition, { fetch: fetchImpl }),
      loadSilhouetteSvg(definition, { fetch: fetchImpl }),
    ]);
    const third = await loadSilhouetteSvg(definition, { fetch: fetchImpl });

    expect(first).toBe(markup);
    expect(second).toBe(markup);
    expect(third).toBe(markup);
    // A graph full of nodes and a picker full of tiles share one request.
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("returns a tinted data URI ready for a canvas background", async () => {
    const uri = await loadSilhouetteDataUri(definition, "#5e3018", {
      fetch: ok(),
    });

    expect(uri).toBe(svgToDataUri(tintSilhouetteSvg(markup, "#5e3018")));
  });

  it("shares tinted artwork and separates theme colours", async () => {
    const fetchImpl = ok();
    const first = await loadSilhouetteDataUri(definition, "#123456", {
      fetch: fetchImpl,
    });
    const repeated = await loadSilhouetteDataUri(definition, "#123456", {
      fetch: fetchImpl,
    });
    const otherTheme = await loadSilhouetteDataUri(definition, "#abcdef", {
      fetch: fetchImpl,
    });
    expect(repeated).toBe(first);
    expect(otherTheme).not.toBe(first);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("retries tinted artwork after a failed fetch", async () => {
    expect(
      await loadSilhouetteDataUri(definition, "#123456", {
        fetch: vi.fn().mockRejectedValue(new Error("offline")),
      }),
    ).toBeNull();
    expect(
      await loadSilhouetteDataUri(definition, "#123456", { fetch: ok() }),
    ).not.toBeNull();
  });

  describe("as an object URL for the graph", () => {
    const realCreate = URL.createObjectURL;
    const realRevoke = URL.revokeObjectURL;
    let created: Blob[];
    beforeEach(() => {
      created = [];
      URL.createObjectURL = vi.fn((blob: Blob) => {
        created.push(blob);
        return `blob:silhouette-${created.length}`;
      }) as any;
      URL.revokeObjectURL = vi.fn();
    });
    afterEach(() => {
      URL.createObjectURL = realCreate;
      URL.revokeObjectURL = realRevoke;
    });

    it("hands out one short tinted URL per artwork and colour", async () => {
      const fetch = ok();
      const [a, b] = await Promise.all([
        loadSilhouetteImageUrl(definition, "#123456", { fetch }),
        loadSilhouetteImageUrl(definition, "#123456", { fetch }),
      ]);
      expect(a).toBe("blob:silhouette-1");
      expect(b).toBe(a);
      expect(created).toHaveLength(1);
      expect(created[0].type).toBe("image/svg+xml");
      expect(await created[0].text()).toContain("#123456");

      expect(
        await loadSilhouetteImageUrl(definition, "#654321", { fetch }),
      ).toBe("blob:silhouette-2");
      clearSilhouetteCache();
      await Promise.resolve();
      await Promise.resolve();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:silhouette-1");
    });

    it("returns null and retries when the artwork cannot be fetched (negative)", async () => {
      expect(
        await loadSilhouetteImageUrl(definition, "#123456", {
          fetch: vi.fn().mockRejectedValue(new Error("offline")),
        }),
      ).toBeNull();
      expect(created).toHaveLength(0);
      expect(
        await loadSilhouetteImageUrl(definition, "#123456", { fetch: ok() }),
      ).toBe("blob:silhouette-1");
    });

    it("falls back to a data URI where object URLs are unavailable", async () => {
      URL.createObjectURL = undefined as any;
      const url = await loadSilhouetteImageUrl(definition, "#123456", {
        fetch: ok(),
      });
      expect(url?.startsWith("data:image/svg+xml")).toBe(true);
    });
  });

  it("returns null when the artwork cannot be reached, and retries later", async () => {
    const offline = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as any;

    expect(await loadSilhouetteSvg(definition, { fetch: offline })).toBeNull();
    expect(
      await loadSilhouetteDataUri(definition, "#5e3018", { fetch: offline }),
    ).toBeNull();

    // The failure is not cached, so coming back online resolves it.
    const recovered = await loadSilhouetteSvg(definition, { fetch: ok() });
    expect(recovered).toBe(markup);
  });

  it("treats a non-200 as unreachable rather than as artwork", async () => {
    const missing = vi.fn(
      async () => new Response("nope", { status: 404 }),
    ) as any;

    expect(await loadSilhouetteSvg(definition, { fetch: missing })).toBeNull();
  });
});
