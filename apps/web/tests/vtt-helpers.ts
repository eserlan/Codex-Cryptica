import { expect, type Locator, type Page } from "@playwright/test";
import { setupVaultPage } from "./test-helpers";

/** Opens the map with a blank map and the table on. */
export async function startSession(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem("codex_mobile_graph_coach_marks_seen", "true"),
  );
  await setupVaultPage(page);
  // ui-check-ignore: browser tests run against a server at the root
  await page.goto("/map");
  await page.getByRole("button", { name: "Upload World Image" }).click();
  await page.getByRole("button", { name: "Blank Map", exact: true }).click();
  await page.getByRole("button", { name: "Create Blank Map" }).click();
  await expect(page.locator("canvas").first()).toBeVisible();
  await page.evaluate(() => (window as any).mapSession.setVttEnabled(true));
  await expect(page.getByTestId("vtt-sidebar")).toBeVisible();
}

/** Collapses or opens the token list and the chat, and lets the chat slide. */
export async function setSidebars(page: Page, list: boolean, chat: boolean) {
  await page.evaluate(
    ([list, chat]) => {
      const ui = (window as any).codexUI.layout;
      ui.vttSidebarCollapsed = list;
      ui.vttChatSidebarCollapsed = chat;
    },
    [list, chat],
  );
  await page.waitForTimeout(400);
}

/** Every combination of collapsed (`true`) and open: `[token list, chat]`. */
export const SIDEBARS = [
  [true, true],
  [true, false],
  [false, true],
  [false, false],
] as const;

/**
 * How many of nine points across the control belong to something else. Zero
 * means a finger lands on the control wherever it touches.
 */
export const coveredPoints = (control: Locator) =>
  control.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const at = [0.15, 0.5, 0.85];
    return at
      .flatMap((x) =>
        at.map((y) =>
          document.elementFromPoint(r.x + r.width * x, r.y + r.height * y),
        ),
      )
      .filter((hit) => !el.contains(hit)).length;
  });
