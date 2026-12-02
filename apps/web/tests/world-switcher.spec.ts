import { test, expect } from "@playwright/test";
import { setupVaultPage } from "./test-helpers";

const VIEWS = [
  { id: "graph", path: /\/$/ },
  { id: "map", path: /\/map$/ },
  { id: "canvas", path: /\/canvas(\/.*)?$/ },
  { id: "timeline", path: /\/timeline$/ },
  { id: "table", path: /\/table$/ },
];
const SEGMENTS = [...VIEWS.map((v) => v.id), "explorer", "oracle"];

test.describe("World view switcher (#5457)", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test.beforeEach(async ({ page }) => {
    await setupVaultPage(page);
  });

  test("every World view is one tap from every other", async ({ page }) => {
    test.slow();
    for (const from of VIEWS) {
      for (const to of VIEWS.filter((v) => v.id !== from.id)) {
        await page.getByTestId(`world-switcher-${from.id}`).click();
        await expect(page).toHaveURL(from.path);
        await page.getByTestId(`world-switcher-${to.id}`).click();
        await expect(page).toHaveURL(to.path);
        await expect(
          page.getByTestId(`world-switcher-${to.id}`),
        ).toHaveAttribute("aria-current", "page");
      }
    }
  });

  for (const theme of ["fantasy", "workspace", "scifi"]) {
    test(`nothing is clipped at 360px in ${theme}`, async ({ page }) => {
      await page.getByTestId("world-switcher-table").click();
      await expect(page.getByTestId("world-switcher")).toBeVisible();
      // Through the store, as Settings does: a `?theme=` parameter is replaced
      // by the vault's own theme once it loads.
      await page.evaluate(
        (id) => (window as any).themeStore.setTheme(id),
        theme,
      );
      await page.waitForFunction(
        (id) => (window as any).themeStore.worldThemeId === id,
        theme,
      );

      // A fixed row: nothing waits off screen behind a sideways swipe.
      const overflow = await page
        .getByTestId("world-switcher")
        .evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);

      for (const id of SEGMENTS) {
        const box = await page
          .getByTestId(`world-switcher-${id}`)
          .boundingBox();
        expect(box, id).not.toBeNull();
        expect(box!.width, id).toBeGreaterThanOrEqual(44);
        expect(box!.x, id).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width, id).toBeLessThanOrEqual(360);
      }
    });
  }
});
