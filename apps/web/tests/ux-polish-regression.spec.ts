import { test, expect, type Page } from "@playwright/test";
import { seedOnboardingComplete, waitForVaultReady } from "./test-helpers";

async function openDemoVault(page: Page) {
  await page.goto("/");
  const demoBtn = page.getByRole("button", { name: /Explore Demo Vault/i });
  await expect(demoBtn).toBeVisible({ timeout: 30000 });
  await demoBtn.click();
  await waitForVaultReady(page, 30000);
}

async function openFrontPage(page: Page) {
  const brandBtn = page.getByRole("button", {
    name: /go to front page/i,
  });
  await expect(brandBtn).toBeVisible({ timeout: 15000 });
  await brandBtn.click();
}

test.describe("UX F1–F8 Polish Regression (#5620–#5627)", () => {
  test.setTimeout(60000);
  test.describe("F1 (#5620): Cold / welcome hides workspace chrome and keeps entry CTAs above the fold", () => {
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
    ] as const) {
      test(`cold / at ${width}x${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.goto("/");

        const quickStart = page.getByRole("button", {
          name: /Quick Start World/i,
        });
        const exploreDemo = page.getByRole("button", {
          name: /Explore Demo Vault/i,
        });
        const openExisting = page.getByRole("button", {
          name: /Open Existing Vault/i,
        });
        const previewBtn = page.getByTestId("welcome-preview-button");

        await expect(quickStart).toBeVisible({ timeout: 30000 });
        await expect(exploreDemo).toBeVisible();
        await expect(openExisting).toBeVisible();
        await expect(previewBtn).toBeVisible();

        // Workspace chrome must not be visible on cold welcome
        await expect(page.getByText(/No Vault Open/i)).toHaveCount(0);
        await expect(page.getByTestId("activity-bar-graph")).toHaveCount(0);

        const [qsBox, demoBox, openBox, previewBox] = await Promise.all([
          quickStart.boundingBox(),
          exploreDemo.boundingBox(),
          openExisting.boundingBox(),
          previewBtn.boundingBox(),
        ]);

        expect(qsBox).not.toBeNull();
        expect(demoBox).not.toBeNull();
        expect(openBox).not.toBeNull();
        expect(previewBox).not.toBeNull();

        // All 3 entry CTAs sit above the graph preview and above the fold
        expect(qsBox!.y + qsBox!.height).toBeLessThanOrEqual(height);
        expect(demoBox!.y + demoBox!.height).toBeLessThanOrEqual(height);
        expect(openBox!.y + openBox!.height).toBeLessThanOrEqual(height);
        expect(qsBox!.y).toBeLessThan(previewBox!.y);
        expect(demoBox!.y).toBeLessThan(previewBox!.y);
        expect(openBox!.y).toBeLessThan(previewBox!.y);
      });
    }
  });

  test("F2 (#5621): Populated demo vault FrontPage shows Relevant Entities above the fold without giant empty dropzones", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemoVault(page);
    await openFrontPage(page);

    const relevantHeading = page.getByText(/Relevant Entities/i).first();
    await expect(relevantHeading).toBeVisible({ timeout: 15000 });

    const headingBox = await relevantHeading.boundingBox();
    expect(headingBox).not.toBeNull();
    expect(headingBox!.y).toBeLessThan(900);

    // No giant empty cover/briefing dropzones
    await expect(page.getByText(/No world briefing yet/i)).toHaveCount(0);
  });

  test("F3 (#5622): Desktop Guided Mode renders compact icon-only core rail with aria-label/title", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      try {
        localStorage.setItem("codex_skip_landing", "true");
        localStorage.setItem("codex_guided_mode_active", "true");
        localStorage.setItem(
          "codex-cryptica-help-state",
          JSON.stringify({ completedTours: ["initial-onboarding"] }),
        );
        localStorage.setItem("codex_goal_invitation", "dismissed");
      } catch {
        /* ignore */
      }
    });

    await page.goto("/");
    await waitForVaultReady(page, 30000);

    const coreTestIds = [
      "activity-bar-graph",
      "activity-bar-table",
      "activity-bar-map",
      "activity-bar-adventure",
      "activity-bar-oracle",
    ];

    for (const testId of coreTestIds) {
      const btn = page.getByTestId(testId);
      await expect(btn).toBeVisible({ timeout: 10000 });
      const visibleText = (await btn.innerText()).trim();
      expect(visibleText).toBe("");
      const ariaLabel = await btn.getAttribute("aria-label");
      const title = await btn.getAttribute("title");
      expect(Boolean(ariaLabel || title)).toBe(true);
    }

    await expect(
      page.getByRole("button", { name: /Full Toolbox/i }),
    ).toBeVisible();
  });

  test("F4 (#5623): Empty /canvas renders canvas-empty-state with entity and sticky note CTAs", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(seedOnboardingComplete);
    await page.goto("/canvas");
    await waitForVaultReady(page, 30000);

    const emptyState = page.getByTestId("canvas-empty-state");
    await expect(emptyState).toBeVisible({ timeout: 15000 });
    await expect(
      emptyState.getByRole("button", { name: /\+ Add entity from vault/i }),
    ).toBeVisible();
    await expect(
      emptyState.getByRole("button", { name: /\+ Add sticky note/i }),
    ).toBeVisible();
  });

  test("F5 (#5624): Desktop Entity Side Panel action bar fits inside panel without right-edge clipping at 1440x900", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemoVault(page);

    // Navigate to Table via client-side rail to preserve Demo Vault state
    await page.getByTestId("activity-bar-table").click();

    const firstRow = page.locator("tbody tr").first();
    await expect(firstRow).toBeVisible({ timeout: 15000 });
    await firstRow.getByRole("link").first().click();

    const moreBtn = page.getByRole("button", { name: /More/i }).first();
    await expect(moreBtn).toBeVisible({ timeout: 10000 });

    const moreBox = await moreBtn.boundingBox();
    expect(moreBox).not.toBeNull();
    // Must not clip past the 1440px viewport right edge
    expect(moreBox!.x + moreBox!.width).toBeLessThanOrEqual(1440);
  });

  test("F6 (#5625): Demo vault FrontPage, Table, and Entity Panel do not leak raw [[...]] or legacy copy", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemoVault(page);

    const forbiddenPatterns = [
      /\[\[[^\]]+\]\]/,
      /SYSTEM PROXY/i,
      /\*\*Demo Mode\*\*/,
      /ARCHIVE DETAIL MODE/i,
      /\bCHRONICLES\b/,
    ];

    // 1. FrontPage
    await openFrontPage(page);
    await expect(page.getByText(/Relevant Entities/i).first()).toBeVisible({
      timeout: 15000,
    });
    const frontPageText = await page.locator("body").innerText();
    for (const pattern of forbiddenPatterns) {
      expect(frontPageText).not.toMatch(pattern);
    }

    // 2. Table (client-side navigation preserves Demo Vault)
    await page.getByTestId("activity-bar-table").click();
    const firstRow = page.locator("tbody tr").first();
    await expect(firstRow).toBeVisible({ timeout: 15000 });
    const tableText = await page.locator("body").innerText();
    for (const pattern of forbiddenPatterns) {
      expect(tableText).not.toMatch(pattern);
    }

    // 3. Entity Panel
    await firstRow.getByRole("link").first().click();
    await expect(
      page.getByRole("button", { name: /Edit/i }).first(),
    ).toBeVisible({ timeout: 10000 });
    const panelText = await page.locator("body").innerText();
    for (const pattern of forbiddenPatterns) {
      expect(panelText).not.toMatch(pattern);
    }
  });

  test("F7 (#5626): /generators/star-system at 390x844 shows the single input hint and mobile quick-roll button above the fold", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/generators/star-system");

    await expect(page.getByTestId("generator-input-hint")).toBeVisible({
      timeout: 30000,
    });
    await expect(page.getByText(/to the right/i)).not.toBeVisible();

    const quickRollBtn = page.getByTestId("mobile-quick-roll-button");
    await expect(quickRollBtn).toBeVisible({ timeout: 20000 });

    const box = await quickRollBtn.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(844);
  });

  test("F8 (#5627): Empty /map and /timeline render sentence-case EmptyState with primary CTAs", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(seedOnboardingComplete);

    // Empty /map
    await page.goto("/map");
    await waitForVaultReady(page, 30000);

    await expect(
      page.getByRole("heading", { name: /^Map$/i }).first(),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      page.getByRole("button", { name: /Upload world image/i }),
    ).toBeVisible();
    await expect(page.getByText("NO ACTIVE MAP", { exact: true })).toHaveCount(
      0,
    );

    // Empty /timeline
    await page.goto("/timeline");
    await waitForVaultReady(page, 30000);

    await expect(
      page.getByRole("button", { name: /Create dated event/i }),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      page.getByText("NO MATCHING EVENTS", { exact: true }),
    ).toHaveCount(0);
  });

  test("Desktop rail utilities expose Explore and Patreon links without viewport clipping at 1440x900", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(seedOnboardingComplete);
    await page.goto("/");
    await waitForVaultReady(page, 30000);

    const exploreLink = page.getByTestId("activity-bar-explore");
    const patreonLink = page.getByTestId("activity-bar-patreon");

    await expect(exploreLink).toBeVisible({ timeout: 15000 });
    await expect(exploreLink).toHaveAttribute("href", /\/explore$/);

    await expect(patreonLink).toBeVisible({ timeout: 15000 });
    await expect(patreonLink).toHaveAttribute("target", "_blank");
    await expect(patreonLink).toHaveAttribute("rel", /noopener/);

    const [exploreBox, patreonBox] = await Promise.all([
      exploreLink.boundingBox(),
      patreonLink.boundingBox(),
    ]);
    expect(exploreBox).not.toBeNull();
    expect(patreonBox).not.toBeNull();
    expect(exploreBox!.y + exploreBox!.height).toBeLessThanOrEqual(900);
    expect(patreonBox!.y + patreonBox!.height).toBeLessThanOrEqual(900);
  });
});
