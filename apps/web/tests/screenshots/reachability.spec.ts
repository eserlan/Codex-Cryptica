import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import {
  CONTROLS,
  CONTROL_TEST_IDS,
  STANDARD_VIEWS,
  renderReachabilityTable,
  type ReachabilityRow,
} from "../../scripts/screenshots/reachability";
import { prepareApp } from "./helpers";

/**
 * Probes which shell controls are visible on each standard view, with nothing
 * opened first (no drawer, no menu). It measures; it does not fail on a missing
 * control, since the baseline's job is to record where the rule fails today.
 */
const OUT_DIR = path.resolve(process.env.SHOT_OUT ?? "screenshots-out");
const WIDTHS = [360, 1440] as const;
const VIEW_READY_SELECTORS: Record<string, string> = {
  graph: '[data-testid="graph-view-root"]',
  canvas: '[data-testid="canvas-drawing-layer"]',
};
const rows: ReachabilityRow[] = [];

test.describe.configure({ mode: "serial" });

test.afterAll(() => {
  if (rows.length === 0) return;
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(OUT_DIR, "reachability.json"),
    JSON.stringify(rows, null, 2),
  );
  fs.writeFileSync(
    path.join(OUT_DIR, "reachability.md"),
    renderReachabilityTable(rows),
  );
});

for (const view of STANDARD_VIEWS) {
  for (const width of WIDTHS) {
    test(`reachability ${view.id} @${width}`, async ({ page }) => {
      await prepareApp(page, {
        width,
        aiOff: false,
        vault: "small",
        path: view.path,
        readySelector: VIEW_READY_SELECTORS[view.id],
      });

      const visible = {} as ReachabilityRow["visible"];
      for (const control of CONTROLS) {
        const found: string[] = [];
        for (const id of CONTROL_TEST_IDS[control]) {
          if (await page.getByTestId(id).first().isVisible()) found.push(id);
        }
        visible[control] = found;
      }
      rows.push({ view: view.id, width, visible });
    });
  }
}
