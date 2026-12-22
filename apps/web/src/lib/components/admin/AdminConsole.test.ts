import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import VaultInventory from "./VaultInventory.svelte";
import {
  AdminConsoleError,
  AdminConsoleService,
  type AdminReport,
  type PublishedDetail,
} from "#lib/services/admin/admin-console.js";
import {
  AdminSharesService,
  type AdminShareListItem,
} from "#lib/services/admin/admin-shares.js";
import { RuntimeConfigService } from "#lib/services/admin/runtime-config.js";
import {
  VaultInventoryService,
  type VaultInventoryRow,
} from "#lib/services/admin/vault-inventory.js";

const navigation = vi.hoisted(() => ({ beforeNavigate: vi.fn() }));
vi.mock("$app/navigation", () => ({
  beforeNavigate: navigation.beforeNavigate,
}));

const row = (
  id: string,
  overrides: Partial<VaultInventoryRow> = {},
): VaultInventoryRow => ({
  id,
  title: `Vault ${id}`,
  sizeBytes: 1024,
  entityCount: 2,
  createdAt: null,
  lastActiveAt: "2026-10-20T10:00:00.000Z",
  ...overrides,
});

const detail = (id: string): PublishedDetail => ({
  id,
  title: `Vault ${id}`,
  entityCount: 1,
  lastActiveAt: null,
  suspension: null,
  listing: null,
  notice: null,
  entities: [{ id: "e1", title: "<b>Mira</b>", type: "character" }],
  reports: [],
});

function setup() {
  const inventory = new VaultInventoryService(vi.fn(), "https://w.test");
  vi.spyOn(inventory, "fetchAll").mockImplementation(
    async (kind, _token, onPage) => {
      const rows = kind === "backups" ? [row("b1")] : [row("p1")];
      onPage?.(rows);
      return rows;
    },
  );
  const console = new AdminConsoleService(vi.fn(), "https://w.test");
  const shares = new AdminSharesService(vi.fn(), "https://w.test");
  return { inventory, console, shares };
}

async function loadConsole(
  services: ReturnType<typeof setup>,
  extra: { configService?: RuntimeConfigService } = {},
) {
  render(VaultInventory, {
    props: {
      service: services.inventory,
      consoleService: services.console,
      sharesService: services.shares,
      ...extra,
    },
  });
  await fireEvent.input(screen.getByLabelText("Admin token"), {
    target: { value: "admin" },
  });
  await fireEvent.click(screen.getByRole("button", { name: "Load" }));
  await screen.findAllByTestId("inventory-row");
}

describe("admin console: flags", () => {
  it("opens the Flags tab with the console token", async () => {
    const services = setup();
    const configService = new RuntimeConfigService(vi.fn(), "https://w.test");
    const load = vi.spyOn(configService, "load").mockResolvedValue({
      settings: [
        {
          kind: "flags",
          name: "adventureArtwork",
          type: "boolean",
          default: false,
          description: "Shows artwork.",
        },
      ],
      environments: {
        staging: {
          flags: { overrides: {}, updatedAt: null },
          variables: { overrides: {}, updatedAt: null },
        },
        prod: {
          flags: { overrides: { adventureArtwork: true }, updatedAt: null },
          variables: { overrides: {}, updatedAt: null },
        },
      },
    });
    await loadConsole(services, { configService });
    await fireEvent.click(screen.getByRole("button", { name: "Flags" }));
    const production = await screen.findByRole("switch", {
      name: "adventureArtwork in Production",
    });
    expect((production as HTMLInputElement).checked).toBe(true);
    expect(load).toHaveBeenCalledOnce();
    expect(load.mock.calls[0]?.[0]).toBe("admin");
    expect(load.mock.calls[0]?.[1]).toBeInstanceOf(AbortSignal);
  });
});

