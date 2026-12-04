import { describe, expect, it } from "vitest";
import {
  THEMES,
  VAULTS,
  WIDTHS,
  captureFileName,
  expandMatrix,
  renderIndex,
  requestFromEnv,
  type ScreenDef,
} from "./matrix";

const screens: ScreenDef[] = [
  { id: "graph", path: "/", variants: ["gm", "gm-ai-off"] },
  { id: "table", path: "/table", vaults: ["small", "large"] },
];

describe("expandMatrix", () => {
  it("defines route-ready selectors for Canvas and Adventure captures", () => {
    const jobs = expandMatrix({ screens: ["canvas", "adventure"] });
    const selectors = new Map(
      jobs.map(({ screen }) => [screen.id, screen.readySelector]),
    );

    expect(selectors.get("canvas")).toBe('[aria-label="Canvas Workspace"]');
    expect(selectors.get("adventure")).toContain(
      '[data-testid="adventure-entry-choices"]',
    );
    expect(selectors.get("adventure")).toContain(
      '[data-testid="adventure-play-surface"]',
    );
  });

  it("captures a VTT map with the shell shown and hidden (#5462)", () => {
    const jobs = expandMatrix({
      screens: ["map-vtt", "map-vtt-hidden"],
      themes: ["fantasy"],
      widths: [360],
    });

    expect(jobs.map((j) => [j.screen.setup, j.vault])).toEqual([
      ["vtt-session", "small"],
      ["vtt-session-hidden", "small"],
    ]);
  });

  it("expands every screen across themes, widths, vaults and its variants", () => {
    const jobs = expandMatrix({}, screens);
    const graph =
      2 * VAULTS.length * Object.keys(THEMES).length * WIDTHS.length;
    const table = 1 * 2 * Object.keys(THEMES).length * WIDTHS.length;
    expect(jobs).toHaveLength(graph + table);
  });

  it("filters by the requested values only", () => {
    const jobs = expandMatrix(
      {
        screens: ["table"],
        themes: ["scifi"],
        widths: [360],
        vaults: ["large"],
      },
      screens,
    );
    expect(jobs.map((j) => j.file)).toEqual([
      "table__gm__scifi__large__360.png",
    ]);
  });

  it("skips a variant a screen does not define instead of failing", () => {
    const jobs = expandMatrix(
      { screens: ["table"], variants: ["gm-ai-off"] },
      screens,
    );
    expect(jobs).toEqual([]);
  });

  it.each([
    ["screens", { screens: ["nope"] }, /Unknown screen: nope/],
    ["themes", { themes: ["pink"] }, /Unknown theme: pink/],
    ["widths", { widths: [500] }, /Unknown width: 500/],
    ["vaults", { vaults: ["huge"] }, /Unknown vault: huge/],
    ["variants", { variants: ["admin"] }, /Unknown variant: admin/],
  ])("rejects an unknown %s with a clear error", (_label, request, message) => {
    expect(() => expandMatrix(request, screens)).toThrow(message);
  });

  it("rejects two screens that would write the same file", () => {
    expect(() =>
      expandMatrix({}, [
        { id: "a", path: "/a" },
        { id: "a", path: "/b" },
      ]),
    ).toThrow(/Duplicate capture name/);
  });

  it("gives every job a unique, stable file name", () => {
    const names = expandMatrix({}, screens).map((j) => j.file);
    expect(new Set(names).size).toBe(names.length);
    expect(expandMatrix({}, screens).map((j) => j.file)).toEqual(names);
  });
});

describe("captureFileName", () => {
  it("follows screen__variant__theme__vault__width", () => {
    expect(
      captureFileName({
        screen: { id: "graph" },
        variant: "gm",
        theme: "fantasy",
        vault: "empty",
        width: 390,
      }),
    ).toBe("graph__gm__fantasy__empty__390.png");
  });
});

describe("requestFromEnv", () => {
  it("parses comma-separated filters and numbers", () => {
    expect(
      requestFromEnv({ SHOT_SCREENS: "graph, table", SHOT_WIDTHS: "360,1440" }),
    ).toMatchObject({ screens: ["graph", "table"], widths: [360, 1440] });
  });

  it("leaves unset filters open, and a non-numeric width is rejected later", () => {
    const request = requestFromEnv({ SHOT_WIDTHS: "wide" });
    expect(request.screens).toBeUndefined();
    expect(() => expandMatrix(request, screens)).toThrow(/Unknown width/);
  });
});

describe("renderIndex", () => {
  it("lists one row per capture with its image", () => {
    const jobs = expandMatrix({ screens: ["table"], widths: [360] }, screens);
    const index = renderIndex(jobs);
    expect(index).toContain(
      "| table | standard | gm | Ancient Parchment | small | 360 |",
    );
    expect(index).toContain("![](table__gm__fantasy__small__360.png)");
  });
});
