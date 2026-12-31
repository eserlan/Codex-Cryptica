/** @vitest-environment jsdom */

import { render, fireEvent, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Entity } from "schema";
import EntityTable from "../EntityTable.svelte";
import type { ConnectionSummary, SortKey, SortState } from "../entityTableSort";
import { goto } from "$app/navigation";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => `/${p.replace(/^\//, "")}`,
  resolve: (route: string, params?: Record<string, string>) => {
    if (!route) return "";
    let path = route.replace(/\/\([^)]+\)/g, "") || "/";
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        path = path.replace(`[${k}]`, v);
      }
    }
    return path;
  },
}));
vi.mock("$app/navigation", () => ({ goto: vi.fn() }));

function entity(
  partial: Partial<Entity> & { id: string; title: string },
): Entity {
  return {
    type: "character",
    tags: [],
    labels: [],
    aliases: [],
    connections: [],
    content: "",
    status: "active",
    ...partial,
  } as Entity;
}

const sort: SortState = { key: "title", direction: "asc" };

const rows: Entity[] = [
  entity({
    id: "e1",
    title: "Aldric",
    type: "character",
    content: "A weary knight.",
    labels: ["hero"],
    createdAt: 1_600_000_000_000,
    modifiedAt: 1_700_000_000_000,
  }),
  entity({ id: "e2", title: "Brindlewood", type: "location" }),
];

const connectionCounts: Record<string, ConnectionSummary> = {
  e1: { inbound: 2, outbound: 1, total: 3 },
  e2: { inbound: 0, outbound: 0, total: 0 },
};

