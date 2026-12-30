import { test, expect, type Page } from "@playwright/test";
import {
  seedOnboardingComplete,
  waitForVaultReady,
  dismissFrontPage,
} from "./test-helpers";

/**
 * E2E tests for mobile first-time UX (#1291 and sub-issues #1295–#1298).
 *
 * Coverage:
 *  - #1297 Empty-vault "Start your world" card visible; dismissed when vault has entities
 *  - #1297 Cover image editor still accessible via "Change Image" even when vault is empty
 *  - #1298 Sticky "Enter your world" footer dismisses the front-page overlay on mobile
 *  - #1295 Coach marks appear on first mobile graph visit and dismiss persistently
 *  - #1296 Demo graph initial zoom readable on mobile (nodes not tiny dots)
 */

const MOBILE_VIEWPORT = { width: 390, height: 844 };

test.setTimeout(60000);

/** Boot the app, wait for vault idle, then surface the front page for testing. */
async function setupMobileFrontPage(
  page: Parameters<typeof dismissFrontPage>[0],
) {
  await page.goto("/");
  await waitForVaultReady(page, 30000);
  await page.waitForFunction(() => !!(window as any).onboardingStore, {
    timeout: 15000,
  });
  // First dismiss so graph-canvas renders (vault.isInitialized becomes true)
  await dismissFrontPage(page);
  await expect(page.getByTestId("graph-canvas")).toBeVisible({
    timeout: 15000,
  });
  // Now re-surface the front page overlay for testing
  await page.evaluate(() => {
    const ui = (window as any).uiStore;
    if (ui) {
      ui.dismissedWorldPage = false;
      ui.skipWelcomeScreen = true;
    }
    const onboarding = (window as any).onboardingStore;
    if (onboarding) {
      onboarding.dismissedWorldPage = false;
      onboarding.skipWelcomeScreen = true;
    }
  });
}

/** Fill the front page with enough entries to scroll. */
async function seedFrontPageEntities(page: Page) {
  await page.evaluate(async () => {
    const vault = (window as any).vault;
    vault.isInitialized = true;
    vault.rootHandle = {};
    for (const title of ["Ashford", "The Last Grind", "Mira Vale", "Old Mill"])
      await vault.createEntity("location", title, {
        content:
          "A weather-darkened coaching inn near the river bridge, where carters and iron merchants trade news, rumours and the occasional threat.",
        labels: ["business", "publishing"],
      });
  });
  await page.evaluate(async () => {
    const { vault, worldStore } = window as any;
    await worldStore.load(vault.activeVaultId, 6);
  });
}

// ---------------------------------------------------------------------------
// #1297 — Empty vault "Start your world" card
// ---------------------------------------------------------------------------
test.describe("Empty vault start card (#1297)", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.addInitScript(seedOnboardingComplete);
    await setupMobileFrontPage(page);
  });

  test("shows start-your-world card when vault is empty", async ({ page }) => {
    const overlay = page.getByTestId("front-page-overlay");
    await expect(overlay).toBeVisible({ timeout: 10000 });

    const card = page.getByTestId("start-your-world-card");
    await expect(card).toBeVisible({ timeout: 5000 });
    await expect(card.getByText("Start your world")).toBeVisible();
  });

  test("does not show start-your-world card when vault has entities", async ({
    page,
  }) => {
    // Seed one entity so vault is non-empty
    await page.evaluate(async () => {
      const vault = (window as any).vault;
      vault.isInitialized = true;
      vault.rootHandle = {};
      await vault.createEntity("npc", "Existing Entity", {
        content: "Some content",
      });
    });

    const overlay = page.getByTestId("front-page-overlay");
    await expect(overlay).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId("start-your-world-card")).not.toBeVisible();
  });

  test("cover image editor opens from empty vault when cover exists", async ({
    page,
  }) => {
    // Wait for worldStore.metadata to be loaded, then seed a fake cover image path
    await page.waitForFunction(() => !!(window as any).worldStore?.metadata, {
      timeout: 10000,
    });
    await page.evaluate(() => {
      (window as any).worldStore.metadata.coverImage = "test-cover.webp";
    });

    const overlay = page.getByTestId("front-page-overlay");
    await expect(overlay).toBeVisible({ timeout: 10000 });

    // "Change Image" button should be visible
    const changeBtn = page.getByRole("button", { name: "Change Image" });
    await expect(changeBtn).toBeVisible({ timeout: 5000 });
    await changeBtn.click();

    // Cover image panel should open — the isEmpty=true guard must NOT block it
    await expect(page.getByTestId("cover-image-panel")).toBeVisible({
      timeout: 5000,
    });
  });
});

