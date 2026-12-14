import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { parseCatalogue } from "@codex/adventure-artwork-engine";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import * as engine from "@codex/adventure-artwork-engine/vocabulary";
import ArtworkVocabularyRelease from "./ArtworkVocabularyRelease.svelte";
import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
import type { VocabularyDraft } from "#lib/services/admin/artwork-vocabulary.js";
import {
  fp,
  makeDraft,
  makeService,
  withWord,
} from "./artwork-vocabulary-test-utils.js";

vi.mock(
  "@codex/adventure-artwork-engine/vocabulary",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@codex/adventure-artwork-engine/vocabulary")
    >()),
    compareArtworkReleaseImpact: vi.fn(),
  }),
);

const assets = parseCatalogue(seedArtwork);
const guard = assets.find((a) => a.id === "npc-fantasy-guard-02")!;

/** The draft where `scarred` exists and one guard portrait carries it. */
function scarredDraft(): VocabularyDraft {
  const draft = withWord(makeDraft(), "scarred", "feature", ["scar-faced"]);
  draft.document = {
    ...draft.document,
    assetTags: [
      {
        id: guard.id,
        version: guard.version,
        primaryCues: [...guard.primaryCues],
        settingCues: [...guard.settingCues],
        moodCues: [...guard.moodCues],
        timeCues: [...guard.timeCues],
        demographicCues: [...(guard.demographicCues ?? [])],
        featureCues: ["scarred"],
        excludes: [...guard.excludes],
      },
    ],
  };
  return draft;
}

function setup(draft: VocabularyDraft, rows: unknown[] = []) {
  const service = makeService();
  const onchanged = vi.fn();
  render(ArtworkVocabularyRelease, {
    props: {
      service,
      token: "admin",
      draft,
      assets,
      rows,
      reviewer: "Mira",
      onchanged,
    },
  });
  return { service, onchanged };
}

const staged = (
  release: number,
  environment: "staging" | "prod" = "staging",
) => ({
  id: release,
  environment,
  action: "publish" as const,
  release,
  at: "2026-12-10T10:00:00.000Z",
  by: "Mira",
});

describe("release view: what changes", () => {
  it("lists added words and retagged assets against staging", async () => {
    setup(scarredDraft());
    const list = await screen.findByTestId("release-changes");
    expect(list.textContent).toContain("Added words: scarred");
    expect(list.textContent).toContain(`Retagged assets: ${guard.id}`);
  });

  it("shows edited, withdrawn, and reinstated artwork for #5924 full-catalogue drafts", async () => {
    const edited = { ...structuredClone(guard), alt: "Revised guard alt." };
    const other = structuredClone(assets.find((a) => a.id !== guard.id)!);
    const liveCatalogue = assets.map((asset) =>
      asset.id === other.id
        ? { ...structuredClone(asset), withdrawn: true }
        : asset,
    );
    const draftCatalogue = assets.map((asset) =>
      asset.id === guard.id
        ? { ...edited, withdrawn: true }
        : asset.id === other.id
          ? other
          : asset,
    );
    const { document: liveDoc } = await engine.buildArtworkRelease({
      bundled: engine.BUNDLED_ARTWORK_VOCABULARY,
      words: [],
      tags: [],
      seed: assets,
      catalogue: liveCatalogue,
      release: 1,
    });
    const { document: draftDoc } = await engine.buildArtworkRelease({
      bundled: engine.BUNDLED_ARTWORK_VOCABULARY,
      words: [],
      tags: [],
      seed: assets,
      catalogue: draftCatalogue,
      release: 2,
    });
    const draft = makeDraft({
      seedImported: true,
      document: draftDoc,
      fingerprint: draftDoc.fingerprint,
      environments: [
        {
          environment: "staging",
          fingerprint: liveDoc.fingerprint,
          release: 1,
          bundled: false,
          recent: [],
          healthy: true,
        },
        {
          environment: "prod",
          fingerprint: null,
          release: null,
          bundled: true,
          recent: [],
          healthy: true,
        },
      ],
    });
    const service = makeService();
    vi.spyOn(service, "vocabularyFor").mockResolvedValue(
      engine.compileArtworkVocabulary(liveDoc),
    );
    render(ArtworkVocabularyRelease, {
      props: {
        service,
        token: "admin",
        draft,
        assets,
        rows: [],
        reviewer: "Mira",
        onchanged: vi.fn(),
      },
    });
    const list = await screen.findByTestId("release-changes");
    expect(list.textContent).toContain(`Edited artwork: ${guard.id}`);
    expect(list.textContent).toContain(`Withdrawn artwork: ${guard.id}`);
    expect(list.textContent).toContain(`Reinstated artwork: ${other.id}`);
  });

  it("shows a test subject before and after the draft", async () => {
    setup(scarredDraft());
    await fireEvent.input(screen.getByLabelText(/Subject cues/), {
      target: { value: "guard, scarred" },
    });
    await fireEvent.change(screen.getByLabelText("Subject genre"), {
      target: { value: "fantasy" },
    });
    await vi.waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Run subject",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Run subject" }));
    const text = screen.getByTestId("subject-result").textContent!;
    expect(text).toMatch(/Before: npc-fantasy-guard-01/);
    expect(text).toContain(`After: ${guard.id}`);
  });

  it("renders the impact list from the replay", async () => {
    vi.mocked(engine.compareArtworkReleaseImpact).mockResolvedValue({
      changed: [
        {
          signature: "a".repeat(64),
          type: "npc",
          genre: "fantasy",
          knownCues: ["guard", "scarred"],
          demographicCues: [],
          hits: 12,
          before: { candidateId: "npc-fantasy-guard-01", quality: "partial" },
          after: { candidateId: "npc-fantasy-guard-02", quality: "strong" },
        },
      ],
      retiredCues: [{ signature: "b".repeat(64), cues: ["tavern"], hits: 3 }],
      unchanged: 40,
    });
    setup(scarredDraft());
    await vi.waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Preview impact",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Preview impact" }),
    );
    const row = await screen.findByTestId("impact-row");
    expect(row.textContent).toContain("guard, scarred");
    expect(row.textContent).toContain("12");
    expect(row.textContent).toContain("npc-fantasy-guard-01 (partial)");
    expect(row.textContent).toContain("npc-fantasy-guard-02 (strong)");
    expect(screen.getByText("40 subjects stay the same.")).toBeTruthy();
    expect(screen.getByTestId("impact-retired").textContent).toContain(
      "tavern",
    );
  });

  it("says so when the impact cannot be worked out", async () => {
    vi.mocked(engine.compareArtworkReleaseImpact).mockRejectedValue(
      new AdminConsoleError("A stored release could not be read."),
    );
    setup(scarredDraft());
    await vi.waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Preview impact",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Preview impact" }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "could not be read",
    );
  });
});

