import { expect, test, type Page } from "@playwright/test";
import { mockHostPeer } from "./mock-host-peer";
import { coveredPoints, setSidebars } from "./vtt-helpers";

const GRAPH = {
  version: 1,
  entities: {
    peak: {
      id: "peak",
      title: "Shared Mountain",
      type: "location",
      content: "A tall mountain.",
      connections: [],
    },
  },
  assets: {},
  defaultVisibility: "visible",
  sharedMode: true,
};

async function joinAsPlayer(page: Page, path = "/") {
  await page.addInitScript(() =>
    localStorage.setItem("codex_mobile_graph_coach_marks_seen", "true"),
  );
  await page.goto(`${path}?shareId=p2p-mock-peer-host`);
  await page.waitForFunction(() => !!(window as any).uiStore);
  await page.evaluate(() => (window as any).uiStore.setGuestUsername("Rin"));
  await page.waitForFunction(
    () => Object.keys((window as any).vault?.entities ?? {}).length === 1,
  );
}

const sent = (page: Page) =>
  page.evaluate(() =>
    JSON.parse(sessionStorage.getItem("sentToHost") ?? "[]").map(
      (m: { type: string }) => m.type,
    ),
  );

/** Shows the player a map with the table on, which hides the shell. */
const startTable = (page: Page, name = "The Keep") =>
  page.evaluate(async (name) => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { mapSession } = await load("/src/lib/stores/map-session.svelte.ts");
    const { mapStore } = await load("/src/lib/stores/map.svelte.ts");
    // A guest's maps come from the guest store.
    const { guestVault } = await load("/src/lib/stores/guest-vault.svelte.ts");
    guestVault.maps = [
      {
        id: "keep",
        name,
        assetPath: "",
        dimensions: { width: 1200, height: 800 },
        pins: [],
      },
    ];
    mapStore.selectMap("keep");
    mapSession.vttEnabled = true;
  }, name);

/** Reachable controls that Search and Leave sit on top of. */
const overlapped = (page: Page) =>
  page.getByTestId("live-player-controls").evaluate((own) => {
    const a = own.getBoundingClientRect();
    const meets = (b: DOMRect) =>
      b.width > 0 &&
      a.left < b.right &&
      b.left < a.right &&
      a.top < b.bottom &&
      b.top < a.bottom;
    // Reachable means on top once Search and Leave are out of the way, so a
    // control that another panel already covers does not count.
    const reachable = (el: Element) => {
      const r = el.getBoundingClientRect();
      return el.contains(
        document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
      );
    };
    own.style.visibility = "hidden";
    const found = [
      ...document.querySelectorAll<HTMLElement>("button, input, select"),
    ]
      .filter((el) => !own.contains(el) && el.checkVisibility())
      .filter((el) => meets(el.getBoundingClientRect()) && reachable(el))
      .map((el) => el.getAttribute("aria-label") ?? el.textContent?.trim());
    own.style.visibility = "";
    return found;
  });

/** The topmost element at the control's centre is the control itself. */
const uncovered = (page: Page, testId: string) =>
  page.getByTestId(testId).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(
      document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
    );
  });

