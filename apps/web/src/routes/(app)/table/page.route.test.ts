/** @vitest-environment jsdom */

import { render, screen, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import { SvelteURL } from "svelte/reactivity";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Entity } from "schema";
import RoutePage from "./+page.svelte";
import { vault } from "#lib/stores/vault.svelte.js";
import { graph } from "#lib/stores/graph.svelte.js";
import { explorerUIStore } from "#lib/stores/ui/explorer-ui.svelte.js";
import { UI_STORAGE_KEYS } from "#lib/stores/ui/persistence.js";
import { feedbackDialog } from "#lib/stores/ui/feedback-dialog.svelte.js";

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => `/${p.replace(/^\//, "")}`,
  resolve: (route: string) => route.replace(/\/\([^)]+\)/g, "") || "/",
}));
vi.mock("$app/navigation", () => ({ goto: vi.fn() }));

const { mockPage } = vi.hoisted(() => ({
  mockPage: {
    url: new URL("http://localhost/table"),
  },
}));

vi.mock("$app/state", () => ({
  page: mockPage,
}));

type MutableVaultMock = {
  bulkDelete?: any;
  activeVaultId: string | null;
  isInitialized: boolean;
  isGuest?: boolean;
  status?: string;
  allEntities: Entity[];
  retryInit: ReturnType<typeof vi.fn>;
  bootDiagnostics: {
    status: "idle" | "booting" | "ready" | "failed" | "timed_out";
    activePhase: string | null;
    errorCode: string | null;
    formatDiagnosticSummary: () => string;
  };
};

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    activeVaultId: null as string | null,
    isInitialized: false,
    isGuest: false,
    status: "idle",
    allEntities: [] as Entity[],
    bulkDelete: vi.fn(),
    retryInit: vi.fn(),
    bootDiagnostics: {
      status: "idle",
      activePhase: null,
      errorCode: null,
      formatDiagnosticSummary: () =>
        "Vault startup diagnostics\nStatus: idle\nPhase: none",
    },
  },
}));
vi.mock("#lib/stores/ui/feedback-dialog.svelte.js", () => ({
  feedbackDialog: {
    open: vi.fn(),
  },
}));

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

const mutableVault = vault as unknown as MutableVaultMock;

