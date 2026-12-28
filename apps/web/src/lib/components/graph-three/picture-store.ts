import {
  ClampToEdgeWrapping,
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
} from "three";

/** A node's picture and where it sits, as shares of the node's box. */
export interface PictureSpec {
  url: string;
  /** Fills the box, cropped; otherwise it is stretched to the given size. */
  cover: boolean;
  width: number;
  height: number;
  /** How the space left over (or cropped off) is split: 0.5 is centred. */
  x: number;
  y: number;
}

export const pictureKey = ({
  url,
  cover,
  width,
  height,
  x,
  y,
}: PictureSpec): string =>
  `${cover ? "cover" : `${width},${height}`} ${x},${y} ${url}`;

export interface LoadedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
}

const decode = async (url: string, crossOrigin: boolean) => {
  const image = new Image();
  if (crossOrigin) image.crossOrigin = "anonymous";
  image.src = url;
  await image.decode();
  return image;
};

async function loadImage(url: string): Promise<LoadedImage> {
  const remote = /^https?:/.test(url);
  let image: HTMLImageElement;
  try {
    image = await decode(url, remote);
  } catch (error) {
    if (!remote) throw error;
    // The browser may hold a copy that was fetched without permission to read
    // its pixels, as ordinary images on a page are. Ask for a new one.
    const response = await fetch(url, { cache: "reload" });
    if (!response.ok) throw error;
    const copy = URL.createObjectURL(await response.blob());
    try {
      image = await decode(copy, false);
    } finally {
      URL.revokeObjectURL(copy);
    }
  }
  // An SVG without a size of its own reports none.
  return {
    source: image,
    width: image.naturalWidth || 1,
    height: image.naturalHeight || 1,
  };
}

/** Where to draw a picture on a square canvas. */
export function placePicture(
  spec: PictureSpec,
  image: Pick<LoadedImage, "width" | "height">,
  side: number,
): [x: number, y: number, width: number, height: number] {
  let width = side * spec.width;
  let height = side * spec.height;
  if (spec.cover) {
    const scale = side / Math.min(image.width, image.height);
    width = image.width * scale;
    height = image.height * scale;
  }
  return [(side - width) * spec.x, (side - height) * spec.y, width, height];
}

/** The picture as pixels whose colours are already multiplied by opacity. */
async function loadPixels(
  spec: PictureSpec,
  side: number,
): Promise<Uint8Array> {
  const image = await loadImage(spec.url);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("2D canvas is unavailable");
  context.imageSmoothingQuality = "high";
  context.drawImage(image.source, ...placePicture(spec, image, side));
  const { data } = context.getImageData(0, 0, side, side);
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) data[i + c] = (data[i + c] * data[i + 3]) / 255;
  }
  return new Uint8Array(data.buffer);
}

interface Entry {
  layer: number;
  ready: boolean;
  /** The last round of `want` that asked for it. */
  wanted: number;
}

const FIRST_LAYERS = 32;
/** Each upload makes smaller copies of every picture, so not on every frame. */
const UPLOAD_INTERVAL_MS = 250;

/**
 * Pictures as layers of one texture. It grows with the graph; once it is full,
 * the pictures that have been out of view longest make room.
 */
export class PictureStore {
  texture: DataArrayTexture;
  private pixels: Uint8Array<ArrayBuffer>;
  private capacity: number;
  private readonly entries = new Map<string, Entry>();
  private readonly free: number[] = [];
  private readonly broken = new Set<string>();
  private round = 0;
  private dirty = false;
  private uploadedAt = -Infinity;
  private destroyed = false;

  constructor(
    readonly side: number,
    private readonly most: number,
    /** Something became ready to show. */
    private readonly changed: () => void,
    private readonly load: typeof loadPixels = loadPixels,
  ) {
    this.capacity = Math.min(most, FIRST_LAYERS);
    this.pixels = new Uint8Array(this.bytes * this.capacity);
    this.texture = this.createTexture();
    for (let i = this.capacity - 1; i >= 0; i--) this.free.push(i);
  }

  /** The layer showing a picture, or -1 while there is none. */
  layerOf(spec: PictureSpec): number {
    const entry = this.entries.get(pictureKey(spec));
    return entry?.ready ? entry.layer : -1;
  }

  /** Loads what is missing. Name everything in view, as the rest may go. */
  want(specs: PictureSpec[]): void {
    this.round++;
    const missing = new Map<string, PictureSpec>();
    for (const spec of specs) {
      const key = pictureKey(spec);
      const entry = this.entries.get(key);
      if (entry) entry.wanted = this.round;
      else if (!this.broken.has(key)) missing.set(key, spec);
    }
    for (const [key, spec] of missing) {
      const layer = this.takeLayer();
      if (layer === undefined) return;
      this.fetch(key, spec, layer);
    }
  }

  /** Sends new pictures to the graphics card. True when some have to wait. */
  upload(now: number): boolean {
    if (this.dirty && now - this.uploadedAt >= UPLOAD_INTERVAL_MS) {
      this.texture.needsUpdate = true;
      this.dirty = false;
      this.uploadedAt = now;
    }
    return this.dirty;
  }

  destroy(): void {
    this.destroyed = true;
    this.texture.dispose();
  }

  private get bytes(): number {
    return this.side * this.side * 4;
  }

  private fetch(key: string, spec: PictureSpec, layer: number): void {
    const entry: Entry = { layer, ready: false, wanted: this.round };
    this.entries.set(key, entry);
    this.load(spec, this.side).then(
      (pixels) => {
        // It may have lost its place while it was loading.
        if (this.destroyed || this.entries.get(key) !== entry) return;
        this.pixels.set(pixels, layer * this.bytes);
        this.texture.addLayerUpdate(layer);
        entry.ready = true;
        this.dirty = true;
        this.changed();
      },
      () => {
        if (this.destroyed || this.entries.get(key) !== entry) return;
        // The node keeps its plain colour.
        this.entries.delete(key);
        this.free.push(layer);
        this.broken.add(key);
      },
    );
  }

  private takeLayer(): number | undefined {
    if (!this.free.length && this.capacity < this.most) this.grow();
    return this.free.pop() ?? this.evict();
  }

  private evict(): number | undefined {
    let oldest: [string, Entry] | undefined;
    for (const item of this.entries) {
      if (item[1].wanted < (oldest?.[1].wanted ?? this.round)) oldest = item;
    }
    if (!oldest) return undefined;
    this.entries.delete(oldest[0]);
    return oldest[1].layer;
  }

  private grow(): void {
    const before = this.capacity;
    this.capacity = Math.min(this.most, before * 2);
    const pixels = new Uint8Array(this.bytes * this.capacity);
    pixels.set(this.pixels);
    this.pixels = pixels;
    this.texture.dispose();
    this.texture = this.createTexture();
    for (let i = this.capacity - 1; i >= before; i--) this.free.push(i);
  }

  private createTexture(): DataArrayTexture {
    const { side, pixels, capacity } = this;
    const texture = new DataArrayTexture(pixels, side, side, capacity);
    texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    return texture;
  }
}
