/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { utilityGroups, type UtilityRow } from "./utility-items";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { guestVault } from "#lib/stores/guest-vault.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
import { helpAssistant } from "#lib/stores/help-assistant/help-runtime.js";
import { p2pGuestService } from "#lib/cloud-bridge/p2p/guest-service.js";

vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: { activeTheme: { id: "default" } },
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => `/${p.replace(/^\//, "")}`,
  resolve: (route: string) => route.replace(/\/\([^)]+\)/g, "") || "/",
}));

const rows = (): UtilityRow[] => utilityGroups().flatMap((g) => g.rows);
const ids = () => rows().map((r) => r.id);
const row = (id: string) => rows().find((r) => r.id === id);

describe("utility items (#5459)", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_HELP_ASSISTANT", "true");
    sessionModeStore.isGuestMode = false;
    sessionModeStore.guestUsername = null;
    guestVault.publishId = null;
    discoveryPolicyStore.aiDisabled = false;
    vault.isInitialized = true;
    vaultRegistry.activeVaultId = "vault-1";
    vault.status = "idle";
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    sessionModeStore.isGuestMode = false;
    sessionModeStore.guestUsername = null;
    guestVault.publishId = null;
    discoveryPolicyStore.aiDisabled = false;
    modalUIStore.closeSettings();
    onboardingStore.showChangelog = false;
    helpAssistant.close();
  });

  it("lists every utility for a GM, grouped and in order", () => {
    expect(utilityGroups().map((g) => g.label)).toEqual([
      "Help",
      "Tools",
      "World",
      "App",
    ]);
    expect(ids()).toEqual([
      "cif",
      "help",
      "guest-chat",
      "quicknote",
      "shelf",
      "switch-vault",
      "import",
      "share",
      "settings",
      "explore",
      "front-page",
      "changelog",
      "privacy",
      "terms",
    ]);
  });

  it("gives a published-world visitor nothing that edits a vault", () => {
    sessionModeStore.isGuestMode = true;
    guestVault.publishId = "pub-1";

    expect(ids()).toEqual([
      "cif",
      "help",
      "guest-chat",
      "settings",
      "explore",
      "front-page",
      "changelog",
      "privacy",
      "terms",
    ]);
  });

  it("gives a live player no row that leads away from the session", () => {
    sessionModeStore.isGuestMode = true;
    sessionModeStore.guestUsername = "Player";
    vi.spyOn(p2pGuestService, "state", "get").mockReturnValue({
      status: "connected",
      latencyMs: 0,
      peerId: null,
      remotePeerId: null,
      retryCount: 0,
    });

    expect(ids()).toEqual([
      "cif",
      "help",
      "guest-chat",
      "settings",
      "changelog",
      "privacy",
      "terms",
    ]);
  });

  it("keeps live players in the session when a published-world id is retained", () => {
    sessionModeStore.isGuestMode = true;
    sessionModeStore.guestUsername = "Player";
    guestVault.publishId = "stale-pub-1";
    vi.spyOn(p2pGuestService, "state", "get").mockReturnValue({
      status: "connected",
      latencyMs: 0,
      peerId: null,
      remotePeerId: null,
      retryCount: 0,
    });

    expect(ids()).not.toContain("explore");
    expect(ids()).not.toContain("front-page");
  });

  it("keeps the session navigation hidden while a live player reconnects", () => {
    sessionModeStore.isGuestMode = true;
    sessionModeStore.guestUsername = "Player";
    guestVault.publishId = "stale-pub-1";
    vi.spyOn(p2pGuestService, "state", "get").mockReturnValue({
      status: "reconnecting",
      latencyMs: 0,
      peerId: null,
      remotePeerId: null,
      retryCount: 1,
    });

    expect(ids()).not.toContain("explore");
    expect(ids()).not.toContain("front-page");
  });

  it("keeps live players in the session after the transport disconnects", () => {
    sessionModeStore.isGuestMode = true;
    sessionModeStore.guestUsername = "Player";
    guestVault.publishId = "stale-pub-1";
    vi.spyOn(p2pGuestService, "state", "get").mockReturnValue({
      status: "disconnected",
      latencyMs: -1,
      peerId: null,
      remotePeerId: null,
      retryCount: 0,
    });

    expect(ids()).not.toContain("explore");
    expect(ids()).not.toContain("front-page");
  });

  it("leaves out Switch vault and Share without an initialised vault", () => {
    vault.isInitialized = false;

    expect(ids()).not.toContain("switch-vault");
    expect(ids()).not.toContain("share");
    expect(ids()).toContain("import");
  });

  it("opens Cif, and does not close it if it is already open", async () => {
    const cif = row("cif")!;
    expect(cif.kind).toBe("action");
    if (cif.kind !== "action") return;

    cif.run();
    await vi.dynamicImportSettled();
    expect(helpAssistant.isOpen).toBe(true);
    cif.run();
    await vi.dynamicImportSettled();
    expect(helpAssistant.isOpen).toBe(true);
  });

  it("shows Cif as off with a reason when AI is disabled", () => {
    discoveryPolicyStore.aiDisabled = true;

    expect(row("cif")).toMatchObject({
      kind: "unavailable",
      reason: "Off because AI is disabled. Help still works.",
    });
    expect(ids()).toContain("help");
    expect(ids()).not.toContain("guest-chat");
  });

  it("has no Cif row in a build without the help assistant", () => {
    vi.stubEnv("VITE_HELP_ASSISTANT", "");
    expect(ids()).not.toContain("cif");

    discoveryPolicyStore.aiDisabled = true;
    expect(ids()).not.toContain("cif");
  });

  it("opens Help, Settings and the changelog", () => {
    const run = (id: string) => {
      const found = row(id)!;
      if (found.kind === "action") found.run();
    };

    run("help");
    expect(modalUIStore.showSettings).toBe(true);
    expect(modalUIStore.activeSettingsTab).toBe("help");
    run("settings");
    expect(modalUIStore.activeSettingsTab).toBe("vault");
    run("changelog");
    expect(onboardingStore.showChangelog).toBe(true);
  });

  it("opens the legal pages in a new tab and Explore worlds in this one", () => {
    expect(row("privacy")).toMatchObject({ href: "/privacy", newTab: true });
    expect(row("terms")).toMatchObject({ href: "/terms", newTab: true });
    expect(row("explore")).toMatchObject({ href: "/worlds", newTab: false });
  });
});
