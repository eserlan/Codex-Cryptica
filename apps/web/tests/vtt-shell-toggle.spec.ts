import { expect, test, type Page } from "@playwright/test";
import { setupVaultPage } from "./test-helpers";

const toggle = (page: Page) => page.getByTestId("map-shell-toggle");
const header = (page: Page) => page.getByTestId("header-title");

/** Opens the map with a blank map and the table on. */
async function startSession(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem("codex_mobile_graph_coach_marks_seen", "true"),
  );
  await setupVaultPage(page);
  await page.goto("/map");
  await page.getByRole("button", { name: "Upload World Image" }).click();
  await page.getByRole("button", { name: "Blank Map", exact: true }).click();
  await page.getByRole("button", { name: "Create Blank Map" }).click();
  await expect(page.locator("canvas").first()).toBeVisible();
  await page.evaluate(() => (window as any).mapSession.setVttEnabled(true));
  await expect(page.getByTestId("vtt-sidebar")).toBeVisible();
}

const setSidebars = (page: Page, list: boolean, chat: boolean) =>
  page.evaluate(
    ([list, chat]) => {
      const ui = (window as any).codexUI.layout;
      ui.vttSidebarCollapsed = list;
      ui.vttChatSidebarCollapsed = chat;
    },
    [list, chat],
  );

const SIDEBARS = [
  [true, true],
  [true, false],
  [false, true],
  [false, false],
] as const;

/** The topmost element at the control's centre is the control itself. */
const uncovered = (page: Page) =>
  toggle(page).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(
      document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
    );
  });

/** Reachable controls that the toggle sits on top of. */
const overlapped = (page: Page) =>
  toggle(page).evaluate((own) => {
    const a = own.getBoundingClientRect();
    const meets = (b: DOMRect) =>
      b.width > 0 &&
      a.left < b.right &&
      b.left < a.right &&
      a.top < b.bottom &&
      b.top < a.bottom;
    const reachable = (el: Element) => {
      const r = el.getBoundingClientRect();
      return el.contains(
        document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
      );
    };
    own.style.visibility = "hidden";
    const found = [
      ...document.querySelectorAll<HTMLElement>("button, input, select"),
    ]
      .filter((el) => el !== own && el.checkVisibility())
      .filter((el) => meets(el.getBoundingClientRect()) && reachable(el))
      .map((el) => el.getAttribute("aria-label") ?? el.textContent?.trim());
    own.style.visibility = "";
    return found;
  });

/** Map controls that are cut off by the window or lie over the shell. */
const outOfPlace = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector("main")!.getBoundingClientRect();
    const found: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth)
      found.push("page scrolls sideways");
    for (const selector of [
      '[data-testid="vtt-sidebar"]',
      "#map-controls-bar",
      '[data-testid="map-controls-fab"]',
      '[data-testid="map-shell-toggle"]',
    ]) {
      const el = document.querySelector(selector);
      if (!el?.checkVisibility()) continue;
      const r = el.getBoundingClientRect();
      if (
        r.left < main.left - 1 ||
        r.right > main.right + 1 ||
        r.top < main.top - 1 ||
        r.bottom > main.bottom + 1
      )
        found.push(selector);
    }
    return found;
  });

for (const viewport of [
  { width: 360, height: 740 },
  { width: 768, height: 800 },
  { width: 1440, height: 900 },
]) {
  test.describe(`VTT shell toggle at ${viewport.width}px (#5462)`, () => {
    test.use({ viewport, hasTouch: viewport.width === 360 });

    test("keeps the shell until hidden, and brings it back", async ({
      page,
    }) => {
      // Eight layouts, each left to settle, on a dev server that compiles on
      // first use.
      test.slow();
      await startSession(page);

      await expect(header(page)).toBeVisible();
      for (const hidden of [false, true]) {
        if (hidden) {
          await toggle(page).click();
          await expect(header(page)).toHaveCount(0);
        }
        for (const [list, chat] of SIDEBARS) {
          await setSidebars(page, list, chat);
          const state = `hidden ${hidden}, list ${list}, chat ${chat}`;
          await page.waitForTimeout(400);
          await page.screenshot({
            path: test
              .info()
              .outputPath(`${hidden ? "hidden" : "shown"}-${list}-${chat}.png`),
          });
          await expect(toggle(page), state).toBeInViewport({ ratio: 1 });
          expect(await uncovered(page), state).toBe(true);
          await expect.poll(() => overlapped(page), state).toEqual([]);
          await expect.poll(() => outOfPlace(page), state).toEqual([]);
        }
      }

      await toggle(page).click();
      await expect(header(page)).toBeVisible();
    });

    test("works by keyboard and touch, and forgets on leaving", async ({
      page,
    }) => {
      await startSession(page);

      await toggle(page).focus();
      await page.keyboard.press("Enter");
      await expect(header(page)).toHaveCount(0);
      await expect(toggle(page)).toBeFocused();
      await page.keyboard.press("Space");
      await expect(header(page)).toBeVisible();
      await expect(toggle(page)).toBeFocused();

      if (viewport.width === 360) {
        await toggle(page).tap();
        await expect(header(page)).toHaveCount(0);
        await toggle(page).tap();
        await expect(header(page)).toBeVisible();
      }

      // Leaving the map with the shell hidden. There is no navigation to use,
      // so follow a link added for the purpose: the app routes it itself.
      await toggle(page).click();
      for (const path of ["/table", "/map"]) {
        await page.evaluate((href) => {
          const link = document.createElement("a");
          link.href = href;
          document.body.append(link);
          link.click();
          link.remove();
        }, path);
        await page.waitForURL((url) => url.pathname === path);
      }
      await expect(header(page)).toBeVisible();
      await expect(toggle(page)).toHaveAccessibleName("Hide interface");

      await toggle(page).click();
      await page.reload();
      // The vault and the saved table take a while to come back.
      await expect(toggle(page)).toHaveAccessibleName("Hide interface", {
        timeout: 20_000,
      });
      await expect(header(page)).toBeVisible();
    });
  });
}
