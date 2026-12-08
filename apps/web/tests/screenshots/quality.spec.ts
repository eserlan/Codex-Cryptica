import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { THEMES, type ThemeId } from "../../scripts/screenshots/matrix";
import {
  MIN_TARGET,
  MIN_TEXT_PX,
  QUALITY_SURFACES,
  QUALITY_WIDTHS,
  compareMeasures,
  mergeBaseline,
  qualityKey,
  renderQualityTable,
  type Baseline,
  type Measures,
  type QualitySurface,
  type QualityWidth,
} from "../../scripts/screenshots/quality";
import {
  applyTheme,
  hideDebugOverlay,
  prepareApp,
  settleGraph,
} from "./helpers";

/**
 * Measures each surface and fails when a count is higher than the committed
 * baseline (#5522). `QUALITY_UPDATE=1` writes the run into the baseline.
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASELINE = path.resolve(
  HERE,
  "../../scripts/screenshots/quality-baseline.json",
);
const OUT_DIR = path.resolve(process.env.SHOT_OUT ?? "screenshots-out");
const UPDATE = process.env.QUALITY_UPDATE === "1";
const ENTITY = { id: "mira-vale", name: "Mira Vale" };

const readBaseline = (): Baseline =>
  fs.existsSync(BASELINE)
    ? JSON.parse(fs.readFileSync(BASELINE, "utf8"))
    : { commit: "", measures: {} };

async function openSurface(
  page: Page,
  surface: QualitySurface,
  width: QualityWidth,
) {
  if (surface.open === "entity-panel") {
    await page.evaluate((id) => {
      (window as any).vault.selectedEntityId = id;
    }, ENTITY.id);
  }
  if (surface.open === "entity-full") {
    await page.getByText(ENTITY.name, { exact: true }).first().click();
  }
  if (surface.open === "settings") {
    if (width === 1440) {
      await page.getByTestId("settings-button").click();
    } else {
      await page.getByTestId("activity-bar-utilities").click();
      await page.getByTestId("utility-settings").click();
    }
  }
  await page.locator(surface.proof).first().waitFor({ timeout: 20_000 });
}

/** DOM counts for one surface. Runs in the page. */
function countInPage(args: {
  scope?: string;
  minTarget: number;
  minText: number;
}) {
  const root = args.scope ? document.querySelector(args.scope)! : document.body;
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    if (r.bottom <= 0 || r.right <= 0) return false;
    if (r.top >= innerHeight || r.left >= innerWidth) return false;
    if (el.closest(".sr-only, [inert]")) return false;
    return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  };
  const hit = (x: number, y: number) =>
    document.elementFromPoint(
      Math.min(innerWidth - 1, Math.max(0, x)),
      Math.min(innerHeight - 1, Math.max(0, y)),
    );
  const owns = (el: Element, other: Element | null) =>
    !!other && (el.contains(other) || other.contains(el));
  /** How many of five points on the element hit something unrelated. */
  const blockedPoints = (el: Element) => {
    const r = el.getBoundingClientRect();
    return [
      [0.5, 0.5],
      [0.2, 0.5],
      [0.8, 0.5],
      [0.5, 0.2],
      [0.5, 0.8],
    ].filter(
      ([fx, fy]) => !owns(el, hit(r.x + r.width * fx, r.y + r.height * fy)),
    ).length;
  };
  /** False when most of the element is scrolled or clipped out of sight. */
  const mostlyInView = (el: Element) => {
    const r = el.getBoundingClientRect();
    let [left, top] = [Math.max(r.left, 0), Math.max(r.top, 0)];
    let right = Math.min(r.right, innerWidth);
    let bottom = Math.min(r.bottom, innerHeight);
    for (let node = el; node.parentElement; node = node.parentElement) {
      if (getComputedStyle(node).position === "fixed") break;
      const box = node.parentElement.getBoundingClientRect();
      const s = getComputedStyle(node.parentElement);
      if (s.overflowX !== "visible") {
        left = Math.max(left, box.left);
        right = Math.min(right, box.right);
      }
      if (s.overflowY !== "visible") {
        top = Math.max(top, box.top);
        bottom = Math.min(bottom, box.bottom);
      }
    }
    const area = Math.max(0, right - left) * Math.max(0, bottom - top);
    return area >= (r.width * r.height) / 2;
  };
  /** A dialog's backdrop fills the screen and is meant to lie underneath. */
  const isBackdrop = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width >= innerWidth && r.height >= innerHeight;
  };
  const all = [...root.querySelectorAll("*")];
  const texts = all.filter(
    (el) =>
      [...el.childNodes].some(
        (n) => n.nodeType === 3 && n.textContent!.trim(),
      ) &&
      shown(el) &&
      blockedPoints(el) < 5,
  );
  const controls = [
    ...root.querySelectorAll(
      "button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab]",
    ),
  ].filter(shown);
  const reachable = controls.filter((el) => blockedPoints(el) < 5);

  const inRunningText = (el: Element) =>
    el.tagName === "A" &&
    getComputedStyle(el).display === "inline" &&
    !!el.parentElement &&
    [...el.parentElement.childNodes].some(
      (n) => n.nodeType === 3 && n.textContent!.trim(),
    );
  const smallTargets = reachable.filter((el) => {
    if (inRunningText(el)) return false;
    // A wrapping label is part of a checkbox's or radio's target.
    const target = el.tagName === "INPUT" ? (el.closest("label") ?? el) : el;
    const r = target.getBoundingClientRect();
    return r.width < args.minTarget || r.height < args.minTarget;
  }).length;

  const smallText = texts.filter(
    (el) => parseFloat(getComputedStyle(el).fontSize) < args.minText,
  ).length;

  const capsControls = reachable.filter((el) =>
    [el, ...el.querySelectorAll("*")].some(
      (node) =>
        [...node.childNodes].some(
          (n) => n.nodeType === 3 && /[a-z]/i.test(n.textContent ?? ""),
        ) && getComputedStyle(node).textTransform === "uppercase",
    ),
  ).length;

  const cut = texts.filter((el) => {
    const s = getComputedStyle(el);
    const lineClamp = s.getPropertyValue("-webkit-line-clamp");
    // An ellipsis or line clamp says text is shortened, each on its own axis.
    const clamped = lineClamp !== "" && lineClamp !== "none";
    const cutAcross =
      el.scrollWidth > el.clientWidth + 1 &&
      s.overflowX !== "visible" &&
      s.textOverflow !== "ellipsis";
    // Font metrics alone spill a few pixels; losing half a line is a cut.
    const line = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.2;
    const cutDown =
      el.scrollHeight - el.clientHeight >= line / 2 &&
      s.overflowY !== "visible";
    return el.clientWidth > 0 && !clamped && (cutAcross || cutDown);
  }).length;
  const measurer = document.createElement("canvas").getContext("2d")!;
  const cutPlaceholders = reachable.filter((el) => {
    if (!(el instanceof HTMLInputElement) || !el.placeholder || el.value)
      return false;
    const s = getComputedStyle(el);
    measurer.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    // Not clientWidth: for a search input Chromium already leaves padding out.
    const room =
      el.getBoundingClientRect().width -
      parseFloat(s.borderLeftWidth) -
      parseFloat(s.borderRightWidth) -
      parseFloat(s.paddingLeft) -
      parseFloat(s.paddingRight);
    return measurer.measureText(el.placeholder).width > room + 1;
  }).length;

  // Three or more sample points hit something unrelated.
  const coveredControls = controls.filter(
    (el) => !isBackdrop(el) && mostlyInView(el) && blockedPoints(el) >= 3,
  ).length;

  // Graph names are painted on a canvas, so ask the graph where they are.
  let coveredNodes = 0;
  let smallNames = 0;
  const cy = (window as any).graphViewController?.cy;
  const graph = document.querySelector('[data-testid="graph-view-root"]');
  if (!args.scope && graph && cy && !cy.destroyed()) {
    const origin = cy.container().getBoundingClientRect();
    const boxes = [...graph.querySelectorAll("button")]
      .filter(shown)
      .map((b) => b.getBoundingClientRect());
    coveredNodes = cy.nodes().filter((node: any) => {
      const n = node.renderedBoundingBox({ includeLabels: true });
      return boxes.some(
        (b) =>
          origin.x + n.x1 < b.right &&
          origin.x + n.x2 > b.left &&
          origin.y + n.y1 < b.bottom &&
          origin.y + n.y2 > b.top,
      );
    }).length;

    smallNames = cy.nodes().filter((node: any) => {
      if (!node.visible() || !node.style("label")) return false;
      if (!node.effectiveOpacity() || !node.numericStyle("text-opacity"))
        return false;
      // The size on screen follows the zoom; the graph paints nothing below
      // its own minimum.
      const size = node.numericStyle("font-size") * cy.zoom();
      if (size < node.numericStyle("min-zoomed-font-size")) return false;
      if (size >= args.minText) return false;
      const n = node.renderedBoundingBox({
        includeNodes: false,
        includeLabels: true,
        includeOverlays: false,
      });
      return (
        origin.x + n.x1 < innerWidth &&
        origin.x + n.x2 > 0 &&
        origin.y + n.y1 < innerHeight &&
        origin.y + n.y2 > 0
      );
    }).length;
  }

  return {
    smallTargets,
    smallText: smallText + smallNames,
    capsControls,
    cutText: cut + cutPlaceholders,
    coveredControls,
    coveredNodes,
    sideScroll: document.documentElement.scrollWidth > innerWidth ? 1 : 0,
  };
}

