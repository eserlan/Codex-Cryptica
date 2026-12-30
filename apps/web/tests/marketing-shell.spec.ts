import { test, expect, type Page } from "@playwright/test";

/**
 * The public shell (chunk 9 phase 2).
 *
 * Before it existed, `(marketing)/+layout.svelte` rendered nothing shared and
 * 10 of 30 public pages had no chrome at all. These tests pin the two things
 * that regress silently: that every public page has exactly one of each
 * landmark, and that onward navigation is reachable on a phone.
 */

const SHELL_PAGES = [
  "/generators",
  "/blog",
  "/tools",
  "/features",
  "/generators/npc",
  "/responsible-ai-worldbuilding",
  "/free-rpg-campaign-manager",
  "/migrations",
  "/import/obsidian-vault",
];

const landmarkCounts = (page: Page) =>
  page.evaluate(() => ({
    footers: document.querySelectorAll("footer").length,
    mains: document.querySelectorAll("main").length,
    wordmarks: document.querySelectorAll('[data-testid="shell-wordmark"]')
      .length,
  }));

test.describe("Public shell", () => {
  for (const path of SHELL_PAGES) {
    test(`${path} renders the shell exactly once`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByTestId("shell-wordmark")).toBeVisible();

      // The banner is asserted by role rather than by counting <header> tags:
      // several pages open their content with a page-level <header>, which is
      // legitimate and carries no landmark role because it sits inside <main>.
      // Only the shell's own header, a sibling of <main>, is the banner — so
      // this is what catches a layout reintroducing a second one.
      await expect(page.getByRole("banner")).toHaveCount(1);

      // One landmark each: the old per-page footers and the SEO layouts'
      // duplicate headers are gone, and no page nests its own <main>.
      expect(await landmarkCounts(page)).toEqual({
        footers: 1,
        mains: 1,
        wordmarks: 1,
      });
    });
  }

  test("Generators and Explore are directly reachable on a phone and Explore covers Features (#3140)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/generators");

    const generators = page.getByTestId("shell-generators-link");
    await expect(generators).toBeVisible();
    await expect(generators).toHaveAttribute("href", "/generators");

    const explore = page.getByTestId("shell-explore-link");
    await expect(explore).toBeVisible();
    await expect(explore).toHaveAttribute("href", "/explore");

    // The old hamburger was another miniature site directory. Mobile now has
    // two clear onward-navigation actions instead — the strongest direct use
    // entry point, and the way into everything else.
    await expect(page.getByTestId("shell-menu-toggle")).toHaveCount(0);
    await expect(page.getByTestId("shell-mobile-nav")).toHaveCount(0);

    // Anything removed from that mobile directory must remain reachable from
    // Explore. Features was the one destination missing from the hub.
    await explore.click();
    await expect(page).toHaveURL(/\/explore$/);
    // Not `exact: true`: the link's accessible name includes its summary
    // text alongside the "Features" heading.
    await expect(page.getByRole("link", { name: /^Features\b/ })).toBeVisible();
  });

  test("the header CTA keeps its campaign attribution", async ({ page }) => {
    await page.goto("/generators/npc");
    const href = await page.getByTestId("shell-cta").getAttribute("href");
    // Pinned because attribution reporting is built on these values.
    expect(href).toContain("utm_source=generator-header-cta");
    expect(href).toContain("utm_campaign=seo-funnel");
  });
});

test.describe("Public header on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  const scrollBy = async (page: Page, y: number) => {
    await page.mouse.move(195, 500);
    for (let i = 0; i < 6; i++) {
      await page.mouse.wheel(0, y / 6);
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(500);
  };
  /** Scrolls down until the header is gone; the first tries may come before the
   *  page's code has loaded. */
  const scrollHeaderAway = (page: Page) =>
    expect(async () => {
      await scrollBy(page, 300);
      await expect(page.getByTestId("shell-header")).not.toBeInViewport({
        timeout: 200,
      });
    }).toPass({ timeout: 20_000 });
  /** Where the text sits on the page, whatever the scroll position. */
  const textTop = (page: Page) =>
    page.evaluate(
      () =>
        document.querySelector("main")!.getBoundingClientRect().top +
        window.scrollY,
    );

  test("slides away while reading and returns, without moving the text", async ({
    page,
  }) => {
    await page.goto("/features");
    const header = page.getByTestId("shell-header");
    await expect(header).toBeInViewport();
    const before = await textTop(page);

    await scrollHeaderAway(page);
    expect(await textTop(page)).toBeCloseTo(before, 0);

    await scrollBy(page, -120);
    await expect(header).toBeInViewport();
    expect(await textTop(page)).toBeCloseTo(before, 0);
  });

  test("returns for the keyboard and for a new page", async ({ page }) => {
    await page.goto("/features");
    const header = page.getByTestId("shell-header");
    await scrollHeaderAway(page);
    await page.getByTestId("shell-cta").focus();
    await expect(header).toBeInViewport();

    await page.getByTestId("shell-cta").blur();
    await scrollHeaderAway(page);
    await page.locator("footer a[href$='/terms']").first().click();
    await expect(page).toHaveURL(/\/terms$/);
    await expect(header).toBeInViewport();
  });

  test("stays in place on a wider screen", async ({ page }) => {
    await page.goto("/features");
    await scrollHeaderAway(page);
    await page.setViewportSize({ width: 820, height: 1000 });
    await scrollBy(page, 300);
    await expect(page.getByTestId("shell-header")).toBeInViewport();
  });
});
