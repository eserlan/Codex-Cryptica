import { describe, expect, it, vi } from "vitest";
import { ImportEntities } from "./import-entities.js";
import { ImportDraftSchema } from "./import-draft.js";
import { importMarker } from "./import-progress.js";

function setup() {
  const store = {
    entities: {} as any,
    createEntity: vi.fn().mockResolvedValue("new"),
  };
  const attachments = { linkAttachments: vi.fn() };
  const writer = new ImportEntities(store as any, attachments as any);
  const draft = ImportDraftSchema.parse({
    type: "note",
    title: "Root",
    content: "![remote](https://example.com/img) ![local](images/local.png)",
    sourceGeneratorType: "transient",
  });
  const progress = { fingerprint: "f", vaultId: "v", created: {} as any };
  return { store, attachments, writer, draft, progress };
}
describe("import entity creation", () => {
  it("deduplicates titles, sanitises remote images and journals before attachments", async () => {
    const { store, attachments, writer, draft, progress } = setup();
    attachments.linkAttachments.mockImplementation(() => {
      expect(progress.created[0]).toEqual({
        id: "new",
        title: "Root (Imported 2)",
      });
    });
    await writer.importDraft(
      draft,
      0,
      progress,
      new Set(["root", "root (imported)"]),
      new Map(),
    );
    expect(store.createEntity).toHaveBeenCalledWith(
      "note",
      "Root (Imported 2)",
      expect.objectContaining({
        content: "remote ![local](images/local.png)",
        labels: ["imported-draft", importMarker("f", 0)],
      }),
    );
    expect(store.createEntity.mock.calls[0][2]).not.toHaveProperty(
      "sourceGeneratorType",
    );
    expect(attachments.linkAttachments).toHaveBeenCalledOnce();
  });
  it("recovers durable markers without replaying creation or attachments", async () => {
    const { writer, store, attachments, draft, progress } = setup();
    const recovered = { id: "existing", title: "Recovered" };
    expect(
      await writer.importDraft(
        draft,
        0,
        progress,
        new Set(),
        new Map([[importMarker("f", 0), recovered as any]]),
      ),
    ).toEqual(recovered);
    store.entities.existing = recovered;
    expect(
      await writer.importDraft(draft, 0, progress, new Set(), new Map()),
    ).toEqual(recovered);
    expect(store.createEntity).not.toHaveBeenCalled();
    expect(attachments.linkAttachments).not.toHaveBeenCalled();
  });
  it("does not checkpoint a failed creation", async () => {
    const { writer, store, draft, progress } = setup();
    store.createEntity.mockRejectedValue(new Error("disk full"));
    await expect(
      writer.importDraft(draft, 0, progress, new Set(), new Map()),
    ).rejects.toThrow("disk full");
    expect(progress.created).toEqual({});
  });
});