async function measure(
  page: Page,
  surface: QualitySurface,
  width: QualityWidth,
): Promise<Measures> {
  const counts = await page.evaluate(countInPage, {
    scope: surface.scope,
    minTarget: MIN_TARGET[width],
    minText: MIN_TEXT_PX,
  });
  let axe = new AxeBuilder({ page }).withTags([
    "wcag2a",
    "wcag2aa",
    "wcag21a",
    "wcag21aa",
  ]);
  if (surface.scope) axe = axe.include(surface.scope);
  const { violations } = await axe.analyze();
  const nodes = (contrast: boolean) =>
    violations
      .filter((v) => (v.id === "color-contrast") === contrast)
      .reduce((sum, v) => sum + v.nodes.length, 0);
  return { ...counts, contrast: nodes(true), otherViolations: nodes(false) };
}

const RESULTS = path.join(OUT_DIR, "quality.json");

test("quality counters find covered controls and vertical clipping only", async ({
  page,
}) => {
  await page.setContent(`
      <style>
        #covered {
          z-index: 1;
          position: absolute;
          left: 0;
          top: 0;
          width: 100px;
          height: 40px;
        }
        #cover {
          z-index: 1;
          position: absolute;
          left: 0;
          top: 0;
          width: 100px;
          height: 40px;
          background: white;
        }
        #backdrop {
          position: fixed;
          inset: 0;
          width: 100%;
          height: 100%;
        }
        #dialog {
          position: fixed;
          inset: 0;
          background: white;
        }
        #scroller {
          position: absolute;
          left: 0;
          top: 100px;
          width: 100px;
          height: 40px;
          overflow: auto;
          z-index: 1;
        }
        #scroller div {
          height: 60px;
        }
        #clipped-ellipsis {
          position: absolute;
          left: 240px;
          top: 0;
          width: 100px;
          height: 20px;
          overflow: hidden;
          text-overflow: ellipsis;
          line-height: 20px;
        }
        #truncated {
          position: absolute;
          left: 120px;
          top: 60px;
          width: 100px;
          height: 20px;
          overflow: hidden;
          white-space: nowrap;
          text-overflow: ellipsis;
          line-height: 20px;
        }
        #snug {
          position: absolute;
          left: 240px;
          top: 60px;
          width: 100px;
          height: 20px;
          overflow: hidden;
          font-size: 24px;
          line-height: 24px;
        }
        #clipped {
          z-index: 1;
          position: absolute;
          left: 120px;
          top: 0;
          width: 100px;
          height: 20px;
          overflow-y: hidden;
          line-height: 20px;
        }
      </style>
      <button id="backdrop">Backdrop</button>
      <div id="dialog"></div>
      <div id="scroller"><div></div><button>Scrolled away</button></div>
      <button id="covered">Covered</button>
      <div id="cover"></div>
      <div id="clipped">This text wraps onto another line and is clipped.</div>
      <div id="clipped-ellipsis">This one has an ellipsis style but is cut below.</div>
      <div id="truncated">An honest single line ending in an ellipsis.</div>
      <div id="snug">Tight</div>
      <style>
        input {
          position: absolute;
          left: 360px;
          width: 200px;
          padding: 0 60px;
          font: 14px monospace;
        }
      </style>
      <input type="search" style="top: 0" placeholder="Fits" />
      <input type="search" style="top: 60px" placeholder="Much too long to fit" />
    `);

  const counts = await page.evaluate(countInPage, {
    minTarget: 44,
    minText: 12,
  });
  expect(counts.coveredControls).toBe(1);
  expect(counts.cutText).toBe(3);
});

