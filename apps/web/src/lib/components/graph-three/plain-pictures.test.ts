import { describe, expect, it, vi } from "vitest";
import type { PictureSpec } from "./picture-store";
import { canRead, PlainPictures, type PlainPicture } from "./plain-pictures";

const spec = (url: string): PictureSpec => ({
  url,
  cover: true,
  width: 1,
  height: 1,
  x: 0.5,
  y: 0.5,
});
const picture = {} as PlainPicture;
const settled = () => new Promise((done) => setTimeout(done));

describe("canRead", () => {
  it.each([
    ["blob:http://localhost/1", true],
    ["data:image/png;base64,AA", true],
    ["/images/a.png", true],
    [`${location.origin}/a.png`, true],
    ["https://assets.codexcryptica.com/a.webp", true],
    ["https://", true],
    ["https://lh3.googleusercontent.com/a", false],
    ["https://assets.codexcryptica.com.example.org/a", false],
  ])("%s: %s", (url, readable) => expect(canRead(url)).toBe(readable));
});

describe("PlainPictures", () => {
  it("loads each picture once and says when it is ready", async () => {
    const load = vi.fn(async () => picture);
    const changed = vi.fn();
    const pictures = new PlainPictures(changed, load);
    pictures.want([spec("a"), spec("a")]);
    expect(pictures.get("a")).toBeNull();
    pictures.want([spec("a")]);
    await settled();
    expect(load).toHaveBeenCalledOnce();
    expect(changed).toHaveBeenCalledOnce();
    expect(pictures.get("a")).toBe(picture);
  });

  it("doesn't ask again for a picture that fails", async () => {
    const load = vi.fn(() => Promise.reject(new Error("gone")));
    const changed = vi.fn();
    const pictures = new PlainPictures(changed, load);
    pictures.want([spec("a")]);
    await settled();
    pictures.want([spec("a")]);
    expect(load).toHaveBeenCalledOnce();
    expect(changed).not.toHaveBeenCalled();
    expect(pictures.get("a")).toBeNull();
  });

  it("lets go of pictures out of view when it holds too many", async () => {
    const pictures = new PlainPictures(vi.fn(), async () => picture, 1);
    pictures.want([spec("a")]);
    await settled();
    pictures.want([spec("b")]);
    await settled();
    expect(pictures.get("a")).toBeNull();
    expect(pictures.get("b")).toBe(picture);
  });

  it("ignores pictures that arrive after it is gone", async () => {
    const changed = vi.fn();
    const pictures = new PlainPictures(changed, async () => picture);
    pictures.want([spec("a")]);
    pictures.destroy();
    await settled();
    expect(changed).not.toHaveBeenCalled();
  });
});
