import { describe, expect, it } from "vitest";
import {
  buildAssetDimensionIndex,
  isValidAssetDimensions,
  lookupKnownAssetDimensions,
} from "./asset-gallery-dimensions";

describe("asset-gallery-dimensions", () => {
  it("resolves mixed portrait (3:4) and landscape (16:9) seed artwork by exact URL", () => {
    expect(
      lookupKnownAssetDimensions(
        "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-01-preview-113508293189.webp",
      ),
    ).toEqual({ width: 240, height: 320 });

    expect(
      lookupKnownAssetDimensions(
        "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-01-display-719b03cc0e1a.webp",
      ),
    ).toEqual({ width: 768, height: 1024 });

    expect(
      lookupKnownAssetDimensions(
        "https://assets.codexcryptica.com/adventure-artwork/loc-fantasy-castle-02-preview-8a674faf5620.webp",
      ),
    ).toEqual({ width: 320, height: 180 });

    expect(
      lookupKnownAssetDimensions(
        "https://assets.codexcryptica.com/adventure-artwork/loc-fantasy-castle-02-display-22295dabe9e8.webp",
      ),
    ).toEqual({ width: 1280, height: 720 });
  });

  it("returns undefined for unregistered, query-modified, or empty URLs", () => {
    expect(
      lookupKnownAssetDimensions(
        "https://assets.codexcryptica.com/screenshots/generator-npc.jpg",
      ),
    ).toBeUndefined();

    expect(
      lookupKnownAssetDimensions(
        "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-01-preview-113508293189.webp?v=1",
      ),
    ).toBeUndefined();

    expect(lookupKnownAssetDimensions("")).toBeUndefined();
  });

  it("rejects non-positive, fractional, non-finite, and invalid dimensions", () => {
    expect(isValidAssetDimensions({ width: 0, height: 320 })).toBe(false);
    expect(isValidAssetDimensions({ width: 240, height: -320 })).toBe(false);
    expect(isValidAssetDimensions({ width: 240.5, height: 320 })).toBe(false);
    expect(isValidAssetDimensions({ width: Number.NaN, height: 320 })).toBe(
      false,
    );
    expect(
      isValidAssetDimensions({ width: Number.POSITIVE_INFINITY, height: 320 }),
    ).toBe(false);
    expect(isValidAssetDimensions(null)).toBe(false);
    expect(isValidAssetDimensions({ width: 240, height: 320 })).toBe(true);

    const index = buildAssetDimensionIndex([
      {
        variants: {
          preview: {
            url: "https://assets.codexcryptica.com/adventure-artwork/bad-zero.webp",
            width: 0,
            height: 320,
          },
          display: {
            url: "https://assets.codexcryptica.com/adventure-artwork/bad-neg.webp",
            width: 768,
            height: -1024,
          },
        },
      },
      {
        variants: {
          preview: {
            url: "https://assets.codexcryptica.com/adventure-artwork/bad-float.webp",
            width: 240.25,
            height: 320,
          },
          display: {
            url: "https://assets.codexcryptica.com/adventure-artwork/valid-ok.webp",
            width: 768,
            height: 1024,
          },
        },
      },
    ]);

    expect(
      lookupKnownAssetDimensions(
        "https://assets.codexcryptica.com/adventure-artwork/bad-zero.webp",
        index,
      ),
    ).toBeUndefined();
    expect(
      lookupKnownAssetDimensions(
        "https://assets.codexcryptica.com/adventure-artwork/bad-neg.webp",
        index,
      ),
    ).toBeUndefined();
    expect(
      lookupKnownAssetDimensions(
        "https://assets.codexcryptica.com/adventure-artwork/bad-float.webp",
        index,
      ),
    ).toBeUndefined();
    expect(
      lookupKnownAssetDimensions(
        "https://assets.codexcryptica.com/adventure-artwork/valid-ok.webp",
        index,
      ),
    ).toEqual({ width: 768, height: 1024 });
  });
});