test("quality counters count graph names painted under the text minimum", async ({
  page,
}) => {
  await page.setContent(
    `<div data-testid="graph-view-root" style="width: 400px; height: 300px"></div>`,
  );
  // The graph paints names on a canvas, so stand in for the parts of
  // Cytoscape the counter asks.
  await page.evaluate(() => {
    const node = (over: Record<string, unknown> = {}) => {
      const n = {
        label: "Mira Vale",
        fontSize: 10,
        textOpacity: 1,
        visible: true,
        opacity: 1,
        x: 10,
        ...over,
      };
      const numeric: Record<string, number> = {
        "font-size": n.fontSize as number,
        "min-zoomed-font-size": 8,
        "text-opacity": n.textOpacity as number,
      };
      return {
        visible: () => n.visible,
        effectiveOpacity: () => n.opacity as number,
        style: () => n.label,
        numericStyle: (name: string) => numeric[name],
        renderedBoundingBox: () => ({
          x1: n.x as number,
          y1: 10,
          x2: (n.x as number) + 40,
          y2: 30,
        }),
      };
    };
    const nodes = [
      node(),
      node({ fontSize: 12 }),
      // Either side of the minimum, by less than rounding would keep.
      node({ fontSize: 11.96 }),
      node({ fontSize: 12.04 }),
      // Too small for the graph to paint at all.
      node({ fontSize: 7 }),
      node({ label: "" }),
      node({ textOpacity: 0 }),
      node({ opacity: 0 }),
      node({ visible: false }),
      // Beyond the first screen.
      node({ x: 5_000 }),
    ];
    (window as any).graphZoom = 1;
    (window as any).graphViewController = {
      cy: {
        destroyed: () => false,
        zoom: () => (window as any).graphZoom,
        container: () =>
          document.querySelector('[data-testid="graph-view-root"]'),
        nodes: () => nodes,
      },
    };
  });

  const counts = await page.evaluate(countInPage, {
    minTarget: 44,
    minText: 12,
  });
  expect(counts.smallText).toBe(2);

  // Zoomed in, every painted name reaches the minimum.
  await page.evaluate(() => {
    (window as any).graphZoom = 2;
  });
  const zoomed = await page.evaluate(countInPage, {
    minTarget: 44,
    minText: 12,
  });
  expect(zoomed.smallText).toBe(0);
});

