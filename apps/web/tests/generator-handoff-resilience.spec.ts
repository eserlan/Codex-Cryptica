import { test, expect, type Page } from "@playwright/test";
import {
  dismissFrontPage,
  seedOnboardingComplete,
  setupVaultPage,
  waitForVaultReady,
} from "./test-helpers";

async function clearStoredActiveVault(page: Page) {
  await page.evaluate(async () => {
    await (window as any).vaultRegistry.clearActiveVault();
  });
}

async function generateLocalNpc(page: Page): Promise<string> {
  await page.goto("/generators/npc");
  const aiToggle = page.locator("#ai-toggle");
  await expect(page.locator("#generate-button")).toBeEnabled({
    timeout: 15000,
  });
  if (await aiToggle.isChecked()) {
    await aiToggle.uncheck();
  }
  await page
    .getByLabel("Add campaign context")
    .fill("a border outpost awaiting supply ships");
  await page.click("#generate-button");
  await expect(page.locator("#save-to-codex-btn")).toBeVisible({
    timeout: 15000,
  });
  const titleEl = page.locator("h2").first();
  await expect(titleEl).not.toContainText("No Draft Generated");
  const title = (await titleEl.textContent())?.trim() ?? "";
  expect(title.length).toBeGreaterThan(0);
  return title;
}

