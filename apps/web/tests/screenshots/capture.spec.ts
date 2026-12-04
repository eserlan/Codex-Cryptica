import fs from "node:fs";
import path from "node:path";
import { test, type Page } from "@playwright/test";
import {
  expandMatrix,
  renderIndex,
  requestFromEnv,
  type CaptureJob,
} from "../../scripts/screenshots/matrix";
import {
  applyTheme,
  hideDebugOverlay,
  prepareApp,
  settleGraph,
  setUpScreen,
} from "./helpers";

const OUT_DIR = path.resolve(process.env.SHOT_OUT ?? "screenshots-out");

const jobs = expandMatrix(requestFromEnv(process.env));

async function capture(page: Page, job: CaptureJob) {
  await prepareApp(page, {
    width: job.width,
    aiOff: job.variant === "gm-ai-off",
    vault: job.vault,
    path: job.screen.path,
    readySelector: job.screen.readySelector,
  });
  if (job.screen.setup) await setUpScreen(page, job.screen.setup);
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
