import type { TableColumnFilters } from "#lib/components/explorer/entityListFiltering.js";
import type { VaultAuditPreset } from "#lib/components/table/vaultAudit.js";
import type { ViewPreset } from "#lib/stores/view-presets.js";
import {
  UIPersistence as DefaultPersistence,
  UI_STORAGE_KEYS,
  type UIPersistence,
} from "#lib/stores/ui/persistence.js";
import {
  DEFAULT_SORT_STATE,
  nextSortState,
  parseSortState,
  type SortKey,
  type SortState,
} from "#lib/components/table/entityTableSort.js";
import {
  explorerUIStore,
  type ExplorerUIStore,
} from "#lib/stores/ui/explorer-ui.svelte.js";
import type { PerformanceOperation } from "@codex/performance-observability";

function parseStoredSort(raw: string): SortState {
  const parsed = parseSortState(JSON.parse(raw));
  if (!parsed) {
    throw new Error("Invalid persisted table sort state");
  }
  return parsed;
}

function toggleValue(values: Set<string>, value: string) {
  const next = new Set(values);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

function toggleSingleValue(values: Set<string>, value: string) {
  return values.size === 1 && values.has(value)
    ? new Set<string>()
    : new Set([value]);
}

/** Table-local filter and audit transitions. */
export class TableFilters {
  searchQuery = $state("");
  typeFilters = $state<Set<string>>(new Set());
  showIncompleteOnly = $state(false);
  columnFilters = $state<TableColumnFilters>({});
  showAuditPanel = $state(false);
  activeAuditPresetId = $state<string | null>(null);
  auditPanelTab = $state<"findings" | "distribution">("findings");
  sort = $state<SortState>({ ...DEFAULT_SORT_STATE });

  get labelFilters(): Set<string> {
    return this.explorerUI.labelFilters;
  }

  set labelFilters(value: Set<string>) {
    this.explorerUI.labelFilters = value;
  }

  constructor(
    private readonly measure: (
      operation: PerformanceOperation,
      update: () => void,
    ) => void = (_operation, update) => update(),
    private readonly persistence: UIPersistence = new DefaultPersistence(),
    private readonly explorerUI: Pick<
      ExplorerUIStore,
      | "labelFilters"
      | "toggleLabelFilter"
      | "removeLabelFilter"
      | "clearLabelFilters"
    > = explorerUIStore,
  ) {
    this.sort = this.loadSort();
  }

  private loadSort(): SortState {
    return this.persistence.read(UI_STORAGE_KEYS.TABLE_SORT, parseStoredSort, {
      ...DEFAULT_SORT_STATE,
    });
  }

  private saveSort(sort: SortState) {
    this.persistence.write(UI_STORAGE_KEYS.TABLE_SORT, sort);
  }

  syncAuditMode(mode: string | null, audit: string | null) {
    this.showAuditPanel =
      mode === "audit" || audit === "true" || mode === "overview";
    this.auditPanelTab =
      mode === "overview" && audit !== "true" ? "distribution" : "findings";
  }
  handleSort = (key: SortKey) => {
    this.measure("table_sort", () => {
      const next = nextSortState(this.sort, key);
      this.sort = next;
      this.saveSort(next);
    });
  };

  /**
   * Picks a sort from the phone's menu. Counts and dates start with the
   * largest, since that is what someone choosing from a list expects; picking
   * the current sort again reverses it.
   */
  chooseSort = (key: SortKey) => {
    const largestFirst = key === "connections" || key === "modified";
    if (this.sort.key === key || !largestFirst) {
      this.handleSort(key);
      return;
    }
    this.measure("table_sort", () => {
      const next: SortState = { key, direction: "desc" };
      this.sort = next;
      this.saveSort(next);
    });
  };

  toggleType = (type: string) => {
    this.measure("table_filter", () => {
      this.typeFilters = toggleValue(this.typeFilters, type);
    });
  };

  toggleLabel = (label: string, isMulti = false) => {
    this.measure("table_filter", () => {
      this.explorerUI.toggleLabelFilter(label, isMulti);
    });
  };

  removeLabel = (label: string) => {
    this.measure("table_filter", () => {
      this.explorerUI.removeLabelFilter(label);
    });
  };

  toggleIncompleteOnly = () => {
    this.measure("table_filter", () => {
      this.showIncompleteOnly = !this.showIncompleteOnly;
    });
  };

  handleUpdateColumnFilters = (newFilters: TableColumnFilters) => {
    this.measure("table_filter", () => {
      this.columnFilters = newFilters;
    });
  };

  toggleAuditPanel = () => {
    this.showAuditPanel = !this.showAuditPanel;
  };

  handleApplyAuditPreset = (preset: VaultAuditPreset) => {
    this.measure("table_filter", () => {
      this.activeAuditPresetId = preset.id;
      this.searchQuery = "";
      this.labelFilters = new Set();
      if (preset.typeFilter) {
        this.typeFilters = new Set([preset.typeFilter]);
      } else {
        this.typeFilters = new Set();
      }
      this.showIncompleteOnly = preset.showIncompleteOnly ?? false;
      this.columnFilters = preset.columnFilters
        ? { ...preset.columnFilters }
        : {};
    });
  };

  handleAuditDrillDown = (
    finding:
      | "missing_images"
      | "missing_descriptions"
      | "zero_connections"
      | "unlabelled"
      | "incomplete",
  ) => {
    this.measure("table_filter", () => {
      this.activeAuditPresetId = null;
      this.searchQuery = "";
      this.typeFilters = new Set();
      this.labelFilters = new Set();

      if (finding === "missing_images") {
        this.showIncompleteOnly = false;
        this.columnFilters = { imageMode: "missing_image" };
      } else if (finding === "missing_descriptions") {
        this.showIncompleteOnly = false;
        this.columnFilters = { summaryMode: "missing_summary" };
      } else if (finding === "zero_connections") {
        this.showIncompleteOnly = false;
        this.columnFilters = { connectionsMode: "zero" };
      } else if (finding === "unlabelled") {
        this.showIncompleteOnly = false;
        this.columnFilters = { labelMode: "missing" };
      } else if (finding === "incomplete") {
        this.showIncompleteOnly = true;
        this.columnFilters = {};
      }
    });
  };

  handleSelectDistributionCategory = (typeId: string) => {
    this.measure("table_filter", () => {
      this.activeAuditPresetId = null;
      this.typeFilters = toggleSingleValue(this.typeFilters, typeId);
    });
  };

  handleSelectDistributionLabel = (label: string) => {
    this.measure("table_filter", () => {
      this.activeAuditPresetId = null;
      this.labelFilters = toggleSingleValue(this.labelFilters, label);
    });
  };

  handleSelectDistributionUnlabelled = () => {
    this.measure("table_filter", () => {
      this.activeAuditPresetId = null;
      this.labelFilters = new Set();
      this.columnFilters = {
        ...this.columnFilters,
        labelMode:
          this.columnFilters.labelMode === "missing" ? "all" : "missing",
      };
    });
  };

  clearFilters = () => {
    this.measure("table_filter", () => {
      this.resetFilterValues();
    });
  };

  setSearchQuery = (value: string) => {
    this.measure("table_filter", () => {
      this.searchQuery = value;
    });
  };

  showMobileFilters = $state(false);
  hasActiveColumnFilters = $derived(
    Boolean(
      this.columnFilters.nameQuery ||
      (this.columnFilters.imageMode &&
        this.columnFilters.imageMode !== "all") ||
      (this.columnFilters.typeValues &&
        this.columnFilters.typeValues.size > 0) ||
      (this.columnFilters.labelMode &&
        this.columnFilters.labelMode !== "all") ||
      (this.columnFilters.labelValues &&
        this.columnFilters.labelValues.size > 0) ||
      (this.columnFilters.connectionsMode &&
        this.columnFilters.connectionsMode !== "all") ||
      (this.columnFilters.summaryMode &&
        this.columnFilters.summaryMode !== "all") ||
      (this.columnFilters.createdMode &&
        this.columnFilters.createdMode !== "all") ||
      (this.columnFilters.modifiedMode &&
        this.columnFilters.modifiedMode !== "all"),
    ),
  );
  activeFilterCount = $derived(
    this.typeFilters.size +
      this.labelFilters.size +
      (this.showIncompleteOnly ? 1 : 0) +
      (this.hasActiveColumnFilters ? 1 : 0),
  );
  hasActiveFilters = $derived(
    this.searchQuery.trim().length > 0 ||
      this.typeFilters.size > 0 ||
      this.labelFilters.size > 0 ||
      this.showIncompleteOnly ||
      this.hasActiveColumnFilters,
  );

  handleApplyPreset = (preset: ViewPreset) => {
    const s = preset.state;
    this.activeAuditPresetId = null;
    this.searchQuery = s.searchQuery ?? "";
    this.typeFilters = new Set(s.activeCategories);
    this.labelFilters = new Set(s.activeLabels);
    this.showIncompleteOnly = s.showIncompleteOnly ?? false;
    this.columnFilters = s.columnFilters ? { ...s.columnFilters } : {};
    if (s.tableSort) {
      const next: SortState = {
        key: s.tableSort.key,
        direction: s.tableSort.direction,
      };
      this.sort = next;
      this.saveSort(next);
    }
  };

  handleResetFilters = () => {
    this.resetFilterValues();
    this.sort = { ...DEFAULT_SORT_STATE };
    this.persistence.remove(UI_STORAGE_KEYS.TABLE_SORT);
  };

  resetForVaultChange = () => {
    this.resetFilterValues();
  };

  private resetFilterValues() {
    this.activeAuditPresetId = null;
    this.searchQuery = "";
    this.typeFilters = new Set();
    this.explorerUI.clearLabelFilters();
    this.showIncompleteOnly = false;
    this.columnFilters = {};
  }
}