test.describe("Public generator to vault handoff resilience (#5046)", () => {
  test("multiple vaults with no active vault prompts picker, supports cancel/reopen, and imports into chosen vault", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await setupVaultPage(page);

    await page.evaluate(async () => {
      await (window as any).vault.createVault("Sci-Fi Sector");
    });
    await page.waitForFunction(
      () =>
        (window as any).vault?.status === "idle" &&
        (window as any).vault?.vaultName === "Sci-Fi Sector",
      undefined,
      { timeout: 15000 },
    );

    // Simulate a session where multiple vaults exist in IndexedDB and none is active.
    await clearStoredActiveVault(page);

    const npcTitle = await generateLocalNpc(page);
    await page.click("#save-to-codex-btn");

    await expect(page).toHaveURL(/\/$/, { timeout: 15000 });
    const picker = page.getByTestId("pending-import-vault-picker");
    await expect(picker).toBeVisible({ timeout: 15000 });
    await expect(
      picker.getByRole("radio", { name: /Default Vault/i }),
    ).toBeVisible();
    await expect(
      picker.getByRole("radio", { name: /Sci-Fi Sector/i }),
    ).toBeVisible();
    await expect(
      picker.getByRole("button", { name: "Add to vault" }),
    ).toBeDisabled();

    // Cancel keeps pending draft and surfaces deferred Choose vault notice.
    await page.keyboard.press("Escape");
    await expect(picker).toHaveCount(0);
    const notice = page.getByRole("alert");
    await expect(notice).toBeVisible();
    await expect(notice).toContainText("Choose a vault to finish adding it");
    expect(
      await page.evaluate(() => localStorage.getItem("__codex_pending_import")),
    ).not.toBeNull();

    // Reopen picker and pick Sci-Fi Sector explicitly.
    await notice.getByRole("button", { name: "Choose vault" }).click();
    await expect(picker).toBeVisible();
    await picker.getByRole("radio", { name: /Sci-Fi Sector/i }).click();
    await picker.getByRole("button", { name: "Add to vault" }).click();

    await expect(picker).toHaveCount(0);
    await expect(
      page.getByText(`Added "${npcTitle}" to Sci-Fi Sector`),
    ).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByTestId("open-vault-button")).toContainText(
      "Sci-Fi Sector",
    );
    await expect(
      page.getByRole("heading", { name: npcTitle, level: 2 }),
    ).toBeVisible({ timeout: 15000 });
    await page.waitForFunction(
      () => !localStorage.getItem("__codex_pending_import"),
    );

    // Verify Default Vault was not polluted.
    await page.evaluate(async () => {
      await (window as any).vault.switchVault("default");
    });
    await page.waitForFunction(
      () =>
        (window as any).vault?.status === "idle" &&
        (window as any).vault?.activeVaultId === "default",
      undefined,
      { timeout: 15000 },
    );
    const defaultTitles = await page.evaluate(() =>
      (window as any).vault.allEntities.map((e: any) => e.title),
    );
    expect(defaultTitles).not.toContain(npcTitle);
  });

  test("multiple vaults with an active vault set auto-imports seamlessly with zero extra clicks", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await setupVaultPage(page);

    await page.evaluate(async () => {
      await (window as any).vault.createVault("Active Sector");
    });
    await page.waitForFunction(
      () =>
        (window as any).vault?.status === "idle" &&
        (window as any).vault?.vaultName === "Active Sector",
      undefined,
      { timeout: 15000 },
    );

    const npcTitle = await generateLocalNpc(page);
    await page.click("#save-to-codex-btn");

    await expect(page).toHaveURL(/\/$/, { timeout: 15000 });
    await expect(page.getByTestId("pending-import-vault-picker")).toHaveCount(
      0,
    );
    await expect(
      page.getByText(`Added "${npcTitle}" to Active Sector`),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      page.getByRole("heading", { name: npcTitle, level: 2 }),
    ).toBeVisible({ timeout: 15000 });
  });

  test("return navigation (back/forward and revisiting generator) does not re-import", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await setupVaultPage(page);

    const npcTitle = await generateLocalNpc(page);
    await page.click("#save-to-codex-btn");

    await expect(page).toHaveURL(/\/$/, { timeout: 15000 });
    await expect(
      page.getByRole("heading", { name: npcTitle, level: 2 }),
    ).toBeVisible({ timeout: 15000 });
    await page.waitForFunction(
      () => !localStorage.getItem("__codex_pending_import"),
    );

    // Navigate back to generator and forward again.
    await page.goBack();
    await expect(page).toHaveURL(/\/generators\/npc/);
    expect(
      await page.evaluate(() => localStorage.getItem("__codex_pending_import")),
    ).toBeNull();

    await page.goForward();
    await expect(page).toHaveURL(/\/$/);
    await waitForVaultReady(page);

    const countAfterForward = await page.evaluate(
      () => (window as any).vault.allEntities.length,
    );
    expect(countAfterForward).toBe(1);

    // Revisit generator and return home again.
    await page.goto("/generators/npc");
    await page.goto("/");
    await waitForVaultReady(page);

    const countAfterRevisit = await page.evaluate(
      () => (window as any).vault.allEntities.length,
    );
    expect(countAfterRevisit).toBe(1);
  });

  test("cross-tab coordination prevents double-import across two concurrent tabs", async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    await context.addInitScript(seedOnboardingComplete);
    await setupVaultPage(page);

    await page.evaluate(() => {
      localStorage.setItem(
        "__codex_pending_import",
        JSON.stringify({
          type: "character",
          title: "Cross-Tab Envoy",
          content: "Should be imported exactly once.",
          labels: ["npc"],
          status: "active",
        }),
      );
    });

    const page2 = await context.newPage();
    try {
      await Promise.all([page.goto("/"), page2.goto("/")]);
      await Promise.all([waitForVaultReady(page), waitForVaultReady(page2)]);
      await page.waitForFunction(
        () => !localStorage.getItem("__codex_pending_import"),
        undefined,
        { timeout: 15000 },
      );

      // Reload from OPFS to read persisted truth rather than a single tab's memory.
      await page.reload();
      await waitForVaultReady(page);
      await dismissFrontPage(page);

      const matches = await page.evaluate(() =>
        (window as any).vault.allEntities.filter(
          (e: any) => e.title === "Cross-Tab Envoy",
        ),
      );
      expect(matches).toHaveLength(1);
    } finally {
      await page2.close();
    }
  });

  test("handles offline local generation, distinct storage-blocked vs storage-full errors, and retry recovery", async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    await setupVaultPage(page);

    await page.goto("/generators/npc");
    const generate = page.locator("#generate-button");
    await expect(generate).toBeEnabled({ timeout: 15000 });
    await page.waitForLoadState("networkidle");

    // Generate locally while offline.
    await context.setOffline(true);
    await generate.click();

    const saveBtn = page.locator("#save-to-codex-btn");
    await expect(saveBtn).toBeVisible({ timeout: 15000 });
    const titleEl = page.locator("h2").first();
    await expect(titleEl).not.toContainText("No Draft Generated");
    const npcTitle = (await titleEl.textContent())?.trim() ?? "";

    // 1. Storage blocked (SecurityError)
    await page.evaluate(() => {
      (window as any).__origSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function () {
        throw new DOMException("Storage access blocked", "SecurityError");
      };
    });
    await saveBtn.click();

    await expect(page).toHaveURL(/\/generators\/npc/);
    const callout = page.getByTestId("generator-continuation-callout");
    await expect(callout.getByRole("alert")).toContainText(
      "Storage access is blocked",
    );
    await expect(page.locator("#copy-markdown-btn")).toBeEnabled();
    await expect(titleEl).toContainText(npcTitle);

    // 2. Storage full (QuotaExceededError) — distinct from blocked
    await page.evaluate(() => {
      Storage.prototype.setItem = function () {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      };
    });
    await saveBtn.click();

    await expect(page).toHaveURL(/\/generators\/npc/);
    await expect(callout.getByRole("alert")).toContainText(
      "Browser storage is full",
    );

    // 3. Restore storage and network, then retry save
    await page.evaluate(() => {
      Storage.prototype.setItem = (window as any).__origSetItem;
    });
    await context.setOffline(false);
    await saveBtn.click();

    await expect(page).toHaveURL(/\/$/, { timeout: 15000 });
    await expect(
      page.getByRole("heading", { name: npcTitle, level: 2 }),
    ).toBeVisible({ timeout: 15000 });

    // 4. App-side failure on `/` keeps pending draft and recovers on Retry
    await page.addInitScript(() => {
      const origSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (
          key === "__codex_pending_import_progress" &&
          sessionStorage.getItem("__e2e_fail_progress_once") === "1"
        ) {
          sessionStorage.removeItem("__e2e_fail_progress_once");
          throw new DOMException("Quota exceeded", "QuotaExceededError");
        }
        return origSetItem.call(this, key, value);
      };
    });

    await page.evaluate(() => {
      sessionStorage.setItem("__e2e_fail_progress_once", "1");
      localStorage.setItem(
        "__codex_pending_import",
        JSON.stringify({
          type: "character",
          title: "Retry Recovery Hero",
          content: "Recovered on retry.",
          labels: ["npc"],
          status: "active",
        }),
      );
    });

    await page.goto("/");
    const appAlert = page.getByRole("alert");
    await expect(appAlert).toBeVisible({ timeout: 15000 });
    await expect(appAlert).toContainText("Browser storage is full");
    expect(
      await page.evaluate(() => localStorage.getItem("__codex_pending_import")),
    ).not.toBeNull();

    await appAlert.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Retry Recovery Hero", level: 2 }),
    ).toBeVisible({ timeout: 15000 });
    await page.waitForFunction(
      () => !localStorage.getItem("__codex_pending_import"),
    );
  });
});
