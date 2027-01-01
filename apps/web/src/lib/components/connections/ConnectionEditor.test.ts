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

  it("never shows players a second link of the same type to the same entry", async () => {
    const other = { ...link, label: "requires: the seal" };
    vault.entities = { a: { connections: [link, other] } };
    const onSave = open();
    await fireEvent.click(screen.getByRole("checkbox", { name: /GM only/ }));
    await fireEvent.input(screen.getByRole("textbox"), {
      target: { value: "opens onto" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "SAVE" }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const { gmOnly: _gmOnly, ...shared } = link;
    expect(vault.updateEntity).toHaveBeenCalledWith("a", {
      connections: [shared, other],
    });
    expect(vault.updateConnection).toHaveBeenCalledWith(
      "a",
      "b",
      "related_to",
      "related_to",
      "opens onto",
      link.label,
    );
    expect(vault.updateEntity.mock.invocationCallOrder[0]).toBeLessThan(
      vault.updateConnection.mock.invocationCallOrder[0]!,
    );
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
    expect(vault.updateConnection).not.toHaveBeenCalled();
  });

  it("leaves the mark alone when only the label is saved", async () => {
    const onSave = open();
    await fireEvent.input(screen.getByRole("textbox"), {
      target: { value: "opens onto" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "SAVE" }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(vault.updateEntity).not.toHaveBeenCalled();
    expect(vault.updateConnection).toHaveBeenCalledOnce();
  });
});
