/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import ArtworkCueInspector from "./ArtworkCueInspector.svelte";
import {
  formatDiagnosticForCopy,
  type ArtworkCueDiagnostic,
} from "./generator-artwork-diagnostics";

function makeSnapshot(
  overrides: Partial<ArtworkCueDiagnostic> = {},
): ArtworkCueDiagnostic {
  return {
    slug: "npc",
    theme: "Cyberpunk / Corporate",
    genre: "cyberpunk",
    raw: {
      visualCues: ["nomad", "female", "adult", "oil-stained", "culvert"],
      visualCueGroups: {
        primary: ["nomad"],
        demographics: ["female", "adult"],
        features: ["oil-stained"],
        setting: ["culvert"],
      },
      coverLocation: "Weir Mill",
    },
    subjects: [
      {
        type: "npc",
        survivingCues: ["nomad"],
        survivingDemographicCues: ["female", "adult"],
        survivingFeatureCues: ["oil-stained"],
        survivingSettingCues: ["culvert"],
        survivingMoodCues: ["tense"],
        survivingTimeCues: ["night"],
        outcome: "partial",
        matchedAssetId: "npc-cyberpunk-nomad-01",
        requestedCues: ["nomad"],
        demographicCues: ["female", "adult"],
        featureCues: ["oil-stained"],
        settingCues: ["culvert"],
        moodCues: ["tense"],
        timeCues: ["night"],
        identityHints: { nationality: ["filipino"] },
        postStatus: "sent",
        postReason: "POST sent (HTTP 200, attempt 1)",
        httpStatus: 200,
        attempts: 1,
      },
    ],
    postStatus: "sent",
    postReason: "POST sent (HTTP 200, attempt 1)",
    httpStatus: 200,
    attempts: 1,
    ...overrides,
  };
}

describe("ArtworkCueInspector", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders collapsed by default with a min-h-11 mobile tap target and all 4 diagnostic sections", () => {
    render(ArtworkCueInspector, { props: { snapshot: makeSnapshot() } });

    const details = screen.getByTestId(
      "artwork-cue-inspector",
    ) as HTMLDetailsElement;
    expect(details.open).toBe(false);

    const summary = details.querySelector("summary")!;
    expect(summary.className).toContain("min-h-11");
    expect(screen.getByTestId("inspector-status-pill").textContent).toContain(
      "POST sent",
    );
    expect(
      screen.getByTestId("inspector-summary-reason").textContent,
    ).toContain("POST sent (HTTP 200, attempt 1)");

    expect(screen.getByText("1. Raw LLM Cues")).toBeTruthy();
    expect(screen.getByText("2. Surviving Projected Cues")).toBeTruthy();
    expect(screen.getByText("3. Matcher Decision")).toBeTruthy();
    expect(screen.getByText("4. POST /api/artwork-gaps")).toBeTruthy();
    expect(
      screen.getByText(
        "Local in-memory debug view only — never persisted or sent.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Weir Mill")).toBeTruthy();
    expect(screen.getByText("npc-cyberpunk-nomad-01")).toBeTruthy();
    expect(screen.getByText("nationality: filipino")).toBeTruthy();
  });

  it("handles empty/null subjects and run-level skip reasons cleanly", () => {
    render(ArtworkCueInspector, {
      props: {
        snapshot: {
          slug: "faction-roster",
          theme: "Classic Fantasy",
          genre: null,
          raw: {},
          subjects: [],
          postStatus: "skipped",
          postReason: "automatic skipped",
        },
      },
    });

    expect(screen.getByTestId("inspector-status-pill").textContent).toContain(
      "POST skipped",
    );
    expect(screen.getByText("No projected subjects.")).toBeTruthy();
    expect(
      screen.getByText("Matcher did not run (automatic skipped)."),
    ).toBeTruthy();
  });

  it("renders exact, partial, missing, fallback outcomes and failure/pending states", () => {
    for (const outcome of [
      "exact",
      "partial",
      "missing",
      "fallback",
    ] as const) {
      const { unmount } = render(ArtworkCueInspector, {
        props: {
          snapshot: makeSnapshot({
            postStatus: outcome === "exact" ? "skipped" : "failed",
            postReason:
              outcome === "exact"
                ? "exact match"
                : "POST failed (HTTP 503, attempt 3)",
            httpStatus: outcome === "exact" ? undefined : 503,
            attempts: outcome === "exact" ? undefined : 3,
            subjects: [
              {
                ...makeSnapshot().subjects[0]!,
                outcome,
                matchedAssetId: outcome === "missing" ? null : "asset-1",
              },
            ],
          }),
        },
      });
      expect(screen.getByTestId("artwork-cue-inspector").textContent).toContain(
        outcome,
      );
      expect(screen.getByTestId("inspector-status-pill").textContent).toContain(
        outcome === "exact" ? "POST skipped" : "POST failed",
      );
      unmount();
    }

    render(ArtworkCueInspector, {
      props: {
        snapshot: makeSnapshot({
          postStatus: "pending",
          postReason: "pending",
          httpStatus: undefined,
          attempts: undefined,
        }),
      },
    });
    expect(screen.getByTestId("inspector-status-pill").textContent).toContain(
      "pending",
    );
  });

  it("copies formatted diagnostics, shows Copied briefly, and resets after 2s", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const snapshot = makeSnapshot();
    const { unmount } = render(ArtworkCueInspector, { props: { snapshot } });

    const button = screen.getByTestId(
      "copy-cue-diagnostic",
    ) as HTMLButtonElement;
    expect(button.type).toBe("button");
    expect(button.className).toContain("min-h-11");
    expect(button.textContent).toContain("Copy");
    expect(button.innerHTML).toContain("icon-[lucide--copy]");

    await fireEvent.click(button);
    await tick();

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(formatDiagnosticForCopy(snapshot));
    expect(button.textContent).toContain("Copied");
    expect(button.innerHTML).toContain("icon-[lucide--check]");

    vi.advanceTimersByTime(2000);
    await tick();
    expect(button.textContent).toContain("Copy");
    expect(button.innerHTML).toContain("icon-[lucide--copy]");

    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    await fireEvent.click(button);
    await tick();
    expect(button.textContent).toContain("Copied");
    clearTimeoutSpy.mockClear();
    unmount();
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
  });

  it("shows Copy failed when clipboard writeText rejects or clipboard is unavailable", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockRejectedValue(new Error("permission denied"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(ArtworkCueInspector, { props: { snapshot: makeSnapshot() } });

    const button = screen.getByTestId("copy-cue-diagnostic");
    await fireEvent.click(button);
    await tick();

    expect(button.textContent).toContain("Copy failed");
    vi.advanceTimersByTime(2000);
    await tick();
    expect(button.textContent).toContain("Copy");

    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    await fireEvent.click(button);
    await tick();
    expect(button.textContent).toContain("Copy failed");
  });
});
