import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const readComponent = (relPath: string) =>
  readFileSync(`${process.cwd()}/src/lib/components/${relPath}`, "utf8");

describe("Entity detail density, clipping, target sizes, and accessible names (#5588)", () => {
  it("renders the ZenView sidebar (labels, portrait) before the text at every width (#5820)", () => {
    const zenView = readComponent("zen/ZenView.svelte");
    const renders = zenView.match(/\{@render zenSidebarBlock\(\)\}/g) ?? [];

    // One unconditional render, ahead of the content, with no CSS reordering.
    expect(renders).toHaveLength(1);
    expect(zenView.indexOf("{@render zenSidebarBlock()}")).toBeLessThan(
      zenView.indexOf("<ZenContent"),
    );
    expect(zenView).not.toContain("{#if isMobileViewport}");
    expect(zenView).not.toContain("order-2");
  });

  it("keeps the labels and portrait on phones even when the desktop sidebar is collapsed (#5820)", () => {
    const zenView = readComponent("zen/ZenView.svelte");

    expect(zenView).toContain("{#if !sidebarCollapsed || isMobileViewport}");
  });

  it("keeps desktop panel header actions non-wrapping and allows tabs to wrap without clipping", () => {
    const actionBar = readComponent("entity-detail/EntityActionBar.svelte");
    const detailHeader = readComponent("entity-detail/DetailHeader.svelte");
    const detailTabs = readComponent("entity-detail/DetailTabs.svelte");

    expect(actionBar).toContain("flex-nowrap");
    expect(actionBar).not.toContain("flex-wrap");
    expect(detailHeader).toContain("@[36rem]:flex-nowrap");
    expect(detailTabs).toContain("md:flex-wrap md:overflow-visible");
  });

  it("enforces >= 44px phone and >= 24px desktop target sizes on Set parent and Add new connection", () => {
    const detailHeader = readComponent("entity-detail/DetailHeader.svelte");
    const detailStatusTab = readComponent(
      "entity-detail/DetailStatusTab.svelte",
    );

    const setParentBtn =
      detailHeader.match(
        /<button[\s\S]*?data-testid="set-parent-button"[\s\S]*?>/,
      )?.[0] ?? "";
    expect(setParentBtn).toContain("touch-target");
    expect(setParentBtn).toContain("min-h-[44px]");
    expect(setParentBtn).toContain("md:min-h-6");

    const addConnBtn =
      detailStatusTab.match(
        /<button[\s\S]*?aria-label="Add new connection"[\s\S]*?>/,
      )?.[0] ?? "";
    expect(addConnBtn).toContain("touch-target");
    expect(addConnBtn).toContain("min-h-[44px]");
    expect(addConnBtn).toContain("md:min-h-6");
  });

  it("includes visible label text in accessible names for Revise Chronicle and Lore buttons", () => {
    const zenContent = readComponent("zen/ZenContent.svelte");
    const zenSidebar = readComponent("zen/ZenSidebar.svelte");

    // Visible text is "AI Revise" / "Revising"
    expect(zenContent).toContain('"AI Revise Chronicle and Lore"');
    expect(zenContent).toContain('"Revising Chronicle and Lore"');
    expect(zenContent).not.toContain(
      'aria-label="Revise Chronicle and Lore with AI"',
    );

    // Text revision has one control, beside the text; the image menu does not
    // repeat it (#5820).
    expect(zenSidebar).not.toContain("openRevisionDialog");
  });

  it("keeps every toolbar button 44px, matching the fitting maths (#5794)", () => {
    const actionBar = readComponent("entity-detail/EntityActionBar.svelte");
    const actionMenu = readComponent("entity-detail/EntityActionMenu.svelte");

    for (const source of [actionBar, actionMenu]) {
      expect(source).toContain("h-[44px] w-[44px]");
    }
    expect(actionBar).toContain("gap-[4px]");
  });

  it("gives the toolbar its own row on narrow detail panels (#5794)", () => {
    const detailHeader = readComponent("entity-detail/DetailHeader.svelte");

    expect(detailHeader).toContain('class="@max-[36rem]:w-full"');
    expect(detailHeader).not.toContain("@max-[36rem]:order-last");

    const toolbarIndex = detailHeader.indexOf("<EntityActionBar");
    const closeButtonIndex = detailHeader.indexOf('aria-label="Close panel"');
    expect(toolbarIndex).toBeGreaterThan(-1);
    expect(closeButtonIndex).toBeGreaterThan(toolbarIndex);
  });

  it("provides a mobile-only horizontal scroll fade affordance on DetailTabs (#5624)", () => {
    const detailTabs = readComponent("entity-detail/DetailTabs.svelte");

    expect(detailTabs).toContain('data-testid="detail-tabs-scroll-fade"');
    expect(detailTabs).toContain("pr-6 md:pr-0");
    expect(detailTabs).toContain("bg-gradient-to-l from-theme-surface");
    expect(detailTabs).toContain("md:hidden");
  });

  it("uses secondary styling on Generate related instead of competing primary fill (#5624)", () => {
    const generateRelated = readComponent(
      "entity-detail/GenerateRelatedButton.svelte",
    );

    expect(generateRelated).toContain("border-theme-border-interactive");
    expect(generateRelated).toContain("bg-theme-surface");
    expect(generateRelated).toContain("text-theme-text");
    expect(generateRelated).toContain("hover:bg-theme-primary/10");
    expect(generateRelated).not.toContain("bg-theme-primary ");
    expect(generateRelated).not.toContain("text-theme-on-primary");
  });
});
