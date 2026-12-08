import { test, expect, type Page } from "@playwright/test";
import { setupVaultPage } from "./test-helpers";

const rail = (page: Page) => page.getByTestId("activity-bar");

/** Buttons that end below the rail, and so cannot be seen without scrolling. */
const clipped = (page: Page) =>
  rail(page).evaluate((nav) => {
    const limit = Math.min(nav.getBoundingClientRect().bottom, innerHeight);
    return [...nav.querySelectorAll("a, button")]
      .filter((el) => el.getBoundingClientRect().bottom > limit + 0.5)
      .map((el) => el.getAttribute("data-testid"));
  });

test.describe("Desktop rail (#5460)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem("codex_help_assistant", "true"),
    );
    await setupVaultPage(page);
  });

  for (const theme of ["fantasy", "workspace", "scifi"]) {
    test(`every button fits common window heights in ${theme}`, async ({
      page,
    }) => {
      await page.evaluate(
        (id) => (window as any).themeStore.setTheme(id),
        theme,
      );
      await page.waitForFunction(
        (id) => (window as any).themeStore.worldThemeId === id,
        theme,
      );
      await expect(rail(page).locator("a, button")).toHaveCount(15);

      for (const height of [720, 768, 800, 900, 1080]) {
        await page.setViewportSize({ width: 1440, height });
        // Buttons ease into their new size after a resize.
        await expect
          .poll(() => clipped(page), { message: `height ${height}` })
          .toEqual([]);
        const sideways = await rail(page).evaluate(
          (nav) => nav.scrollWidth - nav.clientWidth,
        );
        expect(sideways).toBeLessThanOrEqual(0);
      }
    });
  }

  test("a very short window scrolls, so Cif can still be reached", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 560 });
    const cif = page.getByTestId("help-assistant-button");

    await cif.scrollIntoViewIfNeeded();
    await cif.click();

    await expect(page.getByTestId("help-assistant-panel")).toBeVisible();
  });

  test("Tab follows the visual order across groups", async ({ page }) => {
    await page.getByTestId("activity-bar-oracle").focus();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("activity-bar-random")).toBeFocused();
  });

  test("with AI off, the Cif slot says why and takes focus back", async ({
    page,
  }) => {
    await page.evaluate(() =>
      localStorage.setItem("codex_ai_disabled", "true"),
    );
    await page.reload();
    await setupVaultPage(page);
    const cif = page.getByRole("button", {
      name: "Cif (off because AI is disabled)",
    });

    await cif.click();
    await expect(page.getByTestId("utility-cif")).toContainText(
      "Off because AI is disabled. Help still works.",
    );
    await page.keyboard.press("Escape");

    await expect(page.getByTestId("utilities-list")).toBeHidden();
    await expect(cif).toBeFocused();
  });
});
