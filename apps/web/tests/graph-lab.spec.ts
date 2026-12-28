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
  await expect(experiment).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByLabel("Drawing")).toBeHidden();
  await expect(page.getByTestId("graph-lab-summary")).toHaveCount(0);
  await experiment.click();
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

test.describe("Graph lab", () => {
  test("shows the vault with the graph's hover card and menu", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await openLab(page);
    await page.getByRole("button", { name: "Pause layout" }).click();
    await page.getByRole("button", { name: "Experiment" }).click();
    await expect(page.getByTestId("graph-lab-summary")).toHaveCount(0);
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
    await openLab(page);
    await page.getByRole("button", { name: "Pause layout" }).click();
    for (const drawing of ["cytoscape", "three"])
      await page.getByLabel("Drawing").selectOption(drawing);
    const node = await centreOf(page, await findNode(page));
    const box = (await page.getByTestId("graph-lab-canvas").boundingBox())!;
    await page.mouse.move(box.x + 5, box.y + 5);
    await expect(page.getByTestId("graph-tooltip-type")).toHaveCount(0);
    const pixels = ({ x, y }: { x: number; y: number }) =>
      page.screenshot({ clip: { x, y, width: 4, height: 4 } });
    const empty = await pixels({ x: box.x + 5, y: box.y + 5 });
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
    await openLab(page);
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