describe("EntityTable", () => {
  it("renders a row per entity with a link to the entity page", () => {
    render(EntityTable, {
      props: {
        entities: rows,
        vaultId: "v1",
        sort,
        connectionCounts,
        onSort: vi.fn(),
      },
    });

    const renderedRows = screen.getAllByTestId("entity-table-row");
    expect(renderedRows).toHaveLength(2);

    const link = screen.getByText("Aldric").closest("a");
    expect(link?.getAttribute("href")).toBe("/vault/v1/entity/e1");
  });

  it("colors each row's left border by its entity type, so types stay scannable across the table (#2329)", () => {
    render(EntityTable, {
      props: {
        entities: rows,
        vaultId: "v1",
        sort,
        connectionCounts,
        onSort: vi.fn(),
      },
    });

    const renderedRows = screen.getAllByTestId("entity-table-row");
    // character -> #60a5fa, location -> #4ade80 (DEFAULT_CATEGORIES).
    expect(renderedRows[0].style.borderLeftColor).toBe("rgb(96, 165, 250)");
    expect(renderedRows[1].style.borderLeftColor).toBe("rgb(74, 222, 128)");
    expect(renderedRows[0].style.borderLeftWidth).toBe("3px");
  });

  it("renders combined inbound and outbound connection counts, including zero", () => {
    render(EntityTable, {
      props: {
        entities: rows,
        vaultId: "v1",
        sort,
        connectionCounts,
        onSort: vi.fn(),
      },
    });

    expect(
      screen.getByTestId("entity-table-connections-e1").textContent,
    ).toContain("3 2 in · 1 out");
    expect(
      screen.getByTestId("entity-table-connections-e2").textContent?.trim(),
    ).toBe("0");
  });

  it("shows an em dash for missing summary, tags, and dates", () => {
    render(EntityTable, {
      props: { entities: rows, vaultId: "v1", sort, onSort: vi.fn() },
    });

    // Brindlewood has no content, labels, tags, created or updated → multiple em dashes.
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });

  describe("filter chips", () => {
    it("calls onFilterLabel with (label, event) and onFilterType without propagating or navigating", async () => {
      const onFilterLabel =
        vi.fn<(label: string, event?: MouseEvent) => void>();
      const onFilterType = vi.fn<(type: string) => void>();
      const onToggleRow = vi.fn();
      render(EntityTable, {
        props: {
          entities: rows,
          vaultId: "v1",
          sort,
          onSort: vi.fn(),
          onFilterLabel,
          onFilterType,
          onToggleRow,
          activeLabels: new Set(["hero"]),
        },
      });

      const badge = screen.getByTestId("label-badge-filter");
      expect(badge.getAttribute("aria-pressed")).toBe("true");
      expect(badge.getAttribute("aria-label")).toBe(
        "Clear filter for label #hero",
      );
      expect(badge.className).toContain("hover:underline");
      expect(badge.className).toContain("focus-visible:ring-theme-on-primary");

      await fireEvent.mouseDown(badge);
      await fireEvent.click(badge);
      expect(onFilterLabel).toHaveBeenCalledWith(
        "hero",
        expect.any(MouseEvent),
      );
      expect(onToggleRow).not.toHaveBeenCalled();

      await fireEvent.click(
        screen.getAllByTestId("entity-table-row-type-filter")[0],
      );
      expect(onFilterType).toHaveBeenCalledWith("character");

      expect(goto).not.toHaveBeenCalled();
    });

    it("renders labels as plain text when no filter callback is provided", () => {
      render(EntityTable, {
        props: { entities: rows, vaultId: "v1", sort, onSort: vi.fn() },
      });

      expect(screen.queryByTestId("label-badge-filter")).toBeNull();
      expect(screen.getByText(/hero/i).closest("button")).toBeNull();
    });
  });

  describe("guest mode", () => {
    afterEach(() => {
      sessionModeStore.isGuestMode = false;
      vi.restoreAllMocks();
    });

    it("links titles to the guest deep-link URL instead of the vault entity route", () => {
      sessionModeStore.isGuestMode = true;
      render(EntityTable, {
        props: { entities: rows, vaultId: "pub1", sort, onSort: vi.fn() },
      });

      const link = screen.getByText("Aldric").closest("a");
      expect(link?.getAttribute("href")).toBe("/guest/pub1?entity=e1");
    });

    it("opens zen mode in place instead of navigating on row and title clicks", async () => {
      sessionModeStore.isGuestMode = true;
      const openZenMode = vi
        .spyOn(modalUIStore, "openZenMode")
        .mockImplementation(() => {});
      render(EntityTable, {
        props: { entities: rows, vaultId: "pub1", sort, onSort: vi.fn() },
      });

      // Double-click row background opens Zen Mode
      await fireEvent.dblClick(screen.getAllByTestId("entity-table-row")[0]);
      expect(openZenMode).toHaveBeenCalledWith("e1");

      // Clicking title link opens Zen Mode
      await fireEvent.click(screen.getByText("Brindlewood"));
      expect(openZenMode).toHaveBeenCalledWith("e2");
      expect(vault.selectedEntityId).toBe("e2");
      expect(goto).not.toHaveBeenCalled();
    });
  });

  describe("host mode zen modal in-place (#3204)", () => {
    it("opens zen mode in place on row double-click and title click in host mode", async () => {
      sessionModeStore.isGuestMode = false;
      const openZenMode = vi
        .spyOn(modalUIStore, "openZenMode")
        .mockImplementation(() => {});
      render(EntityTable, {
        props: { entities: rows, vaultId: "v1", sort, onSort: vi.fn() },
      });

      // Double-click row background opens Zen Mode
      await fireEvent.dblClick(screen.getAllByTestId("entity-table-row")[0]);
      expect(openZenMode).toHaveBeenCalledWith("e1");
      expect(vault.selectedEntityId).toBe("e1");

      // Clicking title link opens Zen Mode without full-page navigation
      await fireEvent.click(screen.getByText("Brindlewood"));
      expect(openZenMode).toHaveBeenCalledWith("e2");
      expect(vault.selectedEntityId).toBe("e2");
      expect(goto).not.toHaveBeenCalled();
    });

    it("preserves default navigation when title link is clicked with modifier keys", async () => {
      sessionModeStore.isGuestMode = false;
      const openZenMode = vi
        .spyOn(modalUIStore, "openZenMode")
        .mockImplementation(() => {});
      render(EntityTable, {
        props: { entities: rows, vaultId: "v1", sort, onSort: vi.fn() },
      });

      // Ctrl+click or Cmd+click for open in new tab
      const link = screen.getByText("Aldric");
      const event = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
      });
      link.dispatchEvent(event);

      expect(openZenMode).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    });
  });

  it("calls onSort with the column key when a sortable header is clicked", async () => {
    const onSort = vi.fn<(key: SortKey) => void>();
    render(EntityTable, {
      props: { entities: rows, vaultId: "v1", sort, connectionCounts, onSort },
    });

    await fireEvent.click(screen.getByTestId("entity-table-sort-modified"));
    expect(onSort).toHaveBeenCalledWith("modified");

    await fireEvent.click(screen.getByTestId("entity-table-sort-created"));
    expect(onSort).toHaveBeenCalledWith("created");

    await fireEvent.click(screen.getByTestId("entity-table-sort-connections"));
    expect(onSort).toHaveBeenCalledWith("connections");
  });

  it("marks the active sort column with aria-sort", () => {
    render(EntityTable, {
      props: {
        entities: rows,
        vaultId: "v1",
        sort: { key: "title", direction: "asc" },
        connectionCounts,
        onSort: vi.fn(),
      },
    });

    const nameHeader = screen.getByText("Name").closest("th");
    expect(nameHeader?.getAttribute("aria-sort")).toBe("ascending");
  });

  it("renders a select checkbox per row plus a select-all header checkbox", () => {
    render(EntityTable, {
      props: { entities: rows, vaultId: "v1", sort, onSort: vi.fn() },
    });

    expect(screen.getByTestId("entity-table-select-all")).toBeTruthy();
    expect(screen.getAllByTestId("entity-table-row-select")).toHaveLength(2);
  });

  it("bounds large vault rendering and exposes accessible page navigation", async () => {
    const manyRows = Array.from({ length: 1600 }, (_, index) =>
      entity({ id: `entity-${index}`, title: `Entity ${index}` }),
    );

    render(EntityTable, {
      props: { entities: manyRows, vaultId: "v1", sort, onSort: vi.fn() },
    });

    expect(screen.getAllByTestId("entity-table-row")).toHaveLength(50);
    expect(
      screen.getByTestId("entity-table-pagination").getAttribute("aria-label"),
    ).toBe("Entity table pages");
    expect(screen.getByText("Page 1 of 32")).toBeTruthy();
    expect(
      screen.getByText("Showing 1–50 of 1600 filtered entities"),
    ).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getAllByTestId("entity-table-row")).toHaveLength(50);
    expect(screen.getByText("Page 2 of 32")).toBeTruthy();
    expect(screen.getByText("Entity 50")).toBeTruthy();
    expect(screen.queryByText("Entity 0")).toBeNull();
  });

  it("keeps pagination usable when session storage is unavailable", () => {
    const getItem = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("storage blocked");
      });
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("storage blocked");
      });

    try {
      const manyRows = Array.from({ length: 100 }, (_, index) =>
        entity({ id: `storage-${index}`, title: `Storage ${index}` }),
      );
      render(EntityTable, {
        props: {
          entities: manyRows,
          vaultId: "storage-v1",
          sort,
          onSort: vi.fn(),
        },
      });

      expect(screen.getAllByTestId("entity-table-row")).toHaveLength(50);
    } finally {
      getItem.mockRestore();
      setItem.mockRestore();
    }
  });

  it("reflects the selected set and toggles a row without navigating", async () => {
    const onToggleRow = vi.fn<(id: string) => void>();
    render(EntityTable, {
      props: {
        entities: rows,
        vaultId: "v1",
        sort,
        onSort: vi.fn(),
        selectedIds: new Set(["e1"]),
        onToggleRow,
      },
    });

    const boxes = screen.getAllByTestId(
      "entity-table-row-select",
    ) as HTMLInputElement[];
    expect(boxes[0].checked).toBe(true);
    expect(boxes[1].checked).toBe(false);

    await fireEvent.click(boxes[1]);
    expect(onToggleRow).toHaveBeenCalledWith("e2");
    expect(goto).not.toHaveBeenCalled();
  });

  it("checks select-all when every row is selected and calls onToggleAll", async () => {
    const onToggleAll = vi.fn();
    render(EntityTable, {
      props: {
        entities: rows,
        vaultId: "v1",
        sort,
        onSort: vi.fn(),
        selectedIds: new Set(["e1", "e2"]),
        allSelected: true,
        onToggleAll,
      },
    });

    const selectAll = screen.getByTestId(
      "entity-table-select-all",
    ) as HTMLInputElement;
    expect(selectAll.checked).toBe(true);

    await fireEvent.click(selectAll);
    expect(onToggleAll).toHaveBeenCalledTimes(1);
  });

  it("shows the select-all checkbox as indeterminate on a partial selection", () => {
    render(EntityTable, {
      props: {
        entities: rows,
        vaultId: "v1",
        sort,
        onSort: vi.fn(),
        selectedIds: new Set(["e1"]),
        someSelected: true,
      },
    });

    const selectAll = screen.getByTestId(
      "entity-table-select-all",
    ) as HTMLInputElement;
    expect(selectAll.indeterminate).toBe(true);
  });

  it("triggers onToggleRow when row background is clicked, forwarding modifiers", async () => {
    const onToggleRow = vi.fn();
    render(EntityTable, {
      props: {
        entities: rows,
        vaultId: "v1",
        sort,
        onSort: vi.fn(),
        onToggleRow,
      },
    });

    const renderedRows = screen.getAllByTestId("entity-table-row");

    // Normal click
    await fireEvent.click(renderedRows[0]);
    expect(onToggleRow).toHaveBeenCalledWith("e1", {
      shift: false,
      ctrl: false,
    });

    // Shift click
    await fireEvent.click(renderedRows[1], { shiftKey: true });
    expect(onToggleRow).toHaveBeenCalledWith("e2", {
      shift: true,
      ctrl: false,
    });

    // Ctrl click
    await fireEvent.click(renderedRows[0], { ctrlKey: true });
    expect(onToggleRow).toHaveBeenCalledWith("e1", {
      shift: false,
      ctrl: true,
    });
  });

  describe("missing-data mode & column filtering", () => {
    it("highlights missing summary and connections when showIncompleteOnly is true", () => {
      render(EntityTable, {
        props: {
          entities: rows,
          vaultId: "v1",
          sort,
          connectionCounts,
          showIncompleteOnly: true,
          onSort: vi.fn(),
        },
      });

      // e2 is missing summary, labels, and connections
      expect(screen.getByText("Missing summary")).toBeTruthy();
      expect(screen.getByText("No labels")).toBeTruthy();
      expect(screen.getByText("0 connections")).toBeTruthy();
    });

    it("opens column filter menu on clicking filter trigger", async () => {
      const onUpdateColumnFilters = vi.fn();
      render(EntityTable, {
        props: {
          entities: rows,
          vaultId: "v1",
          sort,
          connectionCounts,
          onSort: vi.fn(),
          onUpdateColumnFilters,
        },
      });

      const filterBtn = screen.getByTestId("column-filter-btn-connections");
      await fireEvent.click(filterBtn);

      expect(screen.getByTestId("column-filter-menu-connections")).toBeTruthy();
      expect(screen.getByText("Zero connections (0)")).toBeTruthy();
    });

    it("opens title column filter menu and filters by missing image / portrait", async () => {
      const onUpdateColumnFilters = vi.fn();
      render(EntityTable, {
        props: {
          entities: rows,
          vaultId: "v1",
          columnFilters: { imageMode: "missing_image" },
          sort,
          connectionCounts,
          onSort: vi.fn(),
          onUpdateColumnFilters,
        },
      });

      const titleFilterBtn = screen.getByTestId("column-filter-btn-title");
      expect(titleFilterBtn).toBeTruthy();
      await fireEvent.click(titleFilterBtn);

      expect(screen.getByTestId("column-filter-menu-title")).toBeTruthy();
      expect(
        screen
          .getByRole("menuitemradio", { name: "Missing image / portrait" })
          .getAttribute("aria-checked"),
      ).toBe("true");
      expect(
        screen
          .getByRole("menuitemradio", { name: "Has image / portrait" })
          .getAttribute("aria-checked"),
      ).toBe("false");

      await fireEvent.click(
        screen.getByRole("menuitemradio", { name: "Missing image / portrait" }),
      );
      expect(onUpdateColumnFilters).toHaveBeenCalledWith(
        expect.objectContaining({
          imageMode: "missing_image",
        }),
      );
    });

    it("fires onToggleRow for selections made while delete was pending", async () => {
      let toggledId = "";
      render(EntityTable, {
        props: {
          entities: rows,
          vaultId: "v1",
          sort: { key: "title", direction: "asc" },
          connectionCounts,
          selectedIds: new Set(["e1"]),
          allSelected: false,
          someSelected: true,
          onSort: vi.fn(),
          onToggleRow: (id) => {
            toggledId = id;
          },
        },
      });

      const checkboxes = screen.getAllByTestId("entity-table-row-select");
      await fireEvent.click(checkboxes[1]);
      expect(toggledId).toBe("e2");
    });

    it("provides at least 24px desktop and 44px mobile hit targets for table controls (#5525)", () => {
      render(EntityTable, {
        props: {
          entities: rows,
          vaultId: "v1",
          sort: { key: "title", direction: "asc" },
          connectionCounts,
          onSort: vi.fn(),
          onFilterType: vi.fn(),
        },
      });

      const selectAllLabel = screen
        .getByTestId("entity-table-select-all")
        .closest("label");
      expect(selectAllLabel?.className).toContain("min-h-6");
      expect(selectAllLabel?.className).toContain("min-w-6");

      const rowCheckboxLabel = screen
        .getAllByTestId("entity-table-row-select")[0]
        .closest("label");
      expect(rowCheckboxLabel?.className).toContain("min-h-6");
      expect(rowCheckboxLabel?.className).toContain("min-w-6");

      const sortBtn = screen.getByTestId("entity-table-sort-title");
      expect(sortBtn.className).toContain("min-h-6");

      const filterBtn = screen.getByTestId("column-filter-btn-title");
      expect(filterBtn.className).toContain("min-h-6");
      expect(filterBtn.className).toContain("min-w-6");

      const rowLink = screen.getAllByTestId("entity-table-row-link")[0];
      // On a phone the link stretches over the whole row, which is 56px tall.
      expect(rowLink.className).toContain("after:inset-0");
      expect(rowLink.closest("tr")?.className).toContain("min-h-14");
      expect(rowLink.className).toContain("md:min-h-6");

      const typeChip = screen.getAllByTestId("entity-table-row-type-filter")[0];
      expect(typeChip.className).toContain("md:min-h-6");
      // The phone names the type with an icon instead of the chip.
      expect(typeChip.className).toContain("hidden");
      expect(
        screen
          .getAllByTestId("entity-table-row-type-icon")[0]
          .querySelector('[role="img"]')
          ?.getAttribute("aria-label"),
      ).toBe("Character");
    });
  });
});
