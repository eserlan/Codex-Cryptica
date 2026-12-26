/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import {
  AdventureJsonV1Schema,
  type AdventureJsonV1,
} from "@codex/adventure-engine";
import {
  PENDING_ADVENTURE_PACKAGE_KEY,
  PendingAdventurePackageService,
} from "./pending-adventure-package";
import type { StorageLike } from "#lib/utils/runtime-deps.js";

function createMemoryStorage(options?: {
  failSet?: boolean;
  silentDrop?: boolean;
}): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      if (options?.failSet) throw new Error("QuotaExceededError");
      if (options?.silentDrop) return;
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
    get length() {
      return data.size;
    },
    key: (index) => [...data.keys()][index] ?? null,
  };
}

const samplePackage: AdventureJsonV1 = AdventureJsonV1Schema.parse({
  formatVersion: "adventure-json/v1",
  id: "sunken-keep",
  title: "The Sunken Keep",
  version: "1.0.0",
  premise: {
    background: "Salt water pools beneath the keep arches.",
    hook: "Recover the tide ledger before high water.",
  },
  source: { title: "The Sunken Keep" },
  system: { name: "System-Agnostic TTRPG" },
  locations: [
    {
      id: "loc-jetty",
      name: "Salt Jetty",
      summary: "Weathered pilings groan above black water.",
      visibility: "player-visible",
      epistemicStatus: "explicit",
    },
  ],
  actors: [],
  factions: [],
  scenes: [
    {
      id: "scene-opening",
      title: "Opening: The Sunken Keep",
      summary: "Tidewater laps over the jetty.",
      locationId: "loc-jetty",
      visibility: "player-visible",
      epistemicStatus: "explicit",
    },
  ],
  encounters: [],
  clues: [],
  rumours: [],
  items: [],
  secrets: [],
  endings: [],
  unresolved: [],
});

