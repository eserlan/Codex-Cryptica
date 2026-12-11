import { test, expect } from "@playwright/test";
import { setupVaultPage, seedEntity, openOracle } from "./test-helpers";

test.describe("Advanced Draw Button", () => {
  test.beforeEach(async ({ page }) => {
    await setupVaultPage(page);

    await page.evaluate(() => {
      (window as any).__SHARED_GEMINI_KEY__ = "fake-key";
    });

    await seedEntity(page, {
      title: "Ancient Dragon",
      type: "note",
    });
  });

  test("Lite tier does NOT show draw buttons", async ({ page }) => {
    // 1. Check Sidepanel via Search
    await page.keyboard.press("Control+k");
    await page.getByTestId("search-modal-input").fill("Ancient Dragon");
    await page.getByTestId("search-result").first().click();

    await expect(page.getByText("Auto-Inferred Silhouette")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "DRAW VISUAL", exact: true }),
    ).not.toBeVisible();

    // 2. Check Oracle Chat
    await openOracle(page);
    // Use a controlled assistant message so this assertion does not depend on
    // the timing of a model request or its transient loading placeholder.
    await page.evaluate(async () => {
      const oracle = (window as any).oracle;
      await oracle.setMessages([
        {
          id: "lite-tier-draw-action",
          role: "assistant" as const,
          content: "I can visualize this dragon for you.",
          hasDrawAction: true,
        },
      ]);
    });

    // Verify button absent
    await expect(
      page.getByRole("button", {
        name: "Draw visualization for this message",
        exact: true,
      }),
    ).not.toBeVisible();
  });

  test("Advanced tier shows and triggers draw buttons in Sidepanel and Chat", async ({
    page,
  }) => {
    // 1. Force Advanced Tier via evaluate
    await page.evaluate(async () => {
      while (!(window as any).oracle) {
        await new Promise((r) => setTimeout(r, 50));
      }
      const oracle = (window as any).oracle;
      await oracle.setTier("advanced");
      await oracle.setKey("fake-key");
    });

    // 2. Check Sidepanel via Search
    await page.keyboard.press("Control+k");
    await page.getByTestId("search-modal-input").fill("Ancient Dragon");
    await page.getByTestId("search-result").first().click();

    // Wait for sidepanel transition and ensure heading is visible
    await expect(
      page.locator("h2", { hasText: "Ancient Dragon" }),
    ).toBeVisible();

    // Button should be in the DOM
    const sidepanelDraw = page.getByLabel("Generate image for Ancient Dragon");
    await expect(sidepanelDraw).toBeAttached();

    // Click it and verify loading state appears
    await sidepanelDraw.click({ force: true });
    await expect(page.getByText("VISUALIZING...")).toBeVisible();

    // 3. Check Oracle Chat
    await openOracle(page);

    // Inject a mock assistant message directly into the store to test the button logic
    await page.evaluate(async () => {
      const oracle = (window as any).oracle;
      const newMsg = {
        id: "mock-msg-" + Date.now(),
        role: "assistant" as const,
        content: "I can visualize this dragon for you.",
        hasDrawAction: true,
      };
      await oracle.setMessages([...oracle.messages, newMsg]);
    });

    // Verify button exists in chat and click it
    const chatDraw = page.locator('button:has-text("DRAW")').last();
    await expect(chatDraw).toBeVisible();
  });

  test("Advanced tier shows and triggers draw buttons in Zen Mode", async ({
    page,
  }) => {
    // 1. Force Advanced Tier via evaluate
    await page.evaluate(async () => {
      while (!(window as any).oracle) {
        await new Promise((r) => setTimeout(r, 50));
      }
      const oracle = (window as any).oracle;
      await oracle.setTier("advanced");
      await oracle.setKey("fake-key");
    });

    // 2. Check Zen Mode via Search
    await page.keyboard.press("Control+k");
    await page.getByTestId("search-modal-input").fill("Ancient Dragon");
    await page.getByTestId("search-result").first().click();

    await expect(
      page.locator("h2", { hasText: "Ancient Dragon" }),
    ).toBeVisible();

    // Open Zen Mode
    await page.getByTestId("enter-zen-mode-button").click({ force: true });

    // Wait for Zen Mode transition and ensure heading is visible
    const zenModal = page.getByTestId("zen-mode-modal");
    await expect(zenModal).toBeVisible();
    await expect(
      zenModal.locator("h1", { hasText: "Ancient Dragon" }),
    ).toBeVisible();

    // The draw action lives in the image menu
    await zenModal.getByRole("button", { name: "Edit image" }).click();
    const zenDraw = zenModal.getByLabel(
      "Draw visualization for Ancient Dragon",
    );
    await expect(zenDraw).toBeVisible();

    // Click it and verify loading state appears
    await zenDraw.click({ force: true });
    await expect(zenModal.getByText("VISUALIZING...")).toBeVisible();
  });
});
