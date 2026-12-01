import fs from "node:fs";
import path from "node:path";
import { test, type Page } from "@playwright/test";
import {
  expandMatrix,
  renderIndex,
  requestFromEnv,
  type CaptureJob,
  type VaultSize,
} from "../../scripts/screenshots/matrix";
import { seedOnboardingComplete } from "../test-helpers";
import { installLargeVaultFixture } from "../performance/fixtures/large-vault";

const OUT_DIR = path.resolve(process.env.SHOT_OUT ?? "screenshots-out");
const AI_DISABLED_KEY = "codex_ai_disabled";
const READY_TIMEOUT = 60_000;

const jobs = expandMatrix(requestFromEnv(process.env));

/** A fixed, small world: same ids, titles and text on every run. */
const SMALL_VAULT = [
  [
    "character",
    "Mira Vale",
    "A retired mercenary who now smuggles goods north.",
  ],
  ["character", "Captain Ossric", "Harbour master of Greywater."],
  ["character", "Sister Anwen", "Keeper of the river shrine."],
  ["location", "Greywater", "A fog-bound harbour town."],
  ["location", "The Salt Road", "A trade route along the northern border."],
  ["faction", "The Lantern Guild", "Smugglers, fences and quiet favours."],
  ["item", "The Tide Ledger", "A book of debts that nobody admits to owing."],
] as const;

/**
 * Ready once the vault has loaded. The shared `waitForVaultReady` also needs
 * `window.onboardingStore`, which only exists in dev builds.
 */
async function waitForVault(page: Page) {
  await page.waitForFunction(
    () => {
      const vault = (window as any).vault;
      return !!vault && vault.isInitialized === true && vault.status === "idle";
    },
    undefined,
    { timeout: READY_TIMEOUT },
  );
}

/** Same effect as `dismissFrontPage`, via the store's global key (any build). */
async function skipFrontPage(page: Page) {
  await page.evaluate(() => {
    const onboarding = (globalThis as any).__codex_onboarding_store__;
    if (!onboarding) return;
    onboarding.dismissedWorldPage = true;
    onboarding.dismissedLandingPage = true;
    onboarding.skipWelcomeScreen = true;
  });
}

async function seedVault(page: Page, vault: VaultSize) {
  if (vault === "empty") return;
  if (vault === "large") return installLargeVaultFixture(page);
  await page.evaluate(async (entities) => {
    const v = (window as any).vault;
    for (const [type, title, content] of entities) {
      await v.createEntity(type, title, {
        id: title.toLowerCase().replace(/\s+/g, "-"),
        content,
      });
    }
  }, SMALL_VAULT);
}

/** The debug log pill is developer chrome, not part of the product being scored. */
async function hideDebugOverlay(page: Page) {
  await page.evaluate(() => {
    for (const button of document.querySelectorAll("button")) {
      if (/^(Debug Log|Close Debug)/.test(button.textContent?.trim() ?? "")) {
        (button.parentElement ?? button).style.display = "none";
      }
    }
  });
}

// The large fixture pre-selects an entity (it is built for the performance
// specs), which opens the detail panel over the screen. A baseline shows the
// screen itself, so clear the selection.
async function clearSelection(page: Page) {
  await page.evaluate(() => {
    const vault = (window as any).vault;
    if (vault) vault.selectedEntityId = null;
  });
  await page.waitForTimeout(500);
}

/** The theme is set through the store, the same call Settings makes. */
async function applyTheme(page: Page, theme: string) {
  await page.evaluate((id) => (window as any).themeStore.setTheme(id), theme);
  await page.waitForFunction(
    (id) => (window as any).themeStore.worldThemeId === id,
    theme,
    { timeout: 10_000 },
  );
}

/** Wait until node positions stop moving, rather than guessing a delay. */
async function settleGraph(page: Page) {
  await page
    .getByText(/processing layout/i)
    .waitFor({ state: "hidden", timeout: 30_000 });
  await page.waitForFunction(
    async () => {
      const cy = (window as any).graphViewController?.cy;
      if (
        !cy ||
        cy.destroyed() ||
        (window as any).graphViewController.isLayoutRunning
      ) {
        return false;
      }
      const sample = () =>
        cy
          .nodes()
          .map(
            (n: any) =>
              `${n.id()}:${n.position("x").toFixed(0)},${n.position("y").toFixed(0)}`,
          )
          .sort()
          .join("|");
      const before = sample();
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return sample() === before;
    },
    undefined,
    { timeout: 30_000, polling: 250 },
  );
  // Applying a theme resizes and refits the graph while it loads, so the
  // framing varies from run to run. Fit once, explicitly, then let it paint.
  await page.evaluate(() => {
    const cy = (window as any).graphViewController?.cy;
    cy?.fit(undefined, 40);
  });
  await page.waitForTimeout(750);
}

async function capture(page: Page, job: CaptureJob) {
  await page.clock.install({ time: new Date("2024-01-01T12:00:00.000Z") });
  await page.setViewportSize({ width: job.width, height: 900 });
  await page.addInitScript(
    ({ key, aiOff }) => {
      if (aiOff) localStorage.setItem(key, "true");
    },
    { key: AI_DISABLED_KEY, aiOff: job.variant === "gm-ai-off" },
  );
  await page.addInitScript(seedOnboardingComplete);
  // The first-run "Choose vault theme" prompt appears once a vault has 7+
  // entities and its key includes the vault id, so report it as dismissed for
  // any id. Without this the prompt covers the screen and varies by vault size.
  await page.addInitScript(() => {
    const getItem = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith("codex_vault_theme_prompt_")
        ? JSON.stringify({ status: "dismissed", activeMs: 0 })
        : getItem.call(this, key);
    };
  });
  // Exposes `window.vault` in a production build, as the performance specs do.
  await page.addInitScript(() => {
    (
      globalThis as { __CODEX_PERFORMANCE_CAPTURE__?: boolean }
    ).__CODEX_PERFORMANCE_CAPTURE__ = true;
  });
  await page.goto("/");
  await waitForVault(page);
  await seedVault(page, job.vault);
  // Reload so the app opens a vault that already has its entities, as a user's
  // does. Seeding into a running page leaves the graph unfitted to the viewport.
  await page.goto(job.screen.path);
  await waitForVault(page);
  // Land on the screen itself, not the World Front Page that sits in front of "/".
  await skipFrontPage(page);
  await clearSelection(page);
  if (job.screen.readySelector) {
    await page.locator(job.screen.readySelector).waitFor({ timeout: 15_000 });
  }
  await applyTheme(page, job.theme);
  if (job.screen.id === "graph") await settleGraph(page);
  await page.evaluate(() => document.fonts.ready);
  await hideDebugOverlay(page);
  await page.screenshot({
    path: path.join(OUT_DIR, job.file),
    animations: "disabled",
    caret: "hide",
  });
}

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, "index.md"), renderIndex(jobs));
});

for (const job of jobs) {
  // Playwright gives every test its own browser context, so vault and storage
  // state never leak from one capture to the next.
  test(job.file, async ({ page }) => {
    await capture(page, job);
  });
}
