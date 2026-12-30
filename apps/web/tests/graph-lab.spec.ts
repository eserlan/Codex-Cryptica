import { expect, test, type Page } from "@playwright/test";

/** Opens the demo vault, then moves to the lab without reloading it away. */
async function openLab(page: Page) {
  await page.goto("/?demo=fantasy");
  await expect(
    page.getByText("Demo mode", { exact: false }).first(),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("7 notes", { exact: false }).first()).toBeVisible(
    {
      timeout: 30_000,
    },
  );
  await page.evaluate(() => {
    const link = document.createElement("a");
    link.href = "/graph-lab";
    document.body.append(link);
    link.click();
  });
  const experiment = page.getByRole("button", { name: "Experiment" });
  await expect(experiment).toHaveAttribute("aria-pressed", "false");
}

/** Opens the page that compares ways to draw and lay out a graph. */
async function openExperiment(page: Page) {
  await openLab(page);
  await expect(page.getByLabel("Drawing")).toHaveCount(0);
  await page.getByRole("button", { name: "Experiment" }).click();
  await expect(page.getByLabel("Drawing")).toBeVisible();
  await expect(page.getByTestId("graph-lab-summary")).toHaveText(
    "7 entities, 7 connections",
    { timeout: 30_000 },
  );
  await expect(page.getByTestId("graph-lab-stats")).toBeVisible({
    timeout: 15_000,
  });
}

/** Searches the graph for a node by looking for the hover card. */
async function findNode(page: Page) {
  const box = (await page.getByTestId("graph-lab-canvas").boundingBox())!;
  for (let y = 60; y < box.height - 60; y += 36) {
    for (let x = 60; x < box.width - 60; x += 36) {
      await page.mouse.move(box.x + x, box.y + y);
      if (await page.getByTestId("graph-tooltip-type").count())
        return { x: box.x + x, y: box.y + y };
    }
  }
  throw new Error("No node found");
}

/** The middle of a node, as `findNode` may stop just beside its outline. */
async function centreOf(page: Page, node: { x: number; y: number }) {
  const centre = { ...node };
  for (const axis of ["x", "y"] as const) {
    const touching: number[] = [];
    for (let step = -60; step <= 60; step += 4) {
      const at = { ...centre, [axis]: centre[axis] + step };
      await page.mouse.move(at.x, at.y);
      if (await page.getByTestId("graph-tooltip-type").count())
        touching.push(at[axis]);
    }
    centre[axis] = (touching[0] + touching.at(-1)!) / 2;
  }
  return centre;
}

/** Waits for the demo's graph and returns where a node is on the page. */
async function placeOf(page: Page, title: string) {
  await page.waitForFunction(() => (window as any).cy?.nodes().length === 7);
  await expect(page.getByTestId("graph-canvas")).toHaveClass(/opacity-100/);
  // Selecting moves the camera a moment later, so wait until it rests.
  await page.waitForFunction(async () => {
    const cy = (window as any).cy;
    const place = () => JSON.stringify([cy.zoom(), cy.pan()]);
    const before = place();
    await new Promise((done) => setTimeout(done, 400));
    return !cy.animated() && place() === before;
  });
  const box = (await page.getByTestId("graph-canvas").boundingBox())!;
  const at = await page.evaluate((title) => {
    const node = (window as any).cy
      .nodes()
      .filter((node: any) => node.data("label") === title);
    return { ...node.renderedPosition(), id: node.id() };
  }, title);
  return { x: box.x + at.x, y: box.y + at.y, id: at.id as string };
}

const firstTitle = (page: Page) =>
  page
    .waitForFunction(() => (window as any).cy?.nodes().length === 7)
    .then(() =>
      page.evaluate(
        () => (window as any).cy.nodes().first().data("label") as string,
      ),
    );

