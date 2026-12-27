import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { setupVaultPage } from "../test-helpers";
import {
  installLargeVaultFixture,
  LARGE_VAULT_ENTITY_COUNT,
} from "./fixtures/large-vault";

/**
 * How many times a warm reload reads the whole entity cache, when, and how
 * long each read takes. `CacheService.preloadVault` reads every graph record
 * from IndexedDB, so a second call that follows the first is a repeat of work
 * that was just done. Also records per-file `CacheService.get` and bulk
 * `CacheService.getVaultEntries` calls during warm reload and reconcile.
 *
 * The calls are recorded by wrapping `cacheService` methods as soon as the app
 * publishes the cache service on `window`.
 */

test.describe.configure({ mode: "serial" });

test("warm reload cache preloads", async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    (window as any).__CODEX_PERFORMANCE_CAPTURE__ = true;
    localStorage.setItem("codex_world_page_dismissed_at", String(Date.now()));
    const calls: any[] = [];
    const getCalls: any[] = [];
    const bulkCalls: any[] = [];
    (window as any).__preloadCalls = calls;
    (window as any).__cacheGetCalls = getCalls;
    (window as any).__cacheBulkCalls = bulkCalls;
    Object.defineProperty(window, "cacheService", {
      configurable: true,
      set(service: any) {
        const original = service.preloadVault.bind(service);
        service.preloadVault = async (vaultId: string, options?: unknown) => {
          const call: any = {
            startMs: Math.round(performance.now()),
            caller: (new Error().stack ?? "")
              .split("\n")
              .slice(2, 5)
              .map((line) => line.trim().replace(/\(.*\/assets\//, "("))
              .join(" < "),
          };
          calls.push(call);
          const started = performance.now();
          const result = await original(vaultId, options);
          call.durationMs = +(performance.now() - started).toFixed(1);
          call.entities = result.size;
          return result;
        };

        const originalGet = service.get.bind(service);
        service.get = async (key: string) => {
          const started = performance.now();
          const result = await originalGet(key);
          getCalls.push({
            startMs: Math.round(started),
            durationMs: +(performance.now() - started).toFixed(1),
            hit: result !== null,
          });
          return result;
        };

        const originalGetVaultEntries = service.getVaultEntries.bind(service);
        service.getVaultEntries = async (vaultId: string) => {
          const started = performance.now();
          const result = await originalGetVaultEntries(vaultId);
          bulkCalls.push({
            startMs: Math.round(started),
            durationMs: +(performance.now() - started).toFixed(1),
            entities: result.size,
          });
          return result;
        };

        Object.defineProperty(window, "cacheService", {
          value: service,
          writable: true,
          configurable: true,
        });
      },
    });
  });

  await setupVaultPage(page);
  await installLargeVaultFixture(page);
  await page.evaluate(() => {
    (window as any).__preloadCalls.length = 0;
    (window as any).__cacheGetCalls.length = 0;
    (window as any).__cacheBulkCalls.length = 0;
  });

  await page.reload();
  await page.waitForFunction(
    (entityCount) => {
      const vault = (window as any).vault;
      return (
        vault?.status === "idle" && vault.allEntities?.length === entityCount
      );
    },
    LARGE_VAULT_ENTITY_COUNT,
    { timeout: 60_000 },
  );
  // Give the background reconcile that follows a warm open time to start.
  await page.waitForTimeout(15_000);

  const report = await page.evaluate(() => ({
    preloadCalls: (window as any).__preloadCalls,
    cacheGetCalls: (window as any).__cacheGetCalls,
    cacheBulkCalls: (window as any).__cacheBulkCalls,
  }));
  const output = path.join("test-results", "vault-preload.json");
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`VAULT_PRELOAD ${JSON.stringify(report)}`);
  expect(report.preloadCalls.length).toBeGreaterThan(0);
  expect(report.cacheGetCalls.length).toBe(0);
});