// ---------------------------------------------------------------------------
// #1298 — Sticky "Enter your world" footer dismisses overlay on mobile
// ---------------------------------------------------------------------------
test.describe("Enter your world footer (#1298)", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.addInitScript(seedOnboardingComplete);
    await setupMobileFrontPage(page);
  });

  test("sticky footer is visible on mobile when front page is open", async ({
    page,
  }) => {
    const overlay = page.getByTestId("front-page-overlay");
    await expect(overlay).toBeVisible({ timeout: 10000 });

    const footer = page.getByTestId("enter-world-button");
    await expect(footer).toBeVisible({ timeout: 5000 });
    await expect(footer).toContainText("Enter your world");
  });

  test("tapping Enter your world dismisses the overlay", async ({ page }) => {
    const overlay = page.getByTestId("front-page-overlay");
    await expect(overlay).toBeVisible({ timeout: 10000 });

    await page.getByTestId("enter-world-button").click();

    await expect(overlay).not.toBeVisible({ timeout: 5000 });
  });

  test("the footer stays at the bottom while the page scrolls", async ({
    page,
  }) => {
    await seedFrontPageEntities(page);
    const overlay = page.getByTestId("front-page-overlay");
    await expect(overlay.getByTestId("entity-card")).toHaveCount(4);

    const gapBelowFooter = () =>
      overlay.evaluate((el) => {
        const bar = el.querySelector(
          '[data-testid="enter-world-button"]',
        )!.parentElement!;
        return Math.round(
          el.getBoundingClientRect().bottom -
            bar.getBoundingClientRect().bottom,
        );
      });

    expect(await gapBelowFooter()).toBe(0);
    for (const top of [400, 100000]) {
      await overlay.evaluate((el, y) => (el.scrollTop = y), top);
      expect(await overlay.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      await expect.poll(gapBelowFooter).toBe(0);
    }
  });

  test("Enter your world footer is not visible on desktop", async ({
    page,
  }) => {
    // Switch to desktop viewport and reload
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.reload();
    await waitForVaultReady(page, 30000);
    await page.waitForFunction(() => !!(window as any).onboardingStore, {
      timeout: 15000,
    });
    await dismissFrontPage(page);
    await expect(page.getByTestId("graph-canvas")).toBeVisible({
      timeout: 15000,
    });
    // Re-surface front page at desktop width
    await page.evaluate(() => {
      const ui = (window as any).uiStore;
      if (ui) {
        ui.dismissedWorldPage = false;
        ui.skipWelcomeScreen = true;
      }
      const onboarding = (window as any).onboardingStore;
      if (onboarding) {
        onboarding.dismissedWorldPage = false;
        onboarding.skipWelcomeScreen = true;
      }
    });

    const overlay = page.getByTestId("front-page-overlay");
    await expect(overlay).toBeVisible({ timeout: 10000 });

    // The button is md:hidden — it must not be visible at desktop width
    const footer = page.getByTestId("enter-world-button");
    await expect(footer).not.toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// Front page sections drop their frames on phones only
// ---------------------------------------------------------------------------
test.describe("Front page frames", () => {
  const frameWidths = (page: Page) =>
    page.evaluate(() =>
      ["front-page-shell", "entities-section", "entity-card"].map(
        (id) =>
          getComputedStyle(document.querySelector(`[data-testid="${id}"]`)!)
            .borderLeftWidth,
      ),
    );

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.addInitScript(seedOnboardingComplete);
    await setupMobileFrontPage(page);
    await seedFrontPageEntities(page);
    await expect(page.getByTestId("entity-card")).toHaveCount(4);
  });

  test("a phone frames only the entity cards", async ({ page }) => {
    expect(await frameWidths(page)).toEqual(["0px", "0px", "1px"]);

    const { card, overflow } = await page.evaluate(() => ({
      card: document
        .querySelector('[data-testid="entity-card"]')!
        .getBoundingClientRect().width,
      overflow: (() => {
        const el = document.querySelector(
          '[data-testid="front-page-overlay"]',
        )!;
        return el.scrollWidth - el.clientWidth;
      })(),
    }));
    expect(card).toBeGreaterThan(340);
    expect(overflow).toBe(0);
  });

  test("a wide screen keeps the frames", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect.poll(() => frameWidths(page)).toEqual(["1px", "1px", "1px"]);
  });
});

