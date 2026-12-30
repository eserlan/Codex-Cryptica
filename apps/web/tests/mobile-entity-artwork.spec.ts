import { test, expect, type Page } from "@playwright/test";
import { setupVaultPage } from "./test-helpers";

async function openWithArtwork(page: Page, width: number, height: number) {
  await setupVaultPage(page);
  await page.evaluate(
    async ([w, h]) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d")!;
      const sky = ctx.createLinearGradient(0, 0, w, h);
      sky.addColorStop(0, "#d9a066");
      sky.addColorStop(1, "#2b4a5e");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
      const url = canvas.toDataURL("image/png");
      const vault = (window as any).vault;
      vault.resolveImageUrl = async () => url;
      await vault.createEntity("location", "Winebridge District", {
        id: "winebridge",
        content: "Wine merchants and bridges.",
        image: "images/winebridge.png",
      });
      (window as any).uiStore.openZenMode("winebridge");
    },
    [width, height],
  );
  const modal = page.getByTestId("zen-mode-modal");
  const picture = modal.getByRole("button", { name: "View full size image" });
  await expect(picture).toBeEnabled();
  await expect
    .poll(() =>
      picture
        .locator("img")
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(width);
  return { modal, picture };
}

for (const width of [320, 360, 390, 430]) {
  test(`landscape artwork fills a ${width}px phone at its own shape`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const { modal, picture } = await openWithArtwork(page, 900, 600);

    // The view draws a 1px frame of its own, so measure the space inside it.
    const scroller = modal.getByTestId("zen-mobile-scroll-container");
    const available = await scroller.evaluate((el) => el.clientWidth);
    expect(available).toBeGreaterThanOrEqual(width - 2);
    await expect
      .poll(async () => (await picture.boundingBox())!.width)
      .toBeCloseTo(available, 0);
    const box = (await picture.boundingBox())!;
    expect(box.width / box.height).toBeCloseTo(1.5, 1);

    expect(
      await scroller.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);

    const edit = modal.getByRole("button", { name: "Edit image" });
    const editBox = (await edit.boundingBox())!;
    expect(editBox.width).toBeCloseTo(44, 0);
    expect(editBox.height).toBeCloseTo(44, 0);
    expect(editBox.y).toBeGreaterThanOrEqual(box.y);
    expect(editBox.x + editBox.width).toBeLessThanOrEqual(width);
  });
}

test("editing and viewing the picture stay separate on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const { modal, picture } = await openWithArtwork(page, 900, 600);
  const lightbox = page.getByRole("dialog", { name: "Image View" });

  const edit = modal.getByRole("button", { name: "Edit image" });
  await edit.focus();
  await page.keyboard.press("Enter");
  await expect(lightbox).toBeHidden();
  await expect(
    modal.getByRole("menuitem", { name: "Replace image" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal.getByRole("menuitem")).toHaveCount(0);
  await expect(edit).toBeFocused();

  await picture.click({ position: { x: 60, y: 120 } });
  await expect(lightbox).toBeVisible();
});

for (const [name, w, h] of [
  ["portrait", 768, 1024],
  ["tall", 500, 1000],
  ["square", 800, 800],
] as const) {
  test(`${name} artwork is framed at its own shape on a phone`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { modal, picture } = await openWithArtwork(page, w, h);

    // Half of 844 is 422; a square one is held back by the page margins.
    const expectedWidth = Math.min((422 * w) / h, 390 - 2 - 32);
    await expect
      .poll(async () => (await picture.boundingBox())!.width)
      .toBeCloseTo(expectedWidth, 0);
    const box = (await picture.boundingBox())!;
    expect(box.width / box.height).toBeCloseTo(w / h, 1);
    expect(box.x + box.width / 2).toBeCloseTo(195, 0);

    const edit = (await modal
      .getByRole("button", { name: "Edit image" })
      .boundingBox())!;
    expect(edit.x).toBeGreaterThanOrEqual(box.x);
    expect(edit.x + edit.width).toBeLessThanOrEqual(box.x + box.width);
    await expect(modal.getByTestId("entity-main-text")).toBeInViewport();
  });
}

test("desktop keeps the square frame and the labelled button", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { modal, picture } = await openWithArtwork(page, 900, 600);

  const box = (await picture.boundingBox())!;
  expect(box.width).toBeCloseTo(box.height, 0);
  const edit = (await modal
    .getByRole("button", { name: "Edit image" })
    .boundingBox())!;
  expect(edit.width).toBeGreaterThan(80);
});