describe("release view: publish", () => {
  it("confirms by naming staging and the release, then publishes the draft", async () => {
    const draft = scarredDraft();
    const { service, onchanged } = setup(draft);
    const publish = vi.spyOn(service, "publish").mockResolvedValue({
      environment: "staging",
      release: 1,
      fingerprint: fp("a"),
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Publish release 1 to staging" }),
    );
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("Publish release 1 to staging?");
    expect(dialog.textContent).toContain("within 5 minutes");
    await fireEvent.click(
      within(dialog).getByRole("button", { name: "Confirm" }),
    );
    await vi.waitFor(() => expect(onchanged).toHaveBeenCalled());
    expect(publish).toHaveBeenCalledWith("admin", {
      environment: "staging",
      source: "draft",
      expectedPointer: null,
      expectedDraftRevision: draft.draftRevision,
      reviewer: "Mira",
    });
    expect(screen.getByRole("status").textContent).toContain(
      "staging now serves release 1",
    );
  });

  it("disables Publish and lists the errors while the draft is invalid", () => {
    const draft = makeDraft({
      valid: false,
      issues: [
        {
          code: "synonym-is-word",
          message: 'Synonym "forest" is also a word',
          target: "forest",
          severity: "error",
        },
      ],
    });
    setup(draft);
    expect(
      (
        screen.getByRole("button", {
          name: /Publish release/,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(screen.getByText('Synonym "forest" is also a word')).toBeTruthy();
  });

  it("shows a conflict and does not reload", async () => {
    const { service, onchanged } = setup(scarredDraft());
    vi.spyOn(service, "publish").mockRejectedValue(
      new AdminConsoleError(
        "Someone else changed this. Reload the draft and try again.",
        409,
      ),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: /Publish release/ }),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Someone else",
    );
    expect(onchanged).not.toHaveBeenCalled();
  });
});

describe("release view: production gate", () => {
  it("keeps Promote off until a release has been live on staging", () => {
    setup(makeDraft());
    expect(
      screen.getByText(/only takes a release that has been live on staging/),
    ).toBeTruthy();
    expect(
      (
        screen.getByRole("button", {
          name: "Promote to production",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("promotes a staged release to production after a named confirmation", async () => {
    const draft = makeDraft({
      events: [staged(2)],
      releases: [
        {
          release: 2,
          fingerprint: fp("b"),
          wordCount: 1,
          overrideCount: 0,
          createdAt: "x",
          createdBy: "Mira",
        },
      ],
      environments: [
        {
          environment: "staging",
          fingerprint: fp("b"),
          release: 2,
          bundled: false,
          recent: [],
          healthy: true,
        },
        {
          environment: "prod",
          fingerprint: fp("c"),
          release: 1,
          bundled: false,
          recent: [],
          healthy: true,
        },
      ],
    });
    const { service } = setup(draft);
    const publish = vi.spyOn(service, "publish").mockResolvedValue({
      environment: "prod",
      release: 2,
      fingerprint: fp("b"),
    });
    await fireEvent.change(screen.getByLabelText("Release"), {
      target: { value: "2" },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Promote to production" }),
    );
    expect(screen.getByRole("alertdialog").textContent).toContain(
      "Promote release 2 to production?",
    );
    await fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await vi.waitFor(() => expect(publish).toHaveBeenCalled());
    expect(publish).toHaveBeenCalledWith("admin", {
      environment: "prod",
      source: 2,
      expectedPointer: fp("c"),
      reviewer: "Mira",
    });
  });

  it("shows the Worker's refusal when production is asked for an unstaged release", async () => {
    const draft = makeDraft({ events: [staged(2)] });
    const { service, onchanged } = setup(draft);
    vi.spyOn(service, "publish").mockRejectedValue(
      new AdminConsoleError("Release 2 has not been live on staging", 400, {
        code: "not-on-staging",
      }),
    );
    await fireEvent.change(screen.getByLabelText("Release"), {
      target: { value: "2" },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Promote to production" }),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "has not been live on staging",
    );
    expect(onchanged).not.toHaveBeenCalled();
  });
});

describe("release view: rollback", () => {
  const draft = () =>
    makeDraft({
      events: [staged(1), staged(2)],
      environments: [
        {
          environment: "staging",
          fingerprint: fp("b"),
          release: 2,
          bundled: false,
          recent: [],
          healthy: true,
        },
        {
          environment: "prod",
          fingerprint: null,
          release: null,
          bundled: true,
          recent: [],
          healthy: true,
        },
      ],
    });

  it("names the environment and release, then rolls back with the pointer it saw", async () => {
    const { service, onchanged } = setup(draft());
    const rollback = vi.spyOn(service, "rollback").mockResolvedValue({
      environment: "staging",
      release: 1,
      fingerprint: fp("a"),
    });
    await fireEvent.change(screen.getByLabelText("Roll back staging to"), {
      target: { value: "1" },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Roll back staging" }),
    );
    expect(screen.getByRole("alertdialog").textContent).toContain(
      "Roll back staging to release 1?",
    );
    await fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await vi.waitFor(() => expect(onchanged).toHaveBeenCalled());
    expect(rollback).toHaveBeenCalledWith("admin", {
      environment: "staging",
      release: 1,
      expectedPointer: fp("b"),
      reviewer: "Mira",
    });
  });

  it("offers a release that has dropped out of the capped event list", async () => {
    // Release 1 is only in `liveReleases`: the event list holds the latest 50.
    const old = draft();
    old.events = [staged(2)];
    old.liveReleases = { staging: [2, 1], prod: [] };
    setup(old);
    const options = [
      ...(screen.getByLabelText("Roll back staging to") as HTMLSelectElement)
        .options,
    ].map((o) => o.value);
    expect(options).toContain("1");
  });

  it("rolls back to the built-in vocabulary", async () => {
    const { service } = setup(draft());
    const rollback = vi.spyOn(service, "rollback").mockResolvedValue({
      environment: "staging",
      release: null,
      fingerprint: null,
    });
    await fireEvent.change(screen.getByLabelText("Roll back staging to"), {
      target: { value: "bundled" },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Roll back staging" }),
    );
    expect(screen.getByRole("alertdialog").textContent).toContain(
      "Roll back staging to the built-in vocabulary?",
    );
    await fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await vi.waitFor(() => expect(rollback).toHaveBeenCalled());
    expect(rollback.mock.calls[0][1]).toMatchObject({ release: "bundled" });
  });

  it("keeps the live state and shows the error when the pointer moved", async () => {
    const { service, onchanged } = setup(draft());
    vi.spyOn(service, "rollback").mockRejectedValue(
      new AdminConsoleError(
        "Someone else changed this. Reload the draft and try again.",
        409,
      ),
    );
    await fireEvent.change(screen.getByLabelText("Roll back staging to"), {
      target: { value: "1" },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Roll back staging" }),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(await screen.findByText(/Someone else changed this/)).toBeTruthy();
    expect(onchanged).not.toHaveBeenCalled();
  });

  it("flags an unhealthy release", () => {
    setup(
      makeDraft({
        environments: [
          {
            environment: "staging",
            fingerprint: fp("b"),
            release: 2,
            bundled: false,
            recent: [],
            healthy: false,
          },
          {
            environment: "prod",
            fingerprint: null,
            release: null,
            bundled: true,
            recent: [],
            healthy: true,
          },
        ],
      }),
    );
    expect(screen.getByTestId("environment-staging").textContent).toContain(
      "no longer fits the catalogue",
    );
  });
});
