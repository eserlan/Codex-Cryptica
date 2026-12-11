/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import {
  useEntityImageIntake,
  type EntityImageIntakeOptions,
} from "./useEntityImageIntake.svelte";

function transfer(data: Record<string, string> = {}, files: File[] = []) {
  return {
    files,
    items: files.map((file) => ({
      kind: "file",
      type: file.type,
      getAsFile: () => file,
    })),
    types: [...Object.keys(data), ...(files.length ? ["Files"] : [])],
    getData: (type: string) => data[type] ?? "",
    dropEffect: "none",
  } as unknown as DataTransfer;
}

function dragEvent(type: string, dataTransfer: DataTransfer) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { dataTransfer, relatedTarget: document.body });
  return event as DragEvent;
}

function pasteEvent(clipboardData: DataTransfer) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.assign(event, { clipboardData });
  return event as ClipboardEvent;
}

const png = () => new File(["x"], "portrait.png", { type: "image/png" });

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  document.body.innerHTML = "";
});

function setup(overrides: Partial<EntityImageIntakeOptions> = {}) {
  const root = document.createElement("div");
  document.body.append(root);
  const deps = {
    saveFile: vi.fn(async () => ({
      ok: true as const,
      image: "images/a.webp",
    })),
    linkUrl: vi.fn(async () => true),
    getInternalImage: vi.fn(() => undefined),
    notify: vi.fn(),
  };
  const onImageSet = vi.fn();
  let intake!: ReturnType<typeof useEntityImageIntake>;
  cleanup = $effect.root(() => {
    intake = useEntityImageIntake({
      getEntity: () => ({ id: "e1", title: "Mira" }),
      canEdit: () => true,
      getRoot: () => root,
      ownsUnfocusedPaste: () => true,
      onImageSet,
      deps,
      ...overrides,
    });
  });
  flushSync();
  return { intake, deps, onImageSet, root };
}

