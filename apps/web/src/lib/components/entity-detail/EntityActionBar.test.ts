/** @vitest-environment jsdom */
import { render, fireEvent, cleanup } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import EntityActionBar from "./EntityActionBar.svelte";
import type { EntityAction } from "./entity-actions.svelte.js";

const action = (
  id: string,
  extra: Partial<EntityAction> = {},
): EntityAction => ({
  id,
  label: `Label ${id}`,
  icon: `icon-[lucide--${id}]`,
  run: vi.fn(async () => {}),
  barPriority: 1,
  tone: "default",
  testId: `${id}-button`,
  ...extra,
});

const actions = () => [
  action("edit"),
  action("expand"),
  action("shelf", { barPriority: 4 }),
  action("delete", { barPriority: undefined, tone: "danger" }),
];

/** Width that holds exactly `n` buttons. */
const slots = (n: number) => n * 44 + (n - 1) * 4;

const inMenu = (el: HTMLElement) => el.getAttribute("role") === "menuitem";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("EntityActionBar", () => {
  it("shows icons only, with aria-label and title", () => {
    const { getByTestId } = render(EntityActionBar, {
      actions: actions(),
      availableWidth: 600,
    });
    for (const id of ["edit", "expand", "shelf"]) {
      const button = getByTestId(`${id}-button`);
      expect(inMenu(button)).toBe(false);
      expect(button.textContent?.trim()).toBe("");
      expect(button.getAttribute("aria-label")).toBe(`Label ${id}`);
      expect(button.getAttribute("title")).toBe(`Label ${id}`);
    }
    const more = getByTestId("entity-actions-more-button");
    expect(more.textContent?.trim()).toBe("");
    expect(more.getAttribute("aria-label")).toBe("More");
    // Menu items keep their text.
    expect(getByTestId("delete-button").textContent).toContain("Label delete");
  });

  it("moves what does not fit into More, rendering each action once", () => {
    const { getByTestId, getAllByTestId } = render(EntityActionBar, {
      actions: actions(),
      availableWidth: slots(3),
    });
    expect(inMenu(getByTestId("edit-button"))).toBe(false);
    expect(inMenu(getByTestId("expand-button"))).toBe(false);
    expect(inMenu(getByTestId("shelf-button"))).toBe(true);
    for (const { testId } of actions()) {
      expect(getAllByTestId(testId)).toHaveLength(1);
    }
  });

  it("shows only priority 1 when the width cannot be measured", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const { getByTestId } = render(EntityActionBar, { actions: actions() });
    expect(inMenu(getByTestId("edit-button"))).toBe(false);
    expect(inMenu(getByTestId("expand-button"))).toBe(false);
    expect(inMenu(getByTestId("shelf-button"))).toBe(true);
  });

  it("follows the measured width and stops observing when removed", async () => {
    let resize!: (width: number) => void;
    const disconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: (entries: unknown[]) => void) {
          resize = (width) => callback([{ contentRect: { width } }]);
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    const { getByTestId, unmount } = render(EntityActionBar, {
      actions: actions(),
    });
    await tick();

    resize(slots(4));
    await tick();
    expect(inMenu(getByTestId("shelf-button"))).toBe(false);

    resize(slots(1));
    await tick();
    expect(inMenu(getByTestId("edit-button"))).toBe(true);
    expect(getByTestId("entity-actions-more-button")).toBeTruthy();

    unmount();
    expect(disconnect).toHaveBeenCalled();
  });

  it("runs an action when pressed", async () => {
    const edit = action("edit");
    const { getByTestId } = render(EntityActionBar, { actions: [edit] });
    await fireEvent.click(getByTestId("edit-button"));
    expect(edit.run).toHaveBeenCalledTimes(1);
  });

  it("shows no More when everything is on the bar", () => {
    const { queryByTestId } = render(EntityActionBar, {
      actions: [action("edit")],
      availableWidth: 600,
    });
    expect(queryByTestId("entity-actions-more-button")).toBeNull();
  });
});
