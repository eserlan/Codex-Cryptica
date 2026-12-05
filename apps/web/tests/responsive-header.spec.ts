import { test, expect } from "@playwright/test";
import { setupVaultPage } from "./test-helpers";

test.describe("Mobile Header Responsiveness", () => {
  test("should show mobile logo and optimize header on small screens", async ({
    page,
  }) => {
    // Set viewport to a typical mobile width
    await page.setViewportSize({ width: 375, height: 667 });
    await page.addInitScript(() => {
      localStorage.setItem("codex_skip_landing", "true");
      localStorage.setItem(
        "codex-cryptica-help-state",
        JSON.stringify({ completedTours: ["initial-onboarding"] }),
      );
    });
    await page.goto("/");

    // Verify "CA" logo is visible and "Codex Cryptica" is hidden
    const mobileLogo = page.locator("span.sm\\:hidden");
    const desktopLogo = page.locator("span.hidden.sm\\:inline");

    await expect(mobileLogo).toBeVisible();
    await expect(mobileLogo).toHaveText("CC");
    await expect(desktopLogo).not.toBeVisible();

    // Verify search button is visible (input is hidden)
    const searchButton = page.getByRole("button", { name: "Search" });
    await expect(searchButton).toBeVisible();
    await expect(page.getByPlaceholder(/Search/)).not.toBeVisible();

    // Verify desktop vault controls are hidden
    const desktopControls = page.locator("header .hidden.md\\:flex");
    for (const control of await desktopControls.all()) {
      await expect(control).not.toBeVisible();
    }

    // Verify hamburger menu is visible
    await expect(page.getByLabel("Toggle menu")).toBeVisible();
  });

  test("should hide entity labels on small screens", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.addInitScript(() => {
      localStorage.setItem("codex_skip_landing", "true");
      localStorage.setItem(
        "codex-cryptica-help-state",
        JSON.stringify({ completedTours: ["initial-onboarding"] }),
      );
    });
    await page.goto("/");

    // The "ENTITIES" label should be hidden (hidden sm:block)
    const entityLabel = page.getByTestId("entity-count");
    // Wait for vault to init if needed, but it should be hidden regardless of count if it has the class
    await expect(entityLabel).not.toBeVisible();
  });
});

test.describe("Tablet Header Responsiveness (768px–1023px, #5469)", () => {
  test("no header overflow or clipping at 768px and 1023px across Fantasy, Workspace and Sci-Fi, and Manage vault, Save and Settings are reachable", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await setupVaultPage(page);

    for (const theme of ["fantasy", "workspace", "scifi"] as const) {
      await page.evaluate(async (themeId) => {
        const store = (window as any).themeStore;
        if (store?.setTheme) {
          await store.setTheme(themeId);
        } else {
          document.documentElement.setAttribute("data-theme", themeId);
        }
      }, theme);

      for (const width of [768, 1023]) {
        await page.setViewportSize({ width, height: 900 });

        const metrics = await page.evaluate(() => {
          const header = document.querySelector("header");
          if (!header) return null;
          const headerRect = header.getBoundingClientRect();
          const clipped: string[] = [];
          for (const el of header.querySelectorAll<HTMLElement>(
            "button, a, input",
          )) {
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            if (
              rect.right > headerRect.right + 1 ||
              rect.left < headerRect.left - 1
            ) {
              clipped.push(
                `${el.tagName}:${el.getAttribute("aria-label") || el.textContent?.trim() || ""} (right=${Math.round(rect.right)}, headerRight=${Math.round(headerRect.right)})`,
              );
            }
          }
          return {
            scrollWidth: header.scrollWidth,
            clientWidth: header.clientWidth,
            clipped,
          };
        });

        expect(metrics, `${theme} @ ${width}px`).not.toBeNull();
        expect(
          metrics!.scrollWidth,
          `${theme} @ ${width}px`,
        ).toBeLessThanOrEqual(metrics!.clientWidth + 1);
        expect(metrics!.clipped, `${theme} @ ${width}px`).toEqual([]);
      }
    }

    // At 768px, Settings is directly visible in the header, and Manage vault + Save
    // are reachable through the labelled Toggle menu drawer.
    await page.setViewportSize({ width: 768, height: 900 });

    const settingsButton = page.getByTestId("settings-button");
    await expect(settingsButton).toBeVisible();
    const settingsBox = await settingsButton.boundingBox();
    expect(settingsBox).not.toBeNull();
    expect(settingsBox!.x + settingsBox!.width).toBeLessThanOrEqual(768);

    const menuButton = page.getByRole("button", { name: "Toggle menu" });
    await expect(menuButton).toBeVisible();
    await menuButton.click();

    const drawer = page.getByRole("dialog", { name: "Mobile Navigation" });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByTestId("vault-actions-menu-button")).toBeVisible();
    await expect(
      drawer.getByRole("button", {
        name: /SAVE TO FOLDER|GRANT ACCESS|SAVED/i,
      }),
    ).toBeVisible();
  });
});
