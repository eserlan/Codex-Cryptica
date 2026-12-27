import { test, expect } from "@playwright/test";
import { setupVaultPage } from "./test-helpers";

test.describe("Zen Mode Label Management", () => {
  test.beforeEach(async ({ page }) => {
    await setupVaultPage(page);
  });

  test("should add and remove labels in Zen Mode", async ({ page }) => {
    // 1. Create a new entity using API
    await page.evaluate(async () => {
      await (window as any).vault.createEntity("note", "Zen Label Test", {
        id: "zen-label-test",
      });
    });

    // 2. Open it in Zen Mode using API
    await page.evaluate(() => {
      (window as any).uiStore.openZenMode("zen-label-test");
    });

    const modal = page.getByTestId("zen-mode-modal");
    await expect(modal).toBeVisible();

    // 3. Add a label
    const labelInput = modal.getByRole("combobox", { name: "Quick add label" });
    await expect(labelInput).toBeVisible();
    await labelInput.fill("e2e-zen-label");
    await labelInput.press("Enter");

    // 4. Verify label is added
    const labelBadge = modal.getByText("e2e-zen-label");
    await expect(labelBadge).toBeVisible();

    // 5. Remove the label
    const removeButton = modal.locator(
      'button[aria-label="Remove label e2e-zen-label"]',
    );
    await removeButton.click();

    // 6. Verify label is removed
    await expect(labelBadge).toBeHidden();
  });
});

test.describe("Zen Mode on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("shows the text first and keeps connections last", async ({ page }) => {
    await setupVaultPage(page);
    await page.evaluate(async () => {
      const vault = (window as any).vault;
      await vault.createEntity("note", "Phone Entry", {
        id: "phone-entry",
        labels: ["start-here"],
        content: "Start here.",
        lore: "Secret.",
      });
      (window as any).uiStore.openZenMode("phone-entry");
    });

    const modal = page.getByTestId("zen-mode-modal");
    const text = modal.getByTestId("entity-main-text");
    await expect(text).toBeInViewport();
    expect((await text.boundingBox())!.y).toBeLessThan(844 / 2);

    const field = modal.getByRole("combobox", { name: "Quick add label" });
    await expect(field).toBeHidden();
    await modal.getByRole("button", { name: "Add label" }).click();
    await expect(field).toBeVisible();

    const top = async (testId: string) =>
      (await modal.getByTestId(testId).boundingBox())!.y;
    const connections = await modal
      .getByTestId("zen-content")
      .getByRole("heading", { name: "Connections" })
      .boundingBox();
    expect(connections!.y).toBeGreaterThan(await top("entity-gm-notes"));
    expect(connections!.y).toBeGreaterThan(await top("entity-overview-tools"));
  });
});
