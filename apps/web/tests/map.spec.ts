import { test, expect, type Page } from "@playwright/test";
import path from "path";

test.describe("Map Mode", () => {
  test.beforeEach(async ({ page }) => {
    // Demo initialization + /map route compilation can exceed 30s on a cold dev server.
    test.slow();

    page.on("console", (msg) => {
      console.log(`BROWSER [${msg.type()}]: ${msg.text()}`);
    });

    await page.addInitScript(() => {
      localStorage.setItem("codex_skip_landing", "true");
      localStorage.setItem(
        "codex-cryptica-help-state",
        JSON.stringify({ completedTours: ["initial-onboarding"] }),
      );
    });

    // Start with a clean demo
    await page.goto("/?demo=fantasy");

    // Wait for both vault initialization and asynchronous demo loading.
    await page.waitForFunction(
      () => {
        const vault = (window as any).vault;
        return (
          vault?.isInitialized === true &&
          (vault.demoVaultName === "Fantasy Demo" ||
            (vault.allEntities?.length ?? 0) > 0)
        );
      },
      { timeout: 60000 },
    );

    // Enter Map Mode directly after the demo has populated the local vault.
    // This avoids depending on the front-page overlay's activity-bar state.
    await page.goto("/map");
    await expect(page).toHaveURL(/\/map$/);
  });

  test("should allow uploading a map image and rendering it", async ({
    page,
  }) => {
    // 1. Initial state check
    await expect(page.getByText("No active map")).toBeVisible({
      timeout: 15000,
    });

    // 2. Upload a test image
    const testImagePath = path.join(process.cwd(), "static/favicon.png");

    await page.click('button:has-text("Upload World Image")');
    // Use more specific selectors for the modal
    await page.fill('input[id="map-name"]', "E2E Test Map");

    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.locator('input[type="file"]').click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles(testImagePath);

    // Specifically target the Upload button in the modal
    await page.getByRole("button", { name: "Upload", exact: true }).click();

    // 3. Verify rendering
    // We wait for the "No active map" to disappear first
    await expect(page.getByText("No active map")).not.toBeVisible({
      timeout: 15000,
    });
    // Then check for the canvas
    await expect(page.locator("canvas")).toBeVisible({ timeout: 15000 });
    await expect(page.locator("select")).toContainText("E2E Test Map");
  });

  test("should allow adding and then deleting a pin", async ({ page }) => {
    await ensureTestMap(page);

    // 1. Add a pin via double click
    const canvas = page.locator("canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Canvas box not found");

    // Double click in the center
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);

    // 2. Link it (Skip linking for now to keep it simple)
    await page.getByRole("button", { name: "Skip Linking" }).click();

    // 3. Select the pin (it should be selected automatically or clickable)
    // Pins are rendered on canvas, so we click the same spot to select it
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

    // 4. Verify popover and delete button
    const deleteButton = page.getByRole("button", { name: "Delete pin" });
    await expect(deleteButton).toBeVisible();

    // 5. Click delete
    await deleteButton.click();

    // 6. Verify popover is gone
    await expect(deleteButton).not.toBeVisible();

    // 7. Verify pin count in store (via evaluate)
    const pinCount = await page.evaluate(() => {
      return (window as any).__mapStore.pins.length;
    });
    expect(pinCount).toBe(0);
  });

  test("should allow tagging a map as 'World Map' and auto-loading it", async ({
    page,
  }) => {
    await ensureTestMap(page);

    // 1. Initially, it shouldn't be marked as world map
    await expect(page.getByText("SET WORLD")).toBeVisible();

    // 2. Mark as world map
    await page.click('button:has-text("SET WORLD")');

    // 3. Verify UI change and wait for queued OPFS metadata writes to flush
    await expect(page.getByText("WORLD MAP")).toBeVisible();
    await expect(page.locator("select")).toContainText("★ Fallback Map");
    await page.waitForFunction(
      () => (window as any).vault?.saveQueue?.totalPendingCount === 0,
      undefined,
      { timeout: 10000 },
    );

    // 4. Reload the map route directly; the front-page overlay does not
    // render the activity bar while the demo is booting.
    await page.goto("/map");
    await expect(page).toHaveURL(/\/map$/);

    // 5. Verify it auto-loaded the tagged map
    await expect(page.locator("canvas")).toBeVisible({ timeout: 15000 });
    await expect(page.getByText("WORLD MAP")).toBeVisible();
    await expect(page.locator("select")).toContainText("★ Fallback Map");
  });

  test("should toggle Fog of War and GM Mode when a map is active", async ({
    page,
  }) => {
    await ensureTestMap(page);

    const sharedModeToggle = page.getByTestId("shared-mode-toggle");
    const startedInSharedMode = await page.evaluate(
      () => (window as any).uiStore.sharedMode,
    );

    // 1. Normalize to GM mode and verify the GM controls appear.
    await expect(sharedModeToggle).toHaveText(
      startedInSharedMode ? "EXIT PLAYER VIEW" : "PLAYER VIEW",
    );
    if (startedInSharedMode) {
      await sharedModeToggle.click();
    }
    await expect(sharedModeToggle).toHaveText("PLAYER VIEW");
    const fogOffButton = page.getByRole("button", { name: "FOG: OFF" });
    if (await fogOffButton.isVisible()) {
      await fogOffButton.click();
    }
    await expect(page.getByText("Brush Size")).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByText("FOG: ON")).toBeVisible();

    // 3. Toggle Fog (GM Tool)
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("FOG: ON"),
      );
      if (btn) btn.click();
    });
    await expect(page.getByText("FOG: OFF")).toBeVisible();

    // 4. Return to shared/player view and ensure GM controls hide again.
    await sharedModeToggle.click();
    await expect(sharedModeToggle).toHaveText("EXIT PLAYER VIEW");
    await expect(page.getByText("Brush Size")).not.toBeVisible();
  });

  test("should allow deleting a map via Zen Mode", async ({ page }) => {
    // Use a real (non-demo) vault: map deletion is intentionally disabled in
    // Demo Mode (mapRegistry.deleteMap early-returns), so seed a real entity.
    await page.goto("/");
    await page.waitForFunction(
      () =>
        (window as any).vault?.status === "idle" &&
        !!(window as any).vault?.activeVaultId &&
        typeof (window as any).uiStore?.openZenMode === "function",
      { timeout: 20000 },
    );
    // Let the initial vault/index reconciliation settle before mutating the
    // freshly loaded default vault; otherwise the late load can overwrite the
    // just-created entity.
    await page.waitForTimeout(1000);

    // Create an entity and open Zen Mode directly on its map tab
    const entityId = await page.evaluate(
      async () =>
        await (window as any).vault.createEntity("character", "Map Hero", {}),
    );
    await expect
      .poll(
        () =>
          page.evaluate(
            (id) => !!(window as any).vault.entities?.[id],
            entityId,
          ),
        { timeout: 15000 },
      )
      .toBe(true);
    await page.evaluate(
      (id) => (window as any).uiStore.openZenMode(id, "map"),
      entityId,
    );

    // 1. Confirm that the map is empty initially for this character
    // Check if the modal itself is even there
    await expect(page.getByTestId("zen-mode-modal")).toBeVisible({
      timeout: 15000,
    });

    // Opening Zen Mode can initially render its default tab while the
    // requested tab state propagates through the modal store.
    await expect(
      page.getByRole("tablist", { name: "Entity Sections" }),
    ).toBeVisible({
      timeout: 15000,
    });
    const mapTab = page.getByRole("tab", { name: /^MAP$/i });
    await expect(mapTab).toBeVisible({ timeout: 10000 });
    await mapTab.click();

    const uploadLabel = page.getByText("No map attached");
    await expect(uploadLabel).toBeVisible({ timeout: 15000 });

    // 3. Upload a test image as a sub-map
    const testImagePath = path.join(process.cwd(), "static/favicon.png");
    const fileChooserPromise = page.waitForEvent("filechooser");
    // Click the label that wraps the hidden input
    await page.locator('label:has-text("Upload Map")').click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles(testImagePath);

    // 4. Verify the map was uploaded and the delete button is visible
    const deleteBtn = page.getByRole("button", { name: "Delete map" });
    await expect(deleteBtn).toBeVisible({ timeout: 20000 });

    // 5. Click delete and confirm via the custom confirmation modal
    await deleteBtn.click();
    await page.getByRole("button", { name: "Confirm", exact: true }).click();

    // 6. Verify the map was deleted and the upload button is back
    const uploadLabelFinal = page.locator('label:has-text("Upload Map")');
    await expect(uploadLabelFinal).toBeVisible({ timeout: 20000 });
  });

  test("should list draggable VTT entities and create multiple tokens from drag and drop", async ({
    page,
  }) => {
    await ensureTestMap(page);

    await page.evaluate(async () => {
      const vault = (window as any).vault;
      await vault.createEntity("character", "VTT Hero", {
        id: "vtt-hero",
        content: "Ready for battle",
      });
      await vault.createEntity("item", "VTT Relic", {
        id: "vtt-relic",
        content: "A useful object",
      });
      await vault.createEntity("location", "Hidden Valley", {
        id: "vtt-location",
        content: "Should not be draggable in VTT",
      });

      (window as any).mapSession.vttEnabled = true;
      (window as any).uiStore.vttSidebarCollapsed = false;
      (window as any).uiStore.vttEntityListCollapsed = false;
    });

    const entitySection = page.getByTestId("vtt-entity-list-section");
    await expect(entitySection).toBeVisible();
    await expect(page.locator('[data-entity-id="vtt-hero"]')).toBeVisible();
    await expect(page.locator('[data-entity-id="vtt-relic"]')).toBeVisible();
    await expect(page.locator('[data-entity-id="vtt-location"]')).toHaveCount(
      0,
    );

    const mapSurface = page.locator(
      'div[role="application"][aria-roledescription="map"]',
    );

    await page.evaluate(() => {
      const item = document.querySelector(
        '[data-entity-id="vtt-hero"]',
      ) as HTMLElement | null;
      const mapSurface = document.querySelector(
        'div[role="application"][aria-roledescription="map"]',
      ) as HTMLElement | null;
      if (!item || !mapSurface) {
        throw new Error("Missing drag source or drop target");
      }

      const rect = mapSurface.getBoundingClientRect();
      const dataTransfer = new DataTransfer();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;

      item.dispatchEvent(
        new DragEvent("dragstart", {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      );
      mapSurface.dispatchEvent(
        new DragEvent("dragover", {
          bubbles: true,
          cancelable: true,
          dataTransfer,
          clientX: centerX,
          clientY: centerY,
        }),
      );
      mapSurface.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer,
          clientX: centerX,
          clientY: centerY,
        }),
      );
      item.dispatchEvent(
        new DragEvent("dragend", {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      );
    });

    await expect
      .poll(async () =>
        page.evaluate(
          () => Object.keys((window as any).mapSession.tokens).length,
        ),
      )
      .toBe(1);

    const previewCleared = await page.evaluate(
      () => (window as any).mapSession.dragPreview,
    );
    expect(previewCleared).toBeNull();

    await page.evaluate(() => {
      const item = document.querySelector(
        '[data-entity-id="vtt-hero"]',
      ) as HTMLElement | null;
      const mapSurface = document.querySelector(
        'div[role="application"][aria-roledescription="map"]',
      ) as HTMLElement | null;
      if (!item || !mapSurface) {
        throw new Error("Missing drag source or drop target");
      }

      const rect = mapSurface.getBoundingClientRect();
      const dataTransfer = new DataTransfer();
      const dropX = rect.left + rect.width * 0.6;
      const dropY = rect.top + rect.height * 0.6;

      item.dispatchEvent(
        new DragEvent("dragstart", {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      );
      mapSurface.dispatchEvent(
        new DragEvent("dragover", {
          bubbles: true,
          cancelable: true,
          dataTransfer,
          clientX: dropX,
          clientY: dropY,
        }),
      );
      mapSurface.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer,
          clientX: dropX,
          clientY: dropY,
        }),
      );
      item.dispatchEvent(
        new DragEvent("dragend", {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      );
    });

    await expect
      .poll(async () =>
        page.evaluate(() => {
          const tokens = Object.values((window as any).mapSession.tokens);
          return tokens.filter((token: any) => token.entityId === "vtt-hero")
            .length;
        }),
      )
      .toBe(2);

    await expect(mapSurface.locator("canvas")).toBeVisible();
  });
});

async function ensureTestMap(page: Page) {
  const noMapText = page.getByText("No active map");
  const canvas = page.locator("canvas");

  // The map route renders asynchronously after the fresh navigation. Wait
  // until either its empty state or an existing map surface is available
  // before deciding whether setup needs to upload a fallback map.
  await expect(canvas.or(noMapText)).toBeVisible({ timeout: 20000 });

  if (await noMapText.isVisible()) {
    const testImagePath = path.join(process.cwd(), "static/favicon.png");
    await page.click('button:has-text("Upload World Image")');
    await page.fill('input[id="map-name"]', "Fallback Map");
    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.locator('input[type="file"]').click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles(testImagePath);
    await page.getByRole("button", { name: "Upload", exact: true }).click();
    await expect(noMapText).not.toBeVisible({ timeout: 20000 });
  }
  await expect(canvas).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId("shared-mode-toggle")).toBeVisible({
    timeout: 10000,
  });
}
