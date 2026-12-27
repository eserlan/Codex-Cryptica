import { test, expect } from "@playwright/test";
import { setupVaultPage } from "./test-helpers";

test.describe("Settings Modal", () => {
  test.beforeEach(async ({ page }) => {
    await setupVaultPage(page);
  });

  test("should open settings modal and switch tabs", async ({ page }) => {
    // 1. Click settings button in header
    const settingsBtn = page.getByTestId("settings-button");
    await expect(settingsBtn).toBeVisible();
    await settingsBtn.click();

    // 2. Verify modal is visible - find by heading
    // The h2 at the top of SettingsModal reflects the active tab label
    await expect(page.locator("h2", { hasText: "Vault" })).toBeVisible();

    // 3. Switch to Intelligence tab
    await page.click('[role="tab"]:has-text("AI")');
    // Tab header should change to AI
    await expect(page.locator("h2", { hasText: "AI" })).toBeVisible();
    // Content should show the Oracle heading (now an h3)
    await expect(page.locator("h3", { hasText: /Lore Oracle/ })).toBeVisible();

    // 4. Switch to Schema tab
    await page.click('[role="tab"]:has-text("Schema")');
    await expect(page.locator("h2", { hasText: "Schema" })).toBeVisible();
    await expect(
      page.locator("text=Define the ontology of your world"),
    ).toBeVisible();

    // 5. Switch to About tab
    await page.click('[role="tab"]:has-text("About")');
    await expect(page.locator("h2", { hasText: "About" })).toBeVisible();
    await expect(page.locator("text=Manifest")).toBeVisible();

    // 6. Close modal
    await page.click('button[aria-label="Close Settings"]');
    await expect(page.locator('[role="dialog"]')).not.toBeVisible();
  });

  test("should function correctly in offline mode", async ({
    page,
    context,
  }) => {
    // 1. Pre-load the settings modal component while online
    const settingsBtn = page.getByTestId("settings-button");
    await settingsBtn.click();
    await expect(page.locator("h2", { hasText: "Vault" })).toBeVisible();
    await page.click('button[aria-label="Close Settings"]');
    await expect(page.locator('[role="dialog"]')).not.toBeVisible();

    // 2. Go offline
    await context.setOffline(true);

    // 3. Open settings again
    await page.getByTestId("settings-button").click();
    await expect(page.locator("h2", { hasText: "Vault" })).toBeVisible();

    // 4. Switch tabs
    await page.click('[role="tab"]:has-text("AI")');
    await expect(page.locator("h2", { hasText: "AI" })).toBeVisible();
    await expect(page.locator("h3", { hasText: /Lore Oracle/ })).toBeVisible();

    // 5. Go back online
    await context.setOffline(false);
  });
});

test.describe("Settings on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("fills the screen and no tab scrolls sideways", async ({ page }) => {
    await setupVaultPage(page);
    await page
      .getByTestId("phone-activity-bar")
      .getByRole("button")
      .last()
      .click();
    await page
      .getByRole("dialog")
      .getByText("Settings", { exact: true })
      .click();

    const modal = page.getByTestId("settings-modal");
    await expect(modal).toBeVisible();
    await expect
      .poll(() => modal.boundingBox())
      .toEqual({ x: 0, y: 0, width: 390, height: 844 });

    for (const tab of await modal.locator('[id^="settings-tab-"]').all()) {
      await tab.click();
      await expect(tab).toBeInViewport({ ratio: 1 });
      const overflow = await modal
        .locator(".custom-scrollbar")
        .first()
        .evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow, (await tab.textContent()) ?? "").toBeLessThanOrEqual(0);
    }

    // Touch has no hover, so row actions must show without it.
    await modal.getByRole("tab", { name: "Schema" }).click();
    await expect(
      modal.getByRole("button", { name: /^Delete category/ }).first(),
    ).toHaveCSS("opacity", "1");

    await modal.getByRole("button", { name: "Close Settings" }).click();
    await expect(modal).not.toBeVisible();
  });
});
