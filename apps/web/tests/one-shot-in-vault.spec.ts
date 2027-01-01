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

test.describe("One-Shot Adventure Builder in campaign vaults (#6791)", () => {
  test("desktop: appears under Adventures & Scenarios, supports Generate Related, edit/cancel, and GM-only save", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await setupVaultPage(page);
    await toggleAiDisabled(page);

    // 1. Desktop picker discovery
    await page.getByTestId("activity-bar-generators").click();
    await pickOneShotInModal(page);

    // Generate locally under AI Disabled and verify review + cancel safety
    await page.getByRole("button", { name: /^Generate$/ }).click();

    await expect(page.getByTestId("one-shot-review-panel")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId("ai-fallback-notice")).toBeVisible();
    await expect(page.getByTestId("one-shot-gm-truth")).toBeVisible();
    await expect(page.getByTestId("one-shot-save-step")).toBeVisible();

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

    // 2. Desktop Generate Related + Edit + Save with GM-only secrecy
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
      .fill("SECRET_SMOKETEST_TRUTH");

    const gmOnlyToggle = page.getByTestId("one-shot-gm-only-toggle");
    await expect(gmOnlyToggle).toBeChecked();

    await page.getByRole("button", { name: /^Save$/i }).click();
    await expect(page.getByTestId("one-shot-review-panel")).toBeHidden({
      timeout: 15_000,
    });

    const savedGraph = await page.evaluate(
      ({ title, srcId }) => {
        const entities = Object.values((window as any).vault.entities) as any[];
        const root = entities.find(
          (e) =>
            e.type === "note" && e.kind === "adventure" && e.title === title,
        );
        if (!root) return null;
        const advLabel = (root.labels ?? []).find((l: string) =>
          l.startsWith("adventure:"),
        );
        const children = entities.filter((e) => e.parent === root.id);
        const briefing = children.find((e) => e.kind === "gm-briefing");
        const endings = children.find((e) => e.kind === "ending");
        const scenes = children.filter((e) => e.kind === "scene");
        return {
          id: root.id,
          kind: root.kind,
          parent: root.parent,
          visibility: root.visibility,
          labels: root.labels ?? [],
          advLabel,
          content: root.content,
          sourceFormat: root.adventureSource?.sourceFormat,
          linkedToSource: (root.connections ?? []).some(
            (c: any) => c.target === srcId,
          ),
          sceneCount: scenes.length,
          briefing: briefing
            ? {
                visibility: briefing.visibility,
                labels: briefing.labels ?? [],
                lore: briefing.lore,
              }
            : null,
          endings: endings
            ? {
                visibility: endings.visibility,
                labels: endings.labels ?? [],
              }
            : null,
        };
      },
      { title: customTitle, srcId: sourceId },
    );

    expect(savedGraph).not.toBeNull();
    expect(savedGraph!.kind).toBe("adventure");
    expect(savedGraph!.parent).toBe(sourceId);
    expect(savedGraph!.visibility).toBe("hidden");
    expect(savedGraph!.labels).toContain("one-shot");
    expect(savedGraph!.advLabel).toBe("adventure:smoked-one-shot-at-grey-quay");
    expect(savedGraph!.sourceFormat).toBe("one-shot/v1");
    expect(savedGraph!.content).not.toContain("SECRET_SMOKETEST_TRUTH");
    expect(savedGraph!.linkedToSource).toBe(true);
    expect(savedGraph!.sceneCount).toBeGreaterThanOrEqual(2);
    expect(savedGraph!.briefing).not.toBeNull();
    expect(savedGraph!.briefing!.visibility).toBe("hidden");
    expect(savedGraph!.briefing!.labels).toContain("hidden");
    expect(savedGraph!.briefing!.lore).toMatch(/SECRET\\?_SMOKETEST\\?_TRUTH/);
    expect(savedGraph!.endings).not.toBeNull();
    expect(savedGraph!.endings!.visibility).toBe("hidden");
    expect(savedGraph!.endings!.labels).toContain("hidden");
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
