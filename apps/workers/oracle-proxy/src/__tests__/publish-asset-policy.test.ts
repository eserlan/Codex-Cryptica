import { describe, expect, it } from "vitest";
import {
  ALLOWED_ASSET_TYPES,
  detectAssetType,
  hasValidAssetId,
} from "../publish-asset-policy";

const signatures: [string, number[]][] = [
  ["image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  ["image/jpeg", [0xff, 0xd8, 0xff]],
  ["image/webp", [...new TextEncoder().encode("RIFF1234WEBP")]],
  ["image/avif", [...new TextEncoder().encode("1234ftypavif")]],
  ["image/avif", [...new TextEncoder().encode("1234ftypavis")]],
];

describe("published asset policy", () => {
  it.each(signatures)("detects %s by its signature", (mimeType, signature) => {
    expect(detectAssetType(new Uint8Array(signature))).toBe(mimeType);
    expect(ALLOWED_ASSET_TYPES.has(mimeType)).toBe(true);
  });

  it.each(signatures)(
    "rejects truncated and corrupted %s signatures",
    (_mimeType, signature) => {
      expect(
        detectAssetType(new Uint8Array(signature.slice(0, -1))),
      ).toBeNull();
      const corrupted = new Uint8Array(signature);
      corrupted[corrupted.length - 1] ^= 0xff;
      expect(detectAssetType(corrupted)).toBeNull();
    },
  );

  it.each(["", "<svg></svg>", "RIFF1234WAVE", "1234ftypheic", "riff1234WEBP"])(
    "rejects unsupported content %j",
    (text) => {
      expect(detectAssetType(new TextEncoder().encode(text))).toBeNull();
    },
  );

  it.each(["image.png", "a_b-1.avif", "a".repeat(128)])(
    "accepts asset id %j",
    (id) => {
      expect(hasValidAssetId(id)).toBe(true);
    },
  );

  it.each(["", ".hidden", "../image.png", "a/b", "a".repeat(129), "ä.png"])(
    "rejects asset id %j",
    (id) => {
      expect(hasValidAssetId(id)).toBe(false);
    },
  );
});
