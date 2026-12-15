import { describe, expect, it, vi } from "vitest";
import { ImportDraftSchema, parseDrafts } from "./import-draft.js";
import { ImportDraftSchema as publicSchema } from "./import-handler.js";
import type { PendingImportResult, VaultPickerOption } from "./import-types.js";

describe("import draft contract", () => {
  it("preserves the public schema and normalises single and batch drafts", () => {
    expect(publicSchema).toBe(ImportDraftSchema);
    const single = parseDrafts('{"type":"note","title":"Root"}');
    expect(single).toEqual([
      expect.objectContaining({
        content: "",
        labels: ["imported-draft"],
        status: "active",
      }),
    ]);
    expect(parseDrafts('[{"type":"note","title":"Root"}]')).toEqual(single);
    const vaults: VaultPickerOption[] = [{ id: "v", name: "Vault" }];
    const result: PendingImportResult = {
      status: "needs_vault_selection",
      vaults,
      draftSummary: { count: 1, rootTitle: single![0].title },
    };
    expect(result.draftSummary.rootTitle).toBe("Root");
  });

  it.each([
    "[]",
    "null",
    "{",
    '{"type":"unknown","title":"Root"}',
    '{"type":"note","title":""}',
  ])("rejects invalid payload %s", (payload) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(parseDrafts(payload)).toBeNull();
    log.mockRestore();
  });
});
