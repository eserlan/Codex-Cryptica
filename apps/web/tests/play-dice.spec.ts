import { test, expect } from "@playwright/test";
import { setupVaultPage } from "./test-helpers";

test.describe("Dice under Play (#5456)", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem("codex_guided_mode_active", "false"),
    );
  });

  test.describe("desktop", () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test("a World view rolls in two taps, with no header dice button", async ({
      page,
    }) => {
      await setupVaultPage(page);
      await expect(page.getByTestId("dice-roller-button")).toBeHidden();

      await page.getByTestId("activity-bar-adventure").click();
      await page.getByTestId("play-die-20").click();
      await expect(page.getByTestId("play-dice-result")).toHaveText(
        /d20 → \d+/,
      );

      await page.getByTestId("play-draw-decks").click();
      await expect(page.getByTestId("play-tools-tab-decks")).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });

    test("Open VTT goes to Map", async ({ page }) => {
      await setupVaultPage(page);
      await page.getByTestId("activity-bar-adventure").click();
      await page.getByTestId("play-open-vtt").click();
      await expect(page).toHaveURL(/\/map$/);
    });
  });

  test.describe("phone", () => {
    test.use({ viewport: { width: 360, height: 740 } });

    test("Play is in the bar, fits, and rolls in one tap", async ({ page }) => {
      await setupVaultPage(page);
      await expect(page.getByTestId("dice-roller-button")).toBeHidden();

      await page.getByTestId("phone-bar-play").click();
      const die = page.getByTestId("play-die-100");
      await die.click();
      await expect(page.getByTestId("play-dice-result")).toHaveText(
        /d100 → \d+/,
      );
      const box = await die.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.width).toBeGreaterThanOrEqual(44);
      const overflow = await page
        .getByTestId("play-workspace")
        .evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });

    test("with AI off, the AI GM card says why", async ({ page }) => {
      await page.addInitScript(() =>
        localStorage.setItem("codex_ai_disabled", "true"),
      );
      await setupVaultPage(page);
      await page.goto("/play");
      await expect(page.getByTestId("play-adventure-mode")).toContainText(
        "Off because AI is disabled. Solo sessions still work.",
      );
    });
  });

  for (const path of ["/dice", "/dice?tab=decks", "/tables", "/decks"]) {
    test(`deep link ${path} still works`, async ({ page }) => {
      await setupVaultPage(page);
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(path.replace("?", "\\?")));
      await expect(
        page
          .getByTestId(
            path.startsWith("/dice")
              ? "play-tools-vault"
              : path === "/tables"
                ? "new-table"
                : "new-deck",
          )
          .first(),
      ).toBeVisible({ timeout: 30000 });
    });
  }
});
