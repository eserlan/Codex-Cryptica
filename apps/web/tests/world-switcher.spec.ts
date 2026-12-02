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
const LABELS: Record<string, string> = {
  graph: "Graph",
  map: "Map",
  canvas: "Canvas",
  timeline: "Timeline",
  table: "Table",
  explorer: "Entities",
  oracle: "Oracle",
};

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
    test(`labelled controls scroll into view at 360px in ${theme}`, async ({
      page,
    }) => {
      await page.getByTestId("world-switcher-table").click();
      const row = page.getByTestId("world-switcher");
      await expect(row).toBeVisible();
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

      const overflow = await row.evaluate(
        (el) => el.scrollWidth > el.clientWidth,
      );
      expect(overflow).toBe(true);

      for (const id of SEGMENTS) {
        const control = page.getByTestId(`world-switcher-${id}`);
        await expect(
          control.getByText(LABELS[id], { exact: true }),
        ).toBeVisible();
        await control.scrollIntoViewIfNeeded();
        const box = await control.boundingBox();
        expect(box, id).not.toBeNull();
        expect(box!.width, id).toBeGreaterThanOrEqual(44);
        expect(box!.x, id).toBeGreaterThanOrEqual(-1);
        expect(box!.x + box!.width, id).toBeLessThanOrEqual(361);
      }
    });
  }
});