describe("/table page", () => {
  beforeEach(() => {
    mockPage.url = new URL("http://localhost/table");
    mutableVault.activeVaultId = "v1";
    mutableVault.isInitialized = true;
    mutableVault.isGuest = false;
    mutableVault.status = "idle";
    mutableVault.allEntities = [];
    mutableVault.bootDiagnostics.status = "ready";
    mutableVault.bootDiagnostics.activePhase = "ready";
    mutableVault.bootDiagnostics.errorCode = null;
    mutableVault.bootDiagnostics.formatDiagnosticSummary = () =>
      "Vault startup diagnostics\nStatus: ready\nPhase: ready";
    // typeFilters/labelFilters now read from these module-level singletons
    // (shared with the Graph view), not private component state, so they
    // must be reset between tests to avoid cross-test leakage.
    graph.clearCategoryFilters();
    explorerUIStore.clearLabelFilters();
    window.localStorage.removeItem(UI_STORAGE_KEYS.TABLE_SORT);
    vi.clearAllMocks();
  });

  afterEach(() => {
    window.localStorage.removeItem(UI_STORAGE_KEYS.TABLE_SORT);
  });

  const openAuditPanel = async () => {
    await fireEvent.click(screen.getByTestId("entity-table-audit-toggle"));
  };

  const applySearchAndSummaryColumnFilter = async () => {
    await fireEvent.input(
      screen.getByRole("combobox", { name: "Search entities" }),
      {
        target: { value: "Al" },
      },
    );
    await fireEvent.click(screen.getByTestId("column-filter-btn-summary"));
    await fireEvent.click(
      screen.getByRole("menuitem", { name: "Missing summary" }),
    );
  };

  it("shows a loading state until the vault is initialized", () => {
    mutableVault.isInitialized = false;
    render(RoutePage);
    expect(screen.getByTestId("entity-table-loading")).toBeTruthy();
  });

  it("prompts to open a vault when none is active", () => {
    mutableVault.activeVaultId = null;
    render(RoutePage);
    expect(screen.getByText("No vault open")).toBeTruthy();
  });

  it("shows an empty state when the vault has no entities", () => {
    render(RoutePage);
    expect(screen.getByText("No entities yet")).toBeTruthy();
  });

  it("renders the table with a count when entities exist", () => {
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Aldric" }),
      entity({ id: "e2", title: "Brindlewood", type: "location" }),
    ];
    render(RoutePage);

    expect(screen.getByTestId("entity-table")).toBeTruthy();
    expect(screen.getByTestId("entity-table-count").textContent).toContain("2");
    expect(screen.getAllByTestId("entity-table-row")).toHaveLength(2);
    expect(
      screen.getByTestId("entity-table-connections-e1").textContent?.trim(),
    ).toBe("0");
  });

  it("toggles the mobile filter panel and shows active filter badge", async () => {
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Aldric", type: "character" }),
      entity({ id: "e2", title: "Brindlewood", type: "location" }),
    ];
    render(RoutePage);

    const toggleBtn = screen.getByTestId("entity-table-mobile-filters-toggle");
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("entity-table-active-filter-badge")).toBeNull();

    // Toggle open
    await fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");

    // Click a type filter
    const typeFilters = screen.getAllByTestId("entity-table-type-filter");
    await fireEvent.click(typeFilters[0]);

    // Active filter badge appears with count 1
    const badge = screen.getByTestId("entity-table-active-filter-badge");
    expect(badge.textContent?.trim()).toBe("1");

    // Clear filters
    const clearBtn = screen.getByTestId("entity-table-clear-filters");
    await fireEvent.click(clearBtn);
    expect(screen.queryByTestId("entity-table-active-filter-badge")).toBeNull();
  });

  it("keeps type/label filter state isolated from graph view", async () => {
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Aldric", type: "character" }),
      entity({ id: "e2", title: "Brindlewood", type: "location" }),
    ];
    render(RoutePage);

    const toggleBtn = screen.getByTestId("entity-table-mobile-filters-toggle");
    await fireEvent.click(toggleBtn);
    await fireEvent.click(screen.getAllByTestId("entity-table-type-filter")[0]);

    // Table view filters are isolated and do not mutate the shared graph store
    expect(graph.activeCategories.size).toBe(0);

    const graphLink = screen.getByTestId("table-browse-as-graph");
    expect(graphLink.getAttribute("href")).toBe("/");
  });

  it("opens VaultAuditPanel automatically when URL has ?mode=audit", () => {
    mockPage.url = new URL("http://localhost/table?mode=audit");
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Aldric", type: "character", image: "" }),
      entity({ id: "e2", title: "Brindlewood", type: "location" }),
    ];
    render(RoutePage);

    expect(screen.getByTestId("vault-audit-panel")).toBeTruthy();
    expect(screen.getByTestId("vault-audit-panel").id).toBe(
      "vault-audit-panel",
    );
    expect(screen.getByText("Vault Audit")).toBeTruthy();
    expect(
      screen.getByText("Missing summary, labels, or connections"),
    ).toBeTruthy();
  });

  it("toggles VaultAuditPanel via the desktop audit button", async () => {
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Aldric", type: "character" }),
    ];
    render(RoutePage);

    expect(screen.queryByTestId("vault-audit-panel")).toBeNull();
    const auditBtn = screen.getByTestId("entity-table-audit-toggle");
    await fireEvent.click(auditBtn);
    expect(screen.getByTestId("vault-audit-panel")).toBeTruthy();

    await fireEvent.click(screen.getByTestId("vault-audit-close"));
    expect(screen.queryByTestId("vault-audit-panel")).toBeNull();
  });

  it("applies an audit preset when clicked", async () => {
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Aldric", type: "character", image: "" }),
      entity({
        id: "e2",
        title: "Lyra",
        type: "character",
        image: "images/lyra.png",
      }),
      entity({ id: "e3", title: "Old Keep", type: "location", image: "" }),
    ];
    render(RoutePage);

    const auditBtn = screen.getByTestId("entity-table-audit-toggle");
    await fireEvent.click(auditBtn);

    const presetBtn = screen.getByTestId(
      "audit-preset-characters-missing-portraits",
    );
    await fireEvent.click(presetBtn);

    // Filtered rows should only show Aldric (character with missing image)
    const rows = screen.getAllByTestId("entity-table-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Aldric");
  });

  it("applies finding drill-down when a finding card is clicked", async () => {
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Aldric", content: "" }),
      entity({ id: "e2", title: "Brindlewood", content: "A bustling town." }),
    ];
    render(RoutePage);

    const auditBtn = screen.getByTestId("entity-table-audit-toggle");
    await fireEvent.click(auditBtn);

    const card = screen.getByTestId("audit-card-missing-descriptions");
    await fireEvent.click(card);

    // Filtered rows should only show Aldric (no summary)
    const rows = screen.getAllByTestId("entity-table-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Aldric");
  });

  it("opens VaultAuditPanel with distribution tab when URL has ?mode=overview", () => {
    mockPage.url = new URL("http://localhost/table?mode=overview");
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Aldric", type: "character" }),
      entity({ id: "e2", title: "Brindlewood", type: "location" }),
    ];
    render(RoutePage);

    expect(screen.getByTestId("vault-audit-panel")).toBeTruthy();
    expect(screen.getByTestId("vault-distribution-chart")).toBeTruthy();
  });

  it("closes and resets VaultAuditPanel when its URL mode is removed", async () => {
    mockPage.url = new SvelteURL("http://localhost/table?mode=overview");
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Aldric", type: "character" }),
    ];
    render(RoutePage);

    expect(screen.getByTestId("vault-distribution-chart")).toBeTruthy();

    mockPage.url.searchParams.delete("mode");
    await tick();

    expect(screen.queryByTestId("vault-audit-panel")).toBeNull();

    await fireEvent.click(screen.getByTestId("entity-table-audit-toggle"));
    expect(screen.getByTestId("audit-card-missing-images")).toBeTruthy();
  });

  it("switches between findings and distribution tabs inside VaultAuditPanel", async () => {
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Aldric", type: "character" }),
      entity({ id: "e2", title: "Brindlewood", type: "location" }),
    ];
    render(RoutePage);

    const auditBtn = screen.getByTestId("entity-table-audit-toggle");
    await fireEvent.click(auditBtn);

    // Starts in findings tab
    expect(screen.getByTestId("audit-card-missing-images")).toBeTruthy();

    // Click distribution tab
    const distTab = screen.getByTestId("audit-tab-distribution");
    await fireEvent.click(distTab);

    expect(screen.getByTestId("vault-distribution-chart")).toBeTruthy();
    expect(screen.queryByTestId("audit-card-missing-images")).toBeNull();

    // Switch back to findings tab
    const findingsTab = screen.getByTestId("audit-tab-findings");
    await fireEvent.click(findingsTab);

    expect(screen.getByTestId("audit-card-missing-images")).toBeTruthy();
    expect(findingsTab.getAttribute("aria-controls")).toBe("audit-panel");
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(
      findingsTab.id,
    );

    await fireEvent.keyDown(findingsTab, { key: "ArrowRight" });
    expect(distTab.getAttribute("aria-selected")).toBe("true");
    expect(distTab.getAttribute("tabindex")).toBe("0");
    expect(document.activeElement).toBe(distTab);
  });

  it("filters table entities when clicking a distribution category bar", async () => {
    mockPage.url = new URL("http://localhost/table?mode=overview");
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Aldric", type: "character" }),
      entity({
        id: "e2",
        title: "Alaric",
        type: "character",
        content: "Has a summary",
      }),
      entity({ id: "e3", title: "Albrook", type: "location" }),
    ];
    render(RoutePage);

    await applySearchAndSummaryColumnFilter();
    expect(screen.getAllByTestId("entity-table-row")).toHaveLength(2);

    const charBar = screen.getByTestId("distribution-bar-character");
    await fireEvent.click(charBar);

    const rows = screen.getAllByTestId("entity-table-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Aldric");
    expect(
      (
        screen.getByRole("combobox", {
          name: "Search entities",
        }) as HTMLInputElement
      ).value,
    ).toBe("Al");
  });

  it("filters table entities when clicking a distribution label bar", async () => {
    mockPage.url = new URL("http://localhost/table?mode=overview");
    mutableVault.allEntities = [
      entity({
        id: "e1",
        title: "Aldric",
        type: "character",
        labels: ["Hero"],
      }),
      entity({
        id: "e3",
        title: "Alaric",
        type: "character",
        labels: ["Hero"],
        content: "Has a summary",
      }),
      entity({
        id: "e2",
        title: "Albrook",
        type: "location",
        labels: ["Place"],
      }),
    ];
    render(RoutePage);

    await applySearchAndSummaryColumnFilter();
    expect(screen.getAllByTestId("entity-table-row")).toHaveLength(2);

    // Switch to By Label
    const labelGroupBtn = screen.getByTestId("distribution-group-label");
    await fireEvent.click(labelGroupBtn);

    const heroBar = screen.getByTestId("distribution-bar-label:Hero");
    await fireEvent.click(heroBar);

    const rows = screen.getAllByTestId("entity-table-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Aldric");
    expect(
      (
        screen.getByRole("combobox", {
          name: "Search entities",
        }) as HTMLInputElement
      ).value,
    ).toBe("Al");
  });

  it("clears an active label filter when drilling down to unlabelled entities", async () => {
    mockPage.url = new URL("http://localhost/table?mode=overview");
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Unlabelled", labels: [] }),
      entity({ id: "e2", title: "Labelled", labels: ["reviewed"] }),
    ];
    render(RoutePage);

    await fireEvent.click(screen.getByTestId("distribution-group-label"));
    await fireEvent.click(
      screen.getByTestId("distribution-bar-label:reviewed"),
    );
    expect(screen.getAllByTestId("entity-table-row")).toHaveLength(1);

    await fireEvent.click(
      screen.getByTestId("distribution-bar-synthetic:unlabelled"),
    );

    const rows = screen.getAllByTestId("entity-table-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Unlabelled");
  });

  it("applies the unconnected characters preset to the table rows", async () => {
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Isolated Character", type: "character" }),
      entity({
        id: "e2",
        title: "Connected Character",
        type: "character",
        connections: [{ target: "e1", type: "related_to", strength: 1 }],
      }),
      entity({ id: "e3", title: "Isolated Location", type: "location" }),
    ];
    render(RoutePage);

    await openAuditPanel();
    await fireEvent.click(
      screen.getByTestId("audit-preset-unconnected-characters"),
    );

    const rows = screen.getAllByTestId("entity-table-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Isolated Character");
  });

  it("applies the sparse locations preset to the table rows", async () => {
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Sparse Location", type: "location" }),
      entity({
        id: "e2",
        title: "Described Location",
        type: "location",
        content: "A busy market town.",
      }),
      entity({ id: "e3", title: "Undescribed Character", type: "character" }),
    ];
    render(RoutePage);

    await openAuditPanel();
    await fireEvent.click(screen.getByTestId("audit-preset-sparse-locations"));

    const rows = screen.getAllByTestId("entity-table-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Sparse Location");
  });

  it("applies the all flagged preset to the table rows", async () => {
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Flagged Entity" }),
      entity({
        id: "e2",
        title: "Complete Entity",
        content: "A complete description.",
        labels: ["reviewed"],
        connections: [{ target: "e1", type: "related_to", strength: 1 }],
      }),
    ];
    render(RoutePage);

    await openAuditPanel();
    await fireEvent.click(screen.getByTestId("audit-preset-all-flagged"));

    const rows = screen.getAllByTestId("entity-table-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Flagged Entity");
  });

  it("applies the zero connections drill-down to the table rows", async () => {
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Isolated Entity" }),
      entity({
        id: "e2",
        title: "Connected Entity",
        connections: [{ target: "e1", type: "related_to", strength: 1 }],
      }),
    ];
    render(RoutePage);

    await openAuditPanel();
    await fireEvent.click(screen.getByTestId("audit-card-zero-connections"));

    const rows = screen.getAllByTestId("entity-table-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Isolated Entity");
  });

  it("applies the unlabelled drill-down to the table rows", async () => {
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Unlabelled Entity" }),
      entity({ id: "e2", title: "Labelled Entity", labels: ["reviewed"] }),
    ];
    render(RoutePage);

    await openAuditPanel();
    await fireEvent.click(screen.getByTestId("audit-card-unlabelled"));

    const rows = screen.getAllByTestId("entity-table-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Unlabelled Entity");
  });

  it("applies the incomplete drill-down to the table rows", async () => {
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Incomplete Entity" }),
      entity({
        id: "e2",
        title: "Complete Entity",
        content: "A complete description.",
        labels: ["reviewed"],
        connections: [{ target: "e1", type: "related_to", strength: 1 }],
      }),
    ];
    render(RoutePage);

    await openAuditPanel();
    await fireEvent.click(screen.getByTestId("audit-card-incomplete"));

    const rows = screen.getAllByTestId("entity-table-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Incomplete Entity");
  });

  it("retains selection while sorting and clears it when filters change", async () => {
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Aldric", type: "character" }),
      entity({ id: "e2", title: "Brindlewood", type: "location" }),
    ];
    render(RoutePage);
    await fireEvent.click(
      screen.getByRole("checkbox", { name: "Select Aldric" }),
    );
    await fireEvent.click(screen.getByTestId("entity-table-sort-title"));
    expect(
      screen.getByTestId("entity-table-selection-count").textContent,
    ).toContain("1 selected");
    expect(
      (
        screen.getByRole("checkbox", {
          name: "Select Aldric",
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);

    await fireEvent.click(screen.getAllByTestId("entity-table-type-filter")[0]);
    expect(screen.queryByTestId("entity-table-selection-toolbar")).toBeNull();
    expect(
      (
        screen.getByRole("checkbox", {
          name: "Select Aldric",
        }) as HTMLInputElement
      ).checked,
    ).toBe(false);
  });

  it("dismisses a row context menu before clearing its selection on Escape", async () => {
    mutableVault.allEntities = [entity({ id: "e1", title: "Aldric" })];
    render(RoutePage);
    await fireEvent.contextMenu(screen.getByTestId("entity-table-row"), {
      clientX: 10,
      clientY: 20,
    });
    expect(screen.getByTestId("entity-table-context-menu")).toBeTruthy();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("entity-table-context-menu")).toBeNull();
    expect(
      screen.getByTestId("entity-table-selection-count").textContent,
    ).toContain("1 selected");
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("entity-table-selection-toolbar")).toBeNull();
  });

  it.each([
    {
      bootStatus: "timed_out" as const,
      isInitialized: false,
      vaultStatus: "loading",
      expectedMode: "vault-stalled",
      errorCode: null,
    },
    {
      bootStatus: "failed" as const,
      isInitialized: false,
      vaultStatus: "error",
      expectedMode: "vault-failed",
      errorCode: "registry_failed",
    },
    {
      bootStatus: "ready" as const,
      isInitialized: true,
      vaultStatus: "error",
      expectedMode: "vault-failed",
      errorCode: null,
    },
  ])(
    "renders VaultStartupRecovery for $bootStatus (initialized=$isInitialized) instead of infinite loader or 'No entities yet'",
    async ({
      bootStatus,
      isInitialized,
      vaultStatus,
      expectedMode,
      errorCode,
    }) => {
      mutableVault.isInitialized = isInitialized;
      mutableVault.status = vaultStatus;
      mutableVault.allEntities = [];
      mutableVault.bootDiagnostics.status = bootStatus;
      mutableVault.bootDiagnostics.activePhase = "vault_data_ready";
      mutableVault.bootDiagnostics.errorCode = errorCode;
      mutableVault.bootDiagnostics.formatDiagnosticSummary = () =>
        `Vault startup diagnostics\nStatus: ${bootStatus}`;

      render(RoutePage);

      const recovery = screen.getByTestId("vault-startup-recovery");
      expect(recovery.getAttribute("data-recovery-mode")).toBe(expectedMode);
      expect(screen.queryByTestId("entity-table-loading")).toBeNull();
      expect(screen.queryByText("No entities yet")).toBeNull();
      expect(recovery.textContent).not.toMatch(
        /clear site data|indexeddb|opfs|reset.*vault/i,
      );

      await fireEvent.click(screen.getByTestId("vault-recovery-retry"));
      expect(mutableVault.retryInit).toHaveBeenCalledOnce();

      await fireEvent.click(screen.getByTestId("vault-recovery-report"));
      expect(feedbackDialog.open).toHaveBeenCalledWith({
        kind: "problem",
        area: "tables",
        description: `Vault startup diagnostics\nStatus: ${bootStatus}`,
      });
    },
  );

  it("shows loading while retrying from initialized error state and shows vault-stalled if retry times out with 0 entities", () => {
    mutableVault.isInitialized = true;
    mutableVault.status = "loading";
    mutableVault.allEntities = [];
    mutableVault.bootDiagnostics.status = "booting";

    const { unmount } = render(RoutePage);
    expect(screen.getByTestId("entity-table-loading")).toBeTruthy();
    expect(screen.queryByText("No entities yet")).toBeNull();
    unmount();

    mutableVault.bootDiagnostics.status = "timed_out";
    render(RoutePage);
    const recovery = screen.getByTestId("vault-startup-recovery");
    expect(recovery.getAttribute("data-recovery-mode")).toBe("vault-stalled");
    expect(screen.queryByText("No entities yet")).toBeNull();
  });

  it("persists desktop column sort across remount and restores row order and aria-sort", async () => {
    mutableVault.allEntities = [
      entity({ id: "e1", title: "Aldric", modifiedAt: 100 }),
      entity({ id: "e2", title: "Brindlewood", modifiedAt: 300 }),
      entity({ id: "e3", title: "Cinder", modifiedAt: 200 }),
    ];

    const { unmount } = render(RoutePage);

    expect(
      screen
        .getAllByTestId("entity-table-row")
        .map((row) => row.textContent?.trim()),
    ).toEqual([
      expect.stringContaining("Aldric"),
      expect.stringContaining("Brindlewood"),
      expect.stringContaining("Cinder"),
    ]);

    const modifiedSortBtn = screen.getByTestId("entity-table-sort-modified");
    await fireEvent.click(modifiedSortBtn);
    await fireEvent.click(modifiedSortBtn);

    expect(
      JSON.parse(window.localStorage.getItem(UI_STORAGE_KEYS.TABLE_SORT)!),
    ).toEqual({ key: "modified", direction: "desc" });
    expect(modifiedSortBtn.closest("th")?.getAttribute("aria-sort")).toBe(
      "descending",
    );
    expect(
      screen
        .getAllByTestId("entity-table-row")
        .map((row) => row.textContent?.trim()),
    ).toEqual([
      expect.stringContaining("Brindlewood"),
      expect.stringContaining("Cinder"),
      expect.stringContaining("Aldric"),
    ]);

    unmount();

    render(RoutePage);
    const restoredSortBtn = screen.getByTestId("entity-table-sort-modified");
    expect(restoredSortBtn.closest("th")?.getAttribute("aria-sort")).toBe(
      "descending",
    );
    expect(
      screen
        .getByTestId("entity-table-sort-title")
        .closest("th")
        ?.getAttribute("aria-sort"),
    ).toBe("none");
    expect(
      screen
        .getAllByTestId("entity-table-row")
        .map((row) => row.textContent?.trim()),
    ).toEqual([
      expect.stringContaining("Brindlewood"),
      expect.stringContaining("Cinder"),
      expect.stringContaining("Aldric"),
    ]);
  });

  it("shares clickable row label filters with explorerUIStore and graph while keeping typeFilters isolated", async () => {
    mutableVault.allEntities = [
      entity({
        id: "e1",
        title: "Aldric",
        type: "character",
        labels: ["hero", "noble"],
      }),
      entity({
        id: "e2",
        title: "Bram",
        type: "character",
        labels: ["merchant"],
      }),
      entity({
        id: "e3",
        title: "Citadel",
        type: "location",
        labels: ["noble"],
      }),
    ];
    // Pre-existing Graph/Explorer label filter carries into Table on mount.
    explorerUIStore.toggleLabelFilter("merchant", false);
    render(RoutePage);

    expect(screen.getAllByTestId("entity-table-row")).toHaveLength(1);
    expect(screen.getByText("Bram")).toBeTruthy();
    expect([...graph.activeLabels]).toEqual(["merchant"]);

    // Clear merchant by clicking its active chip.
    await fireEvent.click(screen.getByTestId("label-badge-filter"));
    expect(explorerUIStore.labelFilters.size).toBe(0);
    expect(screen.getAllByTestId("entity-table-row")).toHaveLength(3);

    // Click #noble on Aldric: replaces selection and updates graph.activeLabels.
    const nobleBadges = screen
      .getAllByTestId("label-badge-filter")
      .filter((el) => el.textContent?.trim() === "noble");
    await fireEvent.click(nobleBadges[0]);
    expect([...explorerUIStore.labelFilters]).toEqual(["noble"]);
    expect([...graph.activeLabels]).toEqual(["noble"]);
    expect(screen.getAllByTestId("entity-table-row")).toHaveLength(2);

    // Ctrl+Click #hero on Aldric adds a second active label (multi-label AND).
    const heroBadge = screen
      .getAllByTestId("label-badge-filter")
      .find((el) => el.textContent?.trim() === "hero")!;
    await fireEvent.click(heroBadge, { ctrlKey: true });
    expect(explorerUIStore.labelFilters).toEqual(new Set(["noble", "hero"]));
    expect(screen.getAllByTestId("entity-table-row")).toHaveLength(1);
    expect(screen.getByText("Aldric")).toBeTruthy();

    // Removing #hero via TableFilterBar keeps #noble active.
    await fireEvent.click(
      screen.getByRole("button", { name: "Remove hero filter" }),
    );
    expect([...explorerUIStore.labelFilters]).toEqual(["noble"]);
    expect(screen.getAllByTestId("entity-table-row")).toHaveLength(2);
    expect(graph.activeCategories.size).toBe(0);
  });

  it("clears shared labels from EmptyState when no entities match", async () => {
    mutableVault.allEntities = [
      entity({
        id: "e1",
        title: "Aldric",
        type: "character",
        labels: ["hero"],
      }),
    ];
    explorerUIStore.toggleLabelFilter("nonexistent", false);
    render(RoutePage);
    expect(screen.getByText("No matching entities")).toBeTruthy();

    await fireEvent.click(
      screen.getByRole("button", { name: "Clear filters" }),
    );

    expect(explorerUIStore.labelFilters.size).toBe(0);
    expect(screen.getAllByTestId("entity-table-row")).toHaveLength(1);
  });
});