test.describe("The main graph drawn with Three.js", () => {
  test("selects, opens the menu and drags like the main graph", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const errors: string[] = [];
    page.on("console", (message) => {
      if (/THREE|Graph Init/.test(message.text())) errors.push(message.text());
    });
    await openLab(page);
    await expect(page.locator("[data-graph-drawing=three]")).toBeVisible();
    await expect(page.getByTestId("graph-a11y-summary")).toContainText("7");
    const title = await firstTitle(page);

    const before = await placeOf(page, title);
    await page.mouse.move(before.x, before.y);
    await page.mouse.down();
    await page.mouse.move(before.x + 30, before.y + 20, { steps: 4 });
    await page.mouse.move(before.x + 60, before.y + 40, { steps: 4 });
    await page.mouse.up();
    const after = await placeOf(page, title);
    expect(after.x - before.x).toBeCloseTo(60, 0);
    expect(after.y - before.y).toBeCloseTo(40, 0);

    await page.mouse.click(after.x, after.y);
    await expect(page.getByTestId("graph-a11y-announcer")).toContainText(title);

    const selected = await placeOf(page, title);
    await page.mouse.click(selected.x, selected.y, { button: "right" });
    const menu = page.getByRole("menu", { name: "Node actions" });
    await expect(menu.getByText("Set as Central Node")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("draws the graph again after the graphics card drops it", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await openLab(page);
    const node = await placeOf(page, await firstTitle(page));
    const pixels = () =>
      page.screenshot({
        clip: { x: node.x - 4, y: node.y - 4, width: 8, height: 8 },
      });
    const drawn = page.locator("[data-graph-drawing=three] canvas").first();
    await drawn.evaluate(async (canvas: HTMLCanvasElement) => {
      const lose = canvas
        .getContext("webgl2")!
        .getExtension("WEBGL_lose_context")!;
      const lost = new Promise((done) =>
        canvas.addEventListener("webglcontextlost", done, { once: true }),
      );
      lose.loseContext();
      await lost;
      (canvas as any).restore = () => lose.restoreContext();
    });
    const empty = await pixels();
    await drawn.evaluate((canvas) => (canvas as any).restore());
    await expect.poll(async () => (await pixels()).equals(empty)).toBe(false);
  });

  test("falls back to Cytoscape's drawing without WebGL", async ({ page }) => {
    test.setTimeout(60_000);
    await page.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        type: string,
        ...rest: unknown[]
      ) {
        return /webgl/.test(type)
          ? null
          : (real as any).call(this, type, ...rest);
      } as typeof real;
    });
    await openLab(page);
    await placeOf(page, await firstTitle(page));
    await expect(page.locator("[data-graph-drawing=three]")).toHaveCount(0);
    await expect(
      page.getByTestId("graph-canvas").locator("[data-id=layer2-node]"),
    ).toBeVisible();
  });
});

test.describe("Graph lab experiment", () => {
  test("shows the vault with the graph's hover card and menu", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await openExperiment(page);
    await page.getByRole("button", { name: "Pause layout" }).click();
    const node = await findNode(page);

    await page.mouse.click(node.x, node.y, { button: "right" });
    const menu = page.getByRole("menu", { name: "Node actions" });
    await expect(menu).toBeVisible();
    await expect(menu.getByText("Change Category")).toBeVisible();
    await expect(menu.getByText("Set as Central Node")).toHaveCount(0);

    await menu.getByRole("menuitem", { name: "Open in Zen Mode" }).click();
    await expect(page.getByTestId("zen-mode-modal")).toBeVisible();
  });

  test("draws entries in place when the layout never runs", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await openExperiment(page);
    await page.getByRole("button", { name: "Pause layout" }).click();
    for (const drawing of ["cytoscape", "three"])
      await page.getByLabel("Drawing").selectOption(drawing);
    const node = await centreOf(page, await findNode(page));
    const box = (await page.getByTestId("graph-lab-canvas").boundingBox())!;
    await page.mouse.move(box.x + 5, box.y + 5);
    await expect(page.getByTestId("graph-tooltip-type")).toHaveCount(0);
    // Hover cards trail the pointer, so the middle may be some pixels off.
    const pixels = ({ x, y }: { x: number; y: number }) =>
      page.screenshot({
        clip: { x: x - 16, y: y - 16, width: 32, height: 32 },
      });
    const empty = await pixels({ x: box.x + 24, y: box.y + 24 });
    await expect
      .poll(async () => (await pixels(node)).equals(empty))
      .toBe(false);
  });

  test("draws and measures with every combination", async ({ page }) => {
    test.setTimeout(60_000);
    const errors: string[] = [];
    page.on("console", (message) => {
      if (/GraphLab|THREE/.test(message.text())) errors.push(message.text());
    });
    await openExperiment(page);
    for (const drawing of ["three", "cytoscape"]) {
      await page.getByLabel("Drawing").selectOption(drawing);
      await expect(page.getByTestId("graph-lab-stats")).toBeVisible();
    }
    await page
      .getByRole("combobox", { name: /^Layout/ })
      .selectOption("typescript");
    await page.getByRole("button", { name: "Measure speed" }).click();
    const results = page.getByTestId("graph-lab-results");
    await expect(results).toContainText("Cytoscape", { timeout: 15_000 });
    await expect(results).toContainText("Time to select");
    expect(errors).toEqual([]);
  });
});