describe("useEntityImageIntake drops", () => {
  it("shows the drop state while an image is dragged over and saves it on drop", async () => {
    const { intake, deps, onImageSet } = setup();
    const file = png();
    const data = transfer({}, [file]);

    const enter = dragEvent("dragenter", data);
    intake.handleDragEnter(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(intake.isDraggingOver).toBe(true);

    const drop = dragEvent("drop", data);
    await intake.handleDrop(drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(intake.isDraggingOver).toBe(false);
    expect(deps.saveFile).toHaveBeenCalledWith("e1", file);
    expect(onImageSet).toHaveBeenCalledWith("images/a.webp", "e1");
    expect(deps.notify).toHaveBeenCalledWith("Image set for Mira.", "success");
  });

  it("links an image dragged from another browser tab", async () => {
    const { intake, deps } = setup();
    await intake.handleDrop(
      dragEvent(
        "drop",
        transfer({
          "text/uri-list": "https://x.test/page",
          "text/html": '<img src="https://x.test/owl.png">',
        }),
      ),
    );
    expect(deps.linkUrl).toHaveBeenCalledWith("e1", "https://x.test/owl.png");
  });

  it("tells the person when a link they dropped is not an image", async () => {
    const { intake, deps } = setup();
    await intake.handleDrop(
      dragEvent("drop", transfer({ "text/uri-list": "https://x.test/wiki" })),
    );
    expect(deps.linkUrl).not.toHaveBeenCalled();
    expect(deps.notify).toHaveBeenCalledWith(
      expect.stringContaining("No image found"),
      "error",
    );
  });

  it("clears the drop state when the drag leaves the window", () => {
    const { intake } = setup();
    const data = transfer({}, [png()]);
    intake.handleDragEnter(dragEvent("dragenter", data));
    intake.handleDragEnter(dragEvent("dragenter", data));
    const leave = dragEvent("dragleave", data);
    Object.assign(leave, { relatedTarget: null });
    intake.handleDragLeave(leave);
    expect(intake.isDraggingOver).toBe(false);
  });

  it("leaves entity drags and guest views alone", async () => {
    const { intake, deps } = setup();
    const entityDrag = transfer({
      "application/x-codex-entity-id": "e2",
      "text/uri-list": "https://x.test/a.png",
    });
    const enter = dragEvent("dragenter", entityDrag);
    intake.handleDragEnter(enter);
    expect(enter.defaultPrevented).toBe(false);
    const drop = dragEvent("drop", entityDrag);
    await intake.handleDrop(drop);
    expect(drop.defaultPrevented).toBe(false);
    cleanup?.();

    const guest = setup({ canEdit: () => false });
    const guestDrop = dragEvent("drop", transfer({}, [png()]));
    await guest.intake.handleDrop(guestDrop);
    expect(guestDrop.defaultPrevented).toBe(false);
    expect(deps.saveFile).not.toHaveBeenCalled();
    expect(guest.deps.saveFile).not.toHaveBeenCalled();
  });

  it("does not keep the old image in an open edit when saving fails", async () => {
    const { intake, deps, onImageSet } = setup();
    deps.saveFile.mockResolvedValueOnce({ ok: false, error: "nope" } as never);
    await intake.handleDrop(dragEvent("drop", transfer({}, [png()])));
    expect(onImageSet).not.toHaveBeenCalled();
    expect(deps.notify).not.toHaveBeenCalledWith(expect.anything(), "success");
  });
});

describe("useEntityImageIntake pastes", () => {
  it("sets the image from a paste anywhere in the view", async () => {
    const { deps, root } = setup();
    const child = document.createElement("p");
    root.append(child);
    const event = pasteEvent(transfer({}, [png()]));
    child.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(deps.saveFile).toHaveBeenCalled());
  });

  it("takes a paste with nothing focused only when this view is on top", async () => {
    const top = setup();
    const event = pasteEvent(transfer({}, [png()]));
    document.body.dispatchEvent(event);
    await vi.waitFor(() => expect(top.deps.saveFile).toHaveBeenCalled());
    cleanup?.();

    const behind = setup({ ownsUnfocusedPaste: () => false });
    const second = pasteEvent(transfer({}, [png()]));
    document.body.dispatchEvent(second);
    expect(second.defaultPrevented).toBe(false);
    expect(behind.deps.saveFile).not.toHaveBeenCalled();
  });

  it("leaves pastes into text fields, plain text and handled pastes alone", () => {
    const { deps, root } = setup();
    const field = document.createElement("textarea");
    root.append(field);
    const intoField = pasteEvent(transfer({}, [png()]));
    field.dispatchEvent(intoField);
    expect(intoField.defaultPrevented).toBe(false);

    const text = pasteEvent(transfer({ "text/plain": "hello" }));
    root.dispatchEvent(text);
    expect(text.defaultPrevented).toBe(false);

    const handled = pasteEvent(transfer({}, [png()]));
    handled.preventDefault();
    root.dispatchEvent(handled);
    expect(deps.saveFile).not.toHaveBeenCalled();
  });

  it("stops listening when the view closes", () => {
    const { deps, root } = setup();
    cleanup?.();
    cleanup = undefined;
    const event = pasteEvent(transfer({}, [png()]));
    root.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(deps.saveFile).not.toHaveBeenCalled();
  });

  it("saves on the entity that was open when the image arrived", async () => {
    let open = { id: "e1", title: "Mira" };
    let finishSave!: () => void;
    const { intake, deps, onImageSet } = setup({ getEntity: () => open });
    deps.saveFile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishSave = () => resolve({ ok: true, image: "images/a.webp" });
        }),
    );
    const pending = intake.handleDrop(dragEvent("drop", transfer({}, [png()])));
    open = { id: "e2", title: "Other" };
    finishSave();
    await pending;
    expect(deps.saveFile).toHaveBeenCalledWith("e1", expect.any(File));
    expect(onImageSet).toHaveBeenCalledWith("images/a.webp", "e1");
  });
});