for (const viewport of [
  { width: 360, height: 740 },
  { width: 1440, height: 900 },
]) {
  test.describe(`live player at ${viewport.width}px (#5461)`, () => {
    test.use({ viewport });

    test.beforeEach(async ({ page }) => {
      await mockHostPeer(page, GRAPH);
    });

    test("searches and leaves from the shell", async ({ page }) => {
      await joinAsPlayer(page);
      const leave = page.getByTestId("leave-session-button");

      await expect(leave).toBeInViewport({ ratio: 1 });
      expect(await uncovered(page, "leave-session-button")).toBe(true);
      await expect(
        page.getByRole("button", { name: "Exit Guest Mode" }),
      ).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);

      const search =
        viewport.width < 1024
          ? page.getByTestId("mobile-search-button")
          : page.getByTestId("search-input");
      await search.click();
      await expect(page.getByTestId("search-modal")).toBeVisible();
      await page.keyboard.press("Escape");

      // Staying keeps the session and puts focus back.
      await leave.focus();
      await page.keyboard.press("Enter");
      await page.getByRole("button", { name: "Stay" }).click();
      await expect(leave).toBeFocused();
      expect(await sent(page)).not.toContain("GUEST_LEAVE");
      expect(page.url()).toContain("shareId");

      await leave.click();
      await page
        .getByRole("dialog", { name: "Leave session?" })
        .getByRole("button", { name: "Leave session", exact: true })
        .click();
      await page.waitForURL((url) => !url.search.includes("shareId"));
      expect(new URL(page.url()).pathname).toBe("/");
      expect(await sent(page)).toContain("GUEST_LEAVE");
    });

    test("offers no other way off the shared view (#5513)", async ({
      page,
    }) => {
      await joinAsPlayer(page);
      // The shared world's front page opens over the graph on joining.
      await expect(page.getByTestId("front-page-shell")).toBeVisible();

      const brand = page.getByTestId("header-title");
      await expect(brand).toBeVisible();
      await expect(brand.locator("a, button")).toHaveCount(0);
      const url = page.url();
      await brand.click();
      expect(page.url()).toBe(url);

      await expect(
        page.locator(
          'a:not([target="_blank"]):is([href$="/worlds"], [href$="/generators"], [href$="/explore"])',
        ),
      ).toHaveCount(0);

      // The footer is not shown on a phone.
      if (viewport.width >= 768) {
        const footer = page.getByTestId("app-footer");
        await expect(
          footer.getByRole("button", { name: "Help" }),
        ).toBeVisible();
        for (const name of ["Privacy", "Terms"]) {
          await expect(footer.getByRole("link", { name })).toBeVisible();
        }
      }
      await page.screenshot({
        path: test.info().outputPath(`shell-${viewport.width}.png`),
      });
    });

    test("keeps Search and Leave on the full-screen map", async ({ page }) => {
      await joinAsPlayer(page, "/map");
      await startTable(page);

      await expect(page.getByTestId("header-title")).toHaveCount(0);
      for (const id of ["live-player-search-button", "leave-session-button"]) {
        await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });
        expect(await uncovered(page, id), id).toBe(true);
      }
      await expect(page.getByText("The Keep").first()).toBeVisible();
      // Every combination of the two table sidebars.
      for (const [list, chat] of [
        [true, true],
        [true, false],
        [false, true],
        [false, false],
      ]) {
        await page.evaluate(
          ([list, chat]) => {
            const ui = (window as any).codexUI.layout;
            ui.vttSidebarCollapsed = list;
            ui.vttChatSidebarCollapsed = chat;
          },
          [list, chat],
        );
        const state = `list collapsed ${list}, chat collapsed ${chat}`;
        // The chat panel slides; measure it where it comes to rest.
        await page.waitForTimeout(400);
        await expect.poll(() => overlapped(page), state).toEqual([]);
        expect(await uncovered(page, "leave-session-button"), state).toBe(true);
        await page.screenshot({
          path: test.info().outputPath(`map-${list}-${chat}.png`),
        });
      }
      await page.screenshot({
        path: test.info().outputPath(`map-${viewport.width}.png`),
      });

      await page.getByTestId("live-player-search-button").click();
      await expect(page.getByTestId("search-modal")).toBeVisible();
      await page.getByTestId("search-modal-input").fill("Mountain");
      await expect(page.getByTestId("search-result").first()).toContainText(
        "Shared Mountain",
      );

      // Opening the result must not bury the entry's own controls.
      await page.getByTestId("search-result").first().click();
      await expect(page.getByTestId("search-modal")).toHaveCount(0);
      await page.waitForTimeout(800);
      await page.screenshot({
        path: test.info().outputPath("map-entry.png"),
      });
      expect(await overlapped(page)).toEqual([]);
      await page.evaluate(() => {
        (window as any).vault.selectedEntityId = null;
        (window as any).uiStore.closeZenMode();
      });

      await page.getByTestId("leave-session-button").click();
      await page
        .getByRole("dialog", { name: "Leave session?" })
        .getByRole("button", { name: "Leave session", exact: true })
        .click();
      await page.waitForURL((url) => !url.search.includes("shareId"));
      expect(await sent(page)).toContain("GUEST_LEAVE");
    });
  });
}

for (const width of [360, 390]) {
  test.describe(`live player map name at ${width}px (#5515)`, () => {
    test.use({ viewport: { width, height: 740 } });

    test("stays clear of the chat strip and the corner buttons", async ({
      page,
    }) => {
      const name = "The Sunken Cathedral of the Drowned King, Lower Crypts";
      await mockHostPeer(page, GRAPH);
      await joinAsPlayer(page, "/map");
      await startTable(page, name);
      await setSidebars(page, true, true);

      const label = page.getByText(name).first();
      await expect(label).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: test.info().outputPath("map-name.png") });
      expect(await coveredPoints(label)).toBe(0);
      const box = (await label.boundingBox())!;
      const corner = (await page
        .getByTestId("live-player-controls")
        .boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(corner.x);
    });
  });
}

test.describe("live player recent searches", () => {
  test("keeps the device's recents and the session's apart", async ({
    page,
  }) => {
    // Joining and the first search are slow on a dev server.
    test.slow();
    await mockHostPeer(page, GRAPH);
    // From the player's own vault, with an ID the host happens to share.
    const own = JSON.stringify([
      {
        id: "peak",
        title: "My Own Secret",
        path: "peak.md",
        matchType: "title",
        score: 1,
      },
    ]);
    await page.addInitScript(
      (value) => localStorage.setItem("search_recents_default", value),
      own,
    );
    await joinAsPlayer(page);

    const open = () => page.getByTestId("search-input").click();
    await open();
    await expect(page.getByTestId("search-modal")).toBeVisible();
    await expect(page.getByTestId("search-result")).toHaveCount(0);

    await page.getByTestId("search-modal-input").fill("Mountain");
    await expect(page.getByTestId("search-result").first()).toBeVisible();
    // Picking with the keyboard is what records a recent search.
    await page.getByTestId("search-modal-input").press("Enter");
    await expect(page.getByTestId("search-modal")).toHaveCount(0);
    await page.evaluate(() => (window as any).uiStore.closeZenMode());
    await page.keyboard.press("Control+k");

    await expect(page.getByTestId("search-result")).toHaveCount(1);
    await expect(page.getByTestId("search-result")).toContainText(
      "Shared Mountain",
    );
    expect(
      await page.evaluate(() => localStorage.getItem("search_recents_default")),
    ).toBe(own);
  });
});

test.describe("live player drawer (#5461)", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test("leaves the same way from the menu", async ({ page }) => {
    await mockHostPeer(page, GRAPH);
    await joinAsPlayer(page);

    await page.getByRole("button", { name: "Toggle menu" }).click();
    await page.getByTestId("exit-guest-mode-button").click();
    await page
      .getByRole("dialog", { name: "Leave session?" })
      .getByRole("button", { name: "Leave session", exact: true })
      .click({ timeout: 5000 });
    await page.waitForURL((url) => !url.search.includes("shareId"));
    expect(await sent(page)).toContain("GUEST_LEAVE");
  });
});
