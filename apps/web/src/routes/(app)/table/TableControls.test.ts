import { render, screen, fireEvent } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import TableControls from "./TableControls.svelte";
import { TableFilters } from "./table-filters.svelte.js";
import { UI_STORAGE_KEYS } from "#lib/stores/ui/persistence.js";
import { computeVaultAuditCounts } from "#lib/components/table/vaultAudit.js";
import { computeVaultDistribution } from "#lib/components/table/vaultDistribution.js";

function setup(typeCounts = new Map<string, number>()) {
  const filters = new TableFilters();
  const view = render(TableControls, {
    filters,
    vaultId: "test-vault",
    graphHref: "/graph-view",
    typeCounts,
    incompleteCount: 2,
    auditCounts: computeVaultAuditCounts([]),
    distributionSummary: computeVaultDistribution([], [], []),
    searchStatusMessage: "Searching indexed content…",
  });
  return { filters, unmount: view.unmount };
}

describe("TableControls", () => {
  beforeEach(() => {
    window.localStorage.removeItem(UI_STORAGE_KEYS.TABLE_SORT);
  });

  afterEach(() => {
    window.localStorage.removeItem(UI_STORAGE_KEYS.TABLE_SORT);
  });

  it("connects mobile and desktop controls to the same state and announces search status", async () => {
    const { filters } = setup(new Map([["character", 2]]));
    const toggle = screen.getByTestId("entity-table-mobile-filters-toggle");
    expect(toggle.getAttribute("aria-controls")).toBe(
      "entity-table-filter-panel",
    );
    await fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    await fireEvent.click(screen.getByTestId("entity-table-incomplete-filter"));
    expect(filters.showIncompleteOnly).toBe(true);
    expect(
      screen
        .getByTestId("entity-table-active-filter-badge")
        .textContent?.trim(),
    ).toBe("1");
    await fireEvent.click(screen.getByTestId("table-phone-more-button"));
    await fireEvent.click(screen.getByTestId("table-phone-more-audit"));
    expect(
      screen
        .getByTestId("entity-table-audit-toggle")
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByTestId("vault-audit-panel")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("vault-audit-close"));
    expect(screen.queryByTestId("vault-audit-panel")).toBeNull();
    expect(
      screen.getByText("Searching indexed content…").getAttribute("aria-live"),
    ).toBe("polite");
  });

  it("sorts from the phone's menu, starting with the largest for counts and dates", async () => {
    const { filters } = setup();
    const choose = async (id: string) => {
      await fireEvent.click(screen.getByTestId("table-phone-sort-button"));
      await fireEvent.click(screen.getByTestId(`table-phone-sort-${id}`));
    };
    await choose("connections");
    expect(filters.sort).toEqual({ key: "connections", direction: "desc" });
    await choose("connections");
    expect(filters.sort).toEqual({ key: "connections", direction: "asc" });
    await choose("modified");
    expect(filters.sort).toEqual({ key: "modified", direction: "desc" });
    await choose("type");
    expect(filters.sort).toEqual({ key: "type", direction: "asc" });

    await fireEvent.click(screen.getByTestId("table-phone-sort-button"));
    const current = screen.getByRole("menuitemradio", { checked: true });
    expect(current.textContent).toContain("Type");
    expect(current.textContent).toContain("A to Z");
  });

  it("opens saved views and the graph from the phone's More menu", async () => {
    setup();
    await fireEvent.click(screen.getByTestId("table-phone-more-button"));
    expect(
      screen.getByTestId("table-phone-more-graph").getAttribute("href"),
    ).toBe("/graph-view");
    await fireEvent.click(screen.getByTestId("table-phone-more-saved-views"));
    expect(screen.getByTestId("table-view-presets-panel")).toBeTruthy();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes a phone menu without choosing on Escape or a tap elsewhere", async () => {
    const { filters } = setup();
    const button = screen.getByTestId("table-phone-sort-button");
    await fireEvent.click(button);
    await fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(button);

    await fireEvent.click(button);
    await fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(filters.sort).toEqual({ key: "title", direction: "asc" });
  });

  it("fits the search box to a phone: short hint, 44px tall (#5523)", () => {
    setup();
    const input = screen.getByTestId("entity-table-search");
    // Wider fonts than the baseline machine's cut a longer hint at 360px.
    expect(input.getAttribute("placeholder")!.length).toBeLessThanOrEqual(25);
    expect(input.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["min-h-11", "md:min-h-0"]),
    );
  });

  it("omits the filter panel association when there are no filters or types", () => {
    setup();
    expect(
      screen
        .getByTestId("entity-table-mobile-filters-toggle")
        .hasAttribute("aria-controls"),
    ).toBe(false);
    expect(screen.queryByTestId("entity-table-active-filter-badge")).toBeNull();
    expect(document.getElementById("entity-table-filter-panel")).toBeNull();
  });

  it("persists phone Sort menu choice and restores checked indicator on remount", async () => {
    const { unmount } = setup();

    await fireEvent.click(screen.getByTestId("table-phone-sort-button"));
    await fireEvent.click(screen.getByTestId("table-phone-sort-modified"));

    expect(
      JSON.parse(window.localStorage.getItem(UI_STORAGE_KEYS.TABLE_SORT)!),
    ).toEqual({ key: "modified", direction: "desc" });

    unmount();

    setup();
    await fireEvent.click(screen.getByTestId("table-phone-sort-button"));
    const modifiedItem = screen.getByTestId("table-phone-sort-modified");
    expect(modifiedItem.getAttribute("aria-checked")).toBe("true");
    expect(modifiedItem.textContent).toContain("Last changed");
    expect(modifiedItem.textContent).toContain("Newest first");
  });
});