describe("admin console: backups", () => {
  it("keeps delete disabled until the title is typed, then removes the row", async () => {
    const services = setup();
    const deleteBackup = vi
      .spyOn(services.console, "deleteBackup")
      .mockResolvedValue({ deleted: true, existed: true });
    await loadConsole(services);
    await fireEvent.click(
      screen.getByRole("button", { name: "Open Vault b1" }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Delete backup" }),
    );

    const confirm = screen
      .getAllByRole("button", { name: "Delete backup" })
      .at(-1) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    await fireEvent.input(screen.getByLabelText("Type the title to confirm"), {
      target: { value: "Vault b" },
    });
    expect(confirm.disabled).toBe(true);
    await fireEvent.input(screen.getByLabelText("Type the title to confirm"), {
      target: { value: "Vault b1" },
    });
    expect(confirm.disabled).toBe(false);
    await fireEvent.click(confirm);

    expect(deleteBackup).toHaveBeenCalledWith("admin", "b1");
    expect(await screen.findByText("Deleted.")).toBeTruthy();
    expect(screen.queryByTestId("backup-panel")).toBeNull();
    expect(screen.queryAllByTestId("inventory-row")).toHaveLength(0);
  });

  it("keeps a pending reissue open until its one-time code can be shown", async () => {
    const services = setup();
    let finishReissue!: (value: { ownerCode: string }) => void;
    const reissue = vi
      .spyOn(services.console, "reissueBackupCode")
      .mockReturnValue(
        new Promise((resolve) => {
          finishReissue = resolve;
        }),
      );
    await loadConsole(services);
    await fireEvent.click(
      screen.getByRole("button", { name: "Open Vault b1" }),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Reissue code" }));
    await fireEvent.click(screen.getByRole("button", { name: "Reissue" }));

    expect(reissue).toHaveBeenCalled();
    expect(
      (screen.getByRole("button", { name: "Close" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: "Published (1)",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    const guard = navigation.beforeNavigate.mock.calls.at(-1)?.[0] as
      | ((navigation: { cancel: () => void }) => void)
      | undefined;
    const cancelNavigation = vi.fn();
    guard?.({ cancel: cancelNavigation });
    expect(cancelNavigation).toHaveBeenCalledOnce();
    expect(await screen.findByText(/Finish the pending action/)).toBeTruthy();
    finishReissue({ ownerCode: "NEW-CODE-123" });

    expect((await screen.findByTestId("new-owner-code")).textContent).toBe(
      "NEW-CODE-123",
    );
    // The "finish first" notice no longer applies once the action settled.
    expect(screen.queryByText(/Finish the pending action/)).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText("NEW-CODE-123")).toBeNull();
    await fireEvent.click(
      screen.getByRole("button", { name: "Open Vault b1" }),
    );
    expect(screen.queryByText("NEW-CODE-123")).toBeNull();
  });

  it("opens contents only with the vault key and explains a wrong one", async () => {
    const services = setup();
    const openBackup = vi
      .spyOn(services.console, "openBackup")
      .mockRejectedValueOnce(
        new AdminConsoleError("That key does not open this backup.", 404),
      )
      .mockResolvedValueOnce({
        entities: [{ id: "e1", title: "Mira", type: "character" }],
        restorePoints: [],
        deleted: [],
        download: new Blob(["{}"]),
      });
    await loadConsole(services);
    await fireEvent.click(
      screen.getByRole("button", { name: "Open Vault b1" }),
    );
    expect(screen.queryByTestId("backup-contents")).toBeNull();

    await fireEvent.input(screen.getByLabelText("Vault key"), {
      target: { value: "wrong" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(
      await screen.findByText("That key does not open this backup."),
    ).toBeTruthy();
    expect(screen.queryByTestId("backup-contents")).toBeNull();

    await fireEvent.input(screen.getByLabelText("Vault key"), {
      target: { value: " right " },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Open" }));
    const contents = await screen.findByTestId("backup-contents");
    expect(within(contents).getByText("Mira")).toBeTruthy();
    expect(within(contents).getByText("No restore points.")).toBeTruthy();
    expect(openBackup).toHaveBeenLastCalledWith(
      "right",
      "b1",
      expect.any(AbortSignal),
    );
  });
});

describe("admin console: published worlds", () => {
  it("delists a world and updates its status badge", async () => {
    const services = setup();
    vi.spyOn(services.console, "publishedDetail").mockResolvedValue(
      detail("p1"),
    );
    const suspend = vi
      .spyOn(services.console, "suspendPublished")
      .mockResolvedValue({ suspension: "delist" });
    await loadConsole(services);
    await fireEvent.click(
      screen.getByRole("button", { name: "Published (1)" }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Open Vault p1" }),
    );
    const panel = await screen.findByTestId("published-panel");
    // Entity titles are text, never markup.
    expect(await within(panel).findByText("<b>Mira</b>")).toBeTruthy();

    await fireEvent.click(
      within(panel).getByRole("button", { name: "Delist" }),
    );
    await fireEvent.change(
      within(panel).getByLabelText("Reason (optional, kept in the log)"),
      {
        target: { value: "Copyright concern" },
      },
    );
    await fireEvent.click(
      within(panel).getByRole("button", { name: "Confirm" }),
    );

    expect(suspend).toHaveBeenCalledWith(
      "admin",
      "p1",
      "delist",
      "Copyright concern",
    );
    expect(await screen.findByText("Delisted")).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "Delist" })).toBeNull();
    expect(within(panel).getByRole("button", { name: "Restore" })).toBeTruthy();

    vi.spyOn(services.console, "restorePublished").mockResolvedValue({
      suspension: null,
    });
    await fireEvent.click(
      within(panel).getByRole("button", { name: "Restore" }),
    );
    await fireEvent.click(
      within(panel).getByRole("button", { name: "Confirm" }),
    );
    expect(within(panel).getByRole("button", { name: "Delist" })).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "Restore" })).toBeNull();
  });

  it("warns when the action succeeded but the log write failed", async () => {
    const services = setup();
    vi.spyOn(services.console, "publishedDetail").mockResolvedValue(
      detail("p1"),
    );
    vi.spyOn(services.console, "suspendPublished").mockResolvedValue({
      suspension: "disable",
      auditFailed: true,
    });
    await loadConsole(services);
    await fireEvent.click(
      screen.getByRole("button", { name: "Published (1)" }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Open Vault p1" }),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Disable" }));
    await fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(
      await screen.findByText("Done, but the audit log could not record it."),
    ).toBeTruthy();
  });
});

describe("admin console: published world delete and large worlds", () => {
  it("offers no actions until the world has loaded", async () => {
    const services = setup();
    vi.spyOn(services.console, "publishedDetail").mockReturnValue(
      new Promise(() => {}),
    );
    await loadConsole(services);
    await fireEvent.click(
      screen.getByRole("button", { name: "Published (1)" }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Open Vault p1" }),
    );
    expect(screen.getByText("Loading…")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delist" })).toBeNull();
  });

  it("deletes a world after its title is typed", async () => {
    const services = setup();
    vi.spyOn(services.console, "publishedDetail").mockResolvedValue(
      detail("p1"),
    );
    const remove = vi
      .spyOn(services.console, "deletePublished")
      .mockResolvedValue({ deleted: true, existed: true });
    await loadConsole(services);
    await fireEvent.click(
      screen.getByRole("button", { name: "Published (1)" }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Open Vault p1" }),
    );
    await fireEvent.click(
      await screen.findByRole("button", { name: "Delete world" }),
    );
    await fireEvent.input(screen.getByLabelText("Type the title to confirm"), {
      target: { value: "Vault p1" },
    });
    const buttons = screen.getAllByRole("button", { name: "Delete world" });
    await fireEvent.click(buttons.at(-1)!);
    expect(remove).toHaveBeenCalledWith("admin", "p1");
    expect(await screen.findByText("Deleted.")).toBeTruthy();
    expect(screen.queryAllByTestId("inventory-row")).toHaveLength(0);
  });

  it("survives a bundle with a repeated entity id", async () => {
    const services = setup();
    vi.spyOn(services.console, "publishedDetail").mockResolvedValue({
      ...detail("p1"),
      entities: [
        { id: "dup", title: "First", type: "note" },
        { id: "dup", title: "Second", type: "note" },
      ],
    });
    await loadConsole(services);
    await fireEvent.click(
      screen.getByRole("button", { name: "Published (1)" }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Open Vault p1" }),
    );
    expect(await screen.findByText("Second")).toBeTruthy();
    expect(screen.getByText("First")).toBeTruthy();
  });

  it("renders only the first 200 entities of a large world", async () => {
    const services = setup();
    vi.spyOn(services.console, "publishedDetail").mockResolvedValue({
      ...detail("p1"),
      entities: Array.from({ length: 5000 }, (_, i) => ({
        id: `e${i}`,
        title: `Entity ${i}`,
        type: "note",
      })),
    });
    await loadConsole(services);
    await fireEvent.click(
      screen.getByRole("button", { name: "Published (1)" }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Open Vault p1" }),
    );
    expect((await screen.findByTestId("list-overflow")).textContent).toContain(
      "4800 more",
    );
    expect(screen.getByText("Entity 199")).toBeTruthy();
    expect(screen.queryByText("Entity 200")).toBeNull();
  });
});

describe("admin console: reports and log", () => {
  it("loads the next page of the log on request", async () => {
    const services = setup();
    const entry = (id: string) => ({
      schemaVersion: 1 as const,
      id,
      at: "2026-12-07T10:00:00.000Z",
      action: "backup.delete" as const,
      target: { kind: "backup" as const, id: `b-${id}` },
    });
    const listAudit = vi
      .spyOn(services.console, "listAudit")
      .mockResolvedValueOnce({ entries: [entry("1")], cursor: "next" })
      .mockResolvedValueOnce({ entries: [entry("2")], cursor: null });
    await loadConsole(services);
    await fireEvent.click(screen.getByRole("button", { name: "Log" }));
    await fireEvent.click(
      await screen.findByRole("button", { name: "Load more" }),
    );
    expect(listAudit).toHaveBeenLastCalledWith("admin", "next");
    await vi.waitFor(() =>
      expect(screen.getAllByTestId("audit-row")).toHaveLength(2),
    );
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
  });

  it("shows who made a vocabulary change, and nothing for older entries", async () => {
    const services = setup();
    const at = "2026-12-07T10:00:00.000Z";
    vi.spyOn(services.console, "listAudit").mockResolvedValue({
      entries: [
        {
          schemaVersion: 1,
          id: "1",
          at,
          action: "artwork.release-publish",
          target: { kind: "artwork", id: "release:2@staging" },
          actor: "Mira",
        },
        {
          schemaVersion: 1,
          id: "2",
          at,
          action: "artwork.upload",
          target: { kind: "artwork", id: "asset:x" },
        },
        {
          schemaVersion: 1,
          id: "3",
          at,
          action: "artwork.alias",
          target: { kind: "artwork", id: "alias:warrior" },
          actor: "Mira",
        },
        {
          schemaVersion: 1,
          id: "4",
          at,
          action: "config.flag",
          target: { kind: "config", id: "prod/adventureArtwork" },
          change: { from: "false", to: "true" },
        },
      ],
      cursor: null,
    });
    await loadConsole(services);
    await fireEvent.click(screen.getByRole("button", { name: "Log" }));
    const rows = await screen.findAllByTestId("audit-row");
    expect(rows[0].textContent).toContain(
      "Published artwork vocabulary release",
    );
    expect(within(rows[0]).getByTestId("audit-actor").textContent).toBe(
      "by Mira",
    );
    expect(within(rows[1]).queryByTestId("audit-actor")).toBeNull();
    expect(rows[2].textContent).toContain("Updated artwork cue alias");
    expect(within(rows[2]).queryByTestId("audit-change")).toBeNull();
    expect(rows[3].textContent).toContain("Changed flag");
    expect(within(rows[3]).getByTestId("audit-change").textContent).toBe(
      "false → true",
    );
  });

  const report: AdminReport = {
    schemaVersion: 1,
    reportId: "r1",
    vaultUrl: "https://codexcryptica.com/guest/p1",
    publishId: "p1",
    reporterContact: "rights@example.test",
    receivedAt: "2026-12-01T10:00:00.000Z",
    vaultState: "listed",
    status: "open",
  };

  it("confirms status changes and hides contact details until expanded", async () => {
    const services = setup();
    vi.spyOn(services.console, "listReports").mockResolvedValue({
      reports: [{ ...report }],
      cursor: null,
    });
    const setStatus = vi
      .spyOn(services.console, "setReportStatus")
      .mockResolvedValue({ status: "resolved" });
    await loadConsole(services);
    await fireEvent.click(screen.getByRole("button", { name: "Reports" }));

    await screen.findByTestId("report-row");
    expect(screen.queryByText("rights@example.test")).toBeNull();
    await fireEvent.click(
      screen.getByRole("button", { name: /2026-12-01 10:00/ }),
    );
    expect(screen.getByText("rights@example.test")).toBeTruthy();

    await fireEvent.click(
      screen.getByRole("button", { name: "Mark resolved" }),
    );
    expect(screen.getByTestId("report-confirmation")).toBeTruthy();
    expect(setStatus).not.toHaveBeenCalled();
    await fireEvent.click(
      within(screen.getByTestId("report-confirmation")).getByRole("button", {
        name: "Cancel",
      }),
    );
    expect(setStatus).not.toHaveBeenCalled();
    await fireEvent.click(
      screen.getByRole("button", { name: "Mark resolved" }),
    );
    await fireEvent.click(
      within(screen.getByTestId("report-confirmation")).getByRole("button", {
        name: "Confirm",
      }),
    );
    expect(setStatus).toHaveBeenCalledWith("admin", "r1", "resolved");
    expect(await screen.findByText("Resolved")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reopen" })).toBeTruthy();
  });

  it("does not list a report twice when it appears on the next page too", async () => {
    const services = setup();
    vi.spyOn(services.console, "listReports")
      .mockResolvedValueOnce({ reports: [{ ...report }], cursor: "next" })
      .mockResolvedValueOnce({
        reports: [{ ...report }, { ...report, reportId: "r2" }],
        cursor: null,
      });
    await loadConsole(services);
    await fireEvent.click(screen.getByRole("button", { name: "Reports" }));
    await fireEvent.click(
      await screen.findByRole("button", { name: "Load more" }),
    );
    await vi.waitFor(() =>
      expect(screen.getAllByTestId("report-row")).toHaveLength(2),
    );
  });

  it("says when a world's report list shows only the newest", async () => {
    const services = setup();
    vi.spyOn(services.console, "publishedDetail").mockResolvedValue({
      ...detail("p1"),
      reports: [
        {
          reportId: "r1",
          publishId: "p1",
          receivedAt: "2026-12-01T10:00:00.000Z",
          status: "open",
        },
      ],
      reportsMore: true,
    });
    await loadConsole(services);
    await fireEvent.click(
      screen.getByRole("button", { name: "Published (1)" }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Open Vault p1" }),
    );
    const panel = await screen.findByTestId("published-panel");
    expect(within(panel).getByText("Reports (1+)")).toBeTruthy();
    expect(within(panel).getByText(/Showing the 1 newest/)).toBeTruthy();
  });

  it("shows plain empty states for reports and the log", async () => {
    const services = setup();
    vi.spyOn(services.console, "listReports").mockResolvedValue({
      reports: [],
      cursor: null,
    });
    vi.spyOn(services.console, "listAudit").mockResolvedValue({
      entries: [],
      cursor: null,
    });
    await loadConsole(services);
    await fireEvent.click(screen.getByRole("button", { name: "Reports" }));
    expect(await screen.findByText("No reports.")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Log" }));
    expect(await screen.findByText("Nothing recorded yet.")).toBeTruthy();
  });

  it("shows a load failure instead of an empty log", async () => {
    const services = setup();
    vi.spyOn(services.console, "listAudit").mockRejectedValue(
      new AdminConsoleError("Could not reach the worker."),
    );
    await loadConsole(services);
    await fireEvent.click(screen.getByRole("button", { name: "Log" }));
    expect(await screen.findByText("Could not reach the worker.")).toBeTruthy();
    expect(screen.queryByText("Nothing recorded yet.")).toBeNull();
  });

  it("blocks tab switching while a report status mutation is in flight", async () => {
    const services = setup();
    let resolveStatus!: (value: { status: "resolved" }) => void;
    vi.spyOn(services.console, "listReports").mockResolvedValue({
      reports: [{ ...report }],
      cursor: null,
    });
    vi.spyOn(services.console, "setReportStatus").mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveStatus = resolve;
        }),
    );
    await loadConsole(services);
    await fireEvent.click(screen.getByRole("button", { name: "Reports" }));
    await fireEvent.click(
      await screen.findByRole("button", { name: "Mark resolved" }),
    );
    await fireEvent.click(
      await screen.findByRole("button", { name: "Confirm" }),
    );

    const logTab = screen.getByRole("button", {
      name: "Log",
    }) as HTMLButtonElement;
    expect(logTab.disabled).toBe(true);

    resolveStatus({ status: "resolved" });
    await vi.waitFor(() => expect(logTab.disabled).toBe(false));
  });
});

describe("admin console: shared results", () => {
  const shareItem = (
    overrides: Partial<AdminShareListItem> = {},
  ): AdminShareListItem => ({
    shareId: "npc-mara-venn-abc123",
    generatorId: "npc",
    title: "Mara Venn",
    theme: "fantasy",
    createdAt: "2026-12-15T10:00:00.000Z",
    revokedAt: null,
    viewCount: 12,
    lastViewedAt: "2026-12-15T11:00:00.000Z",
    status: "active",
    isPublic: true,
    moderationStatus: "approved",
    featured: false,
    moderatedAt: null,
    ...overrides,
  });

  it("renders metadata rows, filters, paginates with LoadMore, and opens external share links", async () => {
    const services = setup();
    const listShares = vi
      .spyOn(services.shares, "list")
      .mockResolvedValueOnce({
        items: [shareItem()],
        cursor: "2026-12-15T10:00:00.000Z|npc-mara-venn-abc123",
      })
      .mockResolvedValueOnce({
        items: [
          shareItem(),
          shareItem({
            shareId: "dungeon-ash-999111",
            generatorId: "dungeon",
            title: "Ash Vault",
            theme: null,
            viewCount: 0,
            status: "revoked",
            revokedAt: "2026-12-15T12:00:00.000Z",
          }),
        ],
        cursor: null,
      })
      .mockResolvedValueOnce({
        items: [
          shareItem({
            shareId: "dungeon-ash-999111",
            generatorId: "dungeon",
            title: "Ash Vault",
            theme: null,
            viewCount: 0,
            status: "revoked",
            revokedAt: "2026-12-15T12:00:00.000Z",
          }),
        ],
        cursor: null,
      });

    await loadConsole(services);
    await fireEvent.click(
      screen.getByRole("button", { name: "Shared Results" }),
    );

    const rows = await screen.findAllByTestId("shared-result-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Mara Venn");
    expect(rows[0].textContent).toContain("npc-mara-venn-abc123");
    expect(rows[0].textContent).toContain("fantasy");
    expect(rows[0].textContent).toContain("2026-12-15 10:00");
    expect(rows[0].textContent).toContain("12");
    expect(rows[0].textContent).toContain("Active");
    const link = within(rows[0]).getByRole("link", {
      name: "Open Mara Venn share page",
    });
    expect(link.getAttribute("href")).toBe("/share/npc-mara-venn-abc123");
    expect(link.getAttribute("target")).toBe("_blank");

    await fireEvent.click(
      await screen.findByRole("button", { name: "Load more" }),
    );
    await vi.waitFor(() =>
      expect(screen.getAllByTestId("shared-result-row")).toHaveLength(2),
    );
    expect(listShares).toHaveBeenNthCalledWith(2, "admin", {
      status: "all",
      visibility: "all",
      generatorId: "",
      q: "",
      cursor: "2026-12-15T10:00:00.000Z|npc-mara-venn-abc123",
    });

    await fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "revoked" },
    });
    await vi.waitFor(() =>
      expect(screen.getAllByTestId("shared-result-row")).toHaveLength(1),
    );
    expect(listShares).toHaveBeenLastCalledWith("admin", {
      status: "revoked",
      visibility: "all",
      generatorId: "",
      q: "",
      cursor: null,
    });
  });

  it("confirms revoke, locks tab switching in flight, updates status badge, and warns on audit failure", async () => {
    const services = setup();
    vi.spyOn(services.shares, "list").mockResolvedValue({
      items: [shareItem()],
      cursor: null,
    });
    let resolveRevoke!: (value: {
      revoked: true;
      alreadyRevoked: false;
      revokedAt: string;
      source: "d1";
      auditFailed?: true;
    }) => void;
    const revokeSpy = vi.spyOn(services.shares, "revoke").mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRevoke = resolve;
        }),
    );

    await loadConsole(services);
    await fireEvent.click(
      screen.getByRole("button", { name: "Shared Results" }),
    );

    await fireEvent.click(
      await screen.findByRole("button", { name: "Revoke" }),
    );
    expect(screen.getByTestId("share-revoke-confirmation")).toBeTruthy();
    expect(revokeSpy).not.toHaveBeenCalled();

    await fireEvent.click(
      within(screen.getByTestId("share-revoke-confirmation")).getByRole(
        "button",
        { name: "Cancel" },
      ),
    );
    expect(revokeSpy).not.toHaveBeenCalled();

    await fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    await fireEvent.click(
      within(screen.getByTestId("share-revoke-confirmation")).getByRole(
        "button",
        { name: "Confirm" },
      ),
    );

    expect(revokeSpy).toHaveBeenCalledWith("admin", "npc-mara-venn-abc123");
    const logTab = screen.getByRole("button", {
      name: "Log",
    }) as HTMLButtonElement;
    expect(logTab.disabled).toBe(true);

    resolveRevoke({
      revoked: true,
      alreadyRevoked: false,
      revokedAt: "2026-12-15T12:00:00.000Z",
      source: "d1",
      auditFailed: true,
    });
    await vi.waitFor(() => expect(logTab.disabled).toBe(false));
    expect(
      await screen.findByText("Done, but the audit log could not record it."),
    ).toBeTruthy();
    expect(screen.getByTestId("shared-result-row").textContent).toContain(
      "Revoked",
    );
    expect(screen.queryByRole("button", { name: "Revoke" })).toBeNull();
  });

  it("displays an error when listing or revoking shares fails", async () => {
    const services = setup();
    vi.spyOn(services.shares, "list").mockRejectedValueOnce(
      new AdminConsoleError("Could not reach the worker."),
    );

    await loadConsole(services);
    await fireEvent.click(
      screen.getByRole("button", { name: "Shared Results" }),
    );
    expect(await screen.findByText("Could not reach the worker.")).toBeTruthy();
    expect(screen.queryByText(/No shared results/)).toBeNull();
  });

  it("filters by visibility and runs Hide / Restore / Feature moderation actions while locking tabs in flight", async () => {
    const services = setup();
    const listSpy = vi.spyOn(services.shares, "list").mockResolvedValue({
      items: [
        shareItem({
          isPublic: true,
          moderationStatus: "approved",
          featured: false,
        }),
      ],
      cursor: null,
    });

    let resolveModerate!: (value: any) => void;
    const moderateSpy = vi
      .spyOn(services.shares, "moderate")
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveModerate = resolve;
          }),
      );

    await loadConsole(services);
    await fireEvent.click(
      screen.getByRole("button", { name: "Shared Results" }),
    );
    await screen.findByTestId("shared-result-row");

    await fireEvent.change(screen.getByLabelText("Visibility"), {
      target: { value: "hidden" },
    });
    await vi.waitFor(() =>
      expect(listSpy).toHaveBeenLastCalledWith("admin", {
        status: "all",
        visibility: "hidden",
        generatorId: "",
        q: "",
        cursor: null,
      }),
    );

    await fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(moderateSpy).toHaveBeenCalledWith("admin", "npc-mara-venn-abc123", {
      moderationStatus: "hidden",
    });

    const logTab = screen.getByRole("button", {
      name: "Log",
    }) as HTMLButtonElement;
    expect(logTab.disabled).toBe(true);

    resolveModerate({
      shareId: "npc-mara-venn-abc123",
      isPublic: true,
      moderationStatus: "hidden",
      featured: false,
      moderatedAt: "2026-12-16T12:00:00.000Z",
    });
    await vi.waitFor(() => expect(logTab.disabled).toBe(false));
    expect(screen.getByTestId("shared-result-row").textContent).toContain(
      "Hidden",
    );
    expect(screen.getByRole("button", { name: "Restore" })).toBeTruthy();

    moderateSpy.mockResolvedValueOnce({
      shareId: "npc-mara-venn-abc123",
      isPublic: true,
      moderationStatus: "hidden",
      featured: true,
      moderatedAt: "2026-12-16T12:01:00.000Z",
    });
    await fireEvent.click(screen.getByRole("button", { name: "Feature" }));
    await vi.waitFor(() =>
      expect(screen.getByTestId("shared-result-row").textContent).toContain(
        "Featured",
      ),
    );
    expect(screen.getByRole("button", { name: "Unfeature" })).toBeTruthy();
  });
});
