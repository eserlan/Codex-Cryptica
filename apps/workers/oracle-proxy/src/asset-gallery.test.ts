import { describe, expect, it } from "vitest";
import { handleAssetGallery } from "./asset-gallery";

function bucket(
  keys: { key: string; size: number; uploaded?: Date | string }[],
) {
  return {
    async list({ cursor }: { cursor?: string }) {
      // Single page is enough for these tests; pagination itself isn't the
      // thing under test here.
      if (cursor) return { objects: [], truncated: false };
      return { objects: keys, truncated: false };
    },
  };
}

function extractGalleryData(html: string) {
  const match = html.match(
    /<script id="gallery-data" type="application\/json">([\s\S]*?)<\/script>/,
  );
  if (!match) {
    throw new Error("Missing #gallery-data script in gallery HTML");
  }
  return JSON.parse(match[1].replace(/\\u003c/g, "<"));
}

describe("handleAssetGallery", () => {
  it("never surfaces private or vault-shaped prefixes, even ones not explicitly named", async () => {
    const env = {
      BUCKET: bucket([
        { key: "screenshots/generator-npc.jpg", size: 1000 },
        // Private per-user backup bundles — must never appear.
        { key: "cloud-backup/abc123/bundle.png", size: 5000 },
        // Real guest-published vault content — not ours to gallery.
        { key: "published/some-vault-id/map.png", size: 2000 },
        // Our own demo vault art — still vault-shaped, excluded on purpose.
        { key: "vault-samples/images/fantasy-npc2.png", size: 1500 },
        // JSON metadata, not an image.
        { key: "directory/listings/foo.json", size: 100 },
        // A prefix that doesn't exist yet in any exclude list — the
        // allowlist must still keep it out by default.
        { key: "some-future-private-feature/secret.png", size: 100 },
      ]),
    };

    const response = await handleAssetGallery(
      new Request("https://x/gallery"),
      env,
    );
    const html = await response.text();

    expect(html).toContain("screenshots/generator-npc.jpg");
    expect(html).not.toContain("cloud-backup");
    expect(html).not.toContain("published/some-vault-id");
    expect(html).not.toContain("vault-samples");
    expect(html).not.toContain("directory/listings");
    expect(html).not.toContain("some-future-private-feature");
  });

  it("includes the silhouette catalog alongside the live bucket listing", async () => {
    const env = { BUCKET: bucket([{ key: "og/traveller.jpg", size: 900 }]) };
    const response = await handleAssetGallery(
      new Request("https://x/gallery"),
      env,
    );
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain("Silhouettes");
    expect(html).toContain("fantasy-warrior-male");
  });

  it("skips non-image objects within an allowed prefix", async () => {
    const env = {
      BUCKET: bucket([
        { key: "screenshots/generator-npc.jpg", size: 1000 },
        { key: "screenshots/readme.txt", size: 50 },
      ]),
    };
    const response = await handleAssetGallery(
      new Request("https://x/gallery"),
      env,
    );
    const html = await response.text();

    expect(html).toContain("generator-npc.jpg");
    expect(html).not.toContain("readme.txt");
  });

  it("escapes R2-derived tile values at the client HTML sink", async () => {
    const env = {
      BUCKET: bucket([
        {
          key: 'screenshots/cover" onerror="alert(1).png',
          size: 1000,
        },
      ]),
    };
    const response = await handleAssetGallery(
      new Request("https://x/gallery"),
      env,
    );
    const html = await response.text();

    expect(html).toContain("function escapeHtml(value)");
    expect(html).toContain('href="${safeUrl}"');
    expect(html).toContain('alt="${safeName}"');
    expect(html).toContain('data-search="${safeSearch}"');
  });

  it("gives the asset filter an accessible name", async () => {
    const response = await handleAssetGallery(
      new Request("https://x/gallery"),
      { BUCKET: bucket([]) },
    );
    const html = await response.text();

    expect(html).toContain('aria-label="Filter assets by name or purpose"');
  });

  it("includes adventure-artwork and deduplicates preview/display pairs into one tile", async () => {
    const env = {
      BUCKET: bucket([
        {
          key: "adventure-artwork/loc-fantasy-forest-01-preview-7d41a3cb5bfa.webp",
          size: 12_000,
          uploaded: new Date("2026-11-10T10:00:00.000Z"),
        },
        {
          key: "adventure-artwork/loc-fantasy-forest-01-display-6cdd489d0aff.webp",
          size: 85_000,
          uploaded: new Date("2026-11-10T10:05:00.000Z"),
        },
        {
          key: "adventure-artwork/char-rogue-02-preview-aaaa1111bbbb.webp",
          size: 11_000,
          uploaded: new Date("2026-11-11T12:00:00.000Z"),
        },
        {
          key: "adventure-artwork/loc-tavern-03-display-cccc2222dddd.webp",
          size: 92_000,
          uploaded: new Date("2026-11-12T08:00:00.000Z"),
        },
      ]),
    };

    const response = await handleAssetGallery(
      new Request("https://x/gallery"),
      env,
    );
    const html = await response.text();
    const data = extractGalleryData(html);

    const group = data.groups.find(
      (g: { id: string }) => g.id === "adventure-artwork",
    );
    expect(group).toBeDefined();
    expect(group.title).toBe("Adventure Artwork");
    expect(group.items).toHaveLength(3);

    const forest = group.items.find(
      (it: { purpose: string }) => it.purpose === "Loc Fantasy Forest 01",
    );
    expect(forest).toEqual({
      key: "adventure-artwork/loc-fantasy-forest-01-display-6cdd489d0aff.webp",
      url: "https://assets.codexcryptica.com/adventure-artwork/loc-fantasy-forest-01-display-6cdd489d0aff.webp",
      thumbUrl:
        "https://assets.codexcryptica.com/adventure-artwork/loc-fantasy-forest-01-preview-7d41a3cb5bfa.webp",
      width: 320,
      height: 180,
      size: "83 KB",
      purpose: "Loc Fantasy Forest 01",
      uploaded: "2026-11-10T10:05:00.000Z",
    });

    const rogue = group.items.find(
      (it: { purpose: string }) => it.purpose === "Char Rogue 02",
    );
    expect(rogue?.url).toBe(
      "https://assets.codexcryptica.com/adventure-artwork/char-rogue-02-preview-aaaa1111bbbb.webp",
    );
    expect(rogue?.thumbUrl).toBeUndefined();

    const tavern = group.items.find(
      (it: { purpose: string }) => it.purpose === "Loc Tavern 03",
    );
    expect(tavern?.url).toBe(
      "https://assets.codexcryptica.com/adventure-artwork/loc-tavern-03-display-cccc2222dddd.webp",
    );
    expect(tavern?.thumbUrl).toBeUndefined();

    expect(html).toContain("item.thumbUrl || item.url");
    expect(html).toContain('src="${safeThumbUrl}"');
  });

  it("captures uploaded timestamps and renders the sort control", async () => {
    const env = {
      BUCKET: bucket([
        {
          key: "og/traveller.jpg",
          size: 900,
          uploaded: new Date("2026-11-01T00:00:00.000Z"),
        },
        {
          key: "og/fantasy.jpg",
          size: 1200,
          uploaded: "2026-11-05T15:30:00.000Z",
        },
        {
          key: "og/undated.jpg",
          size: 800,
        },
      ]),
    };

    const response = await handleAssetGallery(
      new Request("https://x/gallery"),
      env,
    );
    const html = await response.text();
    const data = extractGalleryData(html);

    const ogGroup = data.groups.find((g: { id: string }) => g.id === "og");
    expect(ogGroup.items).toEqual([
      expect.objectContaining({
        key: "og/fantasy.jpg",
        uploaded: "2026-11-05T15:30:00.000Z",
      }),
      expect.objectContaining({
        key: "og/traveller.jpg",
        uploaded: "2026-11-01T00:00:00.000Z",
      }),
      expect.objectContaining({
        key: "og/undated.jpg",
        uploaded: null,
      }),
    ]);

    expect(html).toContain('id="sortSelect"');
    expect(html).toContain('aria-label="Sort assets"');
    expect(html).toContain(
      '<option value="name-asc" selected>Name (A–Z)</option>',
    );
    expect(html).toContain('<option value="date-desc">Newest first</option>');
    expect(html).toContain('<option value="date-asc">Oldest first</option>');
  });

  it("renders a lightbox with arrow-key and escape navigation", async () => {
    const response = await handleAssetGallery(
      new Request("https://x/gallery"),
      { BUCKET: bucket([{ key: "og/one.jpg", size: 1024 }]) },
    );
    const html = await response.text();
    expect(html).toContain('id="lightbox"');
    expect(html).toContain('id="lbPrev"');
    expect(html).toContain('id="lbNext"');
    expect(html).toContain("ArrowLeft");
    expect(html).toContain("ArrowRight");
    expect(html).toContain("Escape");
    expect(html).toContain("if (!wasOpen) lbClose.focus()");
    expect(html).toContain('evt.key === "Tab"');
    expect(html).toContain("lightbox.contains(document.activeElement)");
    expect(html).toContain("width: 44px; height: 44px");
  });

  describe("mobile layout CSS", () => {
    async function renderHtml() {
      const response = await handleAssetGallery(
        new Request("https://x/gallery"),
        {
          BUCKET: bucket([{ key: "screenshots/a.jpg", size: 10 }]),
        },
      );
      return response.text();
    }

    function mobileBlock(html: string) {
      const start = html.indexOf("@media (max-width: 520px) {");
      if (start < 0) throw new Error("Missing 520px media block");
      const open = html.indexOf("{", start);
      let depth = 0;
      for (let i = open; i < html.length; i++) {
        if (html[i] === "{") depth++;
        else if (html[i] === "}" && --depth === 0) {
          return html.slice(open + 1, i);
        }
      }
      throw new Error("Unterminated 520px media block");
    }

    it("sizes the mobile search field to its input instead of a 260px basis", async () => {
      const block = mobileBlock(await renderHtml());
      expect(block).toContain("flex: 1 1 0");
      expect(block).not.toContain("260px");
    });

    it("makes the mobile jumplist a single sideways-scrolling row", async () => {
      const block = mobileBlock(await renderHtml());
      expect(block).toContain("flex-wrap: nowrap");
      expect(block).toContain("overflow-x: auto");
      expect(block).toMatch(/nav\.jumplist a \{[^}]*min-height: 44px/);
    });

    it("makes the mobile controls bar static and lowers the group scroll margin", async () => {
      const block = mobileBlock(await renderHtml());
      expect(block).toContain("position: static");
      expect(block).toMatch(/section\.group \{[^}]*scroll-margin-top: 12px/);
    });

    it("leaves the desktop base rules unchanged and uses no negative margins", async () => {
      const html = await renderHtml();
      const outside = html.replace(mobileBlock(html), "");
      expect(outside).toContain(
        ".search-field { position: relative; flex: 1 1 260px; max-width: 380px; }",
      );
      expect(outside).toContain("position: sticky; top: 0;");
      expect(outside).toContain(
        "nav.jumplist { display: flex; flex-wrap: wrap;",
      );
      expect(outside).toContain("scroll-margin-top: 96px");
      expect(html).not.toMatch(/margin[^;]*:\s*-\d/);
    });
  });

  it("returns 500 when the bucket binding is missing", async () => {
    const response = await handleAssetGallery(
      new Request("https://x/gallery"),
      {},
    );
    expect(response.status).toBe(500);
  });

  describe("aspect ratio and dimension preservation", () => {
    function extractTileRenderer(html: string) {
      const start = html.indexOf("const htmlEscapes =");
      const end = html.indexOf("function itemTime(");
      if (start < 0 || end < 0 || end <= start) {
        throw new Error("Could not locate tile() renderer in gallery HTML");
      }
      const source = html.slice(start, end);
      return new Function(`${source}; return tile;`)() as (
        item: Record<string, unknown>,
        isSilhouette: boolean,
      ) => string;
    }

    it("attaches exact-URL dimensions for portrait and landscape assets and omits unknown ones", async () => {
      const env = {
        BUCKET: bucket([
          {
            key: "adventure-artwork/npc-fantasy-traveller-01-preview-113508293189.webp",
            size: 15_198,
          },
          {
            key: "adventure-artwork/npc-fantasy-traveller-01-display-719b03cc0e1a.webp",
            size: 144_364,
          },
          {
            key: "adventure-artwork/loc-fantasy-castle-02-preview-8a674faf5620.webp",
            size: 12_894,
          },
          {
            key: "adventure-artwork/loc-fantasy-castle-02-display-22295dabe9e8.webp",
            size: 151_948,
          },
          {
            key: "adventure-artwork/unknown-portrait-preview-000011112222.webp",
            size: 9_000,
          },
          {
            key: "screenshots/legacy-unregistered.png",
            size: 10_000,
          },
        ]),
      };

      const response = await handleAssetGallery(
        new Request("https://x/gallery"),
        env,
      );
      const html = await response.text();
      const data = extractGalleryData(html);

      const adventureGroup = data.groups.find(
        (g: { id: string }) => g.id === "adventure-artwork",
      );
      const portrait = adventureGroup.items.find(
        (it: { key: string }) =>
          it.key ===
          "adventure-artwork/npc-fantasy-traveller-01-display-719b03cc0e1a.webp",
      );
      expect(portrait.width).toBe(240);
      expect(portrait.height).toBe(320);

      const landscape = adventureGroup.items.find(
        (it: { key: string }) =>
          it.key ===
          "adventure-artwork/loc-fantasy-castle-02-display-22295dabe9e8.webp",
      );
      expect(landscape.width).toBe(320);
      expect(landscape.height).toBe(180);

      const unknownAdventure = adventureGroup.items.find(
        (it: { key: string }) =>
          it.key ===
          "adventure-artwork/unknown-portrait-preview-000011112222.webp",
      );
      expect(unknownAdventure.width).toBeUndefined();
      expect(unknownAdventure.height).toBeUndefined();

      const screenshotsGroup = data.groups.find(
        (g: { id: string }) => g.id === "screenshots",
      );
      expect(screenshotsGroup.items[0].width).toBeUndefined();
      expect(screenshotsGroup.items[0].height).toBeUndefined();
    });

    it("uses intrinsic uncropped raster CSS while preserving 1:1 contain silhouette tiles", async () => {
      const response = await handleAssetGallery(
        new Request("https://x/gallery"),
        { BUCKET: bucket([{ key: "screenshots/a.jpg", size: 10 }]) },
      );
      const html = await response.text();
      const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/);
      expect(styleMatch).not.toBeNull();
      const css = styleMatch![1];

      expect(css).toMatch(/\.grid\s*\{[^}]*align-items:\s*start/);
      expect(css).not.toMatch(
        /\.thumb-wrap\s*\{[^}]*aspect-ratio:\s*4\s*\/\s*3/,
      );
      expect(css).not.toMatch(/object-fit:\s*cover/);
      expect(css).toMatch(
        /\.thumb-wrap img\s*\{[^}]*width:\s*100%;[^}]*height:\s*auto;[^}]*max-height:\s*360px;[^}]*object-fit:\s*contain/,
      );
      expect(css).toMatch(
        /\.silhouette-grid \.thumb-wrap\s*\{[^}]*aspect-ratio:\s*1\s*\/\s*1/,
      );
      expect(css).toMatch(
        /\.silhouette-grid \.thumb-wrap img\s*\{[^}]*width:\s*100%;[^}]*height:\s*100%;[^}]*object-fit:\s*contain/,
      );
    });

    it("emits width and height on raster tiles only when valid positive integers are present", async () => {
      const response = await handleAssetGallery(
        new Request("https://x/gallery"),
        { BUCKET: bucket([]) },
      );
      const html = await response.text();
      const tile = extractTileRenderer(html);

      const portraitHtml = tile(
        {
          key: "adventure-artwork/npc-fantasy-traveller-01-display-719b03cc0e1a.webp",
          url: "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-01-display-719b03cc0e1a.webp",
          thumbUrl:
            "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-01-preview-113508293189.webp",
          width: 240,
          height: 320,
          size: "141 KB",
          purpose: "Npc Fantasy Traveller 01",
          uploaded: null,
        },
        false,
      );
      expect(portraitHtml).toContain('width="240" height="320"');

      const landscapeHtml = tile(
        {
          key: "adventure-artwork/loc-fantasy-castle-02-display-22295dabe9e8.webp",
          url: "https://assets.codexcryptica.com/adventure-artwork/loc-fantasy-castle-02-display-22295dabe9e8.webp",
          thumbUrl:
            "https://assets.codexcryptica.com/adventure-artwork/loc-fantasy-castle-02-preview-8a674faf5620.webp",
          width: 320,
          height: 180,
          size: "148 KB",
          purpose: "Loc Fantasy Castle 02",
          uploaded: null,
        },
        false,
      );
      expect(landscapeHtml).toContain('width="320" height="180"');

      const unknownHtml = tile(
        {
          key: "screenshots/legacy.png",
          url: "https://assets.codexcryptica.com/screenshots/legacy.png",
          size: "10 KB",
          purpose: "Legacy",
          uploaded: null,
        },
        false,
      );
      expect(unknownHtml).not.toContain("width=");
      expect(unknownHtml).not.toContain("height=");

      const invalidDimsHtml = tile(
        {
          key: "screenshots/bad.png",
          url: "https://assets.codexcryptica.com/screenshots/bad.png",
          width: 0,
          height: -10,
          size: "10 KB",
          purpose: "Bad",
          uploaded: null,
        },
        false,
      );
      expect(invalidDimsHtml).not.toContain("width=");
      expect(invalidDimsHtml).not.toContain("height=");

      const silhouetteHtml = tile(
        {
          id: "fantasy-warrior-male",
          name: "Warrior",
          category: "fantasy",
          archetype: "warrior",
          r2Path: "silhouettes/fantasy/warrior.svg",
          url: "https://assets.codexcryptica.com/silhouettes/fantasy/warrior.svg?v=1",
          width: 100,
          height: 100,
        },
        true,
      );
      expect(silhouetteHtml).not.toContain("width=");
      expect(silhouetteHtml).not.toContain("height=");
    });
  });
});
