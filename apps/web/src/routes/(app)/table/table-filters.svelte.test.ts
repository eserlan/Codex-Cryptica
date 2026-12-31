import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ViewPreset } from "#lib/stores/view-presets.js";
import {
  DEFAULT_SORT_STATE,
  SORT_KEYS,
  type SortDirection,
  type SortKey,
} from "#lib/components/table/entityTableSort.js";
import {
  UIPersistence,
  UI_STORAGE_KEYS,
  type StorageLike,
} from "#lib/stores/ui/persistence.js";
import {
  ExplorerUIStore,
  explorerUIStore,
} from "#lib/stores/ui/explorer-ui.svelte.js";
import { TableFilters } from "./table-filters.svelte.js";

function createMemoryStorage(initial: Record<string, string> = {}): {
  storage: StorageLike;
  data: Map<string, string>;
} {
  const data = new Map(Object.entries(initial));
  const storage: StorageLike = {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      data.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      data.delete(key);
    }),
  };
  return { storage, data };
}

describe("TableFilters", () => {
  beforeEach(() => {
    explorerUIStore.clearLabelFilters();
    window.localStorage.removeItem(UI_STORAGE_KEYS.TABLE_SORT);
  });

  afterEach(() => {
    explorerUIStore.clearLabelFilters();
    window.localStorage.removeItem(UI_STORAGE_KEYS.TABLE_SORT);
    vi.restoreAllMocks();
  });

  it("toggles independent filters and measures filter and sort transitions", () => {
    const measure = vi.fn((_operation, update) => update());
    const filters = new TableFilters(measure);
    filters.toggleType("character");
    filters.toggleLabel("hero");
    filters.toggleIncompleteOnly();
    filters.handleUpdateColumnFilters({ imageMode: "missing_image" });
    expect(filters.activeFilterCount).toBe(4);
    expect(filters.hasActiveFilters).toBe(true);
    filters.toggleType("character");
    filters.toggleLabel("hero");
    expect(filters.typeFilters.size).toBe(0);
    expect(filters.labelFilters.size).toBe(0);
    filters.handleSort("title");
    expect(filters.sort).toEqual({ key: "title", direction: "desc" });
    expect(measure).toHaveBeenCalledWith("table_filter", expect.any(Function));
    expect(measure).toHaveBeenLastCalledWith(
      "table_sort",
      expect.any(Function),
    );
  });

  it("does not count whitespace or inactive column filters", () => {
    const filters = new TableFilters();
    filters.setSearchQuery("  ");
    filters.columnFilters = { imageMode: "all", labelValues: new Set() };
    expect(filters.hasActiveFilters).toBe(false);
    expect(filters.activeFilterCount).toBe(0);
    filters.setSearchQuery("dragon");
    expect(filters.hasActiveFilters).toBe(true);
    expect(filters.activeFilterCount).toBe(0);
  });

  it.each([
    ["audit", null, true, "findings"],
    [null, "true", true, "findings"],
    ["overview", null, true, "distribution"],
    ["overview", "true", true, "findings"],
    [null, null, false, "findings"],
  ] as const)("syncs audit URL mode %s/%s", (mode, audit, open, tab) => {
    const filters = new TableFilters();
    filters.syncAuditMode(mode, audit);
    expect(filters.showAuditPanel).toBe(open);
    expect(filters.auditPanelTab).toBe(tab);
    filters.toggleAuditPanel();
    expect(filters.showAuditPanel).toBe(!open);
  });

  it("toggles distribution selections without clearing unrelated filters", () => {
    const filters = new TableFilters();
    filters.searchQuery = "dragon";
    filters.columnFilters = { imageMode: "missing_image" };
    filters.handleSelectDistributionCategory("character");
    filters.handleSelectDistributionLabel("hero");
    expect(filters.typeFilters).toEqual(new Set(["character"]));
    expect(filters.labelFilters).toEqual(new Set(["hero"]));
    filters.handleSelectDistributionUnlabelled();
    expect(filters.labelFilters.size).toBe(0);
    expect(filters.columnFilters).toEqual({
      imageMode: "missing_image",
      labelMode: "missing",
    });
    filters.handleSelectDistributionUnlabelled();
    expect(filters.columnFilters.labelMode).toBe("all");
    filters.handleSelectDistributionCategory("character");
    filters.handleSelectDistributionLabel("hero");
    filters.handleSelectDistributionLabel("hero");
    expect(filters.typeFilters.size).toBe(0);
    expect(filters.labelFilters.size).toBe(0);
    expect(filters.searchQuery).toBe("dragon");
  });

  it.each([
    ["missing_images", { imageMode: "missing_image" }],
    ["missing_descriptions", { summaryMode: "missing_summary" }],
    ["zero_connections", { connectionsMode: "zero" }],
    ["unlabelled", { labelMode: "missing" }],
    ["incomplete", {}],
  ] as const)("replaces filters for the %s finding", (finding, columns) => {
    const filters = new TableFilters();
    filters.searchQuery = "dragon";
    filters.toggleType("character");
    filters.toggleLabel("hero");
    filters.handleAuditDrillDown(finding);
    expect(filters.columnFilters).toEqual(columns);
    expect(filters.showIncompleteOnly).toBe(finding === "incomplete");
    expect(filters.searchQuery).toBe("");
    expect(filters.typeFilters.size + filters.labelFilters.size).toBe(0);
  });

  it("copies presets, preserves unspecified sort, and distinguishes clear from reset", () => {
    const filters = new TableFilters();
    filters.handleSort("title");
    filters.handleApplyAuditPreset({
      id: "flagged",
      title: "Flagged",
      description: "",
      icon: "",
      showIncompleteOnly: true,
    });
    expect(filters.activeAuditPresetId).toBe("flagged");
    expect(filters.showIncompleteOnly).toBe(true);
    const state = {
      activeCategories: ["character"],
      activeLabels: ["hero"],
      searchQuery: "dragon",
      columnFilters: { imageMode: "missing_image" as const },
    };
    filters.handleApplyPreset({ state } as ViewPreset);
    expect(filters.activeAuditPresetId).toBeNull();
    expect(filters.columnFilters).not.toBe(state.columnFilters);
    expect(filters.sort.direction).toBe("desc");
    filters.clearFilters();
    expect(filters.hasActiveFilters).toBe(false);
    expect(filters.sort.direction).toBe("desc");
    filters.handleResetFilters();
    expect(filters.sort).toEqual({ key: "title", direction: "asc" });
    filters.handleApplyPreset({
      state: { ...state, tableSort: { key: "modified", direction: "desc" } },
    } as ViewPreset);
    expect(filters.sort.key).toBe("modified");
  });

  describe("sort persistence", () => {
    const allSortCombinations: [SortKey, SortDirection][] = SORT_KEYS.flatMap(
      (key) =>
        (["asc", "desc"] as const).map(
          (direction) => [key, direction] as [SortKey, SortDirection],
        ),
    );

    it.each(allSortCombinations)(
      "loads persisted sort %s (%s) on construction",
      (key, direction) => {
        const { storage } = createMemoryStorage({
          [UI_STORAGE_KEYS.TABLE_SORT]: JSON.stringify({ key, direction }),
        });
        const persistence = new UIPersistence({ storage });

        const filters = new TableFilters(undefined, persistence);

        expect(filters.sort).toEqual({ key, direction });
        expect(storage.setItem).not.toHaveBeenCalled();
        expect(storage.removeItem).not.toHaveBeenCalled();
      },
    );

    it("falls back to default sort without writing when key is missing", () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { storage } = createMemoryStorage();
      const persistence = new UIPersistence({ storage });

      const filters = new TableFilters(undefined, persistence);

      expect(filters.sort).toEqual(DEFAULT_SORT_STATE);
      expect(filters.sort).not.toBe(DEFAULT_SORT_STATE);
      expect(storage.setItem).not.toHaveBeenCalled();
      expect(storage.removeItem).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
    });

    it("saves immediately on handleSort, chooseSort, and handleApplyPreset with tableSort", () => {
      const { storage, data } = createMemoryStorage();
      const persistence = new UIPersistence({ storage });
      const filters = new TableFilters(undefined, persistence);

      filters.handleSort("labels");
      expect(JSON.parse(data.get(UI_STORAGE_KEYS.TABLE_SORT)!)).toEqual({
        key: "labels",
        direction: "asc",
      });

      filters.handleSort("labels");
      expect(JSON.parse(data.get(UI_STORAGE_KEYS.TABLE_SORT)!)).toEqual({
        key: "labels",
        direction: "desc",
      });

      // chooseSort starts descending for counts/dates and reverses on repeat
      filters.chooseSort("modified");
      expect(JSON.parse(data.get(UI_STORAGE_KEYS.TABLE_SORT)!)).toEqual({
        key: "modified",
        direction: "desc",
      });

      filters.chooseSort("modified");
      expect(JSON.parse(data.get(UI_STORAGE_KEYS.TABLE_SORT)!)).toEqual({
        key: "modified",
        direction: "asc",
      });

      // chooseSort starts ascending for non-count/non-date columns
      filters.chooseSort("type");
      expect(JSON.parse(data.get(UI_STORAGE_KEYS.TABLE_SORT)!)).toEqual({
        key: "type",
        direction: "asc",
      });

      filters.handleApplyPreset({
        state: {
          activeCategories: [],
          activeLabels: [],
          tableSort: { key: "created", direction: "desc" },
        },
      } as unknown as ViewPreset);
      expect(JSON.parse(data.get(UI_STORAGE_KEYS.TABLE_SORT)!)).toEqual({
        key: "created",
        direction: "desc",
      });
    });

    it("preserves persisted sort on clearFilters and presets without tableSort", () => {
      const initial = JSON.stringify({ key: "connections", direction: "desc" });
      const { storage, data } = createMemoryStorage({
        [UI_STORAGE_KEYS.TABLE_SORT]: initial,
      });
      const persistence = new UIPersistence({ storage });
      const filters = new TableFilters(undefined, persistence);

      filters.toggleType("character");
      filters.clearFilters();
      filters.handleApplyPreset({
        state: {
          activeCategories: ["location"],
          activeLabels: [],
        },
      } as unknown as ViewPreset);

      expect(filters.sort).toEqual({ key: "connections", direction: "desc" });
      expect(data.get(UI_STORAGE_KEYS.TABLE_SORT)).toBe(initial);
      expect(storage.setItem).not.toHaveBeenCalled();
      expect(storage.removeItem).not.toHaveBeenCalled();
    });

    it("resets sort to default and removes persisted key on handleResetFilters", () => {
      const { storage, data } = createMemoryStorage({
        [UI_STORAGE_KEYS.TABLE_SORT]: JSON.stringify({
          key: "modified",
          direction: "desc",
        }),
      });
      const persistence = new UIPersistence({ storage });
      const filters = new TableFilters(undefined, persistence);

      filters.handleResetFilters();

      expect(filters.sort).toEqual(DEFAULT_SORT_STATE);
      expect(storage.removeItem).toHaveBeenCalledWith(
        UI_STORAGE_KEYS.TABLE_SORT,
      );
      expect(data.has(UI_STORAGE_KEYS.TABLE_SORT)).toBe(false);
      expect(storage.setItem).not.toHaveBeenCalled();
    });

    it.each([
      ["corrupt JSON", "{bad"],
      ["null JSON", "null"],
      ["array JSON", "[]"],
      ["number JSON", "42"],
      ["string JSON", '"title"'],
      ["unknown key", '{"key":"status","direction":"asc"}'],
      ["removed key", '{"key":"summary","direction":"asc"}'],
      ["missing direction", '{"key":"modified"}'],
      ["invalid direction", '{"key":"modified","direction":"up"}'],
      ["non-string key", '{"key":123,"direction":"asc"}'],
      ["non-string direction", '{"key":"title","direction":1}'],
    ])(
      "warns and falls back to default without overwriting on %s",
      (_label, rawValue) => {
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        const { storage, data } = createMemoryStorage({
          [UI_STORAGE_KEYS.TABLE_SORT]: rawValue,
        });
        const persistence = new UIPersistence({ storage });

        const filters = new TableFilters(undefined, persistence);

        expect(filters.sort).toEqual(DEFAULT_SORT_STATE);
        expect(warnSpy).toHaveBeenCalledOnce();
        expect(storage.setItem).not.toHaveBeenCalled();
        expect(storage.removeItem).not.toHaveBeenCalled();
        expect(data.get(UI_STORAGE_KEYS.TABLE_SORT)).toBe(rawValue);
      },
    );

    it("degrades gracefully when storage getItem, setItem, and removeItem throw", () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const throwingStorage: StorageLike = {
        getItem: vi.fn(() => {
          throw new Error("SecurityError");
        }),
        setItem: vi.fn(() => {
          throw new Error("QuotaExceededError");
        }),
        removeItem: vi.fn(() => {
          throw new Error("SecurityError");
        }),
      };
      const persistence = new UIPersistence({ storage: throwingStorage });

      const filters = new TableFilters(undefined, persistence);
      expect(filters.sort).toEqual(DEFAULT_SORT_STATE);

      expect(() => filters.handleSort("modified")).not.toThrow();
      expect(filters.sort).toEqual({ key: "modified", direction: "asc" });

      expect(() => filters.handleResetFilters()).not.toThrow();
      expect(filters.sort).toEqual(DEFAULT_SORT_STATE);
      expect(warnSpy).toHaveBeenCalledTimes(3);
    });

    it("hydrates, updates, and resets against window.localStorage via default browserStorage seam", () => {
      window.localStorage.setItem(
        UI_STORAGE_KEYS.TABLE_SORT,
        JSON.stringify({ key: "modified", direction: "desc" }),
      );

      const filters = new TableFilters();
      expect(filters.sort).toEqual({ key: "modified", direction: "desc" });

      filters.handleSort("modified");
      expect(
        JSON.parse(window.localStorage.getItem(UI_STORAGE_KEYS.TABLE_SORT)!),
      ).toEqual({ key: "modified", direction: "asc" });

      filters.handleResetFilters();
      expect(
        window.localStorage.getItem(UI_STORAGE_KEYS.TABLE_SORT),
      ).toBeNull();
    });
  });

  describe("explorerUIStore label filter parity", () => {
    it("proxies labelFilters to the injected ExplorerUIStore and supports replace, multi-toggle, and removeLabel", () => {
      const uiStore = new ExplorerUIStore();
      const filters = new TableFilters(undefined, undefined, uiStore);

      filters.toggleLabel("noble");
      expect([...uiStore.labelFilters]).toEqual(["noble"]);
      expect([...filters.labelFilters]).toEqual(["noble"]);

      // Normal click replaces
      filters.toggleLabel("merchant");
      expect([...uiStore.labelFilters]).toEqual(["merchant"]);

      // Multi-toggle adds
      filters.toggleLabel("noble", true);
      expect(uiStore.labelFilters).toEqual(new Set(["merchant", "noble"]));

      // removeLabel deletes only the specified label
      filters.removeLabel("merchant");
      expect([...uiStore.labelFilters]).toEqual(["noble"]);

      // Normal click on sole active label clears it
      filters.toggleLabel("noble");
      expect(uiStore.labelFilters.size).toBe(0);
    });

    it("clears shared labels and table-local filters on resetForVaultChange while keeping persisted sort", () => {
      const { storage } = createMemoryStorage({
        [UI_STORAGE_KEYS.TABLE_SORT]: JSON.stringify({
          key: "modified",
          direction: "desc",
        }),
      });
      const persistence = new UIPersistence({ storage });
      const uiStore = new ExplorerUIStore();
      const filters = new TableFilters(undefined, persistence, uiStore);

      filters.setSearchQuery("dragon");
      filters.toggleType("character");
      filters.toggleLabel("merchant");
      filters.toggleIncompleteOnly();

      filters.resetForVaultChange();

      expect(uiStore.labelFilters.size).toBe(0);
      expect(filters.labelFilters.size).toBe(0);
      expect(filters.typeFilters.size).toBe(0);
      expect(filters.searchQuery).toBe("");
      expect(filters.showIncompleteOnly).toBe(false);
      expect(filters.sort).toEqual({ key: "modified", direction: "desc" });
    });
  });
});