describe("PendingAdventurePackageService", () => {
  it("stages a compiled package and saves it to the owner Vault before clearing", async () => {
    const storage = createMemoryStorage();
    const service = new PendingAdventurePackageService(storage);

    const staged = service.stage(samplePackage, "adventure-generator");
    expect(staged).toEqual({ ok: true });
    expect(service.peek()?.pkg.title).toBe("The Sunken Keep");
    expect(service.peek()?.sourceSlug).toBe("adventure-generator");

    const hash = "a".repeat(64);
    const saveApprovedJson = vi.fn(async () => ({
      status: "created" as const,
      path: `.codex/adventures/packages/${hash}.json`,
      hash,
      package: samplePackage,
    }));

    const result = await service.consumeAndSaveToVault({
      vaultId: "vault-1",
      isGuest: false,
      saveApprovedJson,
      loadStoredPackage: vi.fn(async () => null),
    });

    expect(saveApprovedJson).toHaveBeenCalledWith("vault-1", samplePackage);
    expect(result).toEqual({
      status: "saved",
      package: samplePackage,
      hash,
      saveStatus: "created",
      readyOnly: false,
      acknowledge: expect.any(Function),
    });
    // Two-phase consumption retains staged handoff until the destination acknowledges.
    expect(service.peek()?.pkg.id).toBe("sunken-keep");
    if (result.status === "saved") result.acknowledge();
    expect(service.peek()).toBeNull();
  });

  it("keeps staged package intact in Guest mode and surfaces guest-blocked", async () => {
    const storage = createMemoryStorage();
    const service = new PendingAdventurePackageService(storage);
    service.stage(samplePackage, "adventure-generator");
    const saveApprovedJson = vi.fn();

    const result = await service.consumeAndSaveToVault({
      vaultId: "vault-1",
      isGuest: true,
      saveApprovedJson,
      loadStoredPackage: vi.fn(async () => null),
    });

    expect(result).toEqual({
      status: "guest-blocked",
      pkg: samplePackage,
      sourceSlug: "adventure-generator",
      ownerToken: expect.any(String),
    });
    expect(saveApprovedJson).not.toHaveBeenCalled();
    expect(service.peek()?.pkg.title).toBe("The Sunken Keep");
  });

  it("preserves staged package when saveApprovedJson rejects and verifies Vault-bound stageReadyStart", async () => {
    const storage = createMemoryStorage();
    const service = new PendingAdventurePackageService(storage);
    service.stage(samplePackage);

    const failingSave = vi.fn(async () => {
      throw new Error("OPFS full");
    });
    const failed = await service.consumeAndSaveToVault({
      vaultId: "vault-1",
      isGuest: false,
      saveApprovedJson: failingSave,
      loadStoredPackage: vi.fn(async () => null),
    });
    expect(failed.status).toBe("error");
    expect(service.peek()?.pkg.id).toBe("sunken-keep");

    const hash = "b".repeat(64);
    expect(
      service.stageReadyStart(samplePackage, hash, "vault-1", "campaign-modal"),
    ).toEqual({
      ok: true,
    });

    // Different Vault or Guest tab ignores Vault-bound ready handoff without clearing it.
    const wrongVaultResult = await service.consumeAndSaveToVault({
      vaultId: "vault-2",
      isGuest: false,
      saveApprovedJson: vi.fn(),
      loadStoredPackage: vi.fn(async () => null),
    });
    expect(wrongVaultResult).toEqual({ status: "empty" });
    expect(service.peek()?.readyHash).toBe(hash);

    const wrongGuestTabResult = await service.consumeAndSaveToVault({
      vaultId: "guest",
      isGuest: true,
      saveApprovedJson: vi.fn(),
      loadStoredPackage: vi.fn(async () => null),
    });
    expect(wrongGuestTabResult).toEqual({ status: "empty" });
    expect(service.peek()?.readyHash).toBe(hash);

    // Matching Vault rejects if stored file is absent or content mismatches, without clearing.
    const missingInVault = await service.consumeAndSaveToVault({
      vaultId: "vault-1",
      isGuest: false,
      saveApprovedJson: vi.fn(),
      loadStoredPackage: vi.fn(async () => null),
    });
    expect(missingInVault.status).toBe("error");
    expect(service.peek()?.readyHash).toBe(hash);

    const mismatchedContent = await service.consumeAndSaveToVault({
      vaultId: "vault-1",
      isGuest: false,
      saveApprovedJson: vi.fn(),
      loadStoredPackage: vi.fn(async () => ({
        hash,
        path: `.codex/adventures/packages/${hash}.json`,
        originFormat: "adventure-json/v1" as const,
        package: { ...samplePackage, title: "Different Title" },
      })),
    });
    expect(mismatchedContent.status).toBe("error");
    expect(service.peek()?.readyHash).toBe(hash);

    // Matching Vault succeeds and clears once verified.
    const loadStoredPackage = vi.fn(async () => ({
      hash,
      path: `.codex/adventures/packages/${hash}.json`,
      originFormat: "adventure-json/v1" as const,
      package: samplePackage,
    }));
    const readyResult = await service.consumeAndSaveToVault({
      vaultId: "vault-1",
      isGuest: false,
      saveApprovedJson: vi.fn(),
      loadStoredPackage,
    });
    expect(loadStoredPackage).toHaveBeenCalledWith("vault-1", hash);
    expect(readyResult).toEqual({
      status: "saved",
      package: samplePackage,
      hash,
      saveStatus: "deduplicated",
      readyOnly: true,
      acknowledge: expect.any(Function),
    });
    expect(service.peek()?.readyHash).toBe(hash);
    if (readyResult.status === "saved") readyResult.acknowledge();
    expect(service.peek()).toBeNull();

    // A stale acknowledge() never deletes a newer staged handoff.
    service.stage(samplePackage, "adventure-generator", "tok-first");
    const first = await service.consumeAndSaveToVault({
      vaultId: "vault-1",
      isGuest: false,
      saveApprovedJson: vi.fn(async () => ({
        status: "created" as const,
        path: `.codex/adventures/packages/${hash}.json`,
        hash,
        package: samplePackage,
      })),
      loadStoredPackage: vi.fn(async () => null),
    });
    service.stage(
      { ...samplePackage, title: "Replacement Package" },
      "adventure-generator",
      "tok-second",
    );
    if (first.status === "saved") first.acknowledge();
    expect(service.peek()?.pkg.title).toBe("Replacement Package");
  });

  it("supports ownership-scoped cleanup and rejects unbound readyHash payloads", async () => {
    const storage = createMemoryStorage();
    const service = new PendingAdventurePackageService(storage);

    expect(service.stageReadyStart(samplePackage, "b".repeat(64), "")).toEqual({
      ok: false,
      error: "Invalid owner Vault identifier.",
    });

    // Simulate tampered legacy readyHash payload without readyVaultId.
    storage.setItem(
      PENDING_ADVENTURE_PACKAGE_KEY,
      JSON.stringify({
        version: 1,
        pkg: samplePackage,
        readyHash: "b".repeat(64),
      }),
    );
    expect(service.peek()).toBeNull();
    expect(storage.getItem(PENDING_ADVENTURE_PACKAGE_KEY)).toBeNull();

    // Ownership token prevents stale cleanup from removing a newer payload.
    service.stage(samplePackage, "adventure-generator", "token-old");
    service.stage(
      { ...samplePackage, title: "Newer Package" },
      "adventure-generator",
      "token-new",
    );
    expect(service.clearIfOwned("token-old")).toBe(false);
    expect(service.peek()?.pkg.title).toBe("Newer Package");
    expect(service.clearIfOwned("token-new")).toBe(true);
    expect(service.peek()).toBeNull();
  });

  it("detects quota errors (both throwing and silent-noop storage) and clears corrupt JSON", () => {
    const throwingService = new PendingAdventurePackageService(
      createMemoryStorage({ failSet: true }),
    );
    expect(throwingService.stage(samplePackage).ok).toBe(false);

    const silentDropService = new PendingAdventurePackageService(
      createMemoryStorage({ silentDrop: true }),
    );
    expect(silentDropService.stage(samplePackage).ok).toBe(false);

    const storage = createMemoryStorage();
    storage.setItem(PENDING_ADVENTURE_PACKAGE_KEY, "{not-valid-json");
    const corruptService = new PendingAdventurePackageService(storage);
    expect(corruptService.peek()).toBeNull();
    expect(storage.getItem(PENDING_ADVENTURE_PACKAGE_KEY)).toBeNull();
  });

  it("preserves optional gmRevealed metadata on peek and guest-blocked outcomes (fail-closed when absent)", async () => {
    const storage = createMemoryStorage();
    const service = new PendingAdventurePackageService(storage);

    expect(
      service.stage(samplePackage, "share-unrevealed", "tok-unrev", {
        gmRevealed: false,
      }),
    ).toEqual({ ok: true });
    expect(service.peek()?.gmRevealed).toBe(false);

    const blockedUnrevealed = await service.consumeAndSaveToVault({
      vaultId: "vault-1",
      isGuest: true,
      saveApprovedJson: vi.fn(),
      loadStoredPackage: vi.fn(async () => null),
    });
    expect(blockedUnrevealed).toEqual({
      status: "guest-blocked",
      pkg: samplePackage,
      sourceSlug: "share-unrevealed",
      ownerToken: "tok-unrev",
      gmRevealed: false,
    });

    expect(
      service.stage(samplePackage, "share-revealed", "tok-rev", {
        gmRevealed: true,
      }),
    ).toEqual({ ok: true });
    expect(service.peek()?.gmRevealed).toBe(true);

    const blockedRevealed = await service.consumeAndSaveToVault({
      vaultId: "vault-1",
      isGuest: true,
      saveApprovedJson: vi.fn(),
      loadStoredPackage: vi.fn(async () => null),
    });
    expect(blockedRevealed).toEqual({
      status: "guest-blocked",
      pkg: samplePackage,
      sourceSlug: "share-revealed",
      ownerToken: "tok-rev",
      gmRevealed: true,
    });

    const hash = "c".repeat(64);
    expect(
      service.stageReadyStart(
        samplePackage,
        hash,
        "vault-1",
        "ready-src",
        "tok-ready",
        { gmRevealed: true },
      ),
    ).toEqual({ ok: true });
    expect(service.peek()?.gmRevealed).toBe(true);

    // Absent gmRevealed stays undefined (fail-closed by consumers).
    expect(service.stage(samplePackage, "legacy-src", "tok-legacy")).toEqual({
      ok: true,
    });
    expect(service.peek()?.gmRevealed).toBeUndefined();
    const blockedLegacy = await service.consumeAndSaveToVault({
      vaultId: "vault-1",
      isGuest: true,
      saveApprovedJson: vi.fn(),
      loadStoredPackage: vi.fn(async () => null),
    });
    expect(blockedLegacy).toEqual({
      status: "guest-blocked",
      pkg: samplePackage,
      sourceSlug: "legacy-src",
      ownerToken: "tok-legacy",
    });
  });
});
