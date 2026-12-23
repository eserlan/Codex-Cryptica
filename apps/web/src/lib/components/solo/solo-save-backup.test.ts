import { afterEach, describe, expect, it, vi } from "vitest";
import {
  exportSessionBackup,
  downloadSoloBackupFile,
} from "./solo-save-backup.js";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
describe("solo backup and display", () => {
  it("exports readable sessions with safe filenames", async () => {
    const session = initialSession({
      vaultId: "v",
      title: "A / Run!",
      premise: "Explore",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Scout",
      },
      now: "2026-12-20T00:00:00.000Z",
      idGenerator: () => "s",
    });
    const payload = await exportSessionBackup(
      { load: vi.fn(async () => ({ condition: "normal" as const, session })) },
      () => false,
      "v",
      "s",
    );
    expect(payload.filename).toBe("a-run-s.solo-adventure.json");
    expect(JSON.parse(payload.json)).toEqual(session);
  });
  it("blocks guest exports before reading and rejects unreadable saves", async () => {
    const load = vi.fn();
    await expect(
      exportSessionBackup({ load }, () => true, "v", "s"),
    ).rejects.toMatchObject({ code: "guest-restricted" });
    expect(load).not.toHaveBeenCalled();
    load.mockResolvedValue({ condition: "unreadable", error: Error("bad") });
    await expect(
      exportSessionBackup({ load }, () => false, "v", "s"),
    ).rejects.toMatchObject({ code: "missing-save" });
  });
  it("downloads a backup and revokes its object URL after the delay", () => {
    vi.useFakeTimers();
    const create = vi.fn(() => "blob:backup"),
      revoke = vi.fn();
    vi.stubGlobal("URL", { createObjectURL: create, revokeObjectURL: revoke });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    downloadSoloBackupFile({ filename: "backup.json", json: "{}" });
    expect(click).toHaveBeenCalledOnce();
    expect(document.querySelector('a[download="backup.json"]')).toBeNull();
    vi.advanceTimersByTime(1000);
    expect(revoke).toHaveBeenCalledWith("blob:backup");
    vi.unstubAllGlobals();
  });
});
