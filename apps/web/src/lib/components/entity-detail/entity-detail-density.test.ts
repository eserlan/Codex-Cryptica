import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const readComponent = (relPath: string) =>
  readFileSync(`${process.cwd()}/src/lib/components/${relPath}`, "utf8");

describe("Entity detail density, clipping, target sizes, and accessible names (#5588)", () => {
  it("reorders ZenView overview in DOM order so body content renders above the sidebar on mobile", () => {
    const zenView = readComponent("zen/ZenView.svelte");
    expect(zenView).toContain('matchMedia("(max-width: 767px)")');
    expect(zenView).toContain("{#if !isMobileViewport}");
    expect(zenView).toContain("{#if isMobileViewport}");
    expect(zenView).not.toContain("order-2");
  });

  it("keeps desktop panel header actions non-wrapping and allows tabs to wrap without clipping", () => {
    const actionBar = readComponent("entity-detail/EntityActionBar.svelte");
    const detailHeader = readComponent("entity-detail/DetailHeader.svelte");
    const detailTabs = readComponent("entity-detail/DetailTabs.svelte");

    expect(actionBar).toContain("flex-nowrap");
    expect(actionBar).not.toContain("flex-wrap");
    expect(detailHeader).toContain("shrink-0 flex-nowrap");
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

    // Visible text is "REGENERATE"
    expect(zenSidebar).toContain(
      'aria-label="Regenerate: Revise Chronicle and Lore"',
    );
    expect(zenSidebar).not.toContain('aria-label="Revise Chronicle and Lore"');
  });
});
