import { flushSync } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdventureManager } from "../adventure-manager.svelte";
import {
  dependencies,
  packageRef,
  referencePackage,
  referencePackageCache,
  startInput,
} from "./adventure-fixtures";

const disposers: Array<() => void> = [];
afterEach(() => disposers.splice(0).forEach((dispose) => dispose()));

/** A manager whose package cache is cold, as it is right after a reload. */
function coldCacheManager() {
  const packages = referencePackageCache();
  vi.spyOn(packages, "peek").mockReturnValue(undefined);
  return new AdventureManager({ ...dependencies(), packages } as any);
}

describe("peekSourcePackage", () => {
  it("updates views derived from it once the package has loaded", async () => {
    const manager = coldCacheManager();
    const seen: Array<string | null> = [];
    disposers.push(
      $effect.root(() => {
        $effect(() => {
          seen.push(manager.peekSourcePackage()?.id ?? null);
        });
      }),
    );
    flushSync();
    expect(seen.at(-1)).toBeNull();

    await manager.start({ ...startInput, sourcePackage: packageRef });
    await vi.waitFor(() => {
      flushSync();
      expect(seen.at(-1)).toBe(referencePackage.id);
    });

    await manager.close();
    flushSync();
    expect(seen.at(-1)).toBeNull();
  });

  it("stays null for an adventure without a package", async () => {
    const manager = coldCacheManager();
    await manager.start(startInput);
    expect(manager.peekSourcePackage()).toBeNull();
  });
});
