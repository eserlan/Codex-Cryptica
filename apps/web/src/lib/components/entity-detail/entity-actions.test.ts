import { describe, expect, it, vi } from "vitest";
import {
  createEntityActions,
  type EntityActionsDeps,
  type EntityActionsInput,
} from "./entity-actions.svelte.js";

vi.mock("$app/navigation", () => ({ goto: vi.fn() }));

const makeDeps = (
  overrides: Partial<EntityActionsDeps> = {},
): Partial<EntityActionsDeps> => ({
  notify: vi.fn(),
  openZen: vi.fn(),
  openRevision: vi.fn(),
  isRevising: () => false,
  findInGraph: vi.fn(),
  shelve: vi.fn(async () => true),
  copyLink: vi.fn(async () => undefined),
  openGuestChat: vi.fn(),
  openSoundBite: vi.fn(),
  openCanvas: vi.fn(),
  buildDelveCanvas: vi.fn(async () => ({ slug: "built" })),
  delveLabel: () => "Delve Map",
  ...overrides,
});

const ownerInput = (
  extra: Partial<EntityActionsInput> = {},
  entity: Record<string, unknown> = {},
): EntityActionsInput => ({
  entity: { id: "e1", title: "Thing", type: "note", ...entity } as any,
  isGuest: false,
  isGraphView: true,
  canGuestEdit: false,
  onStartEdit: vi.fn(),
  onDelete: vi.fn(),
  ...extra,
});

const ids = (input: EntityActionsInput, deps = makeDeps()) =>
  createEntityActions(() => input, deps).actions.map((a) => a.id);

