import { describe, expect, it } from "vitest";

import { isColdWelcomeVisible, isMapFullscreen, shellNav } from "./shell-nav";

const base = {
  isPopup: false,
  isMapFullscreen: false,
  isZenPopout: false,
  isColdWelcome: false,
  isGuidedMode: false,
  isMobile: false,
};

describe("shell navigation visibility (#5458, #5622)", () => {
  it("shows everything in the full toolbox", () => {
    expect(shellNav(base)).toEqual({ phone: true, rail: true, panels: true });
  });

  it("keeps the phone bar, rail and panels mounted in Guided Mode on mobile", () => {
    expect(shellNav({ ...base, isGuidedMode: true, isMobile: true })).toEqual({
      phone: true,
      rail: true,
      panels: true,
    });
  });

  it("keeps the desktop rail and panels mounted in Guided Mode (#5622)", () => {
    expect(shellNav({ ...base, isGuidedMode: true })).toEqual({
      phone: true,
      rail: true,
      panels: true,
    });
  });

  it.each([
    "isPopup",
    "isMapFullscreen",
    "isZenPopout",
    "isColdWelcome",
  ] as const)("hides all of it when %s (even in Guided Mode)", (flag) => {
    expect(
      shellNav({
        ...base,
        isGuidedMode: true,
        isMobile: false,
        [flag]: true,
      }),
    ).toEqual({
      phone: false,
      rail: false,
      panels: false,
    });
    expect(shellNav({ ...base, isMobile: true, [flag]: true })).toEqual({
      phone: false,
      rail: false,
      panels: false,
    });
  });
});

describe("cold welcome chrome gating (#5620)", () => {
  const cold = {
    pathname: "/",
    basePath: "",
    isLandingPageVisible: true,
    isGuestMode: false,
    isBuilding: false,
    hasDemoParam: false,
  };

  it("hides workspace chrome on cold /", () => {
    expect(isColdWelcomeVisible(cold)).toBe(true);
  });

  it("handles a configured basePath for root /", () => {
    expect(
      isColdWelcomeVisible({
        ...cold,
        pathname: "/codex",
        basePath: "/codex",
      }),
    ).toBe(true);
    expect(
      isColdWelcomeVisible({
        ...cold,
        pathname: "/codex/table",
        basePath: "/codex",
      }),
    ).toBe(false);
  });

  it.each([
    ["non-root route /table", { pathname: "/table" }],
    ["non-root route /map", { pathname: "/map" }],
    ["non-root route /settings", { pathname: "/settings" }],
    ["demo query param", { hasDemoParam: true }],
    ["guest mode", { isGuestMode: true }],
    ["dismissed landing page", { isLandingPageVisible: false }],
  ])("keeps workspace chrome for %s", (_label, overrides) => {
    expect(isColdWelcomeVisible({ ...cold, ...overrides })).toBe(false);
  });

  it("treats prerender/build root as cold welcome even if hasDemoParam is true", () => {
    expect(
      isColdWelcomeVisible({ ...cold, isBuilding: true, hasDemoParam: true }),
    ).toBe(true);
  });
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
