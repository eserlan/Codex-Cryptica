import { describe, expect, it } from "vitest";

import { isMapFullscreen, shellNav } from "./shell-nav";

const base = {
  isPopup: false,
  isMapFullscreen: false,
  isZenPopout: false,
  isGuidedMode: false,
  isMobile: false,
};

describe("shell navigation visibility (#5458)", () => {
  it("shows everything in the full toolbox", () => {
    expect(shellNav(base)).toEqual({ phone: true, rail: true, panels: true });
  });

  it("keeps the phone bar and its panels in Guided Mode", () => {
    expect(shellNav({ ...base, isGuidedMode: true, isMobile: true })).toEqual({
      phone: true,
      rail: false,
      panels: true,
    });
  });

  it("still hides the desktop rail and panels in Guided Mode", () => {
    expect(shellNav({ ...base, isGuidedMode: true })).toEqual({
      phone: true,
      rail: false,
      panels: false,
    });
  });

  it.each(["isPopup", "isMapFullscreen", "isZenPopout"] as const)(
    "hides all of it when %s",
    (flag) => {
      expect(shellNav({ ...base, isMobile: true, [flag]: true })).toEqual({
        phone: false,
        rail: false,
        panels: false,
      });
    },
  );
});

describe("full-screen map (#5462)", () => {
  const map = {
    pathname: "/map",
    vttEnabled: false,
    maximized: false,
    isGuest: false,
  };

  it.each([
    ["a GM in a VTT session", { vttEnabled: true }, false],
    ["a GM who hid the interface", { vttEnabled: true, maximized: true }, true],
    ["a maximized map outside a session", { maximized: true }, true],
    ["a guest in a VTT session", { vttEnabled: true, isGuest: true }, true],
    ["a guest outside a session", { isGuest: true }, false],
    [
      "the initiative pop-out",
      { pathname: "/map/initiative", vttEnabled: true },
      true,
    ],
    [
      "another view, whatever the map was left at",
      { pathname: "/table", vttEnabled: true, maximized: true },
      false,
    ],
  ])("%s", (_case, state, expected) => {
    expect(isMapFullscreen({ ...map, ...state })).toBe(expected);
  });
});
