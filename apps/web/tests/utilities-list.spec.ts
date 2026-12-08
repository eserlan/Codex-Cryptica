import { test, expect, type Page } from "@playwright/test";
import { setupVaultPage } from "./test-helpers";

const openUtilities = async (page: Page) => {
  await page.getByTestId("activity-bar-utilities").click();
  await expect(page.getByRole("dialog", { name: "Utilities" })).toBeVisible();
};

test.describe("Utilities list (#5459)", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem("codex_help_assistant", "true"),
    );
    await setupVaultPage(page);
  });

  test("Cif is two taps, and closing it returns focus", async ({ page }) => {
    await expect(page.getByTestId("help-assistant-button")).toBeHidden();
    await openUtilities(page);
    await page.getByTestId("utility-cif").click();

    const panel = page.getByTestId("help-assistant-panel");
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("utilities-list")).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(page.getByTestId("activity-bar-utilities")).toBeFocused();
  });

  test("Settings is two taps", async ({ page }) => {
    await openUtilities(page);
    await page.getByTestId("utility-settings").click();

    await expect(page.getByTestId("settings-modal")).toBeVisible();
    await expect(page.getByTestId("utilities-list")).toBeHidden();
  });

  test("Escape closes the list and returns focus", async ({ page }) => {
    await openUtilities(page);
    await page.keyboard.press("Escape");

    await expect(page.getByTestId("utilities-list")).toBeHidden();
    await expect(page.getByTestId("activity-bar-utilities")).toBeFocused();
  });

  test("with AI off, Cif says why and Help is beside it", async ({ page }) => {
    await page.evaluate(() =>
      localStorage.setItem("codex_ai_disabled", "true"),
    );
    await page.reload();
    await setupVaultPage(page);
    await openUtilities(page);

    await expect(page.getByTestId("utility-cif")).toContainText(
      "Off because AI is disabled. Help still works.",
    );
    await expect(page.getByTestId("utility-help")).toBeVisible();
  });

  for (const theme of ["fantasy", "workspace", "scifi"]) {
    test(`the bar and list fit 360px in ${theme}`, async ({ page }) => {
      await page.evaluate(
        (id) => (window as any).themeStore.setTheme(id),
        theme,
      );
      await page.waitForFunction(
        (id) => (window as any).themeStore.worldThemeId === id,
        theme,
      );

      const overflow = await page
        .getByTestId("phone-activity-bar")
        .evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      const button = await page
        .getByTestId("activity-bar-utilities")
        .boundingBox();
      expect(button!.width).toBeGreaterThanOrEqual(44);
      expect(button!.x + button!.width).toBeLessThanOrEqual(360);

      await openUtilities(page);
      const rows = page.locator('[data-testid^="utility-"]');
      for (const row of await rows.all()) {
        const box = await row.boundingBox();
        expect(box!.height).toBeGreaterThanOrEqual(44);
        expect(box!.x + box!.width).toBeLessThanOrEqual(360);
      }
      await page.getByTestId("utility-terms").scrollIntoViewIfNeeded();
      await expect(page.getByTestId("utility-terms")).toBeInViewport();
    });
  }
});
