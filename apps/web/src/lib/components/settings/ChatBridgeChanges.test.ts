/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { changeIdentityKey, type StoredChange } from "chat-bridge-engine";
import { beforeEach, describe, expect, it, vi } from "vitest";

const downloadText = vi.hoisted(() => vi.fn());
vi.mock("#lib/utils/download.js", () => ({ downloadText }));

import ChatBridgeChanges from "./ChatBridgeChanges.svelte";

const edit: StoredChange = {
  kind: "edit",
  requestId: "e",
  payload: "",
  title: "King",
  problem: "conflict",
  before: {
    id: "king",
    title: "King",
    content: "Old",
    labels: [],
    aliases: [],
    parentId: null,
  },
  edit: {
    id: "king",
    revision: "r",
    requestId: "e",
    field: "gmOnlyLore",
    body: "Their lore",
  },
};
const entry: StoredChange = {
  kind: "entry",
  requestId: "c",
  payload: "",
  title: "Queen",
  problem: "conflict",
  id: "queen",
  command: {
    name: "create_entity",
    requestId: "c",
    title: "Queen",
    content: "Rules",
    gmOnlyLore: "Secret",
  },
};
const relationshipChange: StoredChange = {
  kind: "relationship",
  requestId: "rel",
  payload: "",
  title: "King",
  targetTitle: "Duke",
  problem: "conflict",
  command: {
    name: "update_relationship",
    requestId: "rel",
    sourceId: "king",
    targetId: "duke",
    edgeId: "e_1",
    revision: "r",
    relation: "friendly",
    hidden: true,
  },
  link: { target: "duke", type: "enemy", label: "Rival" },
  before: [{ target: "duke", type: "enemy", label: "Rival" }],
  after: [{ target: "duke", type: "friendly", label: "Rival", hidden: true }],
  saved: {
    status: "saved",
    id: "king",
    targetId: "duke",
    edgeId: "e_2",
    revision: "r2",
    relation: "friendly",
    label: "Rival",
    hidden: true,
  },
};
const labelsChange: StoredChange = {
  kind: "labels",
  requestId: "l",
  payload: "",
  title: "King",
  problem: "conflict",
  before: {
    id: "king",
    title: "King",
    content: "Old",
    labels: ["draft"],
    aliases: [],
    parentId: null,
  },
  edit: {
    id: "king",
    revision: "r",
    requestId: "l",
    add: ["publishing"],
    remove: ["draft"],
  },
  afterLabels: ["publishing"],
};
const aliasesChange: StoredChange = {
  kind: "aliases",
  requestId: "a",
  payload: "",
  title: "King",
  problem: "conflict",
  before: {
    id: "king",
    title: "King",
    content: "Old",
    labels: [],
    aliases: ["Monarch"],
    parentId: null,
  },
  edit: {
    id: "king",
    revision: "r",
    requestId: "a",
    add: ["Sovereign"],
    remove: ["Monarch"],
  },
  afterAliases: ["Sovereign"],
};
const moveChange: StoredChange = {
  kind: "move",
  requestId: "m",
  payload: "",
  title: "The Crooked Copper",
  problem: "conflict",
  before: {
    id: "crooked-copper",
    title: "The Crooked Copper",
    content: "Old",
    labels: [],
    aliases: [],
    parentId: "ashford",
  },
  edit: {
    id: "crooked-copper",
    newParentId: "winebridge",
    revision: "r",
    requestId: "m",
  },
  oldParentId: "ashford",
  newParentId: "winebridge",
};

