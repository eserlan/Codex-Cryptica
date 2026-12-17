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
    });

    expect(saveApprovedJson).toHaveBeenCalledWith("vault-1", samplePackage);
    expect(result).toEqual({
      status: "saved",
      package: samplePackage,
      hash,
      saveStatus: "created",
      readyOnly: false,
    });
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
    });

    expect(result).toEqual({
      status: "guest-blocked",
      pkg: samplePackage,
      sourceSlug: "adventure-generator",
    });
    expect(saveApprovedJson).not.toHaveBeenCalled();
    expect(service.peek()?.pkg.title).toBe("The Sunken Keep");
  });

  it("preserves staged package when saveApprovedJson rejects and supports stageReadyStart", async () => {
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
    });
    expect(failed.status).toBe("error");
    expect(service.peek()?.pkg.id).toBe("sunken-keep");

    const hash = "b".repeat(64);
    expect(
      service.stageReadyStart(samplePackage, hash, "campaign-modal"),
    ).toEqual({
      ok: true,
    });
    const readyResult = await service.consumeAndSaveToVault({
      vaultId: "vault-1",
      isGuest: false,
      saveApprovedJson: vi.fn(),
    });
    expect(readyResult).toEqual({
      status: "saved",
      package: samplePackage,
      hash,
      saveStatus: "deduplicated",
      readyOnly: true,
    });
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
});
