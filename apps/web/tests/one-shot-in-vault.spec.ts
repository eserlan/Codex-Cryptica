import { expect, test, type Page } from "@playwright/test";
import { seedEntity, setupVaultPage } from "./test-helpers";

async function toggleAiDisabled(page: Page) {
  await page.getByTestId("settings-button").click();
  await page.getByRole("tab", { name: /^AI$/i }).click();
  const toggle = page.getByLabel(/AI Disabled/i);
  await expect(toggle).toBeVisible();
  if (!(await toggle.isChecked())) {
    await toggle.check();
  }
  await page.getByLabel("Close Settings").click();
}

async function pickOneShotInModal(page: Page) {
  const dialog = page.getByRole("dialog", { name: /generate/i });
  await expect(dialog).toBeVisible({ timeout: 10_000 });

  const groupBtn = dialog.getByRole("button", {
    name: /Adventures & Scenarios/i,
  });
  await expect(groupBtn).toBeVisible();
  if ((await groupBtn.getAttribute("aria-expanded")) === "false") {
    await groupBtn.click();
  }

  const card = dialog.getByText("One-Shot Adventure Builder", { exact: true });
  await expect(card).toBeVisible();
  await card.click();
}

test.describe("One-Shot Adventure Builder in campaign vaults (#6808)", () => {
  test("desktop: materialises full adventure graph, preserves GM secrecy, and supports completion summary actions", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await setupVaultPage(page);
    await toggleAiDisabled(page);

    // 1. Desktop picker discovery, preview, and cancel safety
    await page.getByTestId("activity-bar-generators").click();
    await pickOneShotInModal(page);

    await page.getByRole("button", { name: /^Generate$/ }).click();

    await expect(page.getByTestId("one-shot-review-panel")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId("ai-fallback-notice")).toBeVisible();
    await expect(page.getByTestId("one-shot-gm-truth")).toBeVisible();
    await expect(page.getByTestId("one-shot-save-step")).toBeVisible();
    await expect(page.getByTestId("one-shot-preview-summary")).toBeVisible();

    const entityCountBeforeCancel = await page.evaluate(
      () => Object.keys((window as any).vault.entities).length,
    );

    await page.getByRole("button", { name: /^Cancel$/i }).click();
    await expect(
      page.getByRole("button", { name: /^Generate$/ }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => Object.keys((window as any).vault.entities).length,
      ),
    ).toBe(entityCountBeforeCancel);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Close", exact: true })
      .click();

    // 2. Desktop Generate Related + Edit + Materialise + Completion summary
    const sourceId = await seedEntity(page, {
      type: "location",
      title: "Grey Quay",
      content: "A fogbound harbour watching the western channel.",
      select: true,
    });

    const relatedBtn = page.getByRole("button", { name: /Generate related/i });
    await expect(relatedBtn).toBeVisible({ timeout: 10_000 });
    await relatedBtn.click();
    await pickOneShotInModal(page);

    await page.getByRole("button", { name: /^Generate$/ }).click();
    await expect(page.getByTestId("one-shot-review-panel")).toBeVisible({
      timeout: 15_000,
    });

    const customTitle = "Smoked One-Shot at Grey Quay";
    await page.getByLabel("Title", { exact: true }).fill(customTitle);
    await page
      .getByLabel("Central truth", { exact: true })
      .fill("SECRET-SMOKETEST-TRUTH");

    const gmOnlyToggle = page.getByTestId("one-shot-gm-only-toggle");
    await expect(gmOnlyToggle).toBeChecked();

    await expect(page.getByTestId("one-shot-parent-select")).toHaveValue(
      sourceId,
    );
    await expect(page.getByTestId("one-shot-adventure-label")).toContainText(
      "adventure:smoked-one-shot-at-grey-quay",
    );

    const saveBtn = page.getByRole("button", { name: /^Save$/i });
    await expect(saveBtn).toBeEnabled({ timeout: 10_000 });
    await saveBtn.click();

    await expect(page.getByTestId("one-shot-save-completion")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId("one-shot-completion-label")).toContainText(
      "adventure:smoked-one-shot-at-grey-quay",
    );

    // Focus starts on the heading and Shift+Tab stays inside the dialog.
    await expect(page.locator("#one-shot-completion-heading")).toBeFocused();
    const dialog = page.getByRole("dialog", { name: /adventure saved/i });
    await page.keyboard.press("Shift+Tab");
    await expect(
      dialog.getByRole("button", { name: "Close", exact: true }).first(),
    ).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.locator(":focus")).toHaveCount(1);

    const graphSnapshot = await page.evaluate(
      ({ title, srcId }) => {
        const entities = Object.values((window as any).vault.entities) as any[];
        const root = entities.find(
          (e) =>
            e.type === "note" && e.kind === "adventure" && e.title === title,
        );
        const briefing = entities.find(
          (e) => e.kind === "gm-briefing" && e.parent === root?.id,
        );
        const scenes = entities.filter(
          (e) => e.kind === "scene" && e.parent === root?.id,
        );
        const endings = entities.filter(
          (e) => e.kind === "ending" && e.parent === root?.id,
        );
        const npcs = entities.filter(
          (e) => e.type === "character" && e.parent === root?.id,
        );
        return {
          root: root
            ? {
                id: root.id,
                kind: root.kind,
                visibility: root.visibility,
                parent: root.parent,
                labels: root.labels,
                content: root.content,
                linkedToSource: (root.connections ?? []).some(
                  (c: any) => c.target === srcId,
                ),
              }
            : null,
          briefing: briefing
            ? {
                visibility: briefing.visibility,
                content: briefing.content,
                lore: briefing.lore,
              }
            : null,
          sceneCount: scenes.length,
          endingCount: endings.length,
          npcCount: npcs.length,
          allNewEntriesHidden: entities
            .filter((e) => e.adventureSource)
            .every((e) => e.visibility === "hidden"),
        };
      },
      { title: customTitle, srcId: sourceId },
    );

    expect(graphSnapshot.root).not.toBeNull();
    expect(graphSnapshot.root!.kind).toBe("adventure");
    expect(graphSnapshot.root!.visibility).toBe("hidden");
    expect(graphSnapshot.root!.parent).toBe(sourceId);
    expect(graphSnapshot.root!.labels).toEqual(
      expect.arrayContaining([
        "one-shot",
        "adventure:smoked-one-shot-at-grey-quay",
      ]),
    );
    expect(graphSnapshot.root!.content).not.toContain("SECRET-SMOKETEST-TRUTH");
    expect(graphSnapshot.root!.linkedToSource).toBe(true);

    expect(graphSnapshot.briefing).not.toBeNull();
    expect(graphSnapshot.briefing!.visibility).toBe("hidden");
    expect(graphSnapshot.briefing!.content).not.toContain(
      "SECRET-SMOKETEST-TRUTH",
    );
    expect(graphSnapshot.briefing!.lore).toContain("SECRET-SMOKETEST-TRUTH");
    expect(graphSnapshot.sceneCount).toBeGreaterThan(0);
    expect(graphSnapshot.endingCount).toBeGreaterThan(0);
    expect(graphSnapshot.npcCount).toBeGreaterThan(0);
    expect(graphSnapshot.allNewEntriesHidden).toBe(true);

    await page
      .getByRole("button", { name: /Filter by adventure label/i })
      .click();
    await expect(page.getByTestId("one-shot-save-completion")).toBeHidden({
      timeout: 10_000,
    });
    await expect(page.getByTestId("entity-explorer-panel")).toBeVisible({
      timeout: 10_000,
    });
    const filterActive = await page.evaluate(() => {
      const exp =
        (globalThis as any).__codex_explorer_ui_store__ ??
        (window as any).explorerUIStore;
      const layout =
        (globalThis as any).__codex_layout_ui_store__ ??
        (window as any).layoutUIStore;
      return {
        hasLabel: Boolean(
          exp?.labelFilters?.has("adventure:smoked-one-shot-at-grey-quay"),
        ),
        leftOpen: Boolean(layout?.leftSidebarOpen),
        tool: layout?.activeSidebarTool,
      };
    });
    expect(filterActive.hasLabel).toBe(true);
    expect(filterActive.leftOpen).toBe(true);
    expect(filterActive.tool).toBe("explorer");
  });

  test.describe("mobile picker", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test("mobile: appears under Adventures & Scenarios from Prepare -> Generators", async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await setupVaultPage(page);
      await page.getByTestId("phone-bar-prepare").click();
      await page.getByTestId("prepare-generators").click();
      await pickOneShotInModal(page);
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Close", exact: true })
        .click();
    });
  });
});
