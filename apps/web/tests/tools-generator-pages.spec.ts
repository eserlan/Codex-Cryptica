import { test, expect } from "@playwright/test";

/**
 * Canonical `/generators/*` pages that replaced the retired `/tools/*`
 * generator wrappers (#6397).
 *
 * These tests pin that each canonical route declares its own canonical URL,
 * renders its expected title and example draft on mount (without falling back
 * to auto-generation), and can still generate locally.
 */

const CANONICAL_PAGES = [
  { path: "/generators/npc", title: /RPG NPC Generator/ },
  {
    path: "/generators/fantasy-names",
    title: /Fantasy Name Generator/,
  },
  { path: "/generators/quest", title: /RPG Quest Hook Generator/ },
  { path: "/generators/vampire-clan", title: /Vampire Clan Generator/ },
  {
    path: "/generators/nomad-clan",
    title: /Cyberpunk Nomad Clan Generator/,
  },
];

test.describe("Canonical generator pages", () => {
  for (const { path, title } of CANONICAL_PAGES) {
    test(`${path} keeps its canonical and copy`, async ({ page }) => {
      await page.goto(path);

      await expect(page).toHaveTitle(title);
      const canonical = await page
        .locator('link[rel="canonical"]')
        .getAttribute("href");
      expect(canonical).toBe(`https://codexcryptica.com${path}`);

      await expect(page.locator("#generate-button")).toBeVisible();
    });
  }

  test("the consolidated npc and faction routes declare self-canonicals", async ({
    page,
  }) => {
    await page.goto("/generators/npc");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      "https://codexcryptica.com/generators/npc",
    );

    await page.goto("/generators/faction");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      "https://codexcryptica.com/generators/faction",
    );
  });

  test("a canonical generator page can still generate", async ({ page }) => {
    await page.goto("/generators/vampire-clan");
    await page.locator("#generate-button").click();

    // Local generation, no AI and no account.
    await expect(page.locator("#copy-markdown-btn")).toBeVisible({
      timeout: 20000,
    });
  });
});

test.describe("Generator pages show an example draft on load", () => {
  /**
   * Regression guard: each canonical generator page backed by `slugDrafts`
   * must land on its fixed example draft on mount rather than falling back to
   * auto-generation (which replaces the above-the-fold example and disables
   * Generate while it runs).
   */
  const EXPECTED_TITLES: Record<string, string> = {
    "/generators/npc": "Mara Reed",
    "/generators/fantasy-names": "Generic Fantasy Names",
    "/generators/quest": "The Millrace Ultimatum",
    "/generators/vampire-clan": "House of the Glass Lantern",
    "/generators/nomad-clan": "Dustborn Convoy",
    "/generators/faction": "The Iron Syndicate",
  };

  for (const [path, title] of Object.entries(EXPECTED_TITLES)) {
    test(`${path} lands on its example, not a spinner`, async ({ page }) => {
      await page.goto(path);

      if (path === "/generators/fantasy-names") {
        await page
          .locator("summary")
          .filter({ hasText: "See example names with notes" })
          .click();
      }

      // The deterministic guard. An on-mount generation produces a random
      // title; the fixture's is fixed.
      await expect(page.locator("#copy-markdown-btn")).toBeVisible({
        timeout: 15000,
      });
      await expect(page.getByText(title).first()).toBeVisible();

      // Secondary, and cheap: the primary action is usable straight away. Short
      // explicit timeout, because the default would wait out exactly the
      // generation this is meant to rule out.
      await expect(page.locator("#generate-button")).toBeEnabled({
        timeout: 500,
      });
    });
  }
});
