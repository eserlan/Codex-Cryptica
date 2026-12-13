import { expect, test, type Page } from "@playwright/test";

const DESIGN_SOFT = "Soft (Mysterious, Atmospheric & Unbounded)";
const DESIGN_HARD = "Hard (Explicit Rules & Limits)";
const OPTIONAL_LIMITS = "Optional / Unquantified (Mystery & Wonder)";

async function generateMagicSystem(
  page: Page,
  options: { genre: string; designApproach: string; tone?: string },
) {
  await page.goto("/generators/magic-system");
  await expect(
    page.getByRole("heading", { name: "Tide-Mark Reckoning", exact: true }),
  ).toBeVisible({ timeout: 25_000 });
  await expect(page.locator("#generate-button")).toBeEnabled({
    timeout: 25_000,
  });
  await expect(page.getByTestId("generator-continuation-callout")).toHaveCount(
    0,
  );

  const ai = page.locator("#ai-toggle");
  if ((await ai.count()) && (await ai.isChecked())) await ai.uncheck();

  await page.locator("#magic-system-genre-select").selectOption(options.genre);
  await page
    .locator("#magic-system-design-select")
    .selectOption(options.designApproach);

  if (options.designApproach === DESIGN_SOFT) {
    await expect(page.locator("#magic-system-limits-select")).toHaveValue(
      OPTIONAL_LIMITS,
    );
  }
  if (options.tone) {
    await page.locator("#magic-system-tone-select").selectOption(options.tone);
  }

  await page.locator("#generate-button").click();
  await expect(
    page.getByTestId("generator-continuation-callout"),
  ).toBeVisible();
  await expect(page.locator("#save-to-codex-btn")).toHaveCount(1);
  await expect(page.locator("#copy-markdown-btn")).toBeVisible();

  const generatedTitle = await page.locator("h2").first().innerText();
  expect(generatedTitle.trim()).not.toBe("");
  expect(generatedTitle).not.toBe("Tide-Mark Reckoning");
  return generatedTitle;
}

test("Magic System generator adapts soft/hard constraints, separates GM secrets, and saves 3 linked entities", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });

  const softTitle = await generateMagicSystem(page, {
    genre: "Classic Fantasy",
    designApproach: DESIGN_SOFT,
  });

  const softArticle = page
    .getByRole("region", { name: "Generated Output Workspace" })
    .locator("article");
  await expect(softArticle).toContainText("Boundaries & Unspoken Restraint");
  await expect(softArticle).not.toContainText("Hidden Truths");
  await expect(softArticle).not.toContainText("quietly hushed up");
  await expect(page.locator("main")).toContainText(
    "Hidden Truths, Loopholes & Escalation",
  );

  for (const href of [
    "/answers/how-do-you-create-a-magic-system",
    "/answers/how-common-should-magic-be-in-a-fantasy-world",
    "/answers/how-does-magic-affect-politics-and-government",
    "/answers/how-does-magic-create-social-classes-and-inequality",
  ]) {
    await expect(page.locator(`a[href="${href}"]`).first()).toBeVisible();
    expect((await request.get(href)).ok()).toBe(true);
  }

  for (const width of [360, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(page.locator("#save-to-codex-btn")).toBeVisible();
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Add to my Codex" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/", {
    timeout: 30_000,
  });
  await expect(
    page.getByRole("heading", { name: softTitle, exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("goal-invitation")).toHaveCount(0);
  await expect(page.getByTestId("mobile-coach-mark")).toHaveCount(0);

  const main = page.getByTestId("entity-main-text");
  await expect(main).toContainText("Overview & Sensory Signature");
  await expect(main).toContainText("Boundaries & Unspoken Restraint");
  await expect(main).toContainText("Countermeasures & Ordinary Defences");
  await expect(main).not.toContainText("Hidden Truths");
  await expect(main).not.toContainText("GM Only");
  await expect(main).not.toContainText("quietly hushed up");

  const gm = page.getByTestId("entity-gm-notes");
  const toggle = gm.getByRole("button", { name: /GM notes/ });
  if ((await toggle.getAttribute("aria-expanded")) === "false") {
    await toggle.click();
  }
  await expect(gm).toContainText("At a Glance");
  await expect(gm).toContainText("Hidden Truths, Loopholes & Escalation");

  await page.waitForFunction(
    () => !localStorage.getItem("__codex_pending_import"),
  );

  await page.goto("/table");
  const rows = page.getByTestId("entity-table-row");
  await expect(rows).toHaveCount(3, { timeout: 30_000 });
  await expect(rows.filter({ hasText: softTitle })).toContainText("Note");
  await expect(rows.filter({ hasText: "Faction" })).toHaveCount(1);

  await page.reload();
  await expect(rows).toHaveCount(3, { timeout: 30_000 });

  await page.setViewportSize({ width: 1280, height: 844 });
  const hardTitle = await generateMagicSystem(page, {
    genre: "Cyberpunk / Corporate",
    designApproach: DESIGN_HARD,
  });
  expect(hardTitle).not.toBe(softTitle);
  await expect(page.locator("main")).toContainText(
    "Limits, Costs & Hard Prohibitions",
  );

  await page.locator("#save-to-codex-btn").focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL((url) => url.pathname === "/", {
    timeout: 30_000,
  });
  await expect(
    page.getByRole("heading", { name: hardTitle, exact: true }),
  ).toBeVisible({ timeout: 30_000 });

  await page.goto("/table");
  await expect(rows).toHaveCount(6, { timeout: 30_000 });
});
