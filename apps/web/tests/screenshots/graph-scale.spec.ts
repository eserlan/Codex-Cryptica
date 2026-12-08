import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { THEMES, type ThemeId } from "../../scripts/screenshots/matrix";
import { seedOnboardingComplete } from "../test-helpers";
import {
  GRAPH_SCALE_SIZES,
  installClusteredCampaignFixture,
  type GraphScaleSize,
} from "./graph-scale-fixture";
import { applyTheme, hideDebugOverlay } from "./helpers";

const OUT_DIR = path.resolve(process.env.SHOT_OUT ?? "screenshots-out");
const JSON_OUT = path.join(OUT_DIR, "graph-scale.json");
const MD_OUT = path.join(OUT_DIR, "graph-scale.md");
const SCALE_WIDTHS = [390, 1440] as const;
const SCALE_THEMES = Object.keys(THEMES) as ThemeId[];
const READY_TIMEOUT = 60_000;

type LodTier = "low" | "medium" | "high";

interface ZoomSnapshot {
  zoom: number;
  lodTier: LodTier;
  visibleNodes: number;
  visibleEdges: number;
  visibleEdgeDensity: number;
  visibleNodeLabels: number;
  visibleEdgeLabels: number;
  nodeLabelCollisions: number;
  edgeLabelCollisions: number;
  totalLabelCollisions: number;
}

interface FocusSnapshot {
  hubEntityId: string;
  oneHopNodes: number;
  twoHopNodes: number;
  dimmedNodes: number;
  oneHopVisibleLabels: number;
  oneHopLabelCollisions: number;
}

interface GraphScaleMeasure {
  size: GraphScaleSize;
  width: (typeof SCALE_WIDTHS)[number];
  theme: ThemeId;
  entityCount: number;
  edgeCount: number;
  layoutSettleMs: number;
  fit: ZoomSnapshot;
  zoom1x: ZoomSnapshot;
  focus: FocusSnapshot;
}

async function waitForVaultReady(page: Page) {
  await page.waitForFunction(
    () => {
      const vault = (window as any).vault;
      return !!vault && vault.isInitialized === true && vault.status === "idle";
    },
    undefined,
    { timeout: READY_TIMEOUT },
  );
}

async function skipFrontPage(page: Page) {
  await page.evaluate(() => {
    const onboarding = (globalThis as any).__codex_onboarding_store__;
    if (!onboarding) return;
    onboarding.dismissedWorldPage = true;
    onboarding.dismissedLandingPage = true;
    onboarding.skipWelcomeScreen = true;
  });
}

async function waitForLayoutSettle(page: Page): Promise<number> {
  const start = Date.now();
  await page
    .getByText(/processing layout/i)
    .waitFor({ state: "hidden", timeout: 60_000 });
  await page.waitForFunction(
    () => {
      const ctrl = (window as any).graphViewController;
      const cy = ctrl?.cy;
      return (
        !!cy &&
        !cy.destroyed() &&
        !ctrl.isLayoutRunning &&
        cy.nodes().length > 0
      );
    },
    undefined,
    { timeout: 60_000, polling: 100 },
  );
  const elapsed = Date.now() - start;
  // Let final frame paint
  await page.waitForTimeout(300);
  return elapsed;
}

async function measureZoomSnapshot(page: Page): Promise<ZoomSnapshot> {
  return page.evaluate(() => {
    const cy = (window as any).graphViewController?.cy;
    if (!cy || cy.destroyed()) {
      throw new Error("Cytoscape instance unavailable");
    }
    const zoom: number = cy.zoom();
    const width: number = cy.width();
    const height: number = cy.height();

    const firstNode = cy.nodes().first();
    let lodTier: "low" | "medium" | "high" = "high";
    if (firstNode.length > 0) {
      if (firstNode.hasClass("lod-low")) lodTier = "low";
      else if (firstNode.hasClass("lod-medium")) lodTier = "medium";
    }

    type Box = { x1: number; y1: number; x2: number; y2: number };
    const inView = (b: Box) =>
      b.x2 > b.x1 &&
      b.y2 > b.y1 &&
      b.x1 < width &&
      b.x2 > 0 &&
      b.y1 < height &&
      b.y2 > 0;

    const overlaps = (a: Box, b: Box) =>
      a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;

    const countCollisions = (boxes: Box[]) => {
      let collisions = 0;
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          if (overlaps(boxes[i], boxes[j])) collisions += 1;
        }
      }
      return collisions;
    };

    let visibleNodes = 0;
    const nodeLabelBoxes: Box[] = [];
    cy.nodes().forEach((node: any) => {
      if (!node.visible() || node.effectiveOpacity() <= 0) return;
      const bodyBox = node.renderedBoundingBox({
        includeNodes: true,
        includeLabels: false,
        includeOverlays: false,
      });
      if (inView(bodyBox)) visibleNodes += 1;

      const label = node.style("label");
      if (!label || node.numericStyle("text-opacity") <= 0) return;
      const fontSize = node.numericStyle("font-size") * zoom;
      if (fontSize < node.numericStyle("min-zoomed-font-size")) return;
      const labelBox = node.renderedBoundingBox({
        includeNodes: false,
        includeLabels: true,
        includeOverlays: false,
      });
      if (inView(labelBox)) nodeLabelBoxes.push(labelBox);
    });

    let visibleEdges = 0;
    const edgeLabelBoxes: Box[] = [];
    cy.edges().forEach((edge: any) => {
      if (!edge.visible() || edge.effectiveOpacity() <= 0) return;
      const edgeBox = edge.renderedBoundingBox({
        includeEdges: true,
        includeLabels: false,
        includeOverlays: false,
      });
      if (inView(edgeBox)) visibleEdges += 1;

      const label = edge.style("label");
      if (!label || edge.numericStyle("text-opacity") <= 0) return;
      const fontSize = edge.numericStyle("font-size") * zoom;
      if (fontSize < edge.numericStyle("min-zoomed-font-size")) return;
      const labelBox = edge.renderedBoundingBox({
        includeEdges: false,
        includeLabels: true,
        includeOverlays: false,
      });
      if (inView(labelBox)) edgeLabelBoxes.push(labelBox);
    });

    const allLabelBoxes = [...nodeLabelBoxes, ...edgeLabelBoxes];
    return {
      zoom: Number(zoom.toFixed(4)),
      lodTier,
      visibleNodes,
      visibleEdges,
      visibleEdgeDensity:
        visibleNodes > 0 ? Number((visibleEdges / visibleNodes).toFixed(2)) : 0,
      visibleNodeLabels: nodeLabelBoxes.length,
      visibleEdgeLabels: edgeLabelBoxes.length,
      nodeLabelCollisions: countCollisions(nodeLabelBoxes),
      edgeLabelCollisions: countCollisions(edgeLabelBoxes),
      totalLabelCollisions: countCollisions(allLabelBoxes),
    };
  });
}