function setup(
  problems: StoredChange[],
  options: {
    waiting?: number;
    pending?: StoredChange[];
    saving?: string | StoredChange[];
    pendingVaultId?: string | null;
    activeVaultId?: string | null;
  } = {},
) {
  const { waiting = 0, pending = problems, saving = "" } = options;
  const pendingVaultId =
    "pendingVaultId" in options ? options.pendingVaultId : "vault-a";
  const activeVaultId =
    "activeVaultId" in options ? options.activeVaultId : "vault-a";
  const savingKeys = new Set(
    typeof saving === "string"
      ? saving
        ? [changeIdentityKey(saving)]
        : []
      : saving.map((c) => changeIdentityKey(c.requestId, c.grantId)),
  );
  const changes = {
    pending,
    pendingVaultId,
    problems,
    waiting,
    saving: savingKeys,
    isSaving: (change: Pick<StoredChange, "requestId" | "grantId">) =>
      savingKeys.has(changeIdentityKey(change.requestId, change.grantId)),
    add: vi.fn(async () => {}),
    useTheirs: vi.fn(async () => {}),
    tryAgain: vi.fn(async () => {}),
    discard: vi.fn(async () => {}),
  };
  const writeText = vi.fn(async (_: string) => {});
  render(ChatBridgeChanges, {
    props: { changes, clipboard: { writeText }, activeVaultId },
  });
  const click = (name: string) =>
    fireEvent.click(screen.getByRole("button", { name }));
  return { changes, writeText, click };
}

beforeEach(() => {
  downloadText.mockClear();
});

