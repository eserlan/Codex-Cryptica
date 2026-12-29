/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import type { StoredChange } from "chat-bridge-engine";
import { describe, expect, it, vi } from "vitest";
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

function setup(problems: StoredChange[]) {
  const changes = {
    problems,
    useTheirs: vi.fn(async () => {}),
    tryAgain: vi.fn(async () => {}),
    discard: vi.fn(async () => {}),
  };
  const writeText = vi.fn(async (_: string) => {});
  render(ChatBridgeChanges, { props: { changes, clipboard: { writeText } } });
  const click = (name: string) =>
    fireEvent.click(screen.getByRole("button", { name }));
  return { changes, writeText, click };
}

describe("ChatBridgeChanges", () => {
  it("takes no space when nothing needs the user", () => {
    setup([]);
    expect(screen.queryByRole("heading")).toBeNull();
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

  it("never offers to replace text that is gone", () => {
    setup([{ ...edit, problem: "missing" }]);
    expect(screen.getByText(/no longer exists/)).toBeTruthy();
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
});
