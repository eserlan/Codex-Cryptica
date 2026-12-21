import { describe, expect, it } from "vitest";
import {
  AdventureControlAuthority,
  markLeaseUnloaded,
} from "./adventure-control-lease";

function fakeStorage() {
  const entries = new Map<string, string>();
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => {
      entries.set(key, value);
    },
    removeItem: (key: string) => {
      entries.delete(key);
    },
  };
}

function fakeDb() {
  const rows = new Map<string, any>();
  const appSettings = {
    async get(key: string) {
      return rows.get(key);
    },
    async put(value: any) {
      rows.set(value.key, value);
    },
    async delete(key: string) {
      rows.delete(key);
    },
  };
  return {
    appSettings,
    async transaction(_mode: string, _table: unknown, callback: () => unknown) {
      return callback();
    },
  };
}

describe("AdventureControlAuthority", () => {
  it("fences concurrent owners and permits takeover after expiry", async () => {
    let time = 1_000;
    const db = fakeDb();
    const authority = new AdventureControlAuthority(
      db as any,
      { now: () => time },
      { uuid: () => "owner-1" },
    );
    const key = { vaultId: "vault-1", sessionId: "session-1" };
    const first = await authority.acquire(key);
    expect(first.ok).toBe(true);
    expect((await authority.acquire(key)).ok).toBe(false);
    time += 11_000;
    const takeover = await authority.acquire(key);
    expect(takeover.ok).toBe(true);
    if (first.ok && takeover.ok) {
      expect(takeover.lease.fencingToken).toBeGreaterThan(
        first.lease.fencingToken,
      );
      expect(await authority.verify(first.lease)).toBe(false);
    }
  });

  it("does not release a newer owner with a stale lease", async () => {
    const db = fakeDb();
    let owner = "one";
    const authority = new AdventureControlAuthority(
      db as any,
      { now: () => 1_000 },
      { uuid: () => owner },
    );
    const key = { vaultId: "vault-1", sessionId: "session-1" };
    const first = await authority.acquire(key);
    owner = "two";
    await authority.release(
      first.ok
        ? { ...first.lease, ownerId: "stale-owner" }
        : { ...key, ownerId: "none", fencingToken: 0, expiresAt: 0 },
    );
    expect((await authority.acquire(key)).ok).toBe(false);
  });

  it("reclaims a same-tab unloaded lease once and fences the old owner", async () => {
    const db = fakeDb();
    const storage = fakeStorage();
    let seq = 0;
    const authority = new AdventureControlAuthority(
      db as any,
      { now: () => 1_000 },
      { uuid: () => `owner-${++seq}` },
      storage,
    );
    const key = { vaultId: "vault-1", sessionId: "session-1" };
    const first = await authority.acquire(key);
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    markLeaseUnloaded(first.lease, storage);
    const reclaimed = await authority.acquire(key);
    expect(reclaimed.ok).toBe(true);
    if (!reclaimed.ok) return;
    expect(reclaimed.lease.fencingToken).toBeGreaterThan(
      first.lease.fencingToken,
    );
    expect(await authority.verify(first.lease)).toBe(false);
    expect((await authority.acquire(key)).ok).toBe(false);
  });

  it("rejects active leases when unload marker is missing or mismatched", async () => {
    const db = fakeDb();
    const storage = fakeStorage();
    const otherTabStorage = fakeStorage();
    let seq = 0;
    const authority = new AdventureControlAuthority(
      db as any,
      { now: () => 1_000 },
      { uuid: () => `owner-${++seq}` },
      storage,
    );
    const key = { vaultId: "vault-1", sessionId: "session-1" };
    const first = await authority.acquire(key);
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    // Empty storage (another tab) cannot reclaim an active lease.
    const otherTab = new AdventureControlAuthority(
      db as any,
      { now: () => 1_000 },
      { uuid: () => `other-${++seq}` },
      otherTabStorage,
    );
    expect((await otherTab.acquire(key)).ok).toBe(false);

    // Mismatched ownerId or fencingToken cannot reclaim.
    markLeaseUnloaded({ ...first.lease, ownerId: "wrong-owner" }, storage);
    expect((await authority.acquire(key)).ok).toBe(false);
    markLeaseUnloaded(
      { ...first.lease, fencingToken: first.lease.fencingToken + 5 },
      storage,
    );
    expect((await authority.acquire(key)).ok).toBe(false);

    // Malformed or non-object sessionStorage markers are rejected and cleared.
    const markerKey = `codex.adventure-control.unloaded:${key.vaultId}:${key.sessionId}`;
    for (const bad of ["null", "[]", "{bad-json"]) {
      storage.setItem(markerKey, bad);
      expect((await authority.acquire(key)).ok).toBe(false);
      expect(storage.getItem(markerKey)).toBeNull();
    }
  });
});
