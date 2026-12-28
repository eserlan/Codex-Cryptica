import type { PictureSpec } from "./picture-store";

/** A picture that can be drawn, but whose pixels can't be read. */
export interface PlainPicture {
  image: CanvasImageSource;
  /** A small copy, so that large photos stay quick to draw. */
  small: CanvasImageSource;
  width: number;
  height: number;
}

/** The smallest side of the small copies. */
export const SMALL_SIDE = 256;
const MOST_PICTURES = 512;

/** Hosts that always let their pictures be read. */
const READABLE_HOSTS = new Set(["assets.codexcryptica.com"]);

/**
 * Whether a picture can go to the graphics card, which needs to read it. The
 * vault copies pictures from other sites when it may, so an address that is
 * still on another site is most likely one that can only be shown.
 */
export function canRead(url: string): boolean {
  // One that makes no sense fails to load and leaves the plain colour.
  if (!/^https?:/.test(url) || !URL.canParse(url)) return true;
  const { origin, hostname } = new URL(url);
  return origin === location.origin || READABLE_HOSTS.has(hostname);
}

async function loadPlain(url: string): Promise<PlainPicture> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const width = image.naturalWidth || 1;
  const height = image.naturalHeight || 1;
  const scale = Math.min(1, SMALL_SIDE / Math.min(width, height));
  const small = document.createElement("canvas");
  small.width = Math.round(width * scale);
  small.height = Math.round(height * scale);
  const context = small.getContext("2d");
  if (!context) return { image, small: image, width, height };
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, small.width, small.height);
  return { image, small, width, height };
}

/** Pictures the graphics card can't have, for drawing on the 2D canvas. */
export class PlainPictures {
  /** Null while loading, and for those that can't be loaded. */
  private readonly entries = new Map<string, PlainPicture | null>();
  private destroyed = false;

  constructor(
    private readonly changed: () => void,
    private readonly load: typeof loadPlain = loadPlain,
    private readonly most = MOST_PICTURES,
  ) {}

  get(url: string): PlainPicture | null {
    return this.entries.get(url) ?? null;
  }

  /** Loads what is missing. Name everything in view, as the rest may go. */
  want(specs: PictureSpec[]): void {
    const wanted = new Set(specs.map(({ url }) => url));
    for (const url of wanted) {
      if (this.entries.has(url)) continue;
      this.entries.set(url, null);
      this.load(url).then(
        (picture) => {
          if (this.destroyed || !this.entries.has(url)) return;
          this.entries.set(url, picture);
          this.changed();
        },
        // The node keeps its plain colour.
        () => {},
      );
    }
    for (const [url, picture] of this.entries) {
      if (this.entries.size <= this.most) break;
      if (picture && !wanted.has(url)) this.entries.delete(url);
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.entries.clear();
  }
}