async function measureFocusSnapshot(
  page: Page,
  hubEntityId: string,
): Promise<FocusSnapshot> {
  await page.evaluate((id) => {
    const ctrl = (window as any).graphViewController;
    const cy = ctrl?.cy;
    if (!cy || cy.destroyed()) return;
    ctrl.applyFocus(id);
    const node = cy.$id(id);
    if (node.length > 0) {
      node.select();
      const pos = node.position();
      cy.viewport({
        zoom: 1,
        pan: {
          x: cy.width() / 2 - pos.x,
          y: cy.height() / 2 - pos.y,
        },
      });
    }
  }, hubEntityId);
  await page.waitForTimeout(300);

  const snapshot = await page.evaluate((id) => {
    const cy = (window as any).graphViewController?.cy;
    if (!cy || cy.destroyed()) {
      throw new Error("Cytoscape instance unavailable");
    }
    const zoom: number = cy.zoom();
    const width: number = cy.width();
    const height: number = cy.height();

    type Box = { x1: number; y1: number; x2: number; y2: number };
    const inView = (b: Box) =>
      b.x2 > b.x1 &&
      b.y2 > b.y1 &&
      b.x1 < width &&
      b.x2 > 0 &&
      b.y1 < height &&
      b.y2 > 0;
    const overlaps = (a: Box, b: Box) =>
      a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;

    const oneHopNodes = cy.nodes(".neighborhood").length;
    const twoHopNodes = cy.nodes(".secondary-neighborhood").length;
    const dimmedNodes = cy.nodes(".dimmed").length;

    // Scope focus collision count strictly to the hub + immediate 1-hop
    // `.neighborhood` elements (`.secondary-neighborhood` stays painted at 0.5
    // opacity and is intentionally excluded from this 1-hop legibility metric).
    const oneHopBoxes: Box[] = [];
    const collectLabelBox = (el: any, isNode: boolean) => {
      if (!el.visible() || el.effectiveOpacity() <= 0) return;
      const label = el.style("label");
      if (!label || el.numericStyle("text-opacity") <= 0) return;
      const fontSize = el.numericStyle("font-size") * zoom;
      if (fontSize < el.numericStyle("min-zoomed-font-size")) return;
      const box = el.renderedBoundingBox({
        includeNodes: false,
        includeEdges: false,
        includeLabels: true,
        includeOverlays: false,
      });
      if (isNode || box.x2 > box.x1) {
        if (inView(box)) oneHopBoxes.push(box);
      }
    };

    const hub = cy.$id(id);
    if (hub.length > 0) collectLabelBox(hub, true);
    cy.nodes(".neighborhood").forEach((n: any) => collectLabelBox(n, true));
    cy.edges(".neighborhood").forEach((e: any) => collectLabelBox(e, false));

    let collisions = 0;
    for (let i = 0; i < oneHopBoxes.length; i += 1) {
      for (let j = i + 1; j < oneHopBoxes.length; j += 1) {
        if (overlaps(oneHopBoxes[i], oneHopBoxes[j])) collisions += 1;
      }
    }

    return {
      hubEntityId: id,
      oneHopNodes,
      twoHopNodes,
      dimmedNodes,
      oneHopVisibleLabels: oneHopBoxes.length,
      oneHopLabelCollisions: collisions,
    };
  }, hubEntityId);

  // Clear focus so subsequent themes start cleanly
  await page.evaluate(() => {
    const ctrl = (window as any).graphViewController;
    const cy = ctrl?.cy;
    if (!cy || cy.destroyed()) return;
    ctrl.applyFocus(null);
    cy.$("node:selected").unselect();
  });
  await page.waitForTimeout(200);

  return snapshot;
}