// ---------------------------------------------------------------------------
// #1295 — Mobile graph coach marks
// ---------------------------------------------------------------------------
test.describe("Graph coach marks (#1295)", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.addInitScript(() => {
      try {
        localStorage.setItem("codex_skip_landing", "true");
        localStorage.setItem(
          "codex-cryptica-help-state",
          JSON.stringify({ completedTours: ["initial-onboarding"] }),
        );
        localStorage.setItem("codex_goal_invitation", "dismissed");
        // Clear coach marks only on first load (not on reload, so persistence is testable)
        if (!sessionStorage.getItem("_coach_marks_test_initialized")) {
          sessionStorage.setItem("_coach_marks_test_initialized", "1");
          localStorage.removeItem("codex_mobile_graph_coach_marks_seen");
        }
      } catch {
        /* ignore */
      }
    });
    await page.goto("/");
    await waitForVaultReady(page, 30000);
    await page.waitForFunction(() => !!(window as any).onboardingStore, {
      timeout: 15000,
    });
    // Dismiss front page so we land on the graph
    await dismissFrontPage(page);
    await expect(page.getByTestId("graph-canvas")).toBeVisible({
      timeout: 15000,
    });
    // Ensure uiStore knows it's mobile
    await page.waitForFunction(
      () => (window as any).uiStore?.isMobile === true,
      { timeout: 5000 },
    );
  });

  test("coach marks appear on first mobile graph visit", async ({ page }) => {
    await expect(page.getByTestId("mobile-coach-mark")).toBeVisible({
      timeout: 10000,
    });
  });

  test("Next steps through all 3 coach marks and dismisses", async ({
    page,
  }) => {
    const mark = page.getByTestId("mobile-coach-mark");
    await expect(mark).toBeVisible({ timeout: 10000 });

    // Step 1 → 2
    await page.getByTestId("coach-mark-next").click();
    await expect(mark).toBeVisible();

    // Step 2 → 3
    await page.getByTestId("coach-mark-next").click();
    await expect(mark).toBeVisible();

    // Step 3 → Got it (dismiss)
    await page.getByTestId("coach-mark-next").click();
    await expect(mark).not.toBeVisible({ timeout: 3000 });
  });

  test("Skip dismisses coach marks immediately", async ({ page }) => {
    await expect(page.getByTestId("mobile-coach-mark")).toBeVisible({
      timeout: 10000,
    });
    await page.getByTestId("coach-mark-skip").click();
    await expect(page.getByTestId("mobile-coach-mark")).not.toBeVisible({
      timeout: 3000,
    });
  });

  test("coach marks do not reappear after dismissal", async ({ page }) => {
    await expect(page.getByTestId("mobile-coach-mark")).toBeVisible({
      timeout: 10000,
    });
    await page.getByTestId("coach-mark-skip").click();
    await expect(page.getByTestId("mobile-coach-mark")).not.toBeVisible({
      timeout: 3000,
    });

    // Reload and confirm still dismissed
    await page.reload();
    await waitForVaultReady(page, 30000);
    await page.waitForFunction(() => !!(window as any).onboardingStore, {
      timeout: 15000,
    });
    await dismissFrontPage(page);
    await expect(page.getByTestId("graph-canvas")).toBeVisible({
      timeout: 15000,
    });
    await page.waitForFunction(
      () => (window as any).uiStore?.isMobile === true,
      { timeout: 5000 },
    );
    await page.waitForTimeout(1000);
    await expect(page.getByTestId("mobile-coach-mark")).not.toBeVisible();
  });

  test("coach marks are not shown on desktop", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(1000);
    await expect(page.getByTestId("mobile-coach-mark")).not.toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// #1296 — Demo graph initial zoom readable on mobile
// ---------------------------------------------------------------------------
test.describe("Demo graph zoom (#1296)", () => {
  test("demo vault graph has a legible focused entry view on mobile", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.addInitScript(seedOnboardingComplete);
    // /?demo=fantasy auto-starts the demo via the layout $effect
    await page.goto("/?demo=fantasy");

    // Wait for demo mode to activate and entities to load
    await page.waitForFunction(
      () => {
        const sm = (window as any).sessionModeStore;
        const vault = (window as any).vault;
        return sm?.isDemoMode && vault?.allEntities?.length > 0;
      },
      { timeout: 20000 },
    );

    await dismissFrontPage(page);
    await expect(page.getByTestId("graph-canvas")).toBeVisible({
      timeout: 10000,
    });
    await page.waitForFunction(
      () => (window as any).uiStore?.isMobile === true,
      { timeout: 5000 },
    );

    // Wait for graph nodes to appear in cytoscape
    await page.waitForFunction(() => !!(window as any).cy?.nodes().length, {
      timeout: 10000,
    });

    await page.waitForFunction(
      () => ((window as any).cy?.zoom() ?? 0) >= 0.75,
      { timeout: 3000 },
    );
  });

  test("an initially selected entity keeps the legible entry zoom", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.addInitScript(seedOnboardingComplete);

    let releaseDemoFetch: (() => void) | undefined;
    const demoFetchReady = new Promise<void>((resolve) => {
      releaseDemoFetch = resolve;
    });
    await page.route("**/vault-samples/fantasy.json", async (route) => {
      await demoFetchReady;
      await route.continue();
    });

    await page.goto("/?demo=fantasy");
    await page.waitForFunction(
      () => (window as any).sessionModeStore?.isDemoMode === true,
      { timeout: 10000 },
    );
    await page.evaluate(() => {
      (window as any).vault.selectedEntityId = "eldrin-the-wise";
    });
    if (!releaseDemoFetch)
      throw new Error("Demo fetch gate was not initialized");
    releaseDemoFetch();

    await page.waitForFunction(
      () => (window as any).vault?.allEntities?.length > 0,
      { timeout: 20000 },
    );
    await dismissFrontPage(page);
    await expect(page.getByTestId("graph-canvas")).toBeVisible({
      timeout: 10000,
    });
    await page.waitForFunction(
      () => (window as any).uiStore?.isMobile === true,
      { timeout: 5000 },
    );
    await page.waitForFunction(() => !!(window as any).cy?.nodes().length, {
      timeout: 10000,
    });
    await page.waitForFunction(
      () => ((window as any).cy?.zoom() ?? 0) >= 0.75,
      { timeout: 3000 },
    );
  });
});