describe("createEntityActions", () => {
  it("gives an owner on the graph Edit, Expand and Find in graph first", () => {
    expect(ids(ownerInput()).slice(0, 3)).toEqual([
      "edit",
      "expand",
      "find-in-graph",
    ]);
  });

  it("gives a guest no Edit, Delete, Shelf or AI revise, and Copy link when published", () => {
    const list = ids(
      ownerInput({ isGuest: true, publishId: "pub-1" }),
      makeDeps(),
    );
    expect(list).toEqual(["expand", "copy-link", "find-in-graph"]);
  });

  it("gives a character Chat only when chatting is on and has instructions", () => {
    const guest = (config: unknown) =>
      ids(
        ownerInput(
          { isGuest: true },
          { type: "character", guestChatConfig: config },
        ),
      );
    expect(guest({ isEnabled: true, extraInstructions: "Be gruff" })).toContain(
      "chat",
    );
    expect(guest({ isEnabled: true, extraInstructions: "  " })).not.toContain(
      "chat",
    );
    expect(guest(undefined)).not.toContain("chat");
    expect(
      ids(
        ownerInput(
          {},
          {
            type: "character",
            guestChatConfig: { isEnabled: true, extraInstructions: "x" },
          },
        ),
      ),
    ).not.toContain("chat");
  });

  it("offers the delve map for a delve location, to build then to open", () => {
    const entity = { type: "location", kind: "dungeon" };
    const build = createEntityActions(
      () => ownerInput({}, entity),
      makeDeps(),
    ).actions.find((a) => a.id === "delve-map");
    expect(build?.label).toBe("Build Delve Map");
    const open = createEntityActions(
      () => ownerInput({ existingCanvas: { slug: "s" } }, entity),
      makeDeps(),
    ).actions.find((a) => a.id === "delve-map");
    expect(open?.label).toBe("Open Delve Map");
  });

  it("puts Delete last, in the danger tone", () => {
    const actions = createEntityActions(
      () => ownerInput({}, { type: "creature" }),
      makeDeps(),
    ).actions;
    const last = actions[actions.length - 1];
    expect(last.id).toBe("delete");
    expect(last.tone).toBe("danger");
    expect(actions.filter((a) => a.tone === "danger")).toHaveLength(1);
  });

  it("gives an owner the image actions, with Delete still last", () => {
    const actions = createEntityActions(
      () =>
        ownerInput({
          onChangeImage: vi.fn(),
          onChooseSilhouette: vi.fn(),
          onPickPortrait: vi.fn(),
          onShowToGuests: vi.fn(),
        }),
      makeDeps(),
    ).actions;
    for (const id of [
      "change-image",
      "choose-silhouette",
      "show-image-to-guests",
    ]) {
      expect(actions.map((a) => a.id)).toContain(id);
    }
    expect(actions[actions.length - 1].id).toBe("delete");
    const icons = actions.map((a) => a.icon);
    expect(new Set(icons).size).toBe(icons.length);
  });

  describe("bar priority", () => {
    const priorities = (input: EntityActionsInput) =>
      Object.fromEntries(
        createEntityActions(() => input, makeDeps()).actions.map((a) => [
          a.id,
          a.barPriority,
        ]),
      );
    const everything = (
      extra: Partial<EntityActionsInput> = {},
      entity: Record<string, unknown> = {},
    ) =>
      ownerInput(
        {
          onChangeImage: vi.fn(),
          onChooseSilhouette: vi.fn(),
          onShowToGuests: vi.fn(),
          ...extra,
        },
        entity,
      );

    it("ranks the owner's actions and leaves the rest in More", () => {
      expect(priorities(everything({}, { type: "creature" }))).toEqual({
        edit: 1,
        expand: 1,
        "find-in-graph": 2,
        revise: undefined,
        "change-image": undefined,
        "choose-silhouette": undefined,
        "show-image-to-guests": 3,
        "sound-bite": undefined,
        shelf: 4,
        monsterlabs: undefined,
        delete: undefined,
      });
    });

    it("ranks a guest's Edit, Copy link and Chat", () => {
      const result = priorities(
        ownerInput(
          { isGuest: true, canGuestEdit: true, publishId: "pub" },
          {
            type: "character",
            guestChatConfig: { isEnabled: true, extraInstructions: "x" },
          },
        ),
      );
      expect(result).toMatchObject({
        edit: 1,
        expand: 1,
        "copy-link": 2,
        "find-in-graph": 2,
        chat: 3,
      });
    });

    it("puts Play sound bite on the bar but keeps Generate in More", () => {
      const find = (entity: Record<string, unknown>) =>
        createEntityActions(
          () => ownerInput({}, entity),
          makeDeps(),
        ).actions.find((a) => a.id === "sound-bite");
      const play = find({ soundBite: "x" });
      expect(play?.label).toBe("Play sound bite");
      expect(play?.barPriority).toBe(3);
      const generate = find({});
      expect(generate?.label).toBe("Generate sound bite");
      expect(generate?.barPriority).toBeUndefined();
      expect(generate?.testId).toBe(play?.testId);
    });

    it("gives a guest no sound bite action without a sound bite", () => {
      expect(ids(ownerInput({ isGuest: true }))).not.toContain("sound-bite");
    });

    it("puts Open map on the bar but keeps Build map in More", () => {
      const find = (existingCanvas: { slug: string } | null) =>
        createEntityActions(
          () =>
            ownerInput(
              { existingCanvas },
              { type: "location", kind: "dungeon" },
            ),
          makeDeps(),
        ).actions.find((a) => a.id === "delve-map");
      expect(find({ slug: "s" })?.barPriority).toBe(3);
      expect(find(null)?.barPriority).toBeUndefined();
      expect(find(null)?.testId).toBe(find({ slug: "s" })?.testId);
    });
  });

  it("runs the image callbacks", async () => {
    const onChangeImage = vi.fn();
    const actions = createEntityActions(
      () => ownerInput({ onChangeImage }),
      makeDeps(),
    ).actions;
    await actions.find((a) => a.id === "change-image")?.run();
    expect(onChangeImage).toHaveBeenCalledTimes(1);
  });

  it("gives a guest no image actions even with the callbacks", () => {
    const list = ids(
      ownerInput({
        isGuest: true,
        onChangeImage: vi.fn(),
        onChooseSilhouette: vi.fn(),
        onPickPortrait: vi.fn(),
        onShowToGuests: vi.fn(),
      }),
    );
    expect(list).not.toContain("change-image");
    expect(list).not.toContain("choose-silhouette");
    expect(list).not.toContain("pick-portrait");
    expect(list).not.toContain("show-image-to-guests");
  });

  it("exposes pick-portrait only when onPickPortrait is provided", async () => {
    const onPickPortrait = vi.fn();
    const actions = createEntityActions(
      () => ownerInput({ onPickPortrait }, { type: "npc" }),
      makeDeps(),
    ).actions;
    const item = actions.find((a) => a.id === "pick-portrait");
    expect(item?.label).toBe("Pick portrait");
    expect(item?.icon).toBe("icon-[lucide--images]");
    await item?.run();
    expect(onPickPortrait).toHaveBeenCalledTimes(1);
    expect(ids(ownerInput())).not.toContain("pick-portrait");
  });

  it("leaves out Show image to guests without its callback", () => {
    const list = ids(
      ownerInput({ onChangeImage: vi.fn(), onChooseSilhouette: vi.fn() }),
    );
    expect(list).toContain("change-image");
    expect(list).not.toContain("show-image-to-guests");
  });

  it("leaves out Find in graph off the graph route", () => {
    expect(ids(ownerInput({ isGraphView: false }))).not.toContain(
      "find-in-graph",
    );
  });

  it("leaves out Edit and Delete when no callbacks are given", () => {
    const list = ids(
      ownerInput({ onStartEdit: undefined, onDelete: undefined }),
    );
    expect(list).not.toContain("edit");
    expect(list).not.toContain("delete");
  });

  it("never repeats an icon", () => {
    const actions = createEntityActions(
      () => ownerInput({}, { type: "creature", soundBite: "x" }),
      makeDeps(),
    ).actions;
    const icons = actions.map((a) => a.icon);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it("marks MonsterLabs busy and disabled while its flow runs", () => {
    const actions = createEntityActions(
      () =>
        ownerInput(
          { monsterLabsLoading: true, monsterLabsOpen: true },
          { type: "creature" },
        ),
      makeDeps(),
    ).actions;
    const item = actions.find((a) => a.id === "monsterlabs");
    expect(item?.state).toBe("busy");
    expect(item?.disabled).toBe(true);
  });

  it("shows Copy link as done after a success, then reverts", async () => {
    vi.useFakeTimers();
    const model = createEntityActions(
      () => ownerInput({ isGuest: true, publishId: "pub" }),
      makeDeps(),
    );
    await model.actions.find((a) => a.id === "copy-link")!.run();
    expect(model.actions.find((a) => a.id === "copy-link")?.state).toBe("done");
    vi.advanceTimersByTime(2100);
    expect(model.actions.find((a) => a.id === "copy-link")?.state).toBe(
      undefined,
    );
    vi.useRealTimers();
  });

  it("tells the user, never throws, when an action fails", async () => {
    const deps = makeDeps({
      copyLink: vi.fn(async () => {
        throw new Error("blocked");
      }),
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const model = createEntityActions(
      () => ownerInput({ isGuest: true, publishId: "pub" }),
      deps,
    );
    await expect(
      model.actions.find((a) => a.id === "copy-link")!.run(),
    ).resolves.toBeUndefined();
    expect(deps.notify).toHaveBeenCalledWith(
      "Could not copy the link.",
      "error",
    );
    expect(model.actions.find((a) => a.id === "copy-link")?.state).toBe(
      undefined,
    );
  });

  it("reports a failed delve map build", async () => {
    const deps = makeDeps({
      buildDelveCanvas: vi.fn(async () => {
        throw new Error("nope");
      }),
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const delve = createEntityActions(
      () => ownerInput({}, { type: "location", kind: "dungeon" }),
      deps,
    ).actions.find((a) => a.id === "delve-map");
    await delve!.run();
    expect(deps.notify).toHaveBeenCalledWith(expect.any(String), "error");
  });

  it("notifies when sending to the Shelf fails", async () => {
    const deps = makeDeps({ shelve: vi.fn(async () => false) });
    const model = createEntityActions(
      () => ownerInput({}, { type: "note" }),
      deps,
    );
    await model.actions.find((action) => action.id === "shelf")!.run();
    expect(deps.notify).toHaveBeenCalledWith(
      "Could not send this to the Shelf.",
      "error",
    );
    expect(model.actions.find((action) => action.id === "shelf")?.state).toBe(
      undefined,
    );
  });

  it("marks Shelf as done after a successful send", async () => {
    const deps = makeDeps({ shelve: vi.fn(async () => true) });
    const model = createEntityActions(
      () => ownerInput({}, { type: "note" }),
      deps,
    );
    await model.actions.find((action) => action.id === "shelf")!.run();
    expect(deps.shelve).toHaveBeenCalledWith("e1");
    expect(model.actions.find((action) => action.id === "shelf")?.state).toBe(
      "done",
    );
  });
});
