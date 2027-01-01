import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ImportHandoff,
  importFailure,
  toFailedResult,
} from "./import-handoff.js";
import { strictLocalStorage } from "./storage-errors.js";

function setup() {
  const data = new Map<string, string>([
    ["__codex_pending_import", "payload"],
    ["__codex_pending_import_progress", "{}"],
  ]);
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: vi.fn((key: string) => {
      data.delete(key);
    }),
  };
  const claims = { clear: vi.fn(), broadcastOutcome: vi.fn() };
  const win = {
    location: {
      search: "?utm_source=generator-test",
      pathname: "/",
      hash: "#root",
    },
    history: { replaceState: vi.fn() },
  };
  return {
    data,
    storage,
    claims,
    win,
    handoff: new ImportHandoff(storage, claims as any, win, { title: "Title" }),
  };
}
afterEach(() => vi.unstubAllGlobals());
describe("import handoff", () => {
  it("reads payloads and cleans the address while retaining handoff detection", () => {
    const { handoff, win, data } = setup();
    expect(handoff.hasHandoffQuery()).toBe(true);
    handoff.cleanAddressBar();
    expect(win.history.replaceState).toHaveBeenCalledWith(
      {},
      "Title",
      "/#root",
    );
    expect(handoff.readPendingPayload({}, true)).toEqual({
      status: "ok",
      payload: "payload",
    });
    data.clear();
    expect(handoff.readPendingPayload({}, false)).toEqual({
      status: "stop",
      result: { status: "none" },
    });
  });
  it("discards payload before clearing progress and broadcasting", () => {
    const { handoff, storage, claims, data } = setup();
    expect(handoff.discardPendingImport()).toEqual({ ok: true });
    expect(storage.removeItem.mock.calls.map(([key]) => key)).toEqual([
      "__codex_pending_import",
      "__codex_pending_import_progress",
    ]);
    expect(data.size).toBe(0);
    expect(claims.clear).toHaveBeenCalledOnce();
    expect(claims.broadcastOutcome).toHaveBeenCalledWith({ type: "discarded" });
  });
  it("retains recovery records when payload deletion fails", () => {
    const { handoff, storage, claims, data } = setup();
    storage.removeItem.mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    expect(handoff.discardPendingImport()).toMatchObject({
      ok: false,
      failureKind: "storage_blocked",
    });
    expect(data.size).toBe(2);
    expect(claims.clear).not.toHaveBeenCalled();
    expect(claims.broadcastOutcome).not.toHaveBeenCalled();
  });
  it("tolerates auxiliary cleanup failure after payload deletion", () => {
    const { handoff, storage, claims } = setup();
    storage.removeItem.mockImplementation((key) => {
      if (key.endsWith("_progress")) throw new Error("cleanup");
    });
    expect(handoff.discardPendingImport()).toEqual({ ok: true });
    expect(claims.broadcastOutcome).toHaveBeenCalledWith({ type: "discarded" });
  });
  it("suppresses blocked storage only on cold visits", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new DOMException("blocked", "SecurityError");
      },
    });
    const handoff = new ImportHandoff(strictLocalStorage, {} as any, {}, {});
    expect(handoff.readPendingPayload({}, false)).toEqual({
      status: "stop",
      result: { status: "none" },
    });
    for (const [options, hasQuery] of [
      [{ isRetry: true }, false],
      [{ targetVaultId: "v" }, false],
      [{}, true],
    ] as const) {
      expect(handoff.readPendingPayload(options, hasQuery)).toMatchObject({
        status: "stop",
        result: { status: "failed", failureKind: "storage_blocked" },
      });
    }
  });
  it("preserves unknown error fallbacks and omits unknown failure kinds", () => {
    const failure = importFailure("unknown", "Import failed");
    expect(toFailedResult(failure.failureKind, failure.message)).toEqual({
      status: "failed",
      message: failure.message,
    });
    expect(failure.message).toContain("Import failed");
  });
  it("preserves a newer PENDING_IMPORT_KEY payload and its choices while returning stale failure when expectedRawPayload does not match", () => {
    const { handoff, storage, claims, data } = setup();
    const choicesKeyA = "__codex_pending_adventure_choices:pkg-a";
    const choicesKeyB = "__codex_pending_adventure_choices:pkg-b";
    data.set("__codex_pending_import", "payload-b");
    data.set(choicesKeyA, JSON.stringify({ noteTitle: "A" }));
    data.set(choicesKeyB, JSON.stringify({ noteTitle: "B" }));

    const result = handoff.consumePendingImport({
      broadcast: "imported",
      fingerprint: "fp-a",
      choicesPackageId: "pkg-a",
      expectedRawPayload: "payload-a",
    });

    expect(result).toMatchObject({
      ok: false,
      stale: true,
      message: expect.any(String),
    });
    expect(data.get("__codex_pending_import")).toBe("payload-b");
    expect(data.get(choicesKeyB)).toBe(JSON.stringify({ noteTitle: "B" }));
    expect(data.has(choicesKeyA)).toBe(false);
    expect(storage.removeItem).not.toHaveBeenCalledWith(
      "__codex_pending_import",
    );
    expect(claims.clear).not.toHaveBeenCalled();
    expect(claims.broadcastOutcome).not.toHaveBeenCalled();
  });

  it("returns stale failure when PENDING_IMPORT_KEY was discarded before consumePendingImport", () => {
    const { handoff, claims, data } = setup();
    data.delete("__codex_pending_import");

    const result = handoff.consumePendingImport({
      broadcast: "imported",
      fingerprint: "fp-a",
      choicesPackageId: "pkg-a",
      expectedRawPayload: "payload-a",
    });

    expect(result).toMatchObject({
      ok: false,
      stale: true,
      message: expect.any(String),
    });
    expect(claims.clear).not.toHaveBeenCalled();
    expect(claims.broadcastOutcome).not.toHaveBeenCalled();
  });

  it("clears adventure choices when discarding invalid-version or oversized envelopes", () => {
    const { handoff, data } = setup();
    const invalidVersionKey = "__codex_pending_adventure_choices:pkg-bad-ver";
    data.set(
      "__codex_pending_import",
      JSON.stringify({
        kind: "codex-pending-adventure",
        version: 99,
        packageId: "pkg-bad-ver",
        sourceGeneratorType: "adventure-generator",
        adventureKind: "one-shot",
        data: {},
      }),
    );
    data.set(invalidVersionKey, JSON.stringify({ noteTitle: "Old" }));

    expect(handoff.discardPendingImport()).toEqual({ ok: true });
    expect(data.has("__codex_pending_import")).toBe(false);
    expect(data.has(invalidVersionKey)).toBe(false);

    const oversizedKey = "__codex_pending_adventure_choices:pkg-oversized";
    data.set(
      "__codex_pending_import",
      JSON.stringify({
        kind: "codex-pending-adventure",
        version: 1,
        packageId: "pkg-oversized",
        sourceGeneratorType: "adventure-generator",
        adventureKind: "one-shot",
        data: { blob: "x".repeat(1024 * 1024 + 50) },
      }),
    );
    data.set(oversizedKey, JSON.stringify({ noteTitle: "Huge" }));

    expect(handoff.discardPendingImport()).toEqual({ ok: true });
    expect(data.has("__codex_pending_import")).toBe(false);
    expect(data.has(oversizedKey)).toBe(false);
  });

  it("does not clear adventure choices when discarding non-envelope payloads", () => {
    const { handoff, data } = setup();
    const unrelatedChoicesKey = "__codex_pending_adventure_choices:pkg-keep";
    data.set(
      "__codex_pending_import",
      JSON.stringify({
        type: "note",
        title: "Plain Draft",
        content: "body",
        packageId: "pkg-keep",
      }),
    );
    data.set(unrelatedChoicesKey, JSON.stringify({ noteTitle: "Keep" }));

    expect(handoff.discardPendingImport()).toEqual({ ok: true });
    expect(data.has("__codex_pending_import")).toBe(false);
    expect(data.get(unrelatedChoicesKey)).toBe(
      JSON.stringify({ noteTitle: "Keep" }),
    );
  });

  it("discardPendingImport leaves a newer payload and its choices intact on expectedRawPayload mismatch", () => {
    const { handoff, storage, claims, data } = setup();
    const rawB = JSON.stringify({
      kind: "codex-pending-adventure",
      version: 1,
      packageId: "pkg-b",
      sourceGeneratorType: "one-shot-adventure-generator",
      adventureKind: "one-shot",
      data: { title: "Newer B" },
    });
    data.set("__codex_pending_import", rawB);
    data.set(
      "__codex_pending_adventure_choices:pkg-a",
      JSON.stringify({ noteTitle: "A" }),
    );
    data.set(
      "__codex_pending_adventure_choices:pkg-b",
      JSON.stringify({ noteTitle: "B" }),
    );

    const res = handoff.discardPendingImport({
      expectedRawPayload: "payload-a",
      choicesPackageId: "pkg-a",
    });

    expect(res).toMatchObject({ ok: false, stale: true });
    expect(data.get("__codex_pending_import")).toBe(rawB);
    expect(data.get("__codex_pending_adventure_choices:pkg-b")).toBe(
      JSON.stringify({ noteTitle: "B" }),
    );
    expect(data.has("__codex_pending_adventure_choices:pkg-a")).toBe(false);
    expect(storage.removeItem).not.toHaveBeenCalledWith(
      "__codex_pending_import",
    );
    expect(claims.broadcastOutcome).not.toHaveBeenCalled();

    // When Tab B reuses the same packageId with a newer payload, its choices stay intact.
    data.set(
      "__codex_pending_adventure_choices:pkg-b",
      JSON.stringify({ noteTitle: "B refreshed" }),
    );
    const samePkgRes = handoff.discardPendingImport({
      expectedRawPayload: "stale-raw-with-pkg-b",
      choicesPackageId: "pkg-b",
    });
    expect(samePkgRes).toMatchObject({ ok: false, stale: true });
    expect(data.get("__codex_pending_import")).toBe(rawB);
    expect(data.get("__codex_pending_adventure_choices:pkg-b")).toBe(
      JSON.stringify({ noteTitle: "B refreshed" }),
    );

    // Omitting choicesPackageId still preserves B on mismatch and clears B on match.
    const implicitMismatch = handoff.discardPendingImport({
      expectedRawPayload: "wrong-raw",
    });
    expect(implicitMismatch).toMatchObject({ ok: false, stale: true });
    expect(data.get("__codex_pending_import")).toBe(rawB);
    expect(data.get("__codex_pending_adventure_choices:pkg-b")).toBe(
      JSON.stringify({ noteTitle: "B refreshed" }),
    );

    expect(handoff.discardPendingImport({ expectedRawPayload: rawB })).toEqual({
      ok: true,
    });
    expect(data.has("__codex_pending_import")).toBe(false);
    expect(data.has("__codex_pending_adventure_choices:pkg-b")).toBe(false);
  });
});
