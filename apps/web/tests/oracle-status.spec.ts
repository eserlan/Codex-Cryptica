import { test, expect } from "@playwright/test";

/**
 * E2E tests for Oracle connection status visibility and mode switching.
 */

test.describe("Oracle Status", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("codex_skip_landing", "true");
      localStorage.setItem("codex_guided_mode_active", "false");
      localStorage.setItem("codex_goal_invitation", "dismissed");
      localStorage.setItem(
        "codex-cryptica-help-state",
        JSON.stringify({ completedTours: ["initial-onboarding"] }),
      );
      localStorage.setItem("oracle-hint-seen", "true");
      localStorage.setItem("front-page-hint-seen", "true");
      localStorage.setItem("vtt-mode-hint-seen", "true");
      localStorage.setItem("entity-hierarchy-hint-seen", "true");
    });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
  });

  test("should display Free shared AI status when no API key is set", async ({
    page,
  }) => {
    // Open Oracle sidebar
    const oracleToggle = page.getByTestId("activity-bar-oracle");
    await expect(oracleToggle).toBeVisible();
    await oracleToggle.click();

    // Check for Free shared AI indicator
    const statusIndicator = page.locator(".oracle-status");
    await expect(statusIndicator).toBeVisible();

    // Verify the status text shows "Free shared AI"
    const statusText = statusIndicator.locator(".status-text");
    await expect(statusText).toContainText("Free shared AI");
  });

  test("should display Custom Key status after API key is entered", async ({
    page,
  }) => {
    await page.evaluate(async () => {
      await (window as any).oracle.setKey("test-key-12345");
    });

    const oracleToggle = page.getByTestId("activity-bar-oracle");
    if (await oracleToggle.isVisible()) {
      await oracleToggle.click();
    }

    const statusIndicator = page.locator(".oracle-status");
    await expect(statusIndicator).toBeVisible();

    const statusText = statusIndicator.locator(".status-text");
    await expect(statusText).toContainText("Direct Connection");
    await expect(statusText).toContainText("Custom Key");
  });

  test("should switch modes in real-time when API key is added/removed", async ({
    page,
  }) => {
    const oracleToggle = page.getByTestId("activity-bar-oracle");
    await expect(oracleToggle).toBeVisible();
    await oracleToggle.click();

    const statusIndicator = page.locator(".oracle-status");
    const statusText = statusIndicator.locator(".status-text");
    await expect(statusText).toContainText("Free shared AI");

    await page.evaluate(async () => {
      await (window as any).oracle.setKey("new-test-key");
    });

    await expect(statusText).toContainText("Direct Connection");
    await expect(statusText).toContainText("Custom Key");

    await page.evaluate(async () => {
      await (window as any).oracle.clearKey();
    });

    await expect(statusText).toContainText("Free shared AI");
  });
});
