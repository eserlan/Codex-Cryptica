import { expect, test } from "@playwright/test";
import { setupVaultPage } from "./test-helpers";

const LABELS = Array.from(
  { length: 25 },
  (_, i) => `label-${String(i + 1).padStart(2, "0")}`,
);

async function seedLabels(page: import("@playwright/test").Page) {
  const seededCount = await page.evaluate(async (labels) => {
    const w = window as unknown as {
      vault?: {
        createEntity: (
          type: string,
          title: string,
          data: { id?: string; content?: string; labels?: string[] },
        ) => Promise<unknown>;
        labelIndex: string[];
      };
    };
    if (!w.vault) return -1;
    await w.vault.createEntity("character", "Label Seed", {
      id: "label-seed",
      content: "Seed entity for mobile label filter test",
      labels,
    });
    return w.vault.labelIndex.length;
  }, LABELS);
  expect(
    seededCount,
    "window.vault must index seeded labels",
  ).toBeGreaterThanOrEqual(LABELS.length);
}

test.describe("Mobile Graph Label Filter (#6796)", () => {
  test.use({ hasTouch: true });

  test.beforeEach(async ({ page }) => {
    // Exposes `window.vault` in production preview builds used by CI.
    await page.addInitScript(() => {
      (
        globalThis as { __CODEX_PERFORMANCE_CAPTURE__?: boolean }
      ).__CODEX_PERFORMANCE_CAPTURE__ = true;
    });
  });

  test("stays above PhoneActivityBar, scrolls to last label, and keeps Clear All reachable on portrait phone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await setupVaultPage(page);
    await expect(page.getByTestId("graph-canvas")).toBeVisible({
      timeout: 20000,
    });
    await seedLabels(page);

    // Open mobile Filters drawer, then CategoryFilter and LabelFilter.
    const filtersBtn = page.getByRole("button", { name: /^Filters$/i });
    await filtersBtn.click();

    await page.getByTestId("category-filter-toggle").click();
    const categoryBox = await page.getByTestId("category-filter").boundingBox();
    expect(categoryBox).not.toBeNull();
    expect(categoryBox!.x + categoryBox!.width).toBeLessThanOrEqual(361);

    await page.getByTestId("label-filter-trigger").click();
    const panel = page.getByTestId("label-filter-panel");
    await expect(panel).toBeVisible();

    const panelBox = await panel.boundingBox();
    expect(panelBox).not.toBeNull();

    const activityBar = page.getByTestId("phone-activity-bar");
    if (await activityBar.isVisible().catch(() => false)) {
      const barBox = await activityBar.boundingBox();
      expect(barBox).not.toBeNull();
      expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(barBox!.y + 1);
    } else {
      expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(740);
    }

    // Panel must be painted on top at its center (not occluded by OrbitControls or GraphToolbar).
    const hitInsidePanel = await page.evaluate(() => {
      const el = document.querySelector("[data-testid='label-filter-panel']");
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(
        r.left + r.width / 2,
        r.top + Math.min(20, r.height / 2),
      );
      return !!top && el.contains(top);
    });
    expect(hitInsidePanel).toBe(true);

    // Select first label, scroll to last label, select it, then click Clear All.
    const list = page.getByTestId("label-filter-list");
    await list.getByRole("option", { name: /label-01/i }).click();
    await list.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const lastOption = list.getByRole("option", { name: /label-25/i });
    await expect(lastOption).toBeVisible();
    await lastOption.click();

    const clearBtn = page.getByTestId("label-filter-clear");
    await expect(clearBtn).toBeVisible();
    await clearBtn.click();

    // Outside tap dismisses the dropdown.
    await page.getByTestId("label-filter-backdrop").click({
      position: { x: 340, y: 120 },
    });
    await expect(panel).not.toBeVisible();
  });

  test("clamps panel height on short landscape viewport without clipping Clear All", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 667, height: 375 });
    await setupVaultPage(page);
    await expect(page.getByTestId("graph-canvas")).toBeVisible({
      timeout: 20000,
    });
    await seedLabels(page);

    const filtersBtn = page.getByRole("button", { name: /^Filters$/i });
    await filtersBtn.click();
    await page.getByTestId("label-filter-trigger").click();

    const panel = page.getByTestId("label-filter-panel");
    await expect(panel).toBeVisible();

    const panelBox = await panel.boundingBox();
    expect(panelBox).not.toBeNull();
    expect(panelBox!.y).toBeGreaterThanOrEqual(0);
    expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(375);

    const list = page.getByTestId("label-filter-list");
    await list.getByRole("option", { name: /label-01/i }).click();
    await expect(page.getByTestId("label-filter-clear")).toBeVisible();
  });
});
