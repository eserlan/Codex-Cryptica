import { DEFAULT_MAX_MANIFEST_BYTES } from "@codex/importer";
import { describe, expect, it, vi } from "vitest";
import { looksLikeCifFile } from "./import-cif-processor";
import { ImportSettingsController } from "./import-settings-controller.svelte";

/** A file that says it is too big to import, and fails if it is read whole. */
function hugeFile(start: string) {
  const file = new File([start], "world.json");
  Object.defineProperty(file, "size", {
    value: DEFAULT_MAX_MANIFEST_BYTES + 1,
  });
  const readAll = vi.spyOn(file, "text").mockRejectedValue(new Error("read"));
  return { file, readAll };
}

describe("a file that is too big to import", () => {
  it.each([
    ['{"format":"codex-world-interchange","entities":[', true],
    ['{"notes":[', false],
  ])("is recognised by its start: %s", async (start, expected) => {
    const { file, readAll } = hugeFile(start);
    expect(await looksLikeCifFile(file)).toBe(expected);
    expect(readAll).not.toHaveBeenCalled();
  });

  it.each([
    ["a CIF file", '{"format":"codex-world-interchange",', /limit/],
    ["other JSON", '{"notes":[', /isn't a vault file/],
  ])("is refused unread on the first area: %s", async (_name, start, why) => {
    const controller = new ImportSettingsController({
      vault: { isGuest: false, entities: {}, allEntities: [] },
      connectionModeStore: { abortSignal: new AbortController().signal },
      oracle: {},
    } as never);
    const { file, readAll } = hugeFile(start);
    await controller.handleVaultFiles([{ relativePath: "world.json", file }]);

    expect(controller.step).toBe("upload");
    expect(controller.rejectedFiles[0].reason).toMatch(why);
    expect(readAll).not.toHaveBeenCalled();
  });
});
