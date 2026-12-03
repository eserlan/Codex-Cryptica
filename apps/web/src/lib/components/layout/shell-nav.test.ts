import { describe, expect, it } from "vitest";

import { shellNav } from "./shell-nav";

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
