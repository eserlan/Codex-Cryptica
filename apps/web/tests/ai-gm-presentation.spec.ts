import { expect, test, type Page, type Route } from "@playwright/test";
import { setupVaultPage } from "./test-helpers";

const THEMES = ["fantasy", "workspace", "sci-fi"] as const;
const VIEWPORTS = [
  { name: "phone-390", width: 390, height: 844 },
  { name: "desktop-1440", width: 1440, height: 900 },
] as const;

const ORACLE_PROXY =
  /^https?:\/\/(?:localhost:8787|oracle-proxy\.espen-erlandsen\.workers\.dev)(?:\/|$)/;

const HIDDEN_SECRET_CANARY = "CANARY_GM_SECRET_NEVER_DISPLAY";

function mockTurnResponse() {
  return {
    kind: "complete",
    narration:
      "Lantern light ripples across the flooded causeway beneath the North Pier Gatehouse.",
    visiblePatch: {
      location: { text: "North Pier Gatehouse", source: "provisional" },
      situation: {
        text: "Storm tide rising along the lower harbour pier.",
        source: "provisional",
      },
      objectives: {
        add: [{ text: "Inspect the sealed cistern", source: "provisional" }],
        update: [],
        removeIds: [],
      },
      activeCharacters: { add: [], update: [], removeIds: [] },
      knownFacts: { add: [], update: [], removeIds: [] },
      relationships: { add: [], update: [], removeIds: [] },
    },
    hiddenPatch: {
      secrets: {
        add: [],
        update: [],
        removeIds: [],
      },
      gmThreads: { add: [], update: [], removeIds: [] },
    },
    revealSecretIds: [],
    provisionalFacts: [],
    sourceRecordIds: [],
    revealScenarioIds: [],
    elaborateScenarios: [],
    suggestedActions: [
      "Inspect the sealed cistern",
      "Question Clerk Sándor",
      "Watch the harbour gate",
    ],
  };
}

async function installMockAiRoutes(page: Page) {
  let callCount = 0;
  const fulfillTurn = async (route: Route) => {
    const idx = callCount++;
    const text = JSON.stringify(mockTurnResponse());
    let postData: Record<string, unknown> | null;
    try {
      postData = route.request().postDataJSON() as Record<string, unknown>;
    } catch {
      postData = null;
    }

    if (postData?.stream === true) {
      const sseBody =
        `data: ${JSON.stringify({ type: "started" })}\n\n` +
        `data: ${JSON.stringify({ type: "complete", id: `int-${idx}`, text })}\n\n`;
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream; charset=utf-8",
        body: sseBody,
      });
      return;
    }

    if (postData && "input" in postData) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ id: `int-${idx}`, text }),
      });
      return;
    }

    const url = route.request().url();
    if (url.includes("alt=sse")) {
      const sseBody = `data: ${JSON.stringify({
        candidates: [{ content: { parts: [{ text }] } }],
      })}\n\n`;
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream; charset=utf-8",
        body: sseBody,
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        candidates: [{ content: { parts: [{ text }] } }],
      }),
    });
  };

  await page.route(ORACLE_PROXY, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/session") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          token: "e2e-session-token",
          expiresAt: Date.now() + 3600_000,
        }),
      });
      return;
    }
    await fulfillTurn(route);
  });

  await page.route("**/v1beta/**", async (route) => {
    const url = route.request().url().toLowerCase();
    if (!url.includes("generatecontent") && !url.includes("interactions")) {
      await route.continue();
      return;
    }
    await fulfillTurn(route);
  });
}

async function applyTheme(page: Page, theme: (typeof THEMES)[number]) {
  await page.evaluate((themeId) => {
    document.documentElement.setAttribute("data-theme", themeId);
    const store = (
      window as unknown as {
        themeStore?: { setTheme?: (id: string) => void };
      }
    ).themeStore;
    store?.setTheme?.(themeId);
  }, theme);
}

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return doc.scrollWidth - doc.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(1);
}

