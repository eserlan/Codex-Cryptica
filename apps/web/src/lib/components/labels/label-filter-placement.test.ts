import { describe, expect, it } from "vitest";
import {
  MAX_LABEL_FILTER_HEIGHT,
  VIEWPORT_EDGE_MARGIN,
  clampLabelFilterMaxHeight,
  computeLabelFilterPadding,
} from "./label-filter-placement.js";

describe("label-filter-placement", () => {
  it("computes bottom padding above PhoneActivityBar on portrait mobile", () => {
    const padding = computeLabelFilterPadding({
      innerWidth: 360,
      innerHeight: 740,
      visualViewport: { width: 360, height: 740, offsetTop: 0, offsetLeft: 0 },
      activityBarTop: 688,
    });

    expect(padding).toEqual({
      top: VIEWPORT_EDGE_MARGIN,
      left: VIEWPORT_EDGE_MARGIN,
      right: VIEWPORT_EDGE_MARGIN,
      bottom: 740 - 688 + VIEWPORT_EDGE_MARGIN,
    });
  });

  it("uses the higher edge when soft keyboard shrinks visualViewport below PhoneActivityBar", () => {
    const padding = computeLabelFilterPadding({
      innerWidth: 390,
      innerHeight: 844,
      visualViewport: { width: 390, height: 420, offsetTop: 0, offsetLeft: 0 },
      activityBarTop: 780,
    });

    expect(padding.bottom).toBe(844 - 420 + VIEWPORT_EDGE_MARGIN);
    expect(padding.top).toBe(VIEWPORT_EDGE_MARGIN);
  });

  it("respects visualViewport offsets when scrolled", () => {
    const padding = computeLabelFilterPadding({
      innerWidth: 667,
      innerHeight: 375,
      visualViewport: { width: 650, height: 300, offsetTop: 20, offsetLeft: 5 },
      activityBarTop: null,
    });

    expect(padding).toEqual({
      top: 20 + VIEWPORT_EDGE_MARGIN,
      left: 5 + VIEWPORT_EDGE_MARGIN,
      right: 667 - (5 + 650) + VIEWPORT_EDGE_MARGIN,
      bottom: 375 - (20 + 300) + VIEWPORT_EDGE_MARGIN,
    });
  });

  it("falls back cleanly when visualViewport is unavailable and activity bar is hidden", () => {
    const padding = computeLabelFilterPadding({
      innerWidth: 1280,
      innerHeight: 800,
      visualViewport: null,
      activityBarTop: 0,
    });

    expect(padding).toEqual({
      top: VIEWPORT_EDGE_MARGIN,
      left: VIEWPORT_EDGE_MARGIN,
      right: VIEWPORT_EDGE_MARGIN,
      bottom: VIEWPORT_EDGE_MARGIN,
    });
  });

  it("clamps maxHeight between 0 and MAX_LABEL_FILTER_HEIGHT", () => {
    expect(clampLabelFilterMaxHeight(500)).toBe(MAX_LABEL_FILTER_HEIGHT);
    expect(clampLabelFilterMaxHeight(210.9)).toBe(210);
    expect(clampLabelFilterMaxHeight(0)).toBe(0);
    expect(clampLabelFilterMaxHeight(-40)).toBe(0);
    expect(clampLabelFilterMaxHeight(Number.NaN)).toBe(0);
  });
});
