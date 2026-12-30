import {
  ClampToEdgeWrapping,
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
} from "three";
import { imageFocusBackgroundPosition, type ImageFocus } from "schema";
import type { NodeArt } from "./lab-renderer";

export const SIDE = 128;
/** 64 KB each before mipmaps. Nodes beyond this many pictures stay plain. */
export const MAX_ART = 512;
const UPLOAD_INTERVAL_MS = 250;

/** Where a silhouette sits, as shares of the node's box. */
export interface SilhouetteBox {
  size: number;
  /** How much of the space left over is above it. */
  top: number;
}

/** Loads a picture as premultiplied pixels, cropped to a square. */
async function loadPixels(
  { url, silhouette, focus }: NodeArt,
  box: SilhouetteBox,
): Promise<Uint8Array> {
  const image = new Image();
  if (/^https?:/.test(url)) image.crossOrigin = "anonymous";
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("2D canvas is unavailable");
  const { naturalWidth: width, naturalHeight: height } = image;
  if (silhouette) {
    const room = SIDE * (1 - box.size);
    const side = SIDE * box.size;
    context.drawImage(image, room / 2, room * box.top, side, side);
  } else {
    const scale = SIDE / Math.min(width, height);
    const at = imageFocusBackgroundPosition(focus as ImageFocus | undefined);
    context.drawImage(
      image,
      (SIDE - width * scale) * (parseFloat(at.x) / 100),
      (SIDE - height * scale) * (parseFloat(at.y) / 100),
      width * scale,
      height * scale,
    );
  }
  const { data } = context.getImageData(0, 0, SIDE, SIDE);
  // Premultiplied, so that filtering does not darken the outline.
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) data[i + c] = (data[i + c] * data[i + 3]) / 255;
  }
  return new Uint8Array(data.buffer);
}

/** Node pictures, one per layer. Nodes with the same picture share a layer. */
export class ArtTexture {
  readonly texture: DataArrayTexture;
  private readonly pixels: Uint8Array<ArrayBuffer>;
  private readonly layers = new Map<string, Promise<number>>();
  private readonly capacity: number;
  private dirty = false;
  private uploadedAt = -Infinity;

  constructor(
    wanted: number,
    private readonly silhouetteBox: SilhouetteBox,
    private readonly load: typeof loadPixels = loadPixels,
    /** The most layers this device can hold. */
    deviceLimit = MAX_ART,
  ) {
    this.capacity = Math.max(1, Math.min(MAX_ART, deviceLimit, wanted));
    this.pixels = new Uint8Array(SIDE * SIDE * 4 * this.capacity);
    this.texture = new DataArrayTexture(this.pixels, SIDE, SIDE, this.capacity);
    this.texture.wrapS = this.texture.wrapT = ClampToEdgeWrapping;
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.generateMipmaps = true;
    this.texture.needsUpdate = true;
  }

  /** The layer that holds a picture, or -1 when there is no room for it. */
  layerFor(art: NodeArt): Promise<number> {
    const key = `${art.focus ?? ""} ${art.url}`;
    const known = this.layers.get(key);
    if (known) return known;
    const layer = this.layers.size;
    if (layer >= this.capacity) return Promise.resolve(-1);
    const loading = this.load(art, this.silhouetteBox).then((pixels) => {
      this.pixels.set(pixels, layer * SIDE * SIDE * 4);
      this.texture.addLayerUpdate(layer);
      this.dirty = true;
      return layer;
    });
    this.layers.set(key, loading);
    return loading;
  }

  /** Uploads new pictures a few times a second. True when there are more. */
  upload(now: number): boolean {
    if (this.dirty && now - this.uploadedAt >= UPLOAD_INTERVAL_MS) {
      this.texture.needsUpdate = true;
      this.dirty = false;
      this.uploadedAt = now;
    }
    return this.dirty;
  }
}
