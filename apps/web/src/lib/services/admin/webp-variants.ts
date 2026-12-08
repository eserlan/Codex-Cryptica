import {
  ARTWORK_VARIANT_SIZES,
  type ArtworkOrientation,
  type ArtworkVariantName,
} from "schema";

/**
 * Turns a generated image into the two catalogue variants in the browser:
 * centre cover crop to the exact size, then WebP at the highest quality that
 * fits the byte budget. The worker re-checks size, budget and format.
 */

const QUALITIES = [0.86, 0.8, 0.74, 0.68, 0.6, 0.52, 0.44, 0.36];

export class WebpUnsupportedError extends Error {
  constructor() {
    super(
      "This browser cannot encode WebP. Use a current Chrome, Edge or Firefox.",
    );
  }
}

export interface EncodedVariant {
  blob: Blob;
  width: number;
  height: number;
  bytes: number;
  quality: number;
}

/** The centred source rectangle that covers `target` without distortion. */
export function coverCrop(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
) {
  const scale = Math.max(
    targetWidth / sourceWidth,
    targetHeight / sourceHeight,
  );
  const sw = Math.round(targetWidth / scale);
  const sh = Math.round(targetHeight / scale);
  return {
    sx: Math.floor((sourceWidth - sw) / 2),
    sy: Math.floor((sourceHeight - sh) / 2),
    sw,
    sh,
  };
}

/** The best quality whose output fits `budget`; throws when none does. */
export async function encodeWithinBudget(
  encode: (quality: number) => Promise<Blob | null>,
  budget: number,
): Promise<{ blob: Blob; quality: number }> {
  for (const quality of QUALITIES) {
    const blob = await encode(quality);
    // Browsers without WebP encoding silently fall back to PNG.
    if (!blob || blob.type !== "image/webp") throw new WebpUnsupportedError();
    if (blob.size <= budget) return { blob, quality };
  }
  throw new Error("Could not fit the image within its byte budget.");
}

export interface CanvasDeps {
  decode: (source: Blob) => Promise<ImageBitmap>;
  canvas: (width: number, height: number) => HTMLCanvasElement;
}

const browserDeps: CanvasDeps = {
  decode: (source) => createImageBitmap(source),
  canvas: (width, height) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  },
};

async function renderVariant(
  bitmap: ImageBitmap,
  spec: { width: number; height: number; bytes: number },
  deps: CanvasDeps,
): Promise<EncodedVariant> {
  const canvas = deps.canvas(spec.width, spec.height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable.");
  const crop = coverCrop(bitmap.width, bitmap.height, spec.width, spec.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(
    bitmap,
    crop.sx,
    crop.sy,
    crop.sw,
    crop.sh,
    0,
    0,
    spec.width,
    spec.height,
  );
  const { blob, quality } = await encodeWithinBudget(
    (q) =>
      new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/webp", q),
      ),
    spec.bytes,
  );
  return {
    blob,
    width: spec.width,
    height: spec.height,
    bytes: blob.size,
    quality,
  };
}

export async function encodeVariants(
  source: Blob,
  orientation: ArtworkOrientation,
  deps: CanvasDeps = browserDeps,
): Promise<Record<ArtworkVariantName, EncodedVariant>> {
  const bitmap = await deps.decode(source);
  try {
    const specs = ARTWORK_VARIANT_SIZES[orientation];
    return {
      display: await renderVariant(bitmap, specs.display, deps),
      preview: await renderVariant(bitmap, specs.preview, deps),
    };
  } finally {
    bitmap.close?.();
  }
}