test("quality counters compare target sizes without rounding them", async ({
  page,
}) => {
  const button = (width: number, height: number) =>
    `<button style="display: block; box-sizing: border-box; padding: 0; border: 0; width: ${width}px; height: ${height}px">x</button>`;
  const count = async (width: number, height: number) => {
    await page.setContent(button(width, height));
    const counts = await page.evaluate(countInPage, {
      minTarget: 44,
      minText: 12,
    });
    return counts.smallTargets;
  };

  // Just below, in either direction.
  expect(await count(43.6, 44)).toBe(1);
  expect(await count(44, 43.6)).toBe(1);
  // At and just above.
  expect(await count(44, 44)).toBe(0);
  expect(await count(44.4, 44.4)).toBe(0);
});

/**
 * Written after every test, not at the end: Playwright starts a new worker
 * after a failure, which would drop anything held in memory.
 */
function record(current: Record<string, Measures>) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const before: Record<string, Measures> = fs.existsSync(RESULTS)
    ? JSON.parse(fs.readFileSync(RESULTS, "utf8"))
    : {};
  const all = { ...before, ...current };
  fs.writeFileSync(RESULTS, JSON.stringify(all, null, 2));
  fs.writeFileSync(path.join(OUT_DIR, "quality.md"), renderQualityTable(all));
  if (!UPDATE) return;
  const commit = execSync("git rev-parse --short HEAD").toString().trim();
  fs.writeFileSync(
    BASELINE,
    `${JSON.stringify(mergeBaseline(readBaseline(), current, commit), null, 2)}\n`,
  );
}

for (const surface of QUALITY_SURFACES) {
  for (const width of QUALITY_WIDTHS) {
    test(`quality ${surface.id} @${width}`, async ({ page }) => {
      test.setTimeout(240_000);
      await prepareApp(page, {
        width,
        aiOff: false,
        vault: "small",
        path: surface.path,
      });
      await openSurface(page, surface, width);
      const current: Record<string, Measures> = {};
      for (const theme of Object.keys(THEMES) as ThemeId[]) {
        await applyTheme(page, theme);
        if (surface.id === "graph") await settleGraph(page);
        await page.evaluate(() => document.fonts.ready);
        // Let panel and theme transitions finish.
        await page.waitForTimeout(1_000);
        await hideDebugOverlay(page);
        await expect(page.locator(surface.proof).first()).toBeVisible();
        current[qualityKey(surface.id, width, theme)] = await measure(
          page,
          surface,
          width,
        );
        await page.screenshot({
          path: path.join(
            OUT_DIR,
            `quality__${surface.id}__${theme}__${width}.png`,
          ),
          animations: "disabled",
        });
      }
      record(current);
      if (UPDATE) return;
      const { worse, better } = compareMeasures(
        readBaseline().measures,
        current,
      );
      if (better.length > 0) {
        console.log(`Better than the baseline:\n${better.join("\n")}`);
      }
      expect(worse, "worse than the baseline").toEqual([]);
    });
  }
}