test.describe("AI GM Presentation Suite (#5602)", () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(90_000);
    await installMockAiRoutes(page);
    await page.addInitScript(() => {
      (
        window as unknown as { __SHARED_GEMINI_KEY__?: string }
      ).__SHARED_GEMINI_KEY__ = "mock-api-key";
    });
    await setupVaultPage(page);
    await page.evaluate(async () => {
      const oracle = (
        window as unknown as {
          oracle?: {
            settingsManager?: {
              updateSettings?: (s: Record<string, unknown>) => Promise<void>;
            };
          };
        }
      ).oracle;
      await oracle?.settingsManager?.updateSettings?.({
        apiKey: "mock-api-key",
        connectionMode: "personal-key",
      });
    });
  });

  for (const viewport of VIEWPORTS) {
    test(`start, mid-session, resume summary, and reduced-motion presentation at ${viewport.name} across themes`, async ({
      page,
    }) => {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      });
      await page.emulateMedia({ reducedMotion: "reduce" });

      await page.goto("/adventure");
      await expect(
        page.getByRole("heading", { name: /where will your story begin/i }),
      ).toBeVisible({ timeout: 20_000 });

      // 1. Start state across all 3 reference themes
      for (const theme of THEMES) {
        await applyTheme(page, theme);
        await assertNoHorizontalOverflow(page);
      }

      // Start an adventure from the entry view
      await page
        .getByRole("button", { name: /create your own premise/i })
        .click();
      await page.getByLabel("Adventure title").fill("The Sunken Watchtower");
      await page
        .getByLabel("Premise")
        .fill(
          "Investigate the sealed cistern beneath the North Pier Gatehouse.",
        );
      await page.getByLabel("Player character").fill("Kestrel");
      const beginButton = page.getByRole("button", {
        name: /start adventure/i,
      });
      await expect(beginButton).toBeVisible();
      await beginButton.click();

      // 2. Mid-session: wait for opening narration and check above-the-fold on 390px
      const playSurface = page.getByTestId("adventure-play-surface");
      await expect(playSurface).toBeVisible({ timeout: 20_000 });
      await expect(playSurface).toContainText("North Pier Gatehouse", {
        timeout: 20_000,
      });
      await expect(playSurface).not.toContainText(HIDDEN_SECRET_CANARY);

      if (viewport.width === 390) {
        const narrationBox = await page
          .getByTestId("adventure-play-viewport")
          .boundingBox();
        expect(narrationBox).not.toBeNull();
        expect(narrationBox!.y).toBeLessThan(viewport.height * 0.6);
      }

      for (const theme of THEMES) {
        await applyTheme(page, theme);
        await assertNoHorizontalOverflow(page);
      }

      // 3. Leave to workspace/archive and verify Resume summary card
      await page.getByTestId("adventure-exit-button").click();
      const resumeSummary = page.getByTestId("archive-entry-resume-summary");
      await expect(resumeSummary.first()).toBeVisible({ timeout: 15_000 });
      await expect(
        page.getByTestId("archive-entry-location").first(),
      ).toContainText("North Pier Gatehouse");
      await expect(
        page.getByTestId("archive-entry-recap").first(),
      ).toContainText("flooded causeway");
      await expect(
        page.getByTestId("archive-entry-open-threads").first(),
      ).toContainText("1 open thread");
      await expect(resumeSummary.first()).not.toContainText(
        HIDDEN_SECRET_CANARY,
      );

      for (const theme of THEMES) {
        await applyTheme(page, theme);
        await assertNoHorizontalOverflow(page);
      }

      // Resume back into the active session
      await page
        .getByRole("button", { name: /^Resume active adventure/i })
        .first()
        .click();
      await expect(playSurface).toBeVisible({ timeout: 15_000 });
      await assertNoHorizontalOverflow(page);
    });
  }
});
