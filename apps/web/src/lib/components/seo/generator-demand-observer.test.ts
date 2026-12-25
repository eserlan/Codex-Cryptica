import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
import type { ArtworkCueDiagnostic } from "./generator-artwork-diagnostics";
import { createDemandObserver } from "./generator-demand-observer";

const reportMock = vi.hoisted(() => vi.fn(async () => {}));
const browserReporterMock = vi.hoisted(() =>
  vi.fn(() => ({ report: reportMock })),
);

vi.mock("./generator-artwork-report", () => ({
  browserReporter: browserReporterMock,
}));

const npcOutput = {
  type: "character",
  title: "Mara Venn",
  summary: "Guards the gate.",
  content: "Mara Venn watches the gate.",
  lore: "",
  labels: [],
  visualCues: ["female", "guard"],
  coverLocation: "North Gate",
  status: "draft",
} as unknown as GeneratorOutput;

const npcForms = {
  npc: { theme: "Classic Fantasy", role: "Guard", ancestry: "Human" },
  curatedSelections: { npc: { role: true, ancestry: true } },
} as never;

describe("generator-demand-observer", () => {
  beforeEach(() => {
    reportMock.mockClear();
    browserReporterMock.mockClear();
  });

  it("forwards raw cue metadata and emits pending + final diagnostics when enabled", async () => {
    const snapshots: Array<ArtworkCueDiagnostic | null> = [];
    const observer = createDemandObserver({
      onDiagnostic: (next) => snapshots.push(next),
      isInspectEnabled: () => true,
    });

    const deliver = observer.begin("npc", npcForms, "Classic Fantasy")!;
    deliver(npcOutput);

    expect(snapshots[0]).toMatchObject({
      slug: "npc",
      theme: "Classic Fantasy",
      genre: "Classic Fantasy",
      postStatus: "pending",
      raw: {
        visualCues: ["female", "guard"],
        coverLocation: "North Gate",
      },
    });

    await vi.waitFor(() => expect(reportMock).toHaveBeenCalledTimes(1));
    expect(reportMock).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ genre: "Classic Fantasy" }),
      expect.any(AbortSignal),
      {
        slug: "npc",
        theme: "Classic Fantasy",
        raw: {
          visualCues: ["female", "guard"],
          coverLocation: "North Gate",
        },
      },
    );
  });

  it("emits no adapter for slug, invalid genre, missing title or content, and aborted diagnostics", () => {
    const snapshots: Array<ArtworkCueDiagnostic | null> = [];
    const observer = createDemandObserver({
      onDiagnostic: (next) => snapshots.push(next),
      isInspectEnabled: () => true,
    });

    expect(
      observer.begin("quest", {} as never, "Classic Fantasy"),
    ).toBeUndefined();
    expect(snapshots.at(-1)).toMatchObject({
      slug: "quest",
      postStatus: "skipped",
      postReason: "no adapter for slug",
    });

    expect(
      observer.begin(
        "settlement",
        { settlement: {} } as never,
        "Classic Fantasy",
      ),
    ).toBeUndefined();
    expect(snapshots.at(-1)).toMatchObject({
      slug: "settlement",
      postStatus: "skipped",
      postReason: "invalid genre",
    });

    const deliver = observer.begin("npc", npcForms, "Classic Fantasy")!;
    deliver({ ...npcOutput, title: "   " });
    expect(snapshots.at(-1)).toMatchObject({
      slug: "npc",
      postStatus: "skipped",
      postReason: "missing title or content",
    });

    observer.dispose("npc");
    expect(snapshots.at(-1)).toBeNull();

    // Signal aborted before delivery
    const deliver2 = observer.begin("npc", npcForms, "Classic Fantasy")!;
    observer.dispose("npc");
    deliver2(npcOutput);
    expect(snapshots.at(-1)).toMatchObject({
      slug: "npc",
      postStatus: "skipped",
      postReason: "aborted",
    });
  });

  it("gates recordSkip on isInspectEnabled and clears diagnostics on dispose", () => {
    let inspect = false;
    const snapshots: Array<ArtworkCueDiagnostic | null> = [];
    const observer = createDemandObserver({
      onDiagnostic: (next) => snapshots.push(next),
      isInspectEnabled: () => inspect,
    });

    observer.recordSkip(
      "faction-roster",
      "Classic Fantasy",
      "automatic skipped",
    );
    expect(snapshots).toHaveLength(0);

    inspect = true;
    observer.recordSkip(
      "faction-roster",
      "Classic Fantasy",
      "automatic skipped",
    );
    expect(snapshots.at(-1)).toMatchObject({
      slug: "faction-roster",
      postStatus: "skipped",
      postReason: "automatic skipped",
    });

    observer.dispose("faction-roster");
    expect(snapshots.at(-1)).toBeNull();
  });
});
