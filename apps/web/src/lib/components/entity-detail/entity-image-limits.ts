import { getImageDimensions } from "#lib/utils/image-processing.js";

// Decimal, so that they match the MB and megapixels in the messages and Help.
export const MAX_ENTITY_IMAGE_BYTES = 25_000_000;
/** Room for a full-size "50 megapixel" phone photo (up to 8192 x 6144). */
export const MAX_ENTITY_IMAGE_PIXELS = 52_000_000;

/** Reads the size in pixels from the file, before it is drawn or converted. */
export type ReadImageDimensions = (
  file: Blob,
) => Promise<{ width: number; height: number } | undefined>;

/** Why an image is too large to save, or null when it is within the limits. */
export async function checkEntityImageLimits(
  file: Blob,
  readDimensions: ReadImageDimensions = getImageDimensions,
): Promise<string | null> {
  if (file.size > MAX_ENTITY_IMAGE_BYTES) {
    return "This image is too large. The limit is 25 MB.";
  }
  const size = await readDimensions(file).catch(() => undefined);
  if (!size) return "This image could not be read. Try a different file.";
  return size.width * size.height > MAX_ENTITY_IMAGE_PIXELS
    ? "This image has too many pixels. The limit is 52 megapixels."
    : null;
}
