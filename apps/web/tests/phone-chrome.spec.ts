import { expect, test, type Page } from "@playwright/test";
import { setupVaultPage } from "./test-helpers";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

async function addEntries(page: Page) {
  await page.evaluate(async () => {
    const vault = (window as any).vault;
    for (let i = 0; i < 40; i++) {
      await vault.createEntity("note", `Entry ${String(i).padStart(2, "0")}`, {
        content: "A line of text.\n\n".repeat(60),
      });
    }
  });
  // New vaults offer a theme once they have entries.
  await page.getByRole("button", { name: "Later" }).click();
}

async function scrollBy(page: Page, y: number) {
  await page.mouse.move(195, 500);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, y / 6);
    await page.waitForTimeout(30);
  }
  await page.waitForTimeout(500);
}

test("the top bars fold away while the phone table scrolls", async ({
  page,
}) => {
  await setupVaultPage(page);
  await addEntries(page);
  await page.getByTestId("world-switcher-table").click();
  await expect(page.getByText("Entry 00")).toBeVisible();

  const main = page.locator("main").first();
  const topOf = async () => (await main.boundingBox())!.y;
  const headerHeight = () =>
    page.evaluate(() =>
      document.documentElement.style.getPropertyValue("--header-height"),
    );
  const before = await topOf();
  expect(before).toBeGreaterThan(50);

  await scrollBy(page, 600);
  expect(await topOf()).toBe(0);
  expect(await headerHeight()).toContain("safe-area-inset-top");
  await expect(page.getByTestId("header-create-button")).not.toBeInViewport();
  await expect(page.getByTestId("world-switcher")).not.toBeInViewport();
  await expect(page.getByTestId("phone-activity-bar")).toBeInViewport();

  await scrollBy(page, -120);
  expect(await topOf()).toBe(before);
  expect(await headerHeight()).toMatch(/^\d+(\.\d+)?px$/);
  await expect(page.getByTestId("world-switcher")).toBeInViewport();
});

test("a short list leaves the top bars in place", async ({ page }) => {
  await setupVaultPage(page);
  await page.getByTestId("world-switcher-table").click();
  await scrollBy(page, 600);
  await expect(page.getByTestId("header-create-button")).toBeInViewport();
});

test("an entry's title and tabs fold away, but not while editing", async ({
  page,
}) => {
  await setupVaultPage(page);
  await addEntries(page);
  await page.evaluate(() => {
    const { vault, modalUIStore } = window as any;
    modalUIStore.openZenMode(Object.keys(vault.entities)[0]);
  });
  const entry = page.getByTestId("zen-mode-modal");
  const tabs = entry.getByRole("tablist");
  await expect(tabs).toBeInViewport();
  await page.waitForTimeout(700);

  await scrollBy(page, 600);
  await expect(tabs).not.toBeInViewport();
  await scrollBy(page, -120);
  await expect(tabs).toBeInViewport();

  await entry
    .getByRole("button", { name: /^Edit(?! image)/ })
    .first()
    .click();
  await expect(entry.getByRole("button", { name: "Save" })).toBeInViewport();
  await scrollBy(page, 600);
  await expect(entry.getByRole("button", { name: "Save" })).toBeInViewport();
});

test("the entity explorer's title, tabs and search fold away", async ({
  page,
}) => {
  await setupVaultPage(page);
  await addEntries(page);
  await page.getByTestId("world-switcher-explorer").click();
  const panel = page.getByTestId("entity-explorer-panel");
  const close = panel.getByRole("button", { name: "Close Explorer" });
  const sort = panel.getByLabel("Sort", { exact: true });
  await expect(panel.getByText("Entry 00")).toBeVisible();

  await scrollBy(page, 600);
  await expect(close).not.toBeInViewport();
  await expect(sort).not.toBeInViewport();

  await scrollBy(page, -120);
  await expect(close).toBeInViewport();
  await expect(sort).toBeInViewport();
  await close.click();
  await expect(page.getByTestId("header-create-button")).toBeInViewport();
});

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`the bars slide with motion set to ${reducedMotion}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await setupVaultPage(page);
    await addEntries(page);
    await page.getByTestId("world-switcher-table").click();
    await expect(page.getByText("Entry 00")).toBeVisible();

    // How much of the header shows, frame by frame, from the next change on.
    const record = () =>
      page.evaluate(() => {
        const bar = document.querySelector<HTMLElement>(
          '[data-testid="phone-top-bar"]',
        )!;
        const frames: { height: number; gap: number }[] = [];
        (window as any).frames = frames;
        new MutationObserver((_, observer) => {
          observer.disconnect();
          const start = performance.now();
          const sample = () => {
            const box = bar.getBoundingClientRect();
            const header = bar.querySelector("header")!.getBoundingClientRect();
            frames.push({
              height: box.height,
              gap: Math.abs(box.bottom - header.bottom),
            });
            if (performance.now() - start < 400) requestAnimationFrame(sample);
          };
          sample();
        }).observe(bar, { attributeFilter: ["data-folded"] });
      });

    for (const distance of [600, -120]) {
      await record();
      await scrollBy(page, distance);
      const frames: { height: number; gap: number }[] = await page.evaluate(
        () => (window as any).frames,
      );
      const open = Math.max(...frames.map((frame) => frame.height));
      const between = frames.filter(
        ({ height }) => height > 1 && height < open - 1,
      );
      if (reducedMotion === "reduce") {
        expect(between).toHaveLength(0);
      } else {
        expect(between.length).toBeGreaterThan(2);
        // The bar hangs from the edge that moves, both ways.
        for (const { gap } of between) expect(gap).toBeLessThan(1);
      }
    }
  });
}