function renderMarkdown(
  commit: string,
  measures: Record<string, GraphScaleMeasure>,
): string {
  const rows = Object.values(measures).map(
    (m) =>
      `| ${m.size} | ${m.width}px | ${THEMES[m.theme]} | ${m.layoutSettleMs} | ${m.fit.zoom} (${m.fit.lodTier}) | ${m.fit.visibleNodeLabels}/${m.fit.visibleEdgeLabels} | ${m.fit.totalLabelCollisions} | ${m.fit.visibleEdgeDensity} | ${m.zoom1x.visibleNodeLabels}/${m.zoom1x.visibleEdgeLabels} | ${m.zoom1x.totalLabelCollisions} | ${m.focus.oneHopNodes}/${m.focus.twoHopNodes}/${m.focus.dimmedNodes} | ${m.focus.oneHopLabelCollisions} |`,
  );
  return [
    "# Graph Scale Baseline Measurements",
    "",
    `Commit: \`${commit}\``,
    "",
    "| Entities | Width | Theme | Layout/Settle (ms) | Fit Zoom (LOD) | Fit Labels (N/E) | Fit Collisions | Fit Edge Density | 1.0x Labels (N/E) | 1.0x Collisions | Focus (1-hop/2-hop/Dimmed) | Focus 1-hop Collisions |",
    "| ---: | ---: | --- | ---: | --- | --- | ---: | ---: | --- | ---: | --- | ---: |",
    ...rows,
    "",
  ].join("\n");
}

function recordResults(current: Record<string, GraphScaleMeasure>) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const commit = execSync("git rev-parse HEAD").toString().trim();
  const existing: {
    commit?: string;
    measures?: Record<string, GraphScaleMeasure>;
  } = fs.existsSync(JSON_OUT)
    ? JSON.parse(fs.readFileSync(JSON_OUT, "utf8"))
    : {};
  const merged = { ...(existing.measures ?? {}), ...current };
  fs.writeFileSync(
    JSON_OUT,
    `${JSON.stringify({ commit, measures: merged }, null, 2)}\n`,
  );
  fs.writeFileSync(MD_OUT, renderMarkdown(commit, merged));
}

for (const size of GRAPH_SCALE_SIZES) {
  for (const width of SCALE_WIDTHS) {
    test(`graph-scale ${size} entities @${width}px`, async ({ page }) => {
      test.setTimeout(300_000);
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(seedOnboardingComplete);
      await page.addInitScript(() => {
        const getItem = Storage.prototype.getItem;
        Storage.prototype.getItem = function (key: string) {
          return key.startsWith("codex_vault_theme_prompt_")
            ? JSON.stringify({ status: "dismissed", activeMs: 0 })
            : getItem.call(this, key);
        };
      });
      await page.addInitScript(() => {
        (
          globalThis as { __CODEX_PERFORMANCE_CAPTURE__?: boolean }
        ).__CODEX_PERFORMANCE_CAPTURE__ = true;
      });

      await page.goto("/");
      await waitForVaultReady(page);
      const summary = await installClusteredCampaignFixture(page, size);

      // Reload so the app opens the seeded vault cleanly and runs layout
      await page.goto("/");
      await waitForVaultReady(page);
      await skipFrontPage(page);
      await page.locator('[data-testid="graph-canvas"]').waitFor({
        timeout: 30_000,
      });
      const layoutSettleMs = await waitForLayoutSettle(page);
      await hideDebugOverlay(page);

      const batch: Record<string, GraphScaleMeasure> = {};
      for (const theme of SCALE_THEMES) {
        await applyTheme(page, theme);
        await page.evaluate(() => {
          (window as any).graphViewController?.fitNow(40);
        });
        await page.waitForTimeout(400);

        const fit = await measureZoomSnapshot(page);

        // Zoom to 1.0x centered on the hub node
        await page.evaluate((hubId) => {
          const cy = (window as any).graphViewController?.cy;
          if (!cy || cy.destroyed()) return;
          const node = cy.$id(hubId);
          if (node.length === 0) return;
          const pos = node.position();
          cy.viewport({
            zoom: 1,
            pan: {
              x: cy.width() / 2 - pos.x,
              y: cy.height() / 2 - pos.y,
            },
          });
        }, summary.hubEntityId);
        await page.waitForTimeout(300);

        const zoom1x = await measureZoomSnapshot(page);
        const focus = await measureFocusSnapshot(page, summary.hubEntityId);

        const key = `${size}__${width}__${theme}`;
        batch[key] = {
          size,
          width,
          theme,
          entityCount: summary.entityCount,
          edgeCount: summary.edgeCount,
          layoutSettleMs,
          fit,
          zoom1x,
          focus,
        };
        expect(fit.zoom).toBeGreaterThan(0);
      }

      recordResults(batch);
    });
  }
}
