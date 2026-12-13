import { describe, expect, it, vi } from "vitest";
import { VaultAssetAccess } from "./asset-access";

function setup() {
  const assets = {
    resolveImageUrl: vi.fn().mockResolvedValue("host-image"),
    resolveThumbnailUrl: vi.fn().mockResolvedValue("host-thumb"),
    releaseImageUrl: vi.fn(),
    releaseThumbnailUrl: vi.fn(),
  };
  const deps = {
    isGuest: () => false,
    isPublishedGuest: () => false,
    resolveGuestImage: vi.fn().mockReturnValue("guest-image"),
    assets: () => assets,
  };
  return { access: new VaultAssetAccess(deps), assets, deps };
}
describe("VaultAssetAccess", () => {
  it("delegates host URLs and cache releases, including the optional fetcher", async () => {
    const { access, assets } = setup();
    const fetcher = vi.fn();
    expect(await access.resolveImageUrl("image", fetcher)).toBe("host-image");
    expect(assets.resolveImageUrl).toHaveBeenCalledWith("image", fetcher);
    expect(await access.resolveThumbnailUrl("image")).toBe("host-thumb");
    expect(assets.resolveThumbnailUrl).toHaveBeenCalledWith("image");
    access.releaseImageUrl("image");
    access.releaseThumbnailUrl("image");
    expect(assets.releaseImageUrl).toHaveBeenCalledWith("image");
    expect(assets.releaseThumbnailUrl).toHaveBeenCalledWith("image");
  });
  it("uses a published world's images for both sizes and leaves host thumbnail caches alone", async () => {
    const { access, assets, deps } = setup();
    deps.isGuest = () => true;
    deps.isPublishedGuest = () => true;
    expect(await access.resolveImageUrl("image")).toBe("guest-image");
    expect(await access.resolveThumbnailUrl("image")).toBe("guest-image");
    expect(deps.resolveGuestImage).toHaveBeenCalledWith("image");
    deps.resolveGuestImage.mockReturnValue(undefined);
    expect(await access.resolveImageUrl("missing")).toBe("");
    expect(await access.resolveThumbnailUrl("missing")).toBe("");
    access.releaseThumbnailUrl("image");
    access.releaseImageUrl("image");
    expect(assets.resolveImageUrl).not.toHaveBeenCalled();
    expect(assets.resolveThumbnailUrl).not.toHaveBeenCalled();
    expect(assets.releaseThumbnailUrl).not.toHaveBeenCalled();
    // Preserve the original full-image release behavior even for guests.
    expect(assets.releaseImageUrl).toHaveBeenCalledWith("image");
  });
  it("fetches a live-session guest's images from the host, not a published snapshot", async () => {
    // A live session has no published world, so the snapshot lookup finds
    // nothing; the asset store fetches from the host instead.
    const { access, assets, deps } = setup();
    deps.isGuest = () => true;
    deps.resolveGuestImage.mockReturnValue(undefined);
    expect(await access.resolveImageUrl("images/vex.webp")).toBe("host-image");
    expect(await access.resolveThumbnailUrl("images/vex.webp")).toBe(
      "host-thumb",
    );
    expect(deps.resolveGuestImage).not.toHaveBeenCalled();
    access.releaseThumbnailUrl("images/vex.webp");
    expect(assets.releaseThumbnailUrl).toHaveBeenCalledWith("images/vex.webp");
  });
});
