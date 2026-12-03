/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from "vitest";
import { visibleCifLauncher } from "./cif-launchers";

const add = (testid: string, shown: boolean) => {
  const el = document.createElement("button");
  el.dataset.testid = testid;
  el.checkVisibility = () => shown;
  document.body.append(el);
  return el;
};

describe("visibleCifLauncher", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("is Utilities on a phone, where the rail's Cif button is not displayed", () => {
    const utilities = add("activity-bar-utilities", true);
    add("help-assistant-button", false);

    expect(visibleCifLauncher()).toBe(utilities);
  });

  it("is the rail's Cif button on a computer", () => {
    add("activity-bar-utilities", false);
    const cif = add("help-assistant-button", true);

    expect(visibleCifLauncher()).toBe(cif);
  });

  it("is nothing when no launcher is displayed", () => {
    add("help-assistant-button", false);

    expect(visibleCifLauncher()).toBeNull();
  });

  it("uses rendered visibility when checkVisibility is unavailable", () => {
    const utilities = add("activity-bar-utilities", true);
    const cif = add("help-assistant-button", true);
    Reflect.deleteProperty(utilities, "checkVisibility");
    Reflect.deleteProperty(cif, "checkVisibility");
    utilities.style.display = "none";
    vi.spyOn(cif, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      right: 44,
      bottom: 44,
      left: 0,
      width: 44,
      height: 44,
      toJSON: () => ({}),
    });

    expect(visibleCifLauncher()).toBe(cif);
  });
});