test.describe("Mobile first-run guidance interaction (spec 175)", () => {
  test("phone invitation as bottom sheet; graph coach marks hidden while invitation active, shown after Explore", async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.addInitScript(() => {
      try {
        localStorage.setItem("codex_skip_landing", "true");
        localStorage.setItem("codex_guided_mode_active", "false");
        localStorage.removeItem("codex_mobile_graph_coach_marks_seen");
        localStorage.removeItem("codex_goal_invitation");
      } catch {
        /* ignore */
      }
    });

    await page.goto("/");
    await waitForVaultReady(page);
    await dismissFrontPage(page);

    // Goal invitation is displayed on mobile
    const invitation = page.getByTestId("goal-invitation");
    await expect(invitation).toBeVisible({ timeout: 10000 });

    // Coach marks should not be visible while firstRunGuidanceActive is true
    await expect(page.getByTestId("mobile-coach-mark")).not.toBeVisible();

    // Choose explore and dismiss
    // The dev-only Debug Log can overlap these mobile actions, so dispatch
    // them directly as in the first-run onboarding E2E helper.
    await page.getByTestId("goal-invitation-explore").dispatchEvent("click");
    await page.getByTestId("goal-invitation-no-thanks").dispatchEvent("click");
    await expect(invitation).not.toBeVisible();

    // Coach marks should now appear on the mobile graph
    await expect(page.getByTestId("mobile-coach-mark")).toBeVisible({
      timeout: 10000,
    });
  });
});
