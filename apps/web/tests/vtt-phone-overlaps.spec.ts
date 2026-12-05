import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  coveredPoints,
  setSidebars,
  SIDEBARS,
  startSession,
} from "./vtt-helpers";

const fab = (page: Page) => page.getByTestId("map-controls-fab");
const shellToggle = (page: Page) => page.getByTestId("map-shell-toggle");
const share = (page: Page) =>
  page.getByRole("button", { name: "Share Campaign" });
const selectMap = (page: Page) =>
  page.getByRole("combobox", { name: "Select Map" });
const ruler = (page: Page) =>
  page.getByRole("button", { name: "Toggle measurement tool" });

/** A name long enough to push the selector to its widest. */
const renameMap = (page: Page) =>
  page.evaluate(() => {
    const maps = Object.values((window as any).vault.maps) as any[];
    maps[0].name = "The Sunken Cathedral of the Drowned King, Lower Crypts";
  });

/** Every control is wholly on screen with nothing over it. */
async function expectTappable(
  controls: Record<string, Locator>,
  state: string,
) {
  for (const [name, control] of Object.entries(controls)) {
    await expect(control, `${name}: ${state}`).toBeInViewport({ ratio: 1 });
    expect.soft(await coveredPoints(control), `${name}: ${state}`).toBe(0);
  }
}

async function checkSidebarStates(page: Page, shell: string) {
  for (const [list, chat] of SIDEBARS) {
    await setSidebars(page, list, chat);
    await page.screenshot({
      path: test.info().outputPath(`${shell}-${list}-${chat}.png`),
    });
    await expectTappable(
      {
        fab: fab(page),
        ...(!list && { share: share(page) }),
        // An open panel may cover the controls at the top left.
        ...(list &&
          chat && {
            select: selectMap(page),
            ruler: ruler(page),
            "shell toggle": shellToggle(page),
          }),
      },
      `${shell}, list collapsed ${list}, chat collapsed ${chat}`,
    );
  }
}

/** With the map controls open, the corner and every bar control stay clear. */
async function checkControlsOpen(page: Page) {
  await setSidebars(page, true, true);
  await fab(page).tap();
  const bar = page.locator("#map-controls-bar");
  await expect(bar).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("controls-open.png") });
  await expectTappable(
    {
      fab: fab(page),
      select: selectMap(page),
      ruler: ruler(page),
      "shell toggle": shellToggle(page),
      "set world": page.getByTitle("Set as World Map"),
      delete: page.getByTitle("Delete Map"),
      "add map": page.getByRole("button", { name: "Add Map" }),
    },
    "map controls open",
  );

  // Every control in the open bar stays clear of the collapsed side strips (#5520).
  const debugLog = page.getByRole("button", { name: /^Debug Log/ });
  if (await debugLog.isVisible()) {
    await debugLog.evaluate((el) => {
      (el as HTMLElement).style.display = "none";
    });
  }
  const barButtons = bar.locator("button:visible");
  const count = await barButtons.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const button = barButtons.nth(i);
    const label =
      (await button.getAttribute("aria-label")) ||
      (await button.textContent())?.trim() ||
      `bar button ${i}`;
    await expectTappable({ [label]: button }, "map controls bar");
  }

  await fab(page).tap();
}

/** The back button shares the top row, so the selector gives up the room. */
async function checkWithBackButton(page: Page) {
  await setSidebars(page, true, true);
  await page.evaluate(async () => {
    const path = "/src/lib/stores/map.svelte.ts";
    const { mapStore } = await import(/* @vite-ignore */ path);
    mapStore.navigationStack = [mapStore.activeMapId];
  });
  await page.screenshot({ path: test.info().outputPath("with-back.png") });
  await expectTappable(
    {
      back: page.getByTestId("map-back-button"),
      select: selectMap(page),
      ruler: ruler(page),
      "shell toggle": shellToggle(page),
    },
    "after following a map link",
  );
}

// 768px is the widest layout that still has the Map Controls button.
for (const viewport of [
  { width: 360, height: 740 },
  { width: 390, height: 740 },
  { width: 768, height: 800 },
]) {
  test.describe(`VTT controls at ${viewport.width}px (#5514, #5515)`, () => {
    // A covered control fails a tap promptly instead of using up the test.
    test.use({ viewport, hasTouch: true, actionTimeout: 15_000 });

    test("keeps the corner controls tappable", async ({ page }) => {
      // Eight layouts, each left to settle, on a dev server that compiles on
      // first use.
      test.slow();
      await startSession(page);
      await renameMap(page);

      await checkSidebarStates(page, "shell shown");
      await shellToggle(page).tap();
      await checkSidebarStates(page, "shell hidden");

      await setSidebars(page, true, true);
      await ruler(page).tap();
      await expect(ruler(page)).toHaveAttribute("aria-pressed", "true");

      await checkControlsOpen(page);
      if (viewport.width < 640) {
        await checkWithBackButton(page);
      }

      await setSidebars(page, false, true);
      await share(page).tap();
      await expect(
        page.getByRole("dialog", { name: "Share World" }),
      ).toBeVisible();
    });
  });
}
