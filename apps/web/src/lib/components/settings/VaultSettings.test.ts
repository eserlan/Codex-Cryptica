/** @vitest-environment jsdom */

import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach } from "vitest";
import VaultSettings from "./VaultSettings.svelte";
import { calendarStore } from "#lib/stores/calendar.svelte.js";
import { DEFAULT_CALENDAR } from "chronology-engine";
import { vault } from "#lib/stores/vault.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";

vi.mock("$app/navigation", () => ({ goto: vi.fn() }));
vi.mock("$app/state", () => ({ page: { url: { pathname: "/" } } }));
vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));
vi.mock("$app/environment", () => ({ browser: true }));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    defaultVisibility: "visible",
    setDefaultVisibility: vi.fn(),
    isGuest: false,
    activeVaultId: "vault-1",
    entities: {},
  },
}));

vi.mock("#lib/services/demo.js", () => ({
  demoService: {
    isDemoVault: () => false,
  },
}));

vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: {
    theme: "default",
    jargon: { vault: "Vault" },
    setTheme: vi.fn(),
  },
}));

vi.mock("#lib/stores/ui/session-mode.svelte.js", () => ({
  sessionModeStore: {
    isSessionActive: false,
  },
}));

vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    closeModal: vi.fn(),
  },
}));

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: {
    notify: vi.fn(),
    confirm: vi.fn(),
  },
}));

// Stub heavy child components
vi.mock("./LocalFolderMirrorSettings.svelte", () => ({
  default: () => ({}),
}));
vi.mock("./CloudDestinationSettings.svelte", () => ({
  default: () => ({}),
}));
vi.mock("./VaultBackupSettings.svelte", () => ({
  default: () => ({}),
}));
vi.mock("./CalendarEraSettings.svelte", () => ({
  default: () => ({}),
}));

describe("VaultSettings - active archive and calendar toggle (#5523)", () => {
  beforeEach(() => {
    calendarStore.config = { ...DEFAULT_CALENDAR, revision: 1, eras: [] };
    (sessionModeStore as any).isDemoMode = false;
    (vault as any).isGuest = false;
    (vault as any).hasConflictFiles = false;
  });

  it("says in plain words where the archive is kept", () => {
    (vault as any).isInitialized = true;

    render(VaultSettings);

    expect(screen.getAllByText("Active Archive")).toHaveLength(1);
    expect(screen.getByText("Saved on this device")).toBeTruthy();
    expect(screen.queryByText(/OPFS/)).toBeNull();
  });

  it("does not claim a demo vault is saved", () => {
    (vault as any).isInitialized = true;
    (sessionModeStore as any).isDemoMode = true;

    render(VaultSettings);

    expect(screen.getByText("Demo only, not saved")).toBeTruthy();
    expect(screen.queryByText("Saved on this device")).toBeNull();
  });

  it("does not claim a published guest view is saved", () => {
    (vault as any).isInitialized = true;
    (vault as any).isGuest = true;

    render(VaultSettings);

    expect(screen.getByText("Guest view, not saved")).toBeTruthy();
    expect(screen.queryByText("Saved on this device")).toBeNull();
  });

  it("does not claim anything is saved when no vault is open", () => {
    (vault as any).isInitialized = false;

    render(VaultSettings);

    expect(screen.getByText("No vault open")).toBeTruthy();
    expect(screen.queryByText("Saved on this device")).toBeNull();
  });

  it("gives the Gregorian toggle an accessible name", () => {
    render(VaultSettings);

    expect(screen.getByRole("checkbox", { name: "Standard Gregorian" })).toBe(
      screen.getByTestId("gregorian-toggle"),
    );
  });

  it("names each month removal button with its month", () => {
    calendarStore.config = {
      ...DEFAULT_CALENDAR,
      revision: 1,
      useGregorian: false,
      months: [
        { id: "month-1", name: "New Month", days: 30 },
        { id: "month-2", name: "New Month", days: 30 },
      ],
      eras: [],
    };

    render(VaultSettings);

    expect(
      screen.getByRole("button", { name: "Remove month 1: New Month" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Remove month 2: New Month" }),
    ).toBeTruthy();
  });

  it("keeps conflict and tag-reference labels on app chrome tokens", () => {
    (vault as any).isInitialized = true;
    (vault as any).hasConflictFiles = true;

    render(VaultSettings);

    expect(screen.getByText("Sync Conflicts Detected").className).toContain(
      "text-chrome-text",
    );
    expect(
      screen.getByRole("button", { name: "Squash History" }).className,
    ).toContain("text-chrome-text");
    expect(screen.getByText("hidden:").className).toContain("text-chrome-text");
    expect(screen.getByText("revealed:").className).toContain(
      "text-chrome-text",
    );
  });
});

describe("VaultSettings - Default Year Suffix", () => {
  beforeEach(() => {
    calendarStore.config = {
      ...DEFAULT_CALENDAR,
      revision: 1,
      epochLabel: "AF",
      eras: [],
    };
    vi.spyOn(calendarStore, "setConfig").mockImplementation(
      async (newConfig) => {
        calendarStore.config = newConfig;
      },
    );
  });

  it("renders Default Year Suffix and Present Year side-by-side when no custom eras exist", () => {
    render(VaultSettings);

    expect(screen.getByLabelText(/Default Year Suffix/i)).toBeDefined();
    expect(screen.getByLabelText(/Present Year/i)).toBeDefined();
  });

  it("hides top-level Default Year Suffix when custom eras exist, keeping only Present Year", () => {
    calendarStore.config = {
      ...DEFAULT_CALENDAR,
      revision: 1,
      epochLabel: "AF",
      eras: [
        {
          id: "era-1",
          name: "After Conquest",
          label: "AC",
          startYear: 0,
          yearAtStart: 1,
          direction: "forward",
        },
      ],
    };

    render(VaultSettings);

    expect(screen.queryByLabelText(/Default Year Suffix/i)).toBeNull();
    expect(screen.getByLabelText(/Present Year/i)).toBeDefined();
  });

  it("updates epochLabel when Default Year Suffix input changes in simple calendar mode", async () => {
    render(VaultSettings);

    const input = screen.getByLabelText(/Default Year Suffix/i);
    await fireEvent.input(input, { target: { value: "BCE" } });

    expect(calendarStore.setConfig).toHaveBeenCalled();
    expect(calendarStore.config.epochLabel).toBe("BCE");
  });
});
