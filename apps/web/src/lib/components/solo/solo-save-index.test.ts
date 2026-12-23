import { describe, expect, it } from "vitest";
import {
  emptyIndex,
  parseIndexJson,
  mergeIndexes,
  orderedSoloVaultIds,
} from "./solo-save-index.js";
describe("solo index codec", () => {
  it("filters unsafe records and retains the last ten valid launch identities", () => {
    const launchedTokens = Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [
        `t${i}`,
        { vaultId: "v", sessionId: "s", updatedAt: "ignored" },
      ]),
    );
    const index = parseIndexJson(
      JSON.stringify({
        version: 1,
        vaultIds: ["v", "v", "../bad"],
        lastPlayed: { vaultId: "v", sessionId: "s" },
        pendingVault: { key: " ", vaultId: "v" },
        launchedTokens: { bad: null, ...launchedTokens },
      }),
    );
    expect(index.vaultIds).toEqual(["v"]);
    expect(index.pendingVault).toBeNull();
    expect(Object.keys(index.launchedTokens!)).toEqual(
      Array.from({ length: 10 }, (_, i) => `t${i + 2}`),
    );
    expect(index.launchedTokens!.t2).toEqual({ vaultId: "v", sessionId: "s" });
  });
  it("returns an empty index for invalid documents and unregistered last played", () => {
    for (const raw of [null, "{", "null", "[]", '{"version":2}'])
      expect(parseIndexJson(raw)).toEqual(emptyIndex());
    expect(
      parseIndexJson(
        '{"version":1,"lastPlayed":{"vaultId":"v","sessionId":"s"}}',
      ).lastPlayed,
    ).toBeNull();
  });
  it("merges durable recovery with local precedence and the newest last played", () => {
    const local = {
      ...emptyIndex(),
      vaultIds: ["a"],
      lastPlayed: { vaultId: "a", sessionId: "old", updatedAt: "1" },
      launchedTokens: { t: { vaultId: "a", sessionId: "old" } },
    };
    const durable = {
      ...emptyIndex(),
      vaultIds: ["b", "a"],
      lastPlayed: { vaultId: "b", sessionId: "new", updatedAt: "2" },
      launchedTokens: { t: { vaultId: "b", sessionId: "new" } },
    };
    const merged = mergeIndexes(local, durable);
    expect(merged.vaultIds).toEqual(["a", "b"]);
    expect(orderedSoloVaultIds(merged)).toEqual(["b", "a"]);
    expect(merged.launchedTokens).toEqual(local.launchedTokens);
    expect(mergeIndexes(local, null)).toBe(local);
  });
});
