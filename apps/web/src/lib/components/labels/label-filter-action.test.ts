import { describe, expect, it, vi } from "vitest";
import {
  applyEntityLabelFilter,
  canFilterLabelsInCurrentView,
  getLabelFilterAriaLabel,
  isLabelFilterActive,
} from "./label-filter-action.js";
import { ExplorerUIStore } from "#lib/stores/ui/explorer-ui.svelte.js";

describe("label-filter-action", () => {
  describe("isLabelFilterActive", () => {
    it("returns true when the exact label is in activeLabels", () => {
      expect(
        isLabelFilterActive(new Set(["merchant", "noble"]), "merchant"),
      ).toBe(true);
    });

    it("returns false when undefined or label not present", () => {
      expect(isLabelFilterActive(undefined, "merchant")).toBe(false);
      expect(isLabelFilterActive(new Set(["Merchant"]), "merchant")).toBe(
        false,
      );
    });
  });

  describe("getLabelFilterAriaLabel", () => {
    it("says Clear filter only when active and it is the sole active label", () => {
      expect(getLabelFilterAriaLabel("merchant", true, 1)).toBe(
        "Clear filter for label #merchant",
      );
    });

    it("says Filter by label when inactive or when multiple labels are active", () => {
      expect(getLabelFilterAriaLabel("merchant", false, 0)).toBe(
        "Filter by label #merchant",
      );
      expect(getLabelFilterAriaLabel("merchant", true, 2)).toBe(
        "Filter by label #merchant",
      );
    });
  });

  describe("canFilterLabelsInCurrentView", () => {
    it("returns false for standalone popout views", () => {
      expect(
        canFilterLabelsInCurrentView({
          pathname: "/",
          isPopout: true,
          isExplorerOpen: true,
          isExplorerWorkspace: true,
        }),
      ).toBe(false);
    });

    it("returns false for /table and /timeline views even when Explorer is open", () => {
      expect(
        canFilterLabelsInCurrentView({
          pathname: "/table",
          isExplorerOpen: true,
          isExplorerWorkspace: true,
        }),
      ).toBe(false);
      expect(
        canFilterLabelsInCurrentView({
          pathname: "/table/view",
          isExplorerOpen: true,
        }),
      ).toBe(false);
      expect(
        canFilterLabelsInCurrentView({
          pathname: "/timeline",
          isExplorerOpen: true,
        }),
      ).toBe(false);
      expect(
        canFilterLabelsInCurrentView({
          pathname: "/timeline/era-1",
          isExplorerWorkspace: true,
        }),
      ).toBe(false);
    });

    it("returns true for Graph and guest routes", () => {
      expect(canFilterLabelsInCurrentView({ pathname: "/" })).toBe(true);
      expect(canFilterLabelsInCurrentView({ pathname: "" })).toBe(true);
      expect(
        canFilterLabelsInCurrentView({ pathname: "/guest/publish-123" }),
      ).toBe(true);
    });

    it("returns true on /map when Explorer sidebar or workspace is open, false otherwise", () => {
      expect(
        canFilterLabelsInCurrentView({
          pathname: "/map",
          isExplorerOpen: false,
          isExplorerWorkspace: false,
        }),
      ).toBe(false);
      expect(
        canFilterLabelsInCurrentView({
          pathname: "/map",
          isExplorerOpen: true,
        }),
      ).toBe(true);
      expect(
        canFilterLabelsInCurrentView({
          pathname: "/vault/v1",
          isExplorerWorkspace: true,
        }),
      ).toBe(true);
    });
  });

  describe("applyEntityLabelFilter", () => {
    it("stops propagation and ignores blank or whitespace-only labels", () => {
      const store = new ExplorerUIStore();
      const stopPropagation = vi.fn();

      const result = applyEntityLabelFilter("   ", { stopPropagation }, store);

      expect(stopPropagation).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ applied: false, active: false, label: "" });
      expect(store.labelFilters.size).toBe(0);
    });

    it("replaces previous label on normal click and toggles off when sole active label", () => {
      const store = new ExplorerUIStore();
      const stopPropagation = vi.fn();

      const first = applyEntityLabelFilter("noble", { stopPropagation }, store);
      expect(first).toEqual({ applied: true, active: true, label: "noble" });
      expect([...store.labelFilters]).toEqual(["noble"]);

      const replaced = applyEntityLabelFilter(
        "merchant",
        { stopPropagation },
        store,
      );
      expect(replaced).toEqual({
        applied: true,
        active: true,
        label: "merchant",
      });
      expect([...store.labelFilters]).toEqual(["merchant"]);

      const cleared = applyEntityLabelFilter(
        "merchant",
        { stopPropagation },
        store,
      );
      expect(cleared).toEqual({
        applied: true,
        active: false,
        label: "merchant",
      });
      expect(store.labelFilters.size).toBe(0);
      expect(stopPropagation).toHaveBeenCalledTimes(3);
    });

    it("supports multi-label toggle with Ctrl or Meta key", () => {
      const store = new ExplorerUIStore();

      applyEntityLabelFilter("noble", undefined, store);
      const added = applyEntityLabelFilter(
        "merchant",
        { ctrlKey: true },
        store,
      );
      expect(added).toEqual({
        applied: true,
        active: true,
        label: "merchant",
      });
      expect(store.labelFilters.has("noble")).toBe(true);
      expect(store.labelFilters.has("merchant")).toBe(true);

      const removed = applyEntityLabelFilter("noble", { metaKey: true }, store);
      expect(removed).toEqual({ applied: true, active: false, label: "noble" });
      expect([...store.labelFilters]).toEqual(["merchant"]);
    });
  });
});
