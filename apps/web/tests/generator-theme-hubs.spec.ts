import { test, expect, type Page } from "@playwright/test";

async function expectDocumentTheme(page: Page, theme: string) {
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.dataset.worldTheme),
    )
    .toBe(theme);
}

const themes = [
  { slug: "fantasy", h1: "Fantasy RPG Generators", localStorageId: "fantasy" },
  {
    slug: "cyberpunk",
    h1: "Cyberpunk RPG Generators",
    localStorageId: "cyberpunk",
  },
  { slug: "sci-fi", h1: "Sci-Fi RPG Generators", localStorageId: "scifi" },
  {
    slug: "post-apocalyptic",
    h1: "Post-Apocalyptic RPG Generators",
    localStorageId: "apocalyptic",
  },
  { slug: "modern", h1: "Modern RPG Generators", localStorageId: "modern" },
  {
    slug: "gothic-horror",
    h1: "Gothic Horror RPG Generators",
    localStorageId: "horror",
  },
  { slug: "vampire", h1: "Vampire RPG Generators", localStorageId: "vampire" },
  { slug: "western", h1: "Western RPG Generators", localStorageId: "western" },
];

test.describe("Generator Theme Hubs", () => {
  for (const theme of themes) {
    test(`${theme.slug} hub renders correctly`, async ({ page }) => {
      await page.goto(`/generators/${theme.slug}`);

      await expect(page.getByRole("heading", { level: 1 })).toContainText(
        theme.h1,
      );

      const cards = page.locator("ul > li > a");
      await expect(cards.first()).toBeVisible();
      const count = await cards.count();
      expect(count).toBeGreaterThanOrEqual(6);
    });
  }

  test("fantasy hub has 44 cards including tavern and surprise me", async ({
    page,
  }) => {
    await page.goto("/generators/fantasy");
    const cards = page.locator("ul > li > a");
    await expect(cards.first()).toBeVisible();
    expect(await cards.count()).toBe(44);
    await expect(
      page.getByRole("link", { name: "Tavern Generator" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Surprise Me" })).toBeVisible();
  });

  test("non-fantasy hub has 40 cards including social hub and surprise me", async ({
    page,
  }) => {
    await page.goto("/generators/cyberpunk");
    const cards = page.locator("ul > li > a");
    await expect(cards.first()).toBeVisible();
    expect(await cards.count()).toBe(40);
    await expect(
      page.getByRole("link", { name: "Social Hub Generator" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Surprise Me" })).toBeVisible();
  });

  test("vampire hub has 35 cards including clan generator and surprise me", async ({
    page,
  }) => {
    await page.goto("/generators/vampire");
    const cards = page.locator("ul > li > a");
    await expect(cards.first()).toBeVisible();
    expect(await cards.count()).toBe(35);
    await expect(
      page.getByRole("link", { name: "Vampire Clan Generator" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Surprise Me" })).toBeVisible();
  });

  test("gothic-horror hub has 35 cards without vampire clan and includes surprise me", async ({
    page,
  }) => {
    await page.goto("/generators/gothic-horror");
    const cards = page.locator("ul > li > a");
    await expect(cards.first()).toBeVisible();
    expect(await cards.count()).toBe(35);
    await expect(
      page.getByRole("link", { name: "Dark Fantasy Faction Generator" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Vampire Clan Generator" }),
    ).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Surprise Me" })).toBeVisible();
  });

  test("visiting a hub applies its theme immediately", async ({ page }) => {
    await page.goto("/generators/cyberpunk");
    await expectDocumentTheme(page, "cyberpunk");
  });

  test("card click keeps the genre theme and navigates", async ({ page }) => {
    await page.goto("/generators/cyberpunk", { waitUntil: "networkidle" });

    await expectDocumentTheme(page, "cyberpunk");

    const firstCard = page.locator("ul > li > a").first();
    const href = await firstCard.getAttribute("href");

    await firstCard.click();

    await expect(page).toHaveURL(
      new RegExp(href!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"),
      { timeout: 15000 },
    );
    await expectDocumentTheme(page, "cyberpunk");
  });

  test("unknown theme returns 404", async ({ page }) => {
    // steampunk became a real theme hub after this test was written; use a
    // slug that will never be one instead of pinning to that history.
    const res = await page.goto("/generators/not-a-real-theme");
    expect(res?.status()).toBe(404);
  });

  test("theme hub index shows Browse by Theme section", async ({ page }) => {
    await page.goto("/generators");
    await expect(
      page.getByRole("heading", { name: "Browse by Theme" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Fantasy Hub" })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Gothic Horror Hub" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Vampire Hub" })).toBeVisible();
  });
});
