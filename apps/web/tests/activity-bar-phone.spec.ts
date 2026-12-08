import { test, expect } from "@playwright/test";
import { setupVaultPage } from "./test-helpers";

const SLOTS = [
  "phone-bar-world",
  "phone-bar-prepare",
  "phone-bar-play",
  "activity-bar-utilities",
];

test.describe("Phone activity bar (#5458)", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test.describe("full toolbox", () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() =>
        localStorage.setItem("codex_guided_mode_active", "false"),
      );
      await setupVaultPage(page);
    });

    for (const theme of ["fantasy", "workspace", "scifi"]) {
      test(`four slots of 44px or more fit in ${theme}`, async ({ page }) => {
        await page.evaluate(
          (id) => (window as any).themeStore.setTheme(id),
          theme,
        );
        await page.waitForFunction(
          (id) => (window as any).themeStore.worldThemeId === id,
          theme,
        );
        for (const id of SLOTS) {
          const box = await page.getByTestId(id).boundingBox();
          expect(box!.width).toBeGreaterThanOrEqual(44);
          expect(box!.height).toBeGreaterThanOrEqual(44);
          expect(box!.x + box!.width).toBeLessThanOrEqual(360);
        }
        const overflow = await page
          .getByTestId("phone-activity-bar")
          .evaluate((el) => el.scrollWidth - el.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
        await expect(page.getByTestId("activity-bar")).toBeHidden();
      });
    }

    test("Prepare opens over the view and returns focus", async ({ page }) => {
      const slot = page.getByTestId("phone-bar-prepare");
      await slot.click();
      await expect(page.getByRole("dialog", { name: "Prepare" })).toBeVisible();
      await page.keyboard.press("Escape");

      await expect(page.getByTestId("prepare-hub")).toBeHidden();
      await expect(slot).toBeFocused();
    });

    test("Prepare leads to random tables and marks itself", async ({
      page,
    }) => {
      await page.getByTestId("phone-bar-prepare").click();
      await page.getByTestId("prepare-tables").click();

      await expect(page).toHaveURL(/\/tables$/);
      await expect(page.getByTestId("phone-bar-prepare")).toHaveAttribute(
        "aria-current",
        "true",
      );
    });

    test("the drawer keeps only what has no other home", async ({ page }) => {
      await page.getByRole("button", { name: "Toggle menu" }).click();
      const drawer = page.getByRole("dialog", { name: "Mobile Navigation" });

      await expect(drawer.getByTestId("mobile-menu-front-page")).toBeVisible();
      await expect(drawer.getByTestId("guided-mode-toggle")).toBeVisible();
      await expect(
        drawer.locator('[data-testid="mobile-menu-map"]'),
      ).toHaveCount(0);
    });
  });

  test.describe("Guided Mode", () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() =>
        localStorage.setItem("codex_guided_mode_active", "true"),
      );
      await setupVaultPage(page);
    });

    test("keeps the bar, the switcher and the panels they open", async ({
      page,
    }) => {
      for (const id of SLOTS) {
        await expect(page.getByTestId(id)).toBeVisible();
      }
      await page.getByTestId("world-switcher-explorer").click();
      await expect(page.getByTestId("entity-explorer-panel")).toBeVisible();
      // On a phone the panel covers the screen, so it closes from inside.
      await page.getByRole("button", { name: "Close Explorer" }).click();

      await page.getByTestId("world-switcher-map").click();
      await expect(page).toHaveURL(/\/map$/);
    });
  });
});
