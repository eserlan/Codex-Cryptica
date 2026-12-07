/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { phoneSlots, type SlotId } from "./activity-slots";
import { prepareRows } from "./prepare-items";
import { navItems } from "./nav-items";
import { utilityGroups } from "./utility-items";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { guestVault } from "#lib/stores/guest-vault.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";

vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: { activeTheme: { id: "default" } },
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => `/${p.replace(/^\//, "")}`,
  resolve: (route: string) => route.replace(/\/\([^)]+\)/g, "") || "/",
}));

const slotIds = (path = "/") => phoneSlots({ pathname: path }).map((s) => s.id);
const current = (path: string) =>
  phoneSlots({ pathname: path })
    .filter((s) => s.current)
    .map((s) => s.id);

const asGuest = (username: string | null) => {
  sessionModeStore.isGuestMode = true;
  sessionModeStore.guestUsername = username;
};

describe("phone activity slots (#5458)", () => {
  beforeEach(() => {
    sessionModeStore.isGuestMode = false;
    sessionModeStore.guestUsername = null;
    guestVault.publishId = null;
    discoveryPolicyStore.aiDisabled = false;
    layoutUIStore.closeSidebar();
    modalUIStore.closePrepare();
    modalUIStore.closeUtilities();
    modalUIStore.closeSettings();
    modalUIStore.closeGeneratorWorkflow();
    vault.isInitialized = true;
    vaultRegistry.activeVaultId = "vault-1";
    vault.status = "idle";
  });
  afterEach(() => {
    vi.restoreAllMocks();
    sessionModeStore.isGuestMode = false;
    sessionModeStore.guestUsername = null;
    guestVault.publishId = null;
  });

  it("gives a GM four activities", () => {
    expect(slotIds()).toEqual(["world", "prepare", "play", "utilities"]);
  });

  it("gives a published-world visitor no Prepare", () => {
    asGuest(null);
    guestVault.publishId = "pub-1";

    expect(slotIds()).toEqual(["world", "play", "utilities"]);
    // The World slot follows the shared list, which keeps a visitor in theirs.
    expect(phoneSlots({ pathname: "/" })[0]).toMatchObject({
      href: navItems()[0].href,
    });
    expect(navItems()[0].href).toContain("/guest/");
  });

  it("gives a live-session player no Prepare and no way to Play", () => {
    asGuest("Rin");

    expect(slotIds()).toEqual(["world", "utilities"]);
  });

  it.each<[string, SlotId[]]>([
    ["/", ["world"]],
    ["/map", ["world"]],
    ["/canvas", ["world"]],
    ["/timeline", ["world"]],
    ["/table", ["world"]],
    ["/tables", ["prepare"]],
    ["/decks", ["prepare"]],
    ["/play", ["play"]],
    ["/adventure", ["play"]],
    ["/dice", ["play"]],
    ["/help", []],
  ])("marks the current activity on %s", (path, expected) => {
    expect(current(path)).toEqual(expected);
  });

  it("marks a panel slot while its panel is open", () => {
    modalUIStore.openPrepare();
    expect(current("/help")).toEqual(["prepare"]);
    modalUIStore.closePrepare();

    modalUIStore.openUtilities();
    expect(current("/help")).toEqual(["utilities"]);
  });
});

describe("Prepare hub rows (#5458)", () => {
  beforeEach(() => {
    sessionModeStore.isGuestMode = false;
    sessionModeStore.guestUsername = null;
    guestVault.publishId = null;
    discoveryPolicyStore.aiDisabled = false;
    layoutUIStore.closeSidebar();
    modalUIStore.closePrepare();
    modalUIStore.closeUtilities();
    modalUIStore.closeSettings();
    modalUIStore.closeGeneratorWorkflow();
    vault.isInitialized = true;
    vaultRegistry.activeVaultId = "vault-1";
    vault.status = "idle";
  });

  const ids = () => prepareRows().map((r) => r.id);
  const run = (id: string) => {
    const row = prepareRows().find((r) => r.id === id);
    if (row?.kind !== "action") throw new Error(`${id} is not an action`);
    row.run();
  };

  it("lists generators, tables and decks, templates and the Oracle", () => {
    expect(ids()).toEqual(["generators", "tables", "templates", "oracle"]);
  });

  it("leaves Generators out until a vault is ready", () => {
    vault.status = "loading";

    expect(ids()).toEqual(["tables", "templates", "oracle"]);
  });

  it("opens the generators and the templates settings", () => {
    run("generators");
    expect(modalUIStore.generatorWorkflow.open).toBe(true);

    run("templates");
    expect(modalUIStore.activeSettingsTab).toBe("templates");
  });

  it("opens the Oracle and does not close one already open", () => {
    run("oracle");
    run("oracle");

    expect(layoutUIStore.activeSidebarTool).toBe("oracle");
  });

  it("says why Oracle chat is unavailable when AI is off", () => {
    discoveryPolicyStore.aiDisabled = true;

    expect(prepareRows().find((r) => r.id === "oracle")?.label).toBe(
      "Lore Oracle (AI off, chat unavailable)",
    );
  });
});

describe("every navigation item keeps a phone entry point (#5458)", () => {
  /** Where each item is reached on a phone, from the spec's table. */
  const home: Record<string, "world" | "prepare" | "play" | "utilities"> = {
    graph: "world",
    map: "world",
    canvas: "world",
    timeline: "world",
    table: "world",
    explorer: "world",
    oracle: "world",
    explore: "utilities",
    generators: "prepare",
    random: "prepare",
    adventure: "play",
    "session-journal": "play",
    shelf: "utilities",
    quicknote: "utilities",
    "guest-chat": "utilities",
  };

  beforeEach(() => {
    sessionModeStore.isGuestMode = false;
    sessionModeStore.guestUsername = null;
    guestVault.publishId = null;
    discoveryPolicyStore.aiDisabled = false;
    layoutUIStore.closeSidebar();
    modalUIStore.closePrepare();
    modalUIStore.closeUtilities();
    modalUIStore.closeSettings();
    modalUIStore.closeGeneratorWorkflow();
    vault.isInitialized = true;
    vaultRegistry.activeVaultId = "vault-1";
    vault.status = "idle";
  });
  afterEach(() => {
    sessionModeStore.isGuestMode = false;
    sessionModeStore.guestUsername = null;
  });

  it.each([
    ["a GM", false, null, false],
    ["a GM with AI off", false, null, true],
    ["a published visitor", true, null, false],
    ["a live player", true, "Rin", false],
  ])("for %s", (_who, guest, username, aiOff) => {
    sessionModeStore.isGuestMode = guest;
    sessionModeStore.guestUsername = username;
    discoveryPolicyStore.aiDisabled = aiOff;
    const slots = slotIds();
    const utilities = utilityGroups().flatMap((g) => g.rows.map((r) => r.id));

    for (const item of navItems()) {
      const where = home[item.id];
      expect(where, `${item.id} has no phone home`).toBeDefined();
      // A live player gets no Play slot, by the owner's decision: dice stay
      // in the header for them.
      if (username && item.id === "adventure") continue;
      // Neither kind of guest gets Prepare. What they can do with tables and
      // decks is draw, from the dice window: reached from Play, or from the
      // header dice button for a live player.
      if (guest && item.id === "random") continue;
      expect(slots, item.id).toContain(where);
      if (where === "utilities") expect(utilities).toContain(item.id);
      if (where === "prepare") {
        const target = item.id === "random" ? "tables" : item.id;
        expect(prepareRows().map((r) => r.id)).toContain(target);
      }
    }
  });
});
