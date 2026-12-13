import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { parseCatalogue } from "@codex/adventure-artwork-engine";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import ArtworkTagEditor from "./ArtworkTagEditor.svelte";
import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
import {
  makeDraft,
  makeService,
  withWord,
} from "./artwork-vocabulary-test-utils.js";

const assets = parseCatalogue(seedArtwork);
const npc = assets.find((a) => a.type === "npc")!;
const location = assets.find((a) => a.type === "location")!;

function setup(draft = withWord(makeDraft(), "scarred", "feature")) {
  const service = makeService();
  const onchanged = vi.fn();
  render(ArtworkTagEditor, {
    props: {
      service,
      token: "admin",
      draft,
      assets,
      reviewer: "Mira",
      onchanged,
    },
  });
  return { service, onchanged, draft };
}

const open = (id: string) =>
  fireEvent.click(screen.getByRole("button", { name: new RegExp(id) }));
const optionsOf = (label: string) =>
  [...(screen.getByLabelText(label) as HTMLSelectElement).options].map(
    (o) => o.value,
  );

describe("tag editor: single asset", () => {
  it("offers feature words only on NPCs, and only valid words per field", async () => {
    setup();
    await open(npc.id);
    expect(optionsOf("Add to Visual features")).toContain("scarred");
    expect(optionsOf("Add to Place")).not.toContain("scarred");
    expect(optionsOf("Add to Main subject")).not.toContain("scarred");
    await open(location.id);
    expect(screen.queryByLabelText("Add to Visual features")).toBeNull();
  });

  it("saves the draft tags with the reviewer", async () => {
    const { service, onchanged } = setup();
    const save = vi
      .spyOn(service, "saveTags")
      .mockResolvedValue({ assetId: npc.id, draftRevision: 4 });
    await open(npc.id);
    await fireEvent.change(screen.getByLabelText("Add to Visual features"), {
      target: { value: "scarred" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Save tags" }));
    await vi.waitFor(() => expect(onchanged).toHaveBeenCalled());
    expect(save).toHaveBeenCalledWith(
      "admin",
      npc.id,
      expect.objectContaining({
        version: npc.version,
        reviewer: "Mira",
        featureCues: ["scarred"],
        primaryCues: [...npc.primaryCues],
      }),
    );
  });

  it("resets to the built-in tags only when there is a draft override", async () => {
    const draft = withWord(makeDraft(), "scarred", "feature");
    draft.tags = [
      {
        assetId: npc.id,
        version: npc.version,
        tags: { featureCues: ["scarred"] },
        revision: 6,
        updatedAt: "2026-12-10T10:00:00.000Z",
        updatedBy: "Mira",
      },
    ];
    const { service, onchanged } = setup(draft);
    const reset = vi
      .spyOn(service, "resetTags")
      .mockResolvedValue({ assetId: npc.id, draftRevision: 5 });
    await open(location.id);
    expect(
      (
        screen.getByRole("button", {
          name: "Reset to built-in tags",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    await open(npc.id);
    await fireEvent.click(
      screen.getByRole("button", { name: "Reset to built-in tags" }),
    );
    await vi.waitFor(() => expect(onchanged).toHaveBeenCalled());
    expect(reset).toHaveBeenCalledWith("admin", npc.id, npc.version, {
      reviewer: "Mira",
      expectedRevision: 6,
    });
  });

  it("locks the tag controls while a save is running", async () => {
    const { service } = setup();
    let release: () => void = () => {};
    vi.spyOn(service, "saveTags").mockImplementation(
      () => new Promise((resolve) => (release = () => resolve({} as never))),
    );
    await open(npc.id);
    await fireEvent.change(screen.getByLabelText("Add to Visual features"), {
      target: { value: "scarred" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Save tags" }));
    expect(
      (screen.getByLabelText("Add to Visual features") as HTMLSelectElement)
        .disabled,
    ).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: "Remove scarred from Visual features",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    release();
  });

  it("shows a refused save and keeps the edit", async () => {
    const { service, onchanged } = setup();
    vi.spyOn(service, "saveTags").mockRejectedValue(
      new AdminConsoleError("Someone else changed this.", 409),
    );
    await open(npc.id);
    await fireEvent.change(screen.getByLabelText("Add to Visual features"), {
      target: { value: "scarred" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Save tags" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Someone else changed this.",
    );
    expect(onchanged).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", {
        name: "Remove scarred from Visual features",
      }),
    ).toBeTruthy();
  });
});

describe("tag editor: several assets", () => {
  it("tags the chosen NPC portraits with a feature word", async () => {
    const { service, onchanged } = setup();
    const save = vi
      .spyOn(service, "saveTags")
      .mockResolvedValue({ assetId: "x", draftRevision: 4 });
    const guards = assets.filter((a) => a.type === "npc").slice(0, 2);
    await fireEvent.change(screen.getByLabelText("Word"), {
      target: { value: "scarred" },
    });
    const list = within(screen.getByLabelText("Assets to tag"));
    expect(list.queryByLabelText(location.id)).toBeNull();
    for (const guard of guards)
      await fireEvent.click(list.getByLabelText(guard.id));
    await fireEvent.click(screen.getByRole("button", { name: "Tag 2 assets" }));
    await vi.waitFor(() => expect(onchanged).toHaveBeenCalled());
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[0][2]).toMatchObject({ featureCues: ["scarred"] });
    expect(screen.getByRole("status").textContent).toContain("Tagged 2 assets");
  });

  it("keeps the word and field chosen at the start while the batch runs", async () => {
    const { service } = setup(
      withWord(
        withWord(makeDraft(), "scarred", "feature"),
        "tattooed",
        "feature",
      ),
    );
    let release: () => void = () => {};
    const save = vi
      .spyOn(service, "saveTags")
      .mockImplementationOnce(
        () => new Promise((resolve) => (release = () => resolve({} as never))),
      )
      .mockResolvedValue({ assetId: "x", draftRevision: 4 });
    const [first, second] = assets.filter((a) => a.type === "npc");
    await fireEvent.change(screen.getByLabelText("Word"), {
      target: { value: "scarred" },
    });
    const list = within(screen.getByLabelText("Assets to tag"));
    await fireEvent.click(list.getByLabelText(first.id));
    await fireEvent.click(list.getByLabelText(second.id));
    await fireEvent.click(screen.getByRole("button", { name: "Tag 2 assets" }));
    // The controls are locked while it runs, so the choice cannot drift.
    expect((screen.getByLabelText("Word") as HTMLSelectElement).disabled).toBe(
      true,
    );
    expect((list.getByLabelText(second.id) as HTMLInputElement).disabled).toBe(
      true,
    );
    release();
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1][2]).toMatchObject({ featureCues: ["scarred"] });
  });

  it("stops at the first refusal and names the asset", async () => {
    const { service } = setup();
    vi.spyOn(service, "saveTags").mockRejectedValue(
      new AdminConsoleError("Tag is in the wrong field", 400),
    );
    const guard = assets.find((a) => a.type === "npc")!;
    await fireEvent.change(screen.getByLabelText("Word"), {
      target: { value: "scarred" },
    });
    await fireEvent.click(
      within(screen.getByLabelText("Assets to tag")).getByLabelText(guard.id),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Tag 1 asset" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      `${guard.id}: Tag is in the wrong field`,
    );
  });
});

describe("tag editor: pagination", () => {
  function manyAssets(count: number) {
    return Array.from({ length: count }, (_, index) => ({
      ...structuredClone(index % 2 === 0 ? npc : location),
      id: `${index % 2 === 0 ? "npc" : "loc"}-fantasy-item-${String(index + 1).padStart(3, "0")}`,
    }));
  }

  it("paginates beyond 60 assets with a count notice, load-more button, and resets on filter changes", async () => {
    const service = makeService();
    render(ArtworkTagEditor, {
      props: {
        service,
        token: "admin",
        draft: makeDraft(),
        assets: manyAssets(130),
        reviewer: "Mira",
        onchanged: vi.fn(),
      },
    });

    const list = () => within(screen.getByRole("list", { name: "Assets" }));
    expect(list().getAllByRole("button")).toHaveLength(60);
    expect(screen.getByTestId("tag-editor-count").textContent?.trim()).toBe(
      "Showing 60 of 130 assets",
    );

    await fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(list().getAllByRole("button")).toHaveLength(120);
    expect(screen.getByTestId("tag-editor-count").textContent?.trim()).toBe(
      "Showing 120 of 130 assets",
    );

    // Changing a filter resets visibleCount back to 60.
    await fireEvent.change(screen.getByLabelText("Type"), {
      target: { value: "npc" },
    });
    expect(list().getAllByRole("button")).toHaveLength(60);
    expect(screen.getByTestId("tag-editor-count").textContent?.trim()).toBe(
      "Showing 60 of 65 assets",
    );

    await fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(list().getAllByRole("button")).toHaveLength(65);
    expect(screen.getByTestId("tag-editor-count").textContent?.trim()).toBe(
      "Showing 65 of 65 assets",
    );
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();

    // Filtering via search resets visibleCount and hides the notice when <= 60 match.
    await fireEvent.input(screen.getByLabelText("Find asset"), {
      target: { value: "001" },
    });
    expect(list().getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByTestId("tag-editor-count")).toBeNull();

    await fireEvent.input(screen.getByLabelText("Find asset"), {
      target: { value: "" },
    });
    expect(list().getAllByRole("button")).toHaveLength(60);
    expect(screen.getByTestId("tag-editor-count").textContent?.trim()).toBe(
      "Showing 60 of 65 assets",
    );
  });
});
