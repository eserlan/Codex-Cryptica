import { describe, expect, it, vi } from "vitest";
import {
  PictureStore,
  pictureKey,
  placePicture,
  type PictureSpec,
} from "./picture-store";

const picture = (url: string, extra: Partial<PictureSpec> = {}) => ({
  url,
  cover: true,
  width: 1,
  height: 1,
  x: 0.5,
  y: 0.5,
  ...extra,
});
const settled = () => new Promise((done) => setTimeout(done));

function store(most: number, load = vi.fn(async () => new Uint8Array(4))) {
  const changed = vi.fn();
  return { load, changed, store: new PictureStore(1, most, changed, load) };
}

describe("placePicture", () => {
  it("crops a picture around its focus so that it covers the node", () => {
    const wide = { width: 200, height: 100 };
    expect(placePicture(picture("a", { x: 0.25 }), wide, 50)).toEqual([
      -12.5, 0, 100, 50,
    ]);
    expect(placePicture(picture("a", { x: 1 }), wide, 50)).toEqual([
      -50, 0, 100, 50,
    ]);
  });

  it("centres a silhouette at its own size", () => {
    const glyph = picture("a", { cover: false, width: 0.5, height: 0.5 });
    expect(placePicture(glyph, { width: 9, height: 9 }, 100)).toEqual([
      25, 25, 50, 50,
    ]);
  });
});

describe("PictureStore", () => {
  it("loads each picture once and says when it is ready", async () => {
    const { store: pictures, load, changed } = store(4);
    const spec = picture("a");
    expect(pictures.layerOf(spec)).toBe(-1);
    pictures.want([spec, picture("a"), picture("a", { x: 0 })]);
    pictures.want([spec]);
    await settled();
    expect(load).toHaveBeenCalledTimes(2);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(pictures.layerOf(spec)).toBeGreaterThanOrEqual(0);
    expect(pictureKey(spec)).not.toBe(pictureKey(picture("a", { x: 0 })));
  });

  it("gives the place of a picture out of view to one in view", async () => {
    const { store: pictures } = store(2);
    pictures.want([picture("a"), picture("b")]);
    await settled();
    pictures.want([picture("b"), picture("c")]);
    await settled();
    expect(pictures.layerOf(picture("a"))).toBe(-1);
    expect(pictures.layerOf(picture("b"))).toBeGreaterThanOrEqual(0);
    expect(pictures.layerOf(picture("c"))).toBeGreaterThanOrEqual(0);
    // Nothing in view is thrown out for something else in view.
    pictures.want(["b", "c", "d"].map((url) => picture(url)));
    await settled();
    expect(pictures.layerOf(picture("d"))).toBe(-1);
    expect(pictures.layerOf(picture("b"))).toBeGreaterThanOrEqual(0);
  });

  it("grows without losing what it holds", async () => {
    const load = vi.fn(async ({ url }: PictureSpec) =>
      new Uint8Array(4).fill(Number(url)),
    );
    const { store: pictures } = store(100, load as never);
    const all = Array.from({ length: 70 }, (_, i) => picture(String(i)));
    const first = pictures.texture;
    pictures.want(all.slice(0, 20));
    await settled();
    pictures.want(all);
    await settled();
    expect(pictures.texture).not.toBe(first);
    const pixels = pictures.texture.image.data as Uint8Array;
    for (const [i, spec] of all.entries())
      expect(pixels[pictures.layerOf(spec) * 4]).toBe(i);
  });

  it("leaves a broken picture out and doesn't ask again", async () => {
    const load = vi.fn(() => Promise.reject(new Error("gone")));
    const { store: pictures, changed } = store(1, load);
    pictures.want([picture("a")]);
    await settled();
    pictures.want([picture("a")]);
    await settled();
    expect(load).toHaveBeenCalledOnce();
    expect(changed).not.toHaveBeenCalled();
    expect(pictures.layerOf(picture("a"))).toBe(-1);
  });

  it("ignores pictures that arrive after it is gone", async () => {
    const { store: pictures, changed } = store(1);
    pictures.want([picture("a")]);
    pictures.destroy();
    await settled();
    expect(changed).not.toHaveBeenCalled();
  });

  it("sends new pictures to the graphics card in batches", async () => {
    const { store: pictures } = store(4);
    pictures.want([picture("a")]);
    await settled();
    expect(pictures.upload(1000)).toBe(false);
    pictures.want([picture("b")]);
    await settled();
    expect(pictures.upload(1100)).toBe(true);
    expect(pictures.upload(1300)).toBe(false);
  });
});