describe("ChatBridgeChanges", () => {
  it("takes no space when nothing needs the user", () => {
    setup([]);
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("counts what still waits and exposes Save a copy even when nothing needs the user", () => {
    setup([], { waiting: 3 });
    expect(screen.getByText(/3 changes from your chat app are/)).toBeTruthy();
    expect(screen.queryByRole("heading")).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: /Replace|Apply|Add|Discard|Try again/,
      }),
    ).toBeNull();
    const saveBtn = screen.getByRole<HTMLButtonElement>("button", {
      name: "Save a copy",
    });
    expect(saveBtn.disabled).toBe(true);
  });

  it("shows a relationship change that clashed, without a retry that cannot work", () => {
    setup([relationshipChange]);
    expect(screen.getByText("Changed relationship: King to Duke")).toBeTruthy();
    expect(
      screen.getByText(/This relationship has changed since, so your version/),
    ).toBeTruthy();
    expect(screen.getByText(/Before: enemy \(Rival\)/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /Try again|Apply|Replace/ }),
    ).toBeNull();
    expect(screen.getByRole("button", { name: /Discard/ })).toBeTruthy();
  });

  it("offers to add a removed relationship after the connection ended", async () => {
    const removed: StoredChange = {
      ...relationshipChange,
      problem: "ended",
      saved: {
        status: "saved",
        id: "king",
        targetId: "duke",
        edgeId: "e_1",
        deleted: true,
      },
    };
    const { changes, click } = setup([removed]);
    expect(screen.getByText("Removed relationship: King to Duke")).toBeTruthy();
    await click("Add to vault");
    expect(changes.add).toHaveBeenCalledWith([removed]);
  });

  it("shows Save a copy with GM-only warning and exports waiting-only changes", async () => {
    const waitingEdit: StoredChange = {
      ...edit,
      requestId: "w-1",
      title: "Harbour Watch",
      problem: undefined,
      edit: {
        ...edit.edit,
        requestId: "w-1",
        field: "content",
        body: "Queued harbour update.",
      },
    };
    const { click } = setup([], { waiting: 1, pending: [waitingEdit] });
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByText(/1 change from your chat app is/)).toBeTruthy();
    expect(
      screen.getByText(/Warning: a saved copy may include GM-only lore/),
    ).toBeTruthy();
    const saveBtn = screen.getByRole<HTMLButtonElement>("button", {
      name: "Save a copy",
    });
    expect(saveBtn.disabled).toBe(false);

    await click("Save a copy");
    expect(downloadText).toHaveBeenCalledTimes(1);
    expect(downloadText).toHaveBeenCalledWith(
      expect.stringContaining("Status: waiting"),
      "codex-cryptica-waiting-changes.txt",
      "text/plain",
    );
    const exported = downloadText.mock.calls[0][0] as string;
    expect(exported).toContain("Harbour Watch");
    expect(exported).toContain("Queued harbour update.");
    expect(
      screen
        .getAllByRole("status")
        .some((el) =>
          /Saved a local copy\. Warning:/.test(el.textContent ?? ""),
        ),
    ).toBe(true);
  });

  it("exports both waiting and held changes when both are present", async () => {
    const waitingEdit: StoredChange = {
      ...edit,
      requestId: "w-2",
      title: "Dockmaster",
      problem: undefined,
      edit: {
        ...edit.edit,
        requestId: "w-2",
        field: "content",
        body: "Waiting dock note.",
      },
    };
    const { click } = setup([edit], {
      waiting: 1,
      pending: [waitingEdit, edit],
    });

    await click("Save a copy");
    expect(downloadText).toHaveBeenCalledTimes(1);
    const exported = downloadText.mock.calls[0][0] as string;
    expect(exported).toContain("Dockmaster");
    expect(exported).toContain("Waiting dock note.");
    expect(exported).toContain("Status: waiting");
    expect(exported).toContain("King");
    expect(exported).toContain("Their lore");
    expect(exported).toContain("Status: conflict");
  });

  it("disables Save a copy and refuses to download when pendingVaultId does not match activeVaultId", async () => {
    const { click } = setup([edit], {
      waiting: 0,
      pending: [edit],
      pendingVaultId: "vault-b",
      activeVaultId: "vault-a",
    });
    const saveBtn = screen.getByRole<HTMLButtonElement>("button", {
      name: "Save a copy",
    });
    expect(saveBtn.disabled).toBe(true);
    await click("Save a copy");
    expect(downloadText).not.toHaveBeenCalled();

    cleanup();
    setup([], {
      waiting: 0,
      pending: [edit],
      pendingVaultId: "vault-b",
      activeVaultId: "vault-a",
    });
    expect(screen.queryByRole("button", { name: "Save a copy" })).toBeNull();
    expect(downloadText).not.toHaveBeenCalled();
  });

  it("disables Save a copy when pendingVaultId is null/undefined or activeVaultId is null", async () => {
    setup([edit], { pendingVaultId: null, activeVaultId: "vault-a" });
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Save a copy" })
        .disabled,
    ).toBe(true);

    cleanup();
    setup([edit], { pendingVaultId: undefined, activeVaultId: "vault-a" });
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Save a copy" })
        .disabled,
    ).toBe(true);

    cleanup();
    setup([edit], { pendingVaultId: "vault-a", activeVaultId: null });
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Save a copy" })
        .disabled,
    ).toBe(true);
  });

  it("offers no way to discard or add a change that is being added", () => {
    const isDisabled = (name: string) =>
      screen
        .getAllByRole<HTMLButtonElement>("button", { name })
        .map(({ disabled }) => disabled);
    setup([edit, { ...labelsChange, problem: "conflict" }], { saving: "e" });
    expect(isDisabled("Discard")).toEqual([true, false]);
    expect(isDisabled("Replace mine with this")).toEqual([true]);
    expect(isDisabled("Apply label change")).toEqual([false]);
  });

  it("renders same-requestId rows from different grants and disables only the saving grant's buttons", () => {
    const editA: StoredChange = { ...edit, grantId: "g-a" };
    const editB: StoredChange = { ...edit, grantId: "g-b" };
    const editLegacy: StoredChange = { ...edit, grantId: undefined };
    const isDisabled = (name: string) =>
      screen
        .getAllByRole<HTMLButtonElement>("button", { name })
        .map(({ disabled }) => disabled);
    setup([editA, editB, editLegacy], { saving: [editA] });
    expect(isDisabled("Discard")).toEqual([true, false, false]);
    expect(isDisabled("Replace mine with this")).toEqual([true, false, false]);
    expect(
      screen.getAllByText("Write in progress — cannot cancel"),
    ).toHaveLength(1);
  });

  it("exposes role=alert on held-change errors and copy failures", async () => {
    const { writeText, click } = setup([edit]);
    const alerts = screen.getAllByRole("alert");
    expect(
      alerts.some((el) => /your version was kept/.test(el.textContent ?? "")),
    ).toBe(true);

    writeText.mockRejectedValueOnce(new Error("denied"));
    await click("Copy text");
    const copyAlert = screen
      .getAllByRole("alert")
      .find((el) => /Could not copy/.test(el.textContent ?? ""));
    expect(copyAlert).toBeTruthy();
  });

  it("shows a clashing edit and offers each way out", async () => {
    const { changes, writeText, click } = setup([edit]);
    expect(screen.getByText("King (GM-only lore)")).toBeTruthy();
    expect(screen.getByText(/your version was kept/)).toBeTruthy();
    expect(screen.getByText("Their lore")).toBeTruthy();
    await click("Replace mine with this");
    expect(changes.useTheirs).toHaveBeenCalledWith(edit);
    await click("Discard");
    expect(changes.discard).toHaveBeenCalledWith(edit);
    await click("Copy text");
    expect(writeText).toHaveBeenCalledWith("Their lore");
  });

  it("lets the user add, copy or discard what an ended connection made", async () => {
    const heldEdit = { ...edit, problem: "ended" };
    const { changes, writeText, click } = setup([heldEdit]);
    expect(screen.getByText(/may no longer change this vault/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /Replace|Add all/ }),
    ).toBeNull();
    await click("Add to vault");
    expect(changes.add).toHaveBeenCalledWith([heldEdit]);
    await click("Copy text");
    expect(writeText).toHaveBeenCalledWith("Their lore");
    await click("Discard");
    expect(changes.discard).toHaveBeenCalledWith(heldEdit);
  });

  it("adds all held changes at once, but not the ones that clash", async () => {
    const held = [edit, entry].map((c) => ({ ...c, problem: "ended" }));
    const { changes, click } = setup([...held, labelsChange]);
    await click("Add all 2 to vault");
    expect(changes.add).toHaveBeenCalledWith(held);
  });

  it("never offers to add what was meant for another vault", () => {
    setup(
      [edit, entry, labelsChange, moveChange].map((c) => ({
        ...c,
        problem: "other-vault",
      })),
    );
    expect(screen.getAllByText(/meant for another vault/)).toHaveLength(4);
    expect(
      screen.queryByRole("button", { name: /Add|Apply|Replace|Try again/ }),
    ).toBeNull();
    expect(screen.getAllByRole("button", { name: "Discard" })).toHaveLength(4);
  });

  it("never offers to replace text that is gone", () => {
    setup([{ ...edit, problem: "missing" }]);
    expect(screen.getByText(/no longer exists/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Replace/ })).toBeNull();
  });

  it("shows preserved alias text on rename conflicts and disables apply on invalid alias-limit failures", () => {
    const renameEdit: StoredChange = {
      ...edit,
      requestId: "rename-alias",
      before: { ...edit.before, title: "Old King" },
      edit: {
        id: "king",
        revision: "r",
        requestId: "rename-alias",
        field: "title",
        body: "New King",
        preserveOldTitleAsAlias: true,
      },
    };
    setup([renameEdit]);
    expect(
      screen.getByText(/Also keep the current name as an alias\./),
    ).toBeTruthy();

    cleanup();
    setup([{ ...renameEdit, problem: "invalid" }]);
    expect(screen.getByText(/16-alias limit/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Replace/ })).toBeNull();
  });

  it("lets a new entry be tried again, and copies both its texts", async () => {
    const { changes, writeText, click } = setup([entry]);
    await click("Try again");
    expect(changes.tryAgain).toHaveBeenCalledWith(entry);
    await click("Copy text");
    expect(writeText).toHaveBeenCalledWith("Rules\n\nGM-only lore:\nSecret");
  });

  it("shows a clashing label change with Apply label change and Copy text", async () => {
    const first = setup([labelsChange]);
    expect(screen.getByText("King (labels)")).toBeTruthy();
    expect(screen.getByText(/your labels were kept/)).toBeTruthy();
    expect(screen.getByText(/\+publishing/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    await first.click("Apply label change");
    expect(first.changes.useTheirs).toHaveBeenCalledWith(labelsChange);
    await first.click("Copy text");
    expect(first.writeText).toHaveBeenCalledWith("+publishing\n-draft");
    await first.click("Discard");
    expect(first.changes.discard).toHaveBeenCalledWith(labelsChange);
  });

  it("never offers to apply a label change for an entry that is gone", () => {
    setup([{ ...labelsChange, problem: "missing" }]);
    expect(screen.getByText(/no longer exists/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Apply label change" }),
    ).toBeNull();
  });

  it("shows a clashing alias change with Apply alias change and Copy text", async () => {
    const { changes, writeText, click } = setup([aliasesChange]);
    expect(screen.getByText("King (aliases)")).toBeTruthy();
    expect(screen.getByText(/your aliases were kept/)).toBeTruthy();
    expect(screen.getByText(/\+Sovereign/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    await click("Apply alias change");
    expect(changes.useTheirs).toHaveBeenCalledWith(aliasesChange);
    await click("Copy text");
    expect(writeText).toHaveBeenCalledWith("+Sovereign\n-Monarch");
  });

  it("renders image-transfer problems without text-copy or edit actions", async () => {
    const imageTransfer: StoredChange = {
      kind: "image-transfer",
      requestId: "img-1",
      payload: "",
      title: "Dragon Map",
      problem: "failed",
      transferId: "tx-1",
      expiresAt: 1_700_000_000_000,
      command: {
        name: "request_image_transfer",
        requestId: "img-1",
        entityId: "dragon",
        targetField: "portrait",
      },
    };
    const { changes, click } = setup([imageTransfer]);
    expect(screen.getByText("Image request: Dragon Map")).toBeTruthy();
    expect(
      screen.getByText("This image upload request could not be completed."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy text" })).toBeNull();
    await click("Try again");
    expect(changes.tryAgain).toHaveBeenCalledWith(imageTransfer);
  });

  it("renders clashing move rows with Apply move, Copy text, and Discard", async () => {
    const conflictRun = setup([moveChange]);
    expect(screen.getByText("The Crooked Copper (move)")).toBeTruthy();
    expect(screen.getByText(/your version was kept/)).toBeTruthy();
    expect(screen.getByText("Move from ashford to winebridge")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    for (const button of screen.getAllByRole("button")) {
      expect(button.className).toContain("border-chrome-muted");
      expect(button.className).not.toContain("border-chrome-border");
    }
    await conflictRun.click("Apply move");
    expect(conflictRun.changes.useTheirs).toHaveBeenCalledWith(moveChange);
    await conflictRun.click("Copy text");
    expect(conflictRun.writeText).toHaveBeenCalledWith(
      "Move from ashford to winebridge",
    );
    await conflictRun.click("Discard");
    expect(conflictRun.changes.discard).toHaveBeenCalledWith(moveChange);
  });

  it("renders cycle-blocked, missing, and subdirectory-blocked move rows", async () => {
    const cycleMove: StoredChange = { ...moveChange, problem: "cycle" };
    const cycleRun = setup([cycleMove]);
    expect(screen.getByText(/containment cycle/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Apply move" })).toBeNull();
    await cycleRun.click("Try again");
    expect(cycleRun.changes.tryAgain).toHaveBeenCalledWith(cycleMove);
  });

  it("renders missing move rows with Copy text and Discard only", () => {
    setup([{ ...moveChange, problem: "missing" }]);
    expect(screen.getByText(/no longer exists/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Apply move" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByRole("button", { name: "Copy text" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Discard" })).toBeTruthy();
  });

  it("renders subdirectory-blocked root move rows with Copy text and Discard only", () => {
    setup([
      {
        ...moveChange,
        problem: "subdirectory",
        newParentId: null,
        edit: { ...moveChange.edit, newParentId: null },
      },
    ]);
    expect(screen.getByText(/stored in a subfolder/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Apply move" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByText("Move from ashford to vault root")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy text" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Discard" })).toBeTruthy();
  });
});
