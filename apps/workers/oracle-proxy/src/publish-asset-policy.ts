export const ALLOWED_ASSET_TYPES = new Set([
  "image/avif",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

function matchesBytes(body: Uint8Array, signature: number[]): boolean {
  return (
    body.length >= signature.length &&
    signature.every((byte, index) => body[index] === byte)
  );
}

function hasBrand(body: Uint8Array, offset: number, brand: string): boolean {
  return new TextDecoder().decode(body.slice(offset, offset + 4)) === brand;
}

function isWebP(body: Uint8Array): boolean {
  return (
    body.length >= 12 && hasBrand(body, 0, "RIFF") && hasBrand(body, 8, "WEBP")
  );
}

function isAvif(body: Uint8Array): boolean {
  return (
    body.length >= 12 &&
    hasBrand(body, 4, "ftyp") &&
    ["avif", "avis"].includes(new TextDecoder().decode(body.slice(8, 12)))
  );
}

export function detectAssetType(body: Uint8Array): string | null {
  if (matchesBytes(body, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return "image/png";
  if (matchesBytes(body, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (isWebP(body)) return "image/webp";
  if (isAvif(body)) return "image/avif";
  return null;
}

export function hasValidAssetId(assetId: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(assetId);
}
