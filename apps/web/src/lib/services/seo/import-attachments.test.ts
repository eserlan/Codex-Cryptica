import { afterEach, describe, expect, it, vi } from "vitest";
import { ImportAttachments } from "./import-attachments.js";
import { ImportDraftSchema } from "./import-draft.js";

afterEach(() => vi.restoreAllMocks());
describe("import attachments", () => {
  it("links maps and saves embedded assets", async () => {
    const store = { saveImageToVault: vi.fn() };
    const linker = { linkImageToEntity: vi.fn() };
    const attachments = new ImportAttachments(store as any, linker as any);
    await attachments.linkAttachments(
      ImportDraftSchema.parse({
        type: "note",
        title: "Root",
        mapImageDataUrl: "data:image/png;base64,YQ==",
        assets: [
          {
            originalName: "a.png",
            mimeType: "image/png",
            dataUrl: "data:image/png;base64,YQ==",
          },
        ],
      }),
      "Root",
      "e",
    );
    expect(linker.linkImageToEntity).toHaveBeenCalledWith(
      expect.any(File),
      "Root Map",
      "e",
    );
    expect(store.saveImageToVault).toHaveBeenCalledWith(
      expect.any(File),
      "e",
      "a.png",
    );
  });
  it("continues after map and individual asset failures", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const store = {
      saveImageToVault: vi
        .fn()
        .mockRejectedValueOnce(new Error("disk full"))
        .mockResolvedValue("saved"),
    };
    const linker = {
      linkImageToEntity: vi.fn().mockRejectedValue(new Error("bad map")),
    };
    const attachments = new ImportAttachments(store as any, linker as any);
    const asset = {
      originalName: "a.png",
      mimeType: "image/png",
      dataUrl: "data:image/png;base64,YQ==",
    };
    await attachments.linkAttachments(
      ImportDraftSchema.parse({
        type: "note",
        title: "Root",
        mapImageDataUrl: asset.dataUrl,
        assets: [asset, asset],
      }),
      "Root",
      "e",
    );
    expect(store.saveImageToVault).toHaveBeenCalledTimes(2);
  });
});
