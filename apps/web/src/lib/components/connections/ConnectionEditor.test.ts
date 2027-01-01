/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";

const vault = vi.hoisted(() => ({
  entities: {} as Record<string, { connections: unknown[] }>,
  updateConnection: vi.fn(async () => true),
  updateEntity: vi.fn(async () => true),
}));
vi.mock("#lib/stores/vault.svelte.js", () => ({ vault }));

import ConnectionEditor from "./ConnectionEditor.svelte";

const link = {
  target: "b",
  type: "related_to",
  label: "leads to",
  strength: 1,
  gmOnly: true,
};

describe("ConnectionEditor GM-only option", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vault.entities = { a: { connections: [link] } };
  });
  const open = () => {
    const onSave = vi.fn();
    render(ConnectionEditor, {
      sourceId: "a",
      connection: link,
      onSave,
      onCancel: vi.fn(),
    });
    return onSave;
  };

  it("lets players see a link once the box is cleared", async () => {
    const onSave = open();
    const box = screen.getByRole<HTMLInputElement>("checkbox", {
      name: /GM only/,
    });
    expect(box.checked).toBe(true);
    await fireEvent.click(box);
    await fireEvent.click(screen.getByRole("button", { name: "SAVE" }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const { gmOnly: _gmOnly, ...shared } = link;
    expect(vault.updateEntity).toHaveBeenCalledWith("a", {
      connections: [shared],
    });
  });

  it("stays open and says so when the change does not save", async () => {
    vault.updateEntity.mockResolvedValueOnce(false);
    const onSave = open();
    await fireEvent.click(screen.getByRole("checkbox", { name: /GM only/ }));
    await fireEvent.click(screen.getByRole("button", { name: "SAVE" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Couldn't change who can see this link",
    );
    expect(onSave).not.toHaveBeenCalled();
  });

  it("leaves the mark alone when only the label is saved", async () => {
    const onSave = open();
    await fireEvent.click(screen.getByRole("button", { name: "SAVE" }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(vault.updateEntity).not.toHaveBeenCalled();
  });
});
