import fs from "node:fs";
import path from "node:path";
import { test, type Locator, type Page } from "@playwright/test";
import {
  FORM_FACTORS,
  TASKS,
  renderWalkthrough,
  type FormFactor,
  type Success,
  type Target,
  type Task,
  type WalkthroughResult,
} from "../../scripts/screenshots/walkthrough";
import { prepareApp } from "./helpers";

/**
 * Walks each #5430 task through today's product and records taps, outcome and
 * evidence. A missing control is recorded as "step-failed", never worked
 * around: that is what the baseline exists to show.
 */
const OUT_DIR = path.resolve(process.env.SHOT_OUT ?? "screenshots-out");
const STEP_TIMEOUT = 4_000;
const results: WalkthroughResult[] = [];

function locate(page: Page, target: Target): Locator {
  if ("testId" in target) return page.getByTestId(target.testId).first();
  if ("label" in target) return page.getByLabel(target.label, { exact: true });
  if ("text" in target)
    return page.getByText(target.text, { exact: true }).first();
  const scope =
    target.within === "dialog"
      ? page.locator('[role="dialog"], [aria-modal="true"]').first()
      : target.within
        ? page.getByLabel(target.within)
        : page;
  return scope.getByRole(target.role, { name: target.name }).first();
}

/** The accessible name or heading of the first open dialog, if there is one. */
async function openDialogName(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const dialog = [
      ...document.querySelectorAll('[role="dialog"], [aria-modal="true"]'),
    ].find((el) => (el as HTMLElement).offsetParent !== null);
    if (!dialog) return null;
    return (
      dialog.getAttribute("aria-label") ??
      dialog.querySelector("h1, h2, h3")?.textContent?.trim() ??
      "dialog"
    );
  });
}

async function succeeded(page: Page, success: Success): Promise<boolean> {
  if ("url" in success) return success.url.test(page.url());
  if ("visibleTestId" in success) {
    return page.getByTestId(success.visibleTestId).first().isVisible();
  }
  if ("text" in success) {
    return page.getByText(success.text).first().isVisible();
  }
  if ("dialogName" in success) {
    return success.dialogName.test((await openDialogName(page)) ?? "");
  }
  return page.evaluate(() => !!(window as any).vault?.selectedEntityId);
}

async function walk(
  page: Page,
  task: Task,
  form: FormFactor,
  aiOff: boolean,
): Promise<WalkthroughResult> {
  const width = FORM_FACTORS[form];
  const steps = task.steps[form];
  const base = { task: task.id, formFactor: form, width, aiOff };
  await prepareApp(page, { width, aiOff, vault: "small", path: task.start });
  await page.getByTestId("activity-bar").waitFor({ timeout: 15_000 });

  let taps = 0;
  for (const [index, step] of steps.entries()) {
    if ("type" in step) {
      await page.keyboard.type(step.type);
      taps += 1;
      continue;
    }
    const control = locate(page, step.tap);
    try {
      await control.waitFor({ state: "visible", timeout: STEP_TIMEOUT });
    } catch {
      return {
        ...base,
        taps,
        outcome: "step-failed",
        failedStep: index,
        evidence: `step ${index + 1} not found: ${JSON.stringify(step.tap)}`,
      };
    }
    await control.click();
    taps += 1;
    await page.waitForTimeout(300);
  }

  const dialog = await openDialogName(page);
  const evidence = `${new URL(page.url()).pathname}${dialog ? `, dialog "${dialog}"` : ""}`;
  const ok = await succeeded(page, task.success);
  return { ...base, taps, outcome: ok ? "done" : "not-done", evidence };
}

test.describe.configure({ mode: "serial" });

test.afterAll(() => {
  if (results.length === 0) return;
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(OUT_DIR, "walkthrough.json"),
    JSON.stringify(results, null, 2),
  );
  fs.writeFileSync(
    path.join(OUT_DIR, "walkthrough.md"),
    renderWalkthrough(results),
  );
});

for (const task of TASKS) {
  for (const form of Object.keys(FORM_FACTORS) as FormFactor[]) {
    for (const aiOff of [false, true]) {
      const name = `walkthrough ${task.id} ${form} ai-${aiOff ? "off" : "on"}`;
      test(name, async ({ page }) => {
        const result = await walk(page, task, form, aiOff);
        results.push(result);
        const dir = path.join(OUT_DIR, "walkthrough");
        fs.mkdirSync(dir, { recursive: true });
        await page.screenshot({
          path: path.join(
            dir,
            `${task.id}__${form}__ai-${aiOff ? "off" : "on"}.png`,
          ),
          animations: "disabled",
        });
      });
    }
  }
}
