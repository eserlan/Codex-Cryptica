import http from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { seedEntities, setupVaultPage } from "./test-helpers";

/** Serves a red picture that a page may show but not read. */
async function startPictureHost() {
  const server = http.createServer((_request, response) => {
    response.writeHead(200, { "content-type": "image/svg+xml" });
    response.end(
      '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#ff0000"/></svg>',
    );
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/a.svg`, stop: () => server.close() };
}

test("the main graph is drawn with Three.js and shows restricted pictures", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const host = await startPictureHost();
  try {
    await setupVaultPage(page);
    await seedEntities(page, [
      { title: "Portrait", data: { image: host.url } },
    ]);
    await expect(page.locator("[data-graph-drawing=three]")).toBeVisible();
    await page.waitForFunction(
      (url) => (window as any).cy?.nodes()[0]?.data("resolvedImage") === url,
      host.url,
      { timeout: 30_000 },
    );
    /** The colour in the middle of the node, as drawn on the names' canvas. */
    const middle = () =>
      page.evaluate(async () => {
        const cy = (window as any).cy;
        const { x, y } = cy.nodes()[0].renderedPosition();
        const box = cy.container().getBoundingClientRect();
        return { x: box.x + x, y: box.y + y };
      });
    await expect
      .poll(
        async () => {
          const { x, y } = await middle();
          const shot = await page.screenshot({
            clip: { x: x - 2, y: y - 2, width: 4, height: 4 },
          });
          return page.evaluate(async (png) => {
            const image = new Image();
            image.src = `data:image/png;base64,${png}`;
            await image.decode();
            const canvas = document.createElement("canvas");
            const context = canvas.getContext("2d")!;
            context.drawImage(image, 0, 0);
            return [...context.getImageData(1, 1, 1, 1).data];
          }, shot.toString("base64"));
        },
        { timeout: 15_000 },
      )
      .toEqual([255, 0, 0, 255]);
  } finally {
    host.stop();
  }
});
